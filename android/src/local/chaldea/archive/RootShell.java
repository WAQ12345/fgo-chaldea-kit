package local.chaldea.archive;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Root shell runner (Magisk / KernelSU / APatch / VMOS / 光速虚拟机),
 * tmpfs+nsenter system CA hot-injector,
 * and 5-key conflict-safe global proxy guard with crash recovery.
 */
public final class RootShell {
    public static final String[] PROXY_KEYS = {
            "http_proxy",
            "global_http_proxy_host",
            "global_http_proxy_port",
            "global_http_proxy_exclusion_list",
            "global_proxy_pac_url"
    };

    private static final String STAGE_DIR = "/data/local/tmp/chaldea_ca_stage";
    private static final String[] SU_CANDIDATES = {
            "su",
            "/system/bin/su",
            "/system/xbin/su",
            "/sbin/su",
            "/debug_ramdisk/su",
            "/su/bin/su",
            "/data/adb/ksu/bin/su",
            "/data/adb/ap/bin/su"
    };
    private static volatile String cachedSuPath = null;

    public static final class ExecResult {
        public final int exitCode;
        public final String stdout;
        public final String stderr;

        ExecResult(int exitCode, String stdout, String stderr) {
            this.exitCode = exitCode;
            this.stdout = stdout;
            this.stderr = stderr;
        }
    }

    public static final class RootStatus {
        public final boolean available;
        public final String framework;
        public final String detail;

        RootStatus(boolean available, String framework, String detail) {
            this.available = available;
            this.framework = framework;
            this.detail = detail;
        }
    }

    private RootShell() {}

    private static String resolveSuBinary() {
        if (cachedSuPath != null) return cachedSuPath;
        for (String cand : SU_CANDIDATES) {
            if (cand.startsWith("/") && new File(cand).exists()) {
                cachedSuPath = cand;
                return cand;
            }
        }
        return "su";
    }

    public static ExecResult runSu(String script, int timeoutSec) {
        String suBin = resolveSuBinary();
        ExecResult first = runSuCommand(new String[]{suBin}, script, timeoutSec);
        if (first.exitCode == 0
                || "NO_SU_BINARY".equals(first.stderr)
                || (first.stderr != null && first.stderr.startsWith("Root 授权超时"))) {
            return first;
        }
        // Fallback for AOSP userdebug / some VM su implementations requiring explicit uid + shell
        ExecResult second = runSuCommand(new String[]{suBin, "0", "/system/bin/sh"}, script, timeoutSec);
        return second.exitCode == 0 ? second : first;
    }

    private static ExecResult runSuCommand(String[] cmd, String script, int timeoutSec) {
        Process proc = null;
        try {
            proc = new ProcessBuilder(cmd).start();
            try (OutputStream stdin = proc.getOutputStream()) {
                stdin.write((script + "\nexit\n").getBytes(StandardCharsets.UTF_8));
                stdin.flush();
            }
            ByteArrayOutputStream outBuf = new ByteArrayOutputStream();
            ByteArrayOutputStream errBuf = new ByteArrayOutputStream();
            Process finalProc = proc;
            Thread tOut = new Thread(() -> drain(finalProc.getInputStream(), outBuf));
            Thread tErr = new Thread(() -> drain(finalProc.getErrorStream(), errBuf));
            tOut.start();
            tErr.start();
            boolean finished = proc.waitFor(timeoutSec, TimeUnit.SECONDS);
            if (!finished) {
                proc.destroyForcibly();
                return new ExecResult(-1, outBuf.toString("UTF-8"), "Root 授权超时 (" + timeoutSec + "s)");
            }
            tOut.join(2000);
            tErr.join(2000);
            return new ExecResult(proc.exitValue(), outBuf.toString("UTF-8"), errBuf.toString("UTF-8"));
        } catch (IOException e) {
            String msg = e.getMessage() == null ? "" : e.getMessage();
            if (msg.contains("error=2") || msg.contains("No such file") || msg.contains("Permission denied")) {
                return new ExecResult(-1, "", "NO_SU_BINARY");
            }
            return new ExecResult(-1, "", msg);
        } catch (Exception e) {
            return new ExecResult(-1, "", e.getMessage() == null ? e.toString() : e.getMessage());
        } finally {
            if (proc != null) proc.destroy();
        }
    }

