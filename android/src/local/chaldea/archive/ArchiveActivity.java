package local.chaldea.archive;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Chaldea Android All-in-One Activity:
 * - Built-in Root read-only FGO toplogin capture control bar (requires Root permission).
 * - Full offline Chaldea Terminal WebView (only allows public Atlas Academy image CDN when online).
 * - Auto-imports newly captured sanitized toplogin JSON directly into the terminal.
 */
public final class ArchiveActivity extends Activity implements CaptureService.StateListener {
    private static final int OPEN = 1;
    private static final int SAVE = 2;
    private static final int REQ_NOTIF = 3;
    private static final int MAX_PENDING_SHARES = 8;
    private static final String ORIGIN = "https://archive.invalid/";

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private byte[] pendingSave;
    private volatile boolean pageReady = false;
    private boolean resumed;
    private boolean clientFound;
    private AlertDialog shareDialog;
    private final ArrayDeque<Intent> shares = new ArrayDeque<>();

    private View statusDot;
    private TextView statusLabel;
    private Button toggleBtn;
    private Button panelBtn;
    private String lastShownError = "";

    private void notice(String s) {
        Toast.makeText(this, s, Toast.LENGTH_LONG).show();
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(11, 24, 53));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(11, 24, 53));
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom());
            return insets;
        });

        root.addView(buildCaptureBar());

        web = new WebView(this);
        LinearLayout.LayoutParams webLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f);
        root.addView(web, webLp);
        setContentView(root);

        Object retained = getLastNonConfigurationInstance();
        if (retained instanceof ArrayDeque<?>) {
            for (Object item : (ArrayDeque<?>) retained) shares.add((Intent) item);
        } else if (state == null) {
            enqueueShare(getIntent());
        }
        if (Intent.ACTION_SEND.equals(getIntent().getAction())) setIntent(new Intent());
        configureWebView();
        CaptureService.addListener(this);
        refreshBar();

        io.execute(() -> CaptureService.recoverIfIdle(getApplicationContext()));
    }

    private View buildCaptureBar() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.rgb(11, 24, 53));
        bar.setPadding(dp(12), dp(8), dp(12), dp(8));

        statusDot = new View(this);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(9), dp(9));
        dotLp.rightMargin = dp(8);
        bar.addView(statusDot, dotLp);

        statusLabel = new TextView(this);
        statusLabel.setTextColor(Color.rgb(232, 238, 250));
        statusLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        statusLabel.setSingleLine(true);
        statusLabel.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams lblLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        lblLp.rightMargin = dp(8);
        bar.addView(statusLabel, lblLp);

        panelBtn = createPillButton("设置", Color.rgb(28, 48, 86), Color.rgb(214, 224, 245));
        panelBtn.setOnClickListener(v -> openControlPanel());
        LinearLayout.LayoutParams panelLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(32));
        panelLp.rightMargin = dp(6);
        bar.addView(panelBtn, panelLp);

        toggleBtn = createPillButton("一键抓包", Color.rgb(201, 164, 92), Color.rgb(16, 24, 40));
        toggleBtn.setOnClickListener(v -> onToggleCaptureClicked());
        LinearLayout.LayoutParams toggleLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(32));
        bar.addView(toggleBtn, toggleLp);

        return bar;
    }

    private Button createPillButton(String text, int bgColor, int textColor) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(textColor);
        b.setPadding(dp(12), 0, dp(12), 0);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setMinHeight(0);
        b.setMinimumHeight(0);
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(bgColor);
        gd.setCornerRadius(dp(16));
        b.setBackground(gd);
        return b;
    }

    private void setPillColor(Button b, int bgColor, int textColor) {
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(bgColor);
        gd.setCornerRadius(dp(16));
        b.setBackground(gd);
        b.setTextColor(textColor);
    }

    private void setDotColor(int color) {
        GradientDrawable gd = new GradientDrawable();
        gd.setShape(GradientDrawable.OVAL);
        gd.setColor(color);
        statusDot.setBackground(gd);
    }

    private void refreshBar() {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            String status = CaptureService.statusText;
            statusLabel.setText(CaptureService.ROOT_UNCHECKED.equals(status) && !clientFound
                    ? status + " · 未检测到 FGO" : status);
            toggleBtn.setEnabled(!CaptureService.busy);
            if (CaptureService.busy) {
                setDotColor(Color.rgb(245, 196, 81));
                toggleBtn.setText("处理中…");
                setPillColor(toggleBtn, Color.rgb(75, 90, 120), Color.WHITE);
            } else if (CaptureService.running) {
                setDotColor(Color.rgb(66, 211, 146));
                toggleBtn.setText("停止抓包");
                setPillColor(toggleBtn, Color.rgb(217, 72, 84), Color.WHITE);
            } else {
                setDotColor(Color.rgb(122, 162, 247));
                toggleBtn.setText("一键抓包");
                setPillColor(toggleBtn, Color.rgb(201, 164, 92), Color.rgb(16, 24, 40));
            }
            String err = CaptureService.lastError;
            if (err != null && !err.isEmpty() && !err.equals(lastShownError) && !isFinishing()) {
                lastShownError = err;
                showErrorGuidanceDialog(err);
            }
        });
    }

    private void showErrorGuidanceDialog(String err) {
        if (!CaptureService.rootDenied) {
            new AlertDialog.Builder(this)
                    .setTitle("操作未完成")
                    .setMessage(err)
                    .setPositiveButton("知道了", null)
                    .show();
            return;
        }

        FgoAppFinder.FgoApp rootMgr = FgoAppFinder.detectRootManager(this);

        AlertDialog.Builder b = new AlertDialog.Builder(this);
        if (rootMgr != null) {
            b.setTitle("请前往 " + rootMgr.label + " 授予 Root")
                    .setMessage("系统「应用权限」里没有 Root 开关，需要在 Root 管理器中授权：\n\n"
                            + "1. 点下方打开 " + rootMgr.label + "；\n"
                            + "2. 进入「超级用户」找到「迦勒底终端」打开授权；\n"
                            + "3. 返回后点「重试抓包」。")
                    .setPositiveButton("打开 " + rootMgr.label, (d, w) -> FgoAppFinder.launchPackage(this, rootMgr.packageName))
                    .setNeutralButton("重试抓包", (d, w) -> startCaptureNow())
                    .setNegativeButton("导入已有档案", (d, w) -> openTerminalImportModal());
        } else {
            b.setTitle("未获得 Root 授权")
                    .setMessage("本机抓包需要 Root 授权。你可以直接导入自己的档案，离线查看。")
                    .setPositiveButton("导入已有档案", (d, w) -> openTerminalImportModal())
                    .setNeutralButton("已授权，重试", (d, w) -> startCaptureNow())
                    .setNegativeButton("知道了", null);
        }
        b.setOnDismissListener(d -> {
            if (err.equals(CaptureService.lastError)) CaptureService.lastError = "";
        });
        b.show();
    }

    private void openTerminalImportModal() {
        if (web != null) {
            web.evaluateJavascript("if(typeof openModal==='function')openModal('importModal');", null);
        }
    }

    private void onToggleCaptureClicked() {
        if (CaptureService.busy) return;
        if (CaptureService.running) {
            Intent i = new Intent(this, CaptureService.class).setAction(CaptureService.ACTION_STOP);
            startService(i);
            return;
        }
        startCaptureNow();
    }

    private void startCaptureNow() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
        }
        lastShownError = "";
        CaptureService.lastError = "";
        startCaptureService(CaptureService.ACTION_START);
    }

    private void startCaptureService(String action) {
        Intent i = new Intent(this, CaptureService.class).setAction(action);
        startForegroundService(i);
    }

    private void openControlPanel() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20), dp(14), dp(20), dp(8));

        List<FgoAppFinder.FgoApp> fgoApps = FgoAppFinder.detectInstalled(this, false);
        FgoAppFinder.FgoApp preferred = FgoAppFinder.resolvePreferred(
                this, CaptureService.getPreferredFgoPackage(this), false);
        String fgoLine = preferred != null ? preferred.label : "未检测到 FGO 国服";

        TextView info = new TextView(this);
        info.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        info.setLineSpacing(dp(3), 1f);
        info.setText("状态：" + CaptureService.statusText + "\n目标客户端：" + fgoLine);
        box.addView(info);

        if (fgoApps.size() > 1) {
            Button btnPickFgo = new Button(this);
            btnPickFgo.setText("切换国服渠道客户端 (" + fgoApps.size() + ")");
            btnPickFgo.setOnClickListener(v -> {
                String[] names = new String[fgoApps.size()];
                for (int i = 0; i < fgoApps.size(); i++) names[i] = fgoApps.get(i).displayText();
                new AlertDialog.Builder(this)
                        .setTitle("选择 FGO 国服客户端")
                        .setItems(names, (d, which) -> {
                            FgoAppFinder.FgoApp picked = fgoApps.get(which);
                            CaptureService.setPreferredFgoPackage(this, picked.packageName);
                            notice("已切换：" + picked.label);
                        })
                        .show();
            });
            box.addView(btnPickFgo);
        }

        CheckBox cbAutoLaunch = new CheckBox(this);
        cbAutoLaunch.setText("抓包时自动重启并打开 FGO 国服");
        cbAutoLaunch.setChecked(CaptureService.isAutoLaunchFgoEnabled(this));
        cbAutoLaunch.setOnCheckedChangeListener((btn, checked) -> CaptureService.setAutoLaunchFgoEnabled(this, checked));
        box.addView(cbAutoLaunch);

        CheckBox cbAutoStop = new CheckBox(this);
        cbAutoStop.setText("捕获成功后自动停止并恢复原代理");
        cbAutoStop.setChecked(CaptureService.isAutoStopEnabled(this));
        cbAutoStop.setOnCheckedChangeListener((btn, checked) -> CaptureService.setAutoStopEnabled(this, checked));
        box.addView(cbAutoStop);

        new AlertDialog.Builder(this)
                .setTitle("抓包设置")
                .setView(box)
                .setPositiveButton("完成", null)
                .setNeutralButton("已捕获档案", (d, w) -> openCaptureHistoryDialog())
                .setNegativeButton("日志与排障", (d, w) -> openTroubleshootDialog())
                .show();
    }

    private void openTroubleshootDialog() {
        ScrollView sv = new ScrollView(this);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(18), dp(12), dp(18), dp(8));
        sv.addView(box);

        CheckBox cbAllHosts = new CheckBox(this);
        cbAllHosts.setText("全域名兼容模式（冷门渠道服抓不到时再开）");
        cbAllHosts.setChecked(CaptureService.isCaptureAllHostsEnabled(this));
        cbAllHosts.setOnCheckedChangeListener((btn, checked) -> CaptureService.setCaptureAllHostsEnabled(this, checked));
        box.addView(cbAllHosts);

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(0, dp(6), 0, dp(8));

        Button btnCert = new Button(this);
        btnCert.setText("重装系统证书");
        btnCert.setOnClickListener(v -> {
            startCaptureService(CaptureService.ACTION_INSTALL_CA);
            notice("正在热注入系统 CA 证书…");
        });
        row.addView(btnCert);

        Button btnRecover = new Button(this);
        btnRecover.setText("恢复原代理");
        btnRecover.setOnClickListener(v -> {
            Intent i = new Intent(this, CaptureService.class).setAction(CaptureService.ACTION_RECOVER_NETWORK);
            startService(i);
        });
        row.addView(btnRecover);
        box.addView(row);

        TextView logView = new TextView(this);
        logView.setTypeface(Typeface.MONOSPACE);
        logView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        List<String> logs = CaptureService.getLogsSnapshot();
        if (logs.isEmpty()) {
            logView.setText("暂无日志。");
        } else {
            StringBuilder sb = new StringBuilder();
            for (String line : logs) sb.append(line).append('\n');
            logView.setText(sb.toString());
        }
        box.addView(logView);

        new AlertDialog.Builder(this)
                .setTitle("日志与排障")
                .setView(sv)
                .setPositiveButton("关闭", null)
                .show();
    }

    private void openCaptureHistoryDialog() {
        File dir = CaptureService.getCapturesDir(this);
        File[] files = dir.listFiles((d, name) -> name.endsWith(".json"));
        if (files == null || files.length == 0) {
            notice("暂无本机抓包记录");
            return;
        }
        Arrays.sort(files, Comparator.comparingLong(File::lastModified).reversed());
        String[] labels = new String[files.length];
        for (int i = 0; i < files.length; i++) {
            long kb = Math.max(1, files[i].length() / 1024);
            labels[i] = files[i].getName() + " (" + kb + " KB)";
        }
        new AlertDialog.Builder(this)
                .setTitle("选择已捕获档案载入终端")
                .setItems(labels, (d, which) -> importLocalFile(files[which]))
                .setNegativeButton("取消", null)
                .show();
    }

    private void configureWebView() {
        WebSettings cfg = web.getSettings();
        cfg.setJavaScriptEnabled(true);
        cfg.setDomStorageEnabled(true);
        cfg.setAllowFileAccess(false);
        cfg.setAllowContentAccess(false);
        // Allow Atlas Academy static portrait images when online; everything else is blocked in shouldInterceptRequest.
        cfg.setBlockNetworkLoads(false);
        web.addJavascriptInterface(new Exports(), "ArchiveFiles");
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*")
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(i, OPEN);
                } catch (ActivityNotFoundException e) {
                    chooser = null;
                    cb.onReceiveValue(null);
                    notice("请使用粘贴导入");
                }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                if (uri == null) return null;
                String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.US);
                if (!"http".equals(scheme) && !"https".equals(scheme)) {
                    // Always allow data:, blob:, about: (used by loadDataWithBaseURL and canvas/download exports)
                    return null;
                }
                String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.US);
                if ("archive.invalid".equals(host)
                        || "static.atlasacademy.io".equals(host)
                        || "api.atlasacademy.io".equals(host)) {
                    return null;
                }
                return new WebResourceResponse(
                        "text/plain", "UTF-8", 403, "Blocked", null, new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                pageReady = true;
                consumePendingCapture();
                presentNextShare();
            }
        });
        try (InputStream in = getAssets().open("index.html")) {
            web.loadDataWithBaseURL(ORIGIN, read(in), "text/html", "UTF-8", null);
        } catch (IOException e) {
            notice("离线资源加载失败");
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        clientFound = !FgoAppFinder.detectInstalled(this, false).isEmpty();
        resumed = true;
        refreshBar();
        if (pageReady) consumePendingCapture();
        presentNextShare();
    }

    @Override
    protected void onPause() {
        resumed = false;
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        enqueueShare(intent);
        setIntent(Intent.ACTION_SEND.equals(intent.getAction()) ? new Intent() : intent);
        if (pageReady) consumePendingCapture();
        presentNextShare();
    }

    @Override
    public Object onRetainNonConfigurationInstance() {
        // Only pending requests survive configuration changes. Never serialize archive data to a Bundle.
        return shares;
    }

    private void enqueueShare(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction())
                || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        if (shares.size() >= MAX_PENDING_SHARES) {
            notice("待确认的分享较多，请稍后重新分享");
            return;
        }
        shares.addLast(intent);
    }

    private void presentNextShare() {
        if (!resumed || !pageReady || shares.isEmpty() || shareDialog != null
                || isFinishing() || isDestroyed()) return;
        Intent next = shares.getFirst();
        shareDialog = new AlertDialog.Builder(this)
                .setTitle("导入分享的档案？")
                .setMessage("请确认资料来自你自己的游戏记录。解析后仅在本机保存。")
                .setNegativeButton("取消", null)
                .setPositiveButton("导入", (d, k) -> receiveSharedIntent(next))
                .create();
        shareDialog.setOnDismissListener(dialog -> {
            if (dialog != shareDialog) return;
            shareDialog = null;
            shares.removeFirst();
            presentNextShare();
        });
        shareDialog.show();
    }

    @Override
    public void onStateChanged() {
        refreshBar();
    }

    @Override
    public void onCapturedFileReady(File file, String masterName) {
        runOnUiThread(() -> {
            refreshBar();
            if (pageReady) consumePendingCapture();
        });
    }

    private void consumePendingCapture() {
        File f = CaptureService.pendingImportFile;
        if (f == null || !f.isFile()) return;
        CaptureService.pendingImportFile = null;
        String label = CaptureService.pendingImportMaster;
        importLocalFile(f);
        if (label != null && !label.isEmpty()) {
            notice("已自动载入最新抓包档案：" + label);
        }
    }

    private void importLocalFile(File f) {
        io.execute(() -> {
            try (InputStream in = new FileInputStream(f)) {
                String text = read(in);
                String js = "handleImportedFiles([new File([" + JSONObject.quote(text) + "],"
                        + JSONObject.quote(f.getName()) + ")])";
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) web.evaluateJavascript(js, null);
                });
            } catch (Exception e) {
                runOnUiThread(() -> notice("读取捕获文件失败：" + e.getMessage()));
            }
        });
    }

    private static String read(InputStream stream) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        for (int n; (n = stream.read(buf)) != -1; ) {
            if (bytes.size() + n > 48 * 1024 * 1024) throw new IOException("File too large");
            bytes.write(buf, 0, n);
        }
        return bytes.toString("UTF-8");
    }

    private void receiveSharedIntent(Intent i) {
        io.execute(() -> {
            try {
                Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM);
                String text;
                if (u == null) {
                    text = i.getStringExtra(Intent.EXTRA_TEXT);
                } else {
                    if (!"content".equals(u.getScheme())) throw new IOException();
                    try (InputStream stream = getContentResolver().openInputStream(u)) {
                        text = read(stream);
                    }
                }
                if (text == null) throw new IOException();
                final String js = "handleImportedFiles([new File([" + JSONObject.quote(text) + "],'archive.json')])";
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) web.evaluateJavascript(js, null);
                });
            } catch (Exception e) {
                runOnUiThread(() -> notice("无法读取，请在终端内选择文件"));
            }
        });
    }

    public final class Exports {
        @JavascriptInterface
        public void restart() {
            runOnUiThread(() -> recreate());
        }

        @JavascriptInterface
        public void save(String name, String data) {
            if (name == null || data == null || data.length() > 48_000_000
                    || !name.matches("[a-zA-Z0-9_-]{1,120}\\.(png|json)")) return;
            boolean png = name.endsWith(".png");
            byte[] body;
            try {
                body = png ? Base64.decode(data, Base64.DEFAULT) : data.getBytes(StandardCharsets.UTF_8);
            } catch (IllegalArgumentException e) {
                return;
            }
            runOnUiThread(() -> {
                if (pendingSave != null || isFinishing()) return;
                pendingSave = body;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(png ? "image/png" : "application/json")
                            .putExtra(Intent.EXTRA_TITLE, name), SAVE);
                } catch (ActivityNotFoundException e) {
                    pendingSave = null;
                    notice("系统文件管理器不可用");
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == OPEN && chooser != null) {
            java.util.ArrayList<Uri> files = new java.util.ArrayList<>();
            if (result == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    for (int n = 0; n < clip.getItemCount(); n++) files.add(clip.getItemAt(n).getUri());
                } else {
                    files.add(data.getData());
                }
            }
            files.removeIf(u -> u == null || !"content".equals(u.getScheme()));
            chooser.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
            chooser = null;
        }
        if (code == SAVE && pendingSave != null) {
            byte[] bytes = pendingSave;
            pendingSave = null;
            if (result != RESULT_OK || data == null || data.getData() == null
                    || !"content".equals(data.getData().getScheme())) return;
            io.execute(() -> {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    out.write(bytes);
                } catch (Exception e) {
                    runOnUiThread(() -> notice("保存失败"));
                    return;
                }
                runOnUiThread(() -> notice("已保存到所选位置"));
            });
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
                "(()=>{const m=document.querySelector('.modal-backdrop.show');if(m){closeModal(m.id);return true}if(ACTIVE_TAB!=='overview'){switchTab('overview');return true}return false})()",
                r -> {
                    if (!"true".equals(r)) finish();
                });
    }

    @Override
    public void onDestroy() {
        CaptureService.removeListener(this);
        if (shareDialog != null) {
            shareDialog.setOnDismissListener(null);
            shareDialog.dismiss();
            shareDialog = null;
        }
        if (chooser != null) chooser.onReceiveValue(null);
        io.shutdown();
        web.destroy();
        super.onDestroy();
    }
}
