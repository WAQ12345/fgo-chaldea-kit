package local.chaldea.archive;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Discovers installed FGO CN clients (Bilibili official + CN channel servers only).
 * Explicitly ignores JP / NA / TW / KR clients.
 */
public final class FgoAppFinder {
    public static final class FgoApp {
        public final String packageName;
        public final String label;

        FgoApp(String packageName, String label) {
            this.packageName = packageName;
            this.label = label;
        }

        public String displayText() {
            return label + " (" + packageName + ")";
        }
    }

    private static final String[][] CN_PACKAGES = {
            {"com.bilibili.fatego", "FGO 国服官服"},
            {"com.bilibili.fatego.sharejoy", "FGO 渠道服 (ShareJoy)"},
            {"com.bilibili.fatego.huawei", "FGO 华为渠道服"},
            {"com.bilibili.fatego.mi", "FGO 小米渠道服"},
            {"com.bilibili.fatego.nearme.gamecenter", "FGO OPPO 渠道服"},
            {"com.bilibili.fatego.vivo", "FGO vivo 渠道服"},
            {"com.bilibili.fatego.uc", "FGO 九游渠道服"},
            {"com.bilibili.fatego.m4399", "FGO 4399 渠道服"},
            {"com.bilibili.fatego.mz", "FGO 魅族渠道服"},
            {"com.bilibili.fatego.yingyongbao", "FGO 应用宝渠道服"},
            {"com.bilibili.fatego.baidu", "FGO 百度渠道服"},
            {"com.bilibili.fatego.qihoo", "FGO 360 渠道服"},
            {"com.bilibili.fatego.lenovo", "FGO 联想渠道服"},
    };

    private static final String[][] ROOT_MANAGERS = {
            {"com.topjohnwu.magisk", "Magisk"},
            {"me.weishu.kernelsu", "KernelSU"},
            {"com.rifsxd.ksunext", "KernelSU Next"},
            {"com.sukisu.ultra", "SukiSU Ultra"},
            {"me.bmax.apatch", "APatch"},
    };

    private FgoAppFinder() {}

    public static FgoApp detectRootManager(Context ctx) {
        PackageManager pm = ctx.getPackageManager();
        for (String[] entry : ROOT_MANAGERS) {
            if (isInstalled(pm, entry[0])) {
                return new FgoApp(entry[0], entry[1]);
            }
        }
        return null;
    }

    public static boolean launchPackage(Context ctx, String packageName) {
        if (packageName == null || packageName.isEmpty()) return false;
        try {
            Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(packageName);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(launch);
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    public static List<FgoApp> detectInstalled(Context ctx, boolean tryRootScan) {
        PackageManager pm = ctx.getPackageManager();
        Map<String, FgoApp> found = new LinkedHashMap<>();

        for (String[] entry : CN_PACKAGES) {
            String pkg = entry[0];
            if (isInstalled(pm, pkg)) {
                found.put(pkg, new FgoApp(pkg, entry[1]));
            }
        }

        if (tryRootScan) {
            RootShell.ExecResult res = RootShell.runSu(
                    "pm list packages 2>/dev/null | grep -i 'com\\.bilibili\\.fatego' || true", 8);
            if (res.exitCode == 0 && res.stdout != null) {
                for (String line : res.stdout.split("\\r?\\n")) {
                    String s = line.trim();
                    if (s.startsWith("package:")) s = s.substring("package:".length()).trim();
                    if (s.isEmpty() || found.containsKey(s)) continue;
                    if (!isCnPackage(s)) continue;
                    found.put(s, new FgoApp(s, "FGO 国服渠道服"));
                }
            }
        }

        return new ArrayList<>(found.values());
    }

    public static FgoApp resolvePreferred(Context ctx, String savedPkg, boolean tryRootScan) {
        List<FgoApp> apps = detectInstalled(ctx, tryRootScan);
        if (apps.isEmpty()) return null;
        if (savedPkg != null && !savedPkg.isEmpty()) {
            for (FgoApp app : apps) {
                if (savedPkg.equals(app.packageName)) return app;
            }
        }
        return apps.get(0);
    }

    public static boolean launchFgo(Context ctx, String packageName, boolean coldRestartWithRoot) {
        if (packageName == null || packageName.isEmpty()) return false;
        if (coldRestartWithRoot) {
            String safePkg = packageName.replaceAll("[^a-zA-Z0-9._-]", "");
            if (!safePkg.isEmpty()) {
                RootShell.runSu("am force-stop '" + safePkg + "' && sleep 0.3", 8);
            }
        }
        try {
            Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(packageName);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                ctx.startActivity(launch);
                return true;
            }
        } catch (Exception ignored) {
        }
        if (coldRestartWithRoot) {
            String safePkg = packageName.replaceAll("[^a-zA-Z0-9._-]", "");
            if (!safePkg.isEmpty()) {
                RootShell.ExecResult res = RootShell.runSu(
                        "monkey -p '" + safePkg + "' -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1", 8);
                return res.exitCode == 0;
            }
        }
        return false;
    }

    private static boolean isCnPackage(String pkg) {
        String low = pkg.toLowerCase(Locale.US);
        return low.equals("com.bilibili.fatego") || low.startsWith("com.bilibili.fatego.");
    }

    private static boolean isInstalled(PackageManager pm, String pkg) {
        try {
            pm.getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }
}
