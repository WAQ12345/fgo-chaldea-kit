package local.chaldea.archive;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONObject;
import static local.chaldea.archive.RootShell.RestoreResult.*;

/** Offline tests. Settings reads and writes never reach the host or an Android device. */
public final class ProxyRestoreTest {
    private static final Map<String, String> PLAN = RootShell.plannedProxyState("127.0.0.1", 8833);
    private static final Map<String, String> ORIGINAL = RootShell.plannedProxyState("office.invalid", 8080);
    private static Path file;
    private static int passed;

    private static String snapshot(Map<String, String> original) throws Exception {
        return new JSONObject().put("schema", 1).put("status", "active")
                .put("planned", new JSONObject(PLAN)).put("original", new JSONObject(original)).toString();
    }

    private static String output(Map<String, String> state) {
        StringBuilder out = new StringBuilder();
        state.forEach((k, v) -> out.append(k).append('=').append(v.isEmpty() ? "null" : v).append('\n'));
        return out.toString();
    }

    private static final class Settings implements RootShell.SettingsRunner {
        String before = output(PLAN), after = output(ORIGINAL);
        int reads, writes, writeCode;
        String script = "";
        public RootShell.ExecResult run(String command, int timeout) {
            if (command.contains("settings get global")) {
                String value = ++reads == 1 ? before : after;
                return new RootShell.ExecResult(value == null ? 1 : 0, value == null ? "" : value, "");
            }
            writes++;
            script = command;
            return new RootShell.ExecResult(writeCode, "", "");
        }
    }

    private static Settings check(String name, String data, String before, String after, int code,
            RootShell.RestoreResult expected, int reads, int writes) throws Exception {
        if (data != null) Files.writeString(file, data);
        Settings stub = new Settings();
        stub.before = before;
        stub.after = after;
        stub.writeCode = code;
        RootShell.RestoreResult result = RootShell.restoreProxy(file.toFile(), stub);
        if (result != expected || stub.reads != reads || stub.writes != writes
                || (expected == INVALID && !data.equals(Files.readString(file)))) {
            throw new AssertionError(name + " " + result + " reads=" + stub.reads + " writes=" + stub.writes);
        }
        System.out.println("ok " + ++passed + " " + name);
        return stub;
    }

    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("proxy-test");
        file = dir.resolve("session.json");
        String active = snapshot(ORIGINAL), plan = output(PLAN), orig = output(ORIGINAL);
        try {
            check("missing", null, null, null, 0, NONE, 0, 0);
            check("invalid JSON", "{", null, null, 0, INVALID, 0, 0);
            check("missing original", active.replace("original", "other"), null, null, 0, INVALID, 0, 0);
            check("invalid plan", active.replace("127.0.0.1", "other.invalid"), null, null, 0, INVALID, 0, 0);
            check("unknown status", active.replace("active", "other"), null, null, 0, INVALID, 0, 0);
            check("unsupported schema", active.replace("\"schema\":1", "\"schema\":2"), null, null, 0, INVALID, 0, 0);
            Map<String, String> incomplete = new LinkedHashMap<>(ORIGINAL);
            incomplete.remove("global_proxy_pac_url");
            check("incomplete original", snapshot(incomplete), null, null, 0, INVALID, 0, 0);
            check("read error", active, null, orig, 0, INCOMPLETE, 1, 0);
            check("missing key", active, plan.substring(plan.indexOf('\n') + 1), orig, 0, INCOMPLETE, 1, 0);
            check("duplicate key", active, plan + "http_proxy=null\n", orig, 0, INCOMPLETE, 1, 0);
            String external = plan.replace("127.0.0.1", "custom.invalid");
            check("late conflict before writes", active,
                    plan.replace("global_proxy_pac_url=null", "global_proxy_pac_url=https://office.invalid/pac"),
                    orig, 0, CONFLICT, 1, 0);
            check("external change", active, external, orig, 0, CONFLICT, 1, 0);
            check("conflict persists", null, external, orig, 0, CONFLICT, 1, 0);
            check("already original", null, orig, null, 0, RESTORED, 1, 0);
            check("no replay", null, null, null, 0, NONE, 0, 0);
            check("write error", active, plan, orig, 1, INCOMPLETE, 1, 1);
            check("no effect", null, plan, plan, 0, INCOMPLETE, 2, 1);
            check("readback error", null, plan, null, 0, INCOMPLETE, 2, 1);
            check("last key differs", null, plan, orig.replace("global_proxy_pac_url=null",
                    "global_proxy_pac_url=https://office.invalid/pac"), 0, INCOMPLETE, 2, 1);
            Map<String, String> partial = new LinkedHashMap<>(ORIGINAL);
            partial.put("global_http_proxy_port", PLAN.get("global_http_proxy_port"));
            Settings resume = check("resume partial write", null, output(partial), orig, 0, RESTORED, 2, 1);
            if (resume.script.contains("office.invalid") || !resume.script.contains("global_http_proxy_port"))
                throw new AssertionError("already restored keys must be left alone");
            Settings retry = check("retry", active, plan, orig, 0, RESTORED, 2, 1);
            if (retry.script.contains("settings delete") || !retry.script.contains("office.invalid"))
                throw new AssertionError("unexpected change to unchanged keys");
            Map<String, String> empty = new LinkedHashMap<>(ORIGINAL);
            empty.replaceAll((k, v) -> "");
            Settings clean = check("empty original", snapshot(empty), plan, output(empty), 0, RESTORED, 2, 1);
            if (!clean.script.contains("settings delete global http_proxy") || clean.script.contains("settings put"))
                throw new AssertionError("unexpected blanket reset");
        } finally {
            Files.deleteIfExists(file);
            Files.deleteIfExists(dir);
        }
    }
}