    private static void drain(InputStream in, ByteArrayOutputStream out) {
        byte[] buf = new byte[4096];
        try {
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        } catch (IOException ignored) {
        }
    }

    public static RootStatus checkRoot() {
        cachedSuPath = null;
        ExecResult idRes = runSu("id && (magisk -v 2>/dev/null; su -v 2>/dev/null; "
                + "[ -d /data/adb/ksu ] && echo __KSU__; "
                + "[ -d /data/adb/ap ] && echo __APATCH__; "
                + "[ -d /data/adb/magisk ] && echo __MAGISK__; true)", 25);
        if (idRes.exitCode != 0 || !idRes.stdout.contains("uid=0")) {
            String err;
            if ("NO_SU_BINARY".equals(idRes.stderr)) {
                err = "当前手机未检测到 Root 权限。\n\n"
                        + "说明：系统「应用权限」里没有 Root 开关，开启「开发者选项 / USB 调试」≠ Root。\n\n"
                        + "1. 已 Root 手机：请先在 Magisk / KernelSU / APatch →「超级用户」中给「迦勒底终端」打开授权。\n"
                        + "2. 未 Root 手机：请使用免费 PC 绿色版《FGO 迦勒底数据助手》+ 电脑安卓模拟器抓出 JSON 后导入查看。";
            } else if (idRes.stderr != null && !idRes.stderr.trim().isEmpty()) {
                err = "未获得 Root 授权：" + idRes.stderr.trim()
                        + "\n\n请在 Root 管理器（Magisk / KernelSU / APatch）中允许「迦勒底终端」获取 Root 后重试。";
            } else {
                err = "Root 授权被拒绝。\n\n请在 Root 管理器（Magisk / KernelSU / APatch）中允许「迦勒底终端」获取 Root 后再点「一键抓包」。";
            }
            return new RootStatus(false, "none", err);
        }
        String up = idRes.stdout.toUpperCase(Locale.US);
        String fw = "su";
        if (up.contains("KERNELSU") || up.contains("__KSU__")) fw = "KernelSU";
        else if (up.contains("APATCH") || up.contains("__APATCH__")) fw = "APatch";
        else if (up.contains("MAGISK") || up.contains("__MAGISK__")) fw = "Magisk";
        return new RootStatus(true, fw, "已授权 Root (" + fw + ")");
    }

    public static boolean isCaInstalled(String certName, String expectedSha256) {
        String checkCmd =
                "check_file() { [ -f \"$1\" ] || return 1; "
                + "got=$((sha256sum \"$1\" 2>/dev/null || toybox sha256sum \"$1\" 2>/dev/null) | awk '{print $1}'); "
                + "[ \"$got\" = '" + expectedSha256 + "' ]; }\n"
                + "check_file \"/system/etc/security/cacerts/" + certName + "\" || exit 1\n"
                + "if [ -d /apex/com.android.conscrypt/cacerts ]; then "
                + "check_file \"/apex/com.android.conscrypt/cacerts/" + certName + "\" || exit 1; fi\n"
                + "echo OK";
        ExecResult res = runSu(checkCmd, 10);
        return res.exitCode == 0 && res.stdout.contains("OK");
    }

