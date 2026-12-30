package local.chaldea.archive;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import java.io.File;
import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Foreground Service managing the Root CA hot-injection, 127.0.0.1 read-only MITM proxy,
 * and 5-key conflict-safe Android global proxy lifecycle.
 */
public final class CaptureService extends Service {
    public static final String ACTION_START = "local.chaldea.archive.ACTION_START";
    public static final String ACTION_STOP = "local.chaldea.archive.ACTION_STOP";
    public static final String ACTION_INSTALL_CA = "local.chaldea.archive.ACTION_INSTALL_CA";
    public static final String ACTION_RECOVER_NETWORK = "local.chaldea.archive.ACTION_RECOVER_NETWORK";

    private static final String CHANNEL_STATUS = "chaldea_capture_status";
    private static final String CHANNEL_ALERT = "chaldea_capture_alert";
    private static final int NOTIF_STATUS_ID = 1001;
    private static final int NOTIF_CAPTURED_ID = 1002;
    private static final int PREFERRED_PORT = 18080;
    private static final int MAX_LOGS = 80;
    private static final long AUTO_STOP_DRAIN_MS = 8_000L;

    public interface StateListener {
        void onStateChanged();
        void onCapturedFileReady(File file, String masterName);
    }

    private static final CopyOnWriteArrayList<StateListener> LISTENERS = new CopyOnWriteArrayList<>();
    private static final ArrayDeque<String> LOGS = new ArrayDeque<>();

    public static volatile boolean running = false;
    public static volatile boolean busy = false;
    public static volatile int activePort = 0;
    static final String ROOT_UNCHECKED = "Root 未检查";
    public static volatile String statusText = ROOT_UNCHECKED;
    static volatile boolean rootDenied = false;
    public static volatile String lastError = "";
    public static volatile File pendingImportFile = null;
    public static volatile String pendingImportMaster = "";

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Object drainLock = new Object();
    private LocalMitmProxy proxy;
    private LocalMitmProxy drainingProxy;
    private CountDownLatch drainLatch;

    public static void addListener(StateListener l) {
        LISTENERS.addIfAbsent(l);
    }

    public static void removeListener(StateListener l) {
        LISTENERS.remove(l);
    }

    public static List<String> getLogsSnapshot() {
        synchronized (LOGS) {
            return new ArrayList<>(LOGS);
        }
    }