    /**
     * Hot-inject CA PEM into /system/etc/security/cacerts and /apex/com.android.conscrypt/cacerts
     * across active mount namespaces using tmpfs overlay + nsenter (no /system remount, no reboot).
     */
    public static String installSystemCa(File appPrivateCertPem, String certName, String expectedSha256)
            throws IOException {
        if (!appPrivateCertPem.isFile()) {
            throw new IOException("CA PEM 文件不存在: " + appPrivateCertPem);
        }
        if (isCaInstalled(certName, expectedSha256)) {
            return "系统信任证书已就绪 (" + certName + ")";
        }

        String srcPath = appPrivateCertPem.getAbsolutePath().replace("'", "'\\''");
        String script =
                "set -u\n"
                + "umask 077\n"
                + "STAGE='" + STAGE_DIR + "'\n"
                + "NAME='" + certName + "'\n"
                + "EXPECTED='" + expectedSha256 + "'\n"
                + "TARGETS='/system/etc/security/cacerts /apex/com.android.conscrypt/cacerts'\n"
                + "rm -rf \"$STAGE\" && mkdir -p \"$STAGE\" || { echo 'FAIL mkdir stage'; exit 1; }\n"
                + "cp -f '" + srcPath + "' \"$STAGE/$NAME\" || { echo 'FAIL copy cert'; exit 1; }\n"
                + "chmod 644 \"$STAGE/$NAME\"\n"
                + "NSENTER_BIN=''\n"
                + "NSENTER_STYLE=''\n"
                + "for cand in \"$(command -v nsenter 2>/dev/null)\" /system/bin/nsenter /system/bin/toybox "
                + "/data/adb/ksu/bin/busybox /data/adb/ap/bin/busybox /data/adb/magisk/busybox /system/xbin/busybox /system/bin/busybox; do\n"
                + "  [ -n \"$cand\" ] && [ -x \"$cand\" ] || continue\n"
                + "  case \"$cand\" in\n"
                + "    */toybox|*/busybox)\n"
                + "      if \"$cand\" nsenter --mount=/proc/1/ns/mnt -- true >/dev/null 2>&1; then NSENTER_BIN=\"$cand nsenter\"; NSENTER_STYLE=long; break; fi\n"
                + "      if \"$cand\" nsenter -m/proc/1/ns/mnt -- true >/dev/null 2>&1; then NSENTER_BIN=\"$cand nsenter\"; NSENTER_STYLE=short; break; fi\n"
                + "      ;;\n"
                + "    *)\n"
                + "      if \"$cand\" --mount=/proc/1/ns/mnt -- true >/dev/null 2>&1; then NSENTER_BIN=\"$cand\"; NSENTER_STYLE=long; break; fi\n"
                + "      if \"$cand\" -m/proc/1/ns/mnt -- true >/dev/null 2>&1; then NSENTER_BIN=\"$cand\"; NSENTER_STYLE=short; break; fi\n"
                + "      ;;\n"
                + "  esac\n"
                + "done\n"
                + "run_ns() {\n"
                + "  pid=\"$1\"; shift\n"
                + "  if [ \"$NSENTER_STYLE\" = 'long' ]; then $NSENTER_BIN --mount=\"/proc/$pid/ns/mnt\" -- \"$@\"\n"
                + "  else $NSENTER_BIN -m\"/proc/$pid/ns/mnt\" -- \"$@\"; fi\n"
                + "}\n"
                + "ns_pids() {\n"
                + "  seen=''\n"
                + "  for pid in 1 $(pidof zygote64 zygote 2>/dev/null); do\n"
                + "    ns=$(readlink \"/proc/$pid/ns/mnt\" 2>/dev/null) || continue\n"
                + "    case \" $seen \" in *\" $ns \"*) continue ;; esac\n"
                + "    seen=\"$seen $ns\"; printf '%s\\n' \"$pid\"\n"
                + "  done\n"
                + "  for dir in /proc/[0-9]*; do\n"
                + "    pid=${dir#/proc/}\n"
                + "    [ -e \"$dir/exe\" ] || continue\n"
                + "    ns=$(readlink \"$dir/ns/mnt\" 2>/dev/null) || continue\n"
                + "    case \" $seen \" in *\" $ns \"*) continue ;; esac\n"
                + "    seen=\"$seen $ns\"; printf '%s\\n' \"$pid\"\n"
                + "  done\n"
                + "}\n"
                + "install_store() {\n"
                + "  target=\"$1\"; [ -d \"$target\" ] || return 0\n"
                + "  ctx=$(ls -Zd \"$target\" 2>/dev/null | awk '{print $1}')\n"
                + "  [ -n \"$ctx\" ] && [ \"$ctx\" != '?' ] || ctx='u:object_r:system_security_cacerts_file:s0'\n"
                + "  merged=\"$STAGE/m_$(printf '%s' \"$target\" | tr '/' '_')\"\n"
                + "  rm -rf \"$merged\" && mkdir -p \"$merged\" || return 1\n"
                + "  cp -f \"$target\"/* \"$merged\"/ 2>/dev/null || true\n"
                + "  cp -f \"$STAGE/$NAME\" \"$merged/$NAME\" || return 1\n"
                + "  cnt=$(ls -1 \"$merged\" 2>/dev/null | wc -l | tr -d ' ')\n"
                + "  [ \"${cnt:-0}\" -gt 10 ] || { echo \"FAIL $target cert count too low ($cnt)\"; return 1; }\n"
                + "  chown -R 0:0 \"$merged\" 2>/dev/null || true\n"
                + "  if [ -n \"$NSENTER_BIN\" ]; then\n"
                + "    ok=0; total=0\n"
                + "    for pid in $(ns_pids); do\n"
                + "      total=$((total+1))\n"
                + "      if run_ns \"$pid\" /system/bin/sh -c \"mount -t tmpfs tmpfs '$target' 2>/dev/null && cp -f '$merged'/* '$target'/ 2>/dev/null && chmod 644 '$target'/* 2>/dev/null && chown 0:0 '$target'/* 2>/dev/null && { chcon -R '$ctx' '$target' 2>/dev/null || true; }\" >/dev/null 2>&1; then\n"
                + "        got=$((sha256sum \"/proc/$pid/root$target/$NAME\" 2>/dev/null || toybox sha256sum \"/proc/$pid/root$target/$NAME\" 2>/dev/null) | awk '{print $1}')\n"
                + "        [ \"$got\" = \"$EXPECTED\" ] && ok=$((ok+1))\n"
                + "      fi\n"
                + "    done\n"
                + "    echo \"STORE $target nsenter ok=$ok/$total\"\n"
                + "    [ \"$ok\" -gt 0 ] && return 0\n"
                + "  fi\n"
                + "  # Tier 2: direct tmpfs overlay in current mount namespace\n"
                + "  if mount -t tmpfs tmpfs \"$target\" 2>/dev/null && cp -f \"$merged\"/* \"$target\"/ 2>/dev/null && chmod 644 \"$target\"/* 2>/dev/null && chown 0:0 \"$target\"/* 2>/dev/null; then\n"
                + "    chcon -R \"$ctx\" \"$target\" 2>/dev/null || true\n"
                + "    got=$((sha256sum \"$target/$NAME\" 2>/dev/null || toybox sha256sum \"$target/$NAME\" 2>/dev/null) | awk '{print $1}')\n"
                + "    if [ \"$got\" = \"$EXPECTED\" ]; then echo \"STORE $target direct-tmpfs\"; return 0; fi\n"
                + "  fi\n"
                + "  # Tier 3: VM sandbox (VMOS / 光速虚拟机 / X8 / 模拟器) writable /system fallback\n"
                + "  mount -o rw,remount /system 2>/dev/null || mount -o rw,remount / 2>/dev/null || true\n"
                + "  if cp -f \"$STAGE/$NAME\" \"$target/$NAME\" 2>/dev/null && chmod 644 \"$target/$NAME\" 2>/dev/null; then\n"
                + "    chown 0:0 \"$target/$NAME\" 2>/dev/null || true\n"
                + "    chcon \"$ctx\" \"$target/$NAME\" 2>/dev/null || true\n"
                + "    got=$((sha256sum \"$target/$NAME\" 2>/dev/null || toybox sha256sum \"$target/$NAME\" 2>/dev/null) | awk '{print $1}')\n"
                + "    if [ \"$got\" = \"$EXPECTED\" ]; then echo \"STORE $target vm-direct\"; return 0; fi\n"
                + "  fi\n"
                + "  return 1\n"
                + "}\n"
                + "for t in $TARGETS; do install_store \"$t\" || { rm -rf \"$STAGE\"; echo \"FAIL $t\"; exit 1; }; done\n"
                + "rm -rf \"$STAGE\"\n"
                + "echo DONE\n";

        ExecResult res = runSu(script, 30);
        if (res.exitCode != 0 || !res.stdout.contains("DONE")) {
            throw new IOException("系统证书热注入失败: " + (res.stdout + " " + res.stderr).trim());
        }
        return "系统信任证书热注入成功 (" + certName + ")";
    }