    public static void appendLog(String msg) {
        String ts = new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date());
        synchronized (LOGS) {
            if (LOGS.size() >= MAX_LOGS) LOGS.removeFirst();
            LOGS.addLast("[" + ts + "] " + msg);
        }
        notifyListeners();
    }

    private static void notifyListeners() {
        for (StateListener l : LISTENERS) {
            try {
                l.onStateChanged();
            } catch (Throwable ignored) {
            }
        }
    }

    private static void notifyCaptured(File file, String masterName) {
        pendingImportFile = file;
        pendingImportMaster = masterName;
        for (StateListener l : LISTENERS) {
            try {
                l.onCapturedFileReady(file, masterName);
            } catch (Throwable ignored) {
            }
        }
    }

    public static File getCaDir(Context ctx) {
        return new File(ctx.getFilesDir(), "ca");
    }

    public static File getCapturesDir(Context ctx) {
        return new File(ctx.getFilesDir(), "captures");
    }

    public static File getProxySessionFile(Context ctx) {
        return new File(ctx.getFilesDir(), "proxy_session.json");
    }

    public static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("chaldea_capture_prefs", MODE_PRIVATE);
    }

    public static boolean isAutoStopEnabled(Context ctx) {
        return prefs(ctx).getBoolean("auto_stop", true);
    }

    public static void setAutoStopEnabled(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean("auto_stop", enabled).apply();
    }

    public static boolean isCaptureAllHostsEnabled(Context ctx) {
        return prefs(ctx).getBoolean("capture_all_hosts", false);
    }

    public static void setCaptureAllHostsEnabled(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean("capture_all_hosts", enabled).apply();
    }

    public static boolean isAutoLaunchFgoEnabled(Context ctx) {
        return prefs(ctx).getBoolean("auto_launch_fgo", true);
    }

    public static void setAutoLaunchFgoEnabled(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean("auto_launch_fgo", enabled).apply();
    }

    public static String getPreferredFgoPackage(Context ctx) {
        return prefs(ctx).getString("preferred_fgo_pkg", "");
    }

    public static void setPreferredFgoPackage(Context ctx, String pkg) {
        prefs(ctx).edit().putString("preferred_fgo_pkg", pkg == null ? "" : pkg).apply();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannels();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_STOP.equals(action) || ACTION_RECOVER_NETWORK.equals(action)) {
            worker.execute(this::stopCaptureAndSelf);
            return START_NOT_STICKY;
        }
        if (ACTION_INSTALL_CA.equals(action)) {
            promoteForeground("正在检查并注入系统 CA 证书…");
            worker.execute(() -> {
                busy = true;
                lastError = "";
                rootDenied = false;
                statusText = "正在注入系统证书…";
                notifyListeners();
                try {
                    RootShell.RootStatus root = RootShell.checkRoot();
                    if (!root.available) {
                        rootDenied = true;
                        throw new IllegalStateException(root.detail);
                    }
                    appendLog(root.detail);
                    CertAuthority ca = CertAuthority.loadOrCreate(getCaDir(this));
                    File pemFile = new File(getCaDir(this), "ca_cert.pem");
                    String msg = RootShell.installSystemCa(pemFile, ca.getAndroidCertFilename(), ca.getCertPemSha256());
                    appendLog(msg);
                    statusText = "系统证书已就绪";
                } catch (Exception e) {
                    lastError = e.getMessage() == null ? e.toString() : e.getMessage();
                    statusText = "证书注入失败";
                    appendLog("错误: " + lastError);
                } finally {
                    busy = false;
                    notifyListeners();
                    if (!running) stopSelf();
                }
            });
            return START_NOT_STICKY;
        }

        // ACTION_START
        promoteForeground("正在初始化本地抓包引擎…");
        worker.execute(this::startCapture);
        return START_NOT_STICKY;
    }

    private void startCapture() {
        if (running || busy) return;
        cancelDrainNow();
        busy = true;
        lastError = "";
        rootDenied = false;
        statusText = "正在检测 Root 与系统证书…";
        notifyListeners();
        try {
            RootShell.RootStatus root = RootShell.checkRoot();
            if (!root.available) {
                rootDenied = true;
                throw new IllegalStateException(root.detail);
            }
            appendLog(root.detail);

            CertAuthority ca = CertAuthority.loadOrCreate(getCaDir(this));
            File pemFile = new File(getCaDir(this), "ca_cert.pem");
            String caMsg = RootShell.installSystemCa(pemFile, ca.getAndroidCertFilename(), ca.getCertPemSha256());
            appendLog(caMsg);

            boolean allHosts = isCaptureAllHostsEnabled(this);
            proxy = new LocalMitmProxy(ca, getCapturesDir(this), allHosts, new LocalMitmProxy.Listener() {
                @Override
                public void onLog(String message) {
                    appendLog(message);
                }

                @Override
                public void onCaptured(File savedFile, FgoPayloadDecoder.DecodedCapture capture) {
                    handleCaptured(savedFile, capture);
                }
            });
            int port = proxy.start(PREFERRED_PORT);
            RootShell.enableLocalProxy(getProxySessionFile(this), port);

            running = true;
            activePort = port;
            statusText = "监听中 :" + port + " · 正在打开 FGO…";
            appendLog("已接管系统代理 -> 127.0.0.1:" + port + "（仅拦截 FGO 相关域名，其他流量直通）");
            updateStatusNotification("监听中 127.0.0.1:" + port + " · 请在 FGO 登录至主界面");

            if (isAutoLaunchFgoEnabled(this)) {
                FgoAppFinder.FgoApp target = FgoAppFinder.resolvePreferred(this, getPreferredFgoPackage(this), true);
                if (target != null) {
                    appendLog("已识别本机 FGO：" + target.displayText() + "，正在自动冷重启并打开…");
                    boolean launched = FgoAppFinder.launchFgo(this, target.packageName, true);
                    statusText = launched
                            ? ("监听中 :" + port + " · 已自动打开 " + target.label)
                            : ("监听中 :" + port + " · 请手动打开 " + target.label);
                } else {
                    appendLog("未在本机检测到已安装的 FGO 客户端，请手动打开 FGO 登录。");
                    statusText = "监听中 :" + port + " · 请手动打开 FGO 登录";
                }
            } else {
                statusText = "监听中 :" + port + " · 请重启并打开 FGO 登录";
            }
        } catch (Exception e) {
            stopProxyOnly();
            RootShell.RestoreResult recovery = RootShell.restoreProxy(getProxySessionFile(this));
            running = false;
            activePort = 0;
            lastError = e.getMessage() == null ? e.toString() : e.getMessage();
            String firstLine = lastError.split("\\r?\\n", 2)[0];
            statusText = rootDenied ? "Root 未授权 · 可导入档案" : ("启动失败：" + firstLine);
            if (!recovery.safe) {
                statusText = recovery.message;
                rootDenied = false;
                lastError = recovery.message;
            }
            appendLog(statusText);
            busy = false;
            notifyListeners();
            stopSelf();
            return;
        }
        busy = false;
        notifyListeners();
    }

    private void handleCaptured(File savedFile, FgoPayloadDecoder.DecodedCapture capture) {
        String label = (capture.masterName == null || capture.masterName.isEmpty())
                ? "御主档案"
                : capture.masterName;
        if (capture.friendCode != null && !capture.friendCode.isEmpty()) {
            label += " (" + capture.friendCode + ")";
        }
        final String finalLabel = label;
        showCapturedNotification(finalLabel, savedFile.getName());
        notifyCaptured(savedFile, finalLabel);
        if (isAutoStopEnabled(this)) {
            appendLog("已开启「捕获后自动停止」，正在恢复原代理（保留短时直通缓冲避免中断游戏下载）…");
            worker.execute(() -> stopAfterCaptureWithDrain("已捕获 " + finalLabel));
        } else {
            statusText = "已捕获 " + finalLabel + "（继续监听中）";
            notifyListeners();
        }
    }

    private void cancelDrainNow() {
        LocalMitmProxy toStop;
        CountDownLatch latch;
        synchronized (drainLock) {
            toStop = drainingProxy;
            latch = drainLatch;
            drainingProxy = null;
            drainLatch = null;
        }
        if (latch != null) latch.countDown();
        if (toStop != null) toStop.stop();
    }

    private void stopAfterCaptureWithDrain(String finalStatus) {
        if (!running && proxy == null) return;
        busy = true;
        lastError = "";
        statusText = "正在核对代理快照…";
        notifyListeners();

        LocalMitmProxy handoff = proxy;
        proxy = null;
        if (handoff != null) {
            handoff.setPassthroughOnly(true);
        }

        // Restore global proxy FIRST so Android stops routing new sessions here,
        // while keeping the socket alive briefly in pure TCP passthrough for in-flight FGO connections.
        RootShell.RestoreResult result = RootShell.restoreProxy(getProxySessionFile(this));
        running = false;
        activePort = 0;
        statusText = result.safe && !finalStatus.isEmpty()
                ? finalStatus + " · " + result.message : result.message;
        appendLog(statusText);
        busy = false;
        notifyListeners();
        stopForeground(STOP_FOREGROUND_REMOVE);

        if (handoff == null) {
            stopSelf();
            return;
        }

        CountDownLatch latch = new CountDownLatch(1);
        synchronized (drainLock) {
            drainingProxy = handoff;
            drainLatch = latch;
        }
        Thread drainThread = new Thread(() -> {
            try {
                latch.await(AUTO_STOP_DRAIN_MS, TimeUnit.MILLISECONDS);
            } catch (InterruptedException ignored) {
            } finally {
                boolean shouldStop = false;
                synchronized (drainLock) {
                    if (drainingProxy == handoff) {
                        drainingProxy = null;
                        drainLatch = null;
                        shouldStop = true;
                    }
                }
                if (shouldStop) {
                    handoff.stop();
                    try {
                        if (!worker.isShutdown()) {
                            worker.execute(() -> {
                                if (!running && !busy && proxy == null) {
                                    stopSelf();
                                }
                            });
                        }
                    } catch (Exception ignored) {
                    }
                }
            }
        }, "chaldea-proxy-drain");
        drainThread.setDaemon(true);
        drainThread.start();
    }

    private void stopProxyOnly() {
        cancelDrainNow();
        if (proxy != null) {
            proxy.stop();
            proxy = null;
        }
    }

    // Called on the activity IO worker. Recheck ownership under the same lock as enableLocalProxy.
    static void recoverIfIdle(Context context) {
        synchronized (RootShell.class) {
            if (running || busy) return;
            RootShell.RestoreResult result = RootShell.restoreProxy(getProxySessionFile(context));
            if (result == RootShell.RestoreResult.NONE || running || busy) return;
            statusText = result.message;
            appendLog(statusText);
        }
    }

    private void stopCaptureInternal(String finalStatus) {
        busy = true;
        lastError = "";
        statusText = "正在核对代理快照…";
        notifyListeners();
        stopProxyOnly();
        RootShell.RestoreResult result = RootShell.restoreProxy(getProxySessionFile(this));
        running = false;
        activePort = 0;
        statusText = result.safe && !finalStatus.isEmpty()
                ? finalStatus + " · " + result.message : result.message;
        appendLog(statusText);
        busy = false;
        notifyListeners();
    }

    private void stopCaptureAndSelf() {
        stopCaptureInternal(running || proxy != null ? "已停止抓包" : "");
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        worker.execute(this::stopCaptureAndSelf);
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        // Serialize teardown after an in-flight start, without doing shell IO on the main thread.
        cancelDrainNow();
        worker.execute(() -> {
            if (proxy != null) stopCaptureInternal("已停止抓包");
        });
        worker.shutdown();
        super.onDestroy();
    }

    private void ensureChannels() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel statusCh = new NotificationChannel(
                CHANNEL_STATUS, "本地抓包状态", NotificationManager.IMPORTANCE_LOW);
        statusCh.setDescription("显示迦勒底本地只读抓包运行状态与一键停止按钮");
        nm.createNotificationChannel(statusCh);

        NotificationChannel alertCh = new NotificationChannel(
                CHANNEL_ALERT, "捕获成功提醒", NotificationManager.IMPORTANCE_HIGH);
        alertCh.setDescription("FGO 登录数据捕获完成时弹出提醒");
        nm.createNotificationChannel(alertCh);
    }

    private void promoteForeground(String text) {
        Notification notif = buildStatusNotification(text);
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_STATUS_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_STATUS_ID, notif);
        }
    }

    private void updateStatusNotification(String text) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(NOTIF_STATUS_ID, buildStatusNotification(text));
    }

    private Notification buildStatusNotification(String text) {
        Intent openIntent = new Intent(this, ArchiveActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
                this, 1, openIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent stopIntent = new Intent(this, CaptureService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(
                this, 2, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        return new Notification.Builder(this, CHANNEL_STATUS)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("迦勒底本地只读抓包")
                .setContentText(text)
                .setOngoing(true)
                .setContentIntent(openPi)
                .addAction(new Notification.Action.Builder(null, "停止并恢复原代理", stopPi).build())
                .build();
    }

    private void showCapturedNotification(String masterLabel, String fileName) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        Intent openIntent = new Intent(this, ArchiveActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
                this, 3, openIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification notif = new Notification.Builder(this, CHANNEL_ALERT)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("捕获成功：" + masterLabel)
                .setContentText("已脱敏保存 " + fileName + "，点击打开迦勒底终端查看")
                .setAutoCancel(true)
                .setContentIntent(openPi)
                .build();
        nm.notify(NOTIF_CAPTURED_ID, notif);
    }
}