    public static String normalizeProxyValue(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        String low = s.toLowerCase(Locale.US);
        if (low.isEmpty() || "null".equals(low) || "none".equals(low) || ":0".equals(low)) {
            return "";
        }
        return s;
    }

    interface SettingsRunner {
        ExecResult run(String command, int timeout);
    }

    public enum RestoreResult {
        NONE(true, "没有待恢复的代理"),
        RESTORED(true, "原代理已还原并核对"),
        CONFLICT(false, "代理已被其他应用或用户更改，未覆盖"),
        INVALID(false, "代理快照异常，未改动系统设置"),
        INCOMPLETE(false, "代理恢复未确认，请检查系统代理后重试");

        public final boolean safe;
        public final String message;

        RestoreResult(boolean safe, String message) {
            this.safe = safe;
            this.message = message;
        }
    }

    public static Map<String, String> readProxyState() throws IOException {
        return readProxyState(RootShell::runSu);
    }

    private static Map<String, String> readProxyState(SettingsRunner runner) throws IOException {
        StringBuilder cmd = new StringBuilder();
        for (String k : PROXY_KEYS) {
            // printf otherwise masks failures from command substitution.
            cmd.append("value=$(settings get global ").append(k)
               .append(") || exit 1; printf '%s=%s\\n' '").append(k).append("' \"$value\"; ");
        }
        ExecResult res = runner.run(cmd.toString(), 10);
        if (res.exitCode != 0 || !res.stderr.trim().isEmpty()) {
            throw new IOException("读取系统代理设置失败");
        }
        Map<String, String> state = new LinkedHashMap<>();
        String[] lines = res.stdout.split("\\r?\\n");
        if (lines.length != PROXY_KEYS.length) throw new IOException("代理设置读取不完整");
        for (int i = 0; i < PROXY_KEYS.length; i++) {
            String prefix = PROXY_KEYS[i] + "=";
            if (!lines[i].startsWith(prefix)) throw new IOException("代理设置格式异常");
            state.put(PROXY_KEYS[i], normalizeProxyValue(lines[i].substring(prefix.length())));
        }
        return state;
    }

    public static Map<String, String> plannedProxyState(String host, int port) {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("http_proxy", host + ":" + port);
        m.put("global_http_proxy_host", host);
        m.put("global_http_proxy_port", String.valueOf(port));
        m.put("global_http_proxy_exclusion_list", "");
        m.put("global_proxy_pac_url", "");
        return m;
    }

    public static synchronized void enableLocalProxy(File sessionFile, int port) throws IOException {
        RestoreResult previous = restoreProxy(sessionFile);
        if (!previous.safe) throw new IOException(previous.message);
        Map<String, String> orig = readProxyState();
        Map<String, String> planned = plannedProxyState("127.0.0.1", port);

        try {
            JSONObject rec = new JSONObject();
            rec.put("schema", 1);
            rec.put("status", "active");
            rec.put("started_at", new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(new Date()));
            rec.put("original", new JSONObject(orig));
            rec.put("planned", new JSONObject(planned));
            writeFileAtomic(sessionFile, rec.toString(2).getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IOException("保存代理恢复快照失败", e);
        }

        String proxyVal = "127.0.0.1:" + port;
        String cmd = "settings put global http_proxy " + proxyVal
                + " && settings put global global_http_proxy_host 127.0.0.1"
                + " && settings put global global_http_proxy_port " + port
                + " && (settings delete global global_http_proxy_exclusion_list 2>/dev/null || true)"
                + " && (settings delete global global_proxy_pac_url 2>/dev/null || true)";
        ExecResult res = runSu(cmd, 10);
        if (res.exitCode != 0) {
            throw new IOException("设置系统代理失败: " + res.stderr.trim());
        }
        Map<String, String> verify = readProxyState();
        if (!proxyVal.equals(verify.get("http_proxy"))) {
            throw new IOException("系统代理读回校验不一致");
        }
    }

    private static Map<String, String> snapshotState(JSONObject json) throws Exception {
        Map<String, String> state = new LinkedHashMap<>();
        for (String k : PROXY_KEYS) {
            Object value = json.get(k);
            if (!(value instanceof String)) throw new IOException("代理快照字段缺失或类型异常");
            String v = (String) value;
            if (v.indexOf('\n') >= 0 || v.indexOf('\r') >= 0 || v.indexOf('\0') >= 0
                    || !normalizeProxyValue(v).equals(v)) throw new IOException("代理快照字段异常");
            state.put(k, v);
        }
        return state;
    }

    public static synchronized RestoreResult restoreProxy(File sessionFile) {
        return restoreProxy(sessionFile, RootShell::runSu);
    }

    static RestoreResult restoreProxy(File sessionFile, SettingsRunner runner) {
        if (!sessionFile.exists()) return RestoreResult.NONE;
        JSONObject rec;
        Map<String, String> original, planned;
        try {
            rec = new JSONObject(new String(readAll(sessionFile), StandardCharsets.UTF_8));
            if (!"1".equals(rec.optString("schema", ""))) return RestoreResult.INVALID;
            String status = rec.optString("status", "");
            if ("restored".equals(status)) return RestoreResult.NONE;
            if (!"active".equals(status) && !"restore_incomplete".equals(status)
                    && !"conflict".equals(status)) return RestoreResult.INVALID;
            original = snapshotState(rec.getJSONObject("original"));
            planned = snapshotState(rec.getJSONObject("planned"));
            int port = Integer.parseInt(planned.get("global_http_proxy_port"));
            if (port < 1 || port > 65535 || !planned.equals(plannedProxyState("127.0.0.1", port))) {
                return RestoreResult.INVALID;
            }
        } catch (Exception malformed) {
            return RestoreResult.INVALID;
        }

        RestoreResult result;
        try {
            result = restoreSettings(runner, original, planned);
        } catch (IOException readFailure) {
            result = RestoreResult.INCOMPLETE;
        }
        try {
            String status = result == RestoreResult.RESTORED ? "restored"
                    : result == RestoreResult.CONFLICT ? "conflict" : "restore_incomplete";
            if (!status.equals(rec.optString("status", ""))) {
                rec.put("status", status);
                writeFileAtomic(sessionFile, rec.toString(2).getBytes(StandardCharsets.UTF_8));
            }
            return result;
        } catch (Exception saveFailure) {
            return RestoreResult.INCOMPLETE;
        }
    }

    private static RestoreResult restoreSettings(SettingsRunner runner, Map<String, String> original,
            Map<String, String> planned) throws IOException {
        Map<String, String> current = readProxyState(runner);
        StringBuilder cmd = new StringBuilder();
        for (String k : PROXY_KEYS) {
            String v = original.get(k);
            if (current.get(k).equals(v)) continue;
            // Validate all keys before executing any writes, including after partial restoration.
            if (!current.get(k).equals(planned.get(k))) return RestoreResult.CONFLICT;
            if (v.isEmpty()) {
                cmd.append("settings delete global ").append(k);
            } else {
                cmd.append("settings put global ").append(k).append(" '")
                   .append(v.replace("'", "'\\''")).append("'");
            }
            cmd.append(" || exit 1; ");
        }
        if (cmd.length() == 0) return RestoreResult.RESTORED;
        if (runner.run(cmd.toString(), 10).exitCode != 0) return RestoreResult.INCOMPLETE;
        return original.equals(readProxyState(runner)) ? RestoreResult.RESTORED : RestoreResult.INCOMPLETE;
    }

    private static byte[] readAll(File f) throws IOException {
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    private static void writeFileAtomic(File f, byte[] data) throws IOException {
        File parent = f.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmp = new File(parent, f.getName() + ".tmp");
        try {
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(data);
            }
            try {
                Files.move(tmp.toPath(), f.toPath(),
                        StandardCopyOption.REPLACE_EXISTING,
                        StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            tmp.delete();
            throw e;
        }
    }
}
