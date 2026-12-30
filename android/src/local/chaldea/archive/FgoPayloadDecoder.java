package local.chaldea.archive;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Date;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.zip.GZIPInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Pure-Java port of capture/addons/fgo_capture.py.
 * Decodes GZIP / URL-encoded / Base64 toplogin payloads, applies the planning-table whitelist,
 * and strips all sensitive auth/session/credential keys before saving to disk.
 */
public final class FgoPayloadDecoder {
    private static final String[] MITM_HOST_KEYWORDS = {
            "fgo", "fate", "bili", "biligame",
            "huawei", "xiaomi", "oppo", "heytap", "vivo", "myapp",
            "9game", "4399", "meizu", "rongame"
    };

    private static final Set<String> PLANNING_TABLES = new HashSet<>(Arrays.asList(
            "eventRaid", "tblUserGame", "totalEventRaid", "userClassBoardSquare",
            "userCommandCode", "userCommandCodeCollection", "userEquip", "userEventRaid",
            "userGame", "userItem", "userLogin", "userPresentBox", "userQuest",
            "userSupportDeck", "userSvt", "userSvtAppendPassiveSkill",
            "userSvtAppendPassiveSkillLv", "userSvtCoin", "userSvtCollection",
            "userSvtCommandCard", "userSvtCommandCode", "userSvtGrand",
            "userSvtLeader", "userSvtStorage"
    ));

    private static final Set<String> PRIVATE_KEYS = new HashSet<>(Arrays.asList(
            "authkey", "secretkey", "userid", "sign", "session", "sessionid",
            "md5key", "md5str", "usk", "authcode", "rguserid", "accesskey",
            "accesstoken", "token", "refreshtoken", "authorization", "password",
            "pwd", "ticket", "cookie", "setcookie", "rkuid", "rksdkid",
            "appuid", "deviceinfo", "uid", "headers"
    ));

    private FgoPayloadDecoder() {}

    public static boolean shouldMitmHost(String host, boolean captureAllHosts) {
        if (captureAllHosts) return true;
        if (host == null) return false;
        String low = host.toLowerCase(Locale.US);
        if (low.contains("log2billions")
                || low.contains("atlasacademy.io")
                || low.contains("patch-fate")
                || low.contains("-patch.")
                || low.contains("line1-log.")
                || low.contains("dataflow.")
                || low.startsWith("p.biligame.")) {
            return false;
        }
        for (String kw : MITM_HOST_KEYWORDS) {
            if (low.contains(kw)) return true;
        }
        return false;
    }

    public static boolean isToploginRequest(String host, String fullPath, String reqBody) {
        String lowHost = host == null ? "" : host.toLowerCase(Locale.US);
        String pathOnly = fullPath == null ? "" : fullPath.split("\\?", 2)[0].toLowerCase(Locale.US);
        if (lowHost.contains("log2billions") || pathOnly.contains("/repot/push")) {
            return false;
        }
        String lowPath = fullPath == null ? "" : fullPath.toLowerCase(Locale.US);
        String lowBody = reqBody == null ? "" : reqBody.toLowerCase(Locale.US);
        return lowPath.contains("toplogin") || lowBody.contains("toplogin");
    }

    public static final class DecodedCapture {
        public final JSONObject envelope;
        public final String masterName;
        public final String friendCode;
        public final String stepsSummary;

        DecodedCapture(JSONObject envelope, String masterName, String friendCode, String stepsSummary) {
            this.envelope = envelope;
            this.masterName = masterName;
            this.friendCode = friendCode;
            this.stepsSummary = stepsSummary;
        }
    }

    public static DecodedCapture decodeAndSanitize(
            String host,
            String fullPath,
            int statusCode,
            byte[] rawBytes,
            String contentEncoding) {
        if (statusCode != 200 || rawBytes == null || rawBytes.length == 0) {
            return null;
        }
        List<String> steps = new ArrayList<>();
        JSONObject parsed = decodeJsonObject(rawBytes, contentEncoding, steps);
        if (parsed == null) return null;

        JSONObject cleanData = extractPlanningData(parsed);
        if (cleanData == null) return null;

        String masterName = "";
        String friendCode = "";
        try {
            JSONObject user0 = cleanData.getJSONObject("cache")
                    .getJSONObject("replaced")
                    .getJSONArray("userGame")
                    .getJSONObject(0);
            masterName = user0.optString("name", "");
            friendCode = user0.optString("friendCode", "");
        } catch (Exception ignored) {
        }

        String pathOnly = fullPath == null ? "/" : fullPath.split("\\?", 2)[0];
        String nowIso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(new Date());
        JSONArray stepsArr = new JSONArray();
        for (String s : steps) stepsArr.put(s);

        try {
            JSONObject envelope = new JSONObject();
            envelope.put("captured_at", nowIso);
            envelope.put("host", host == null ? "" : host);
            envelope.put("path", pathOnly);
            envelope.put("status_code", statusCode);
            envelope.put("content_length", rawBytes.length);
            envelope.put("decode_steps", stepsArr);
            envelope.put("data", cleanData);
            StringBuilder summary = new StringBuilder();
            for (int i = 0; i < steps.size(); i++) {
                if (i > 0) summary.append(" -> ");
                summary.append(steps.get(i));
            }
            return new DecodedCapture(envelope, masterName, friendCode, summary.toString());
        } catch (Exception e) {
            return null;
        }
    }

    public static JSONObject decodeJsonObject(byte[] rawBytes, String contentEncoding, List<String> steps) {
        byte[] data = rawBytes;
        String enc = contentEncoding == null ? "" : contentEncoding.toLowerCase(Locale.US);
        if (isGzip(data) || enc.contains("gzip")) {
            try {
                data = gunzip(data);
                steps.add("gzip");
            } catch (IOException e) {
                steps.add("gzip_failed");
            }
        }

        String text = new String(data, StandardCharsets.UTF_8).trim();
        JSONObject parsed = tryParseJsonObject(text);
        if (parsed != null) {
            if (steps.isEmpty()) steps.add("json");
            else steps.add("json");
            return parsed;
        }

        List<String[]> candidates = new ArrayList<>();
        candidates.add(new String[]{"raw", text});

        String unquoted = tryUrlDecode(text);
        if (!unquoted.equals(text)) {
            steps.add("url_unquote");
            parsed = tryParseJsonObject(unquoted);
            if (parsed != null) {
                steps.add("json");
                return parsed;
            }
            candidates.add(0, new String[]{"url_unquote", unquoted});
        }

        for (String[] pair : candidates) {
            String label = pair[0];
            String candidate = pair[1];
            byte[] b64 = tryBase64(candidate);
            if (b64 == null) continue;
            if (isGzip(b64)) {
                try {
                    b64 = gunzip(b64);
                    steps.add(label + "->base64->gzip");
                } catch (IOException e) {
                    steps.add(label + "->base64");
                }
            } else {
                steps.add(label + "->base64");
            }
            String b64Text = new String(b64, StandardCharsets.UTF_8).trim();
            parsed = tryParseJsonObject(b64Text);
            if (parsed != null) {
                steps.add("json");
                return parsed;
            }
        }
        return null;
    }

    public static JSONObject extractPlanningData(JSONObject data) {
        if (data == null) return null;
        JSONObject cache = data.optJSONObject("cache");
        if (cache == null) cache = data;
        JSONObject replaced = cache.optJSONObject("replaced");
        if (replaced == null) return null;
        JSONArray users = replaced.optJSONArray("userGame");
        if (users == null || users.length() == 0) return null;
        JSONObject user0 = users.optJSONObject(0);
        if (user0 == null) return null;
        String name = user0.optString("name", "");
        String fc = user0.optString("friendCode", "");
        if (name.isEmpty() && fc.isEmpty()) return null;

        try {
            JSONObject outCache = new JSONObject();
            for (String section : new String[]{"replaced", "updated"}) {
                JSONObject secObj = cache.optJSONObject(section);
                if (secObj == null) continue;
                JSONObject cleanSec = new JSONObject();
                Iterator<String> it = secObj.keys();
                while (it.hasNext()) {
                    String table = it.next();
                    if (!PLANNING_TABLES.contains(table)) continue;
                    cleanSec.put(table, stripPrivate(secObj.get(table)));
                }
                outCache.put(section, cleanSec);
            }
            JSONObject result = new JSONObject();
            result.put("cache", outCache);
            return result;
        } catch (Exception e) {
            return null;
        }
    }

    private static Object stripPrivate(Object value) throws Exception {
        if (value instanceof JSONArray) {
            JSONArray src = (JSONArray) value;
            JSONArray dst = new JSONArray();
            for (int i = 0; i < src.length(); i++) {
                dst.put(stripPrivate(src.get(i)));
            }
            return dst;
        }
        if (value instanceof JSONObject) {
            JSONObject src = (JSONObject) value;
            JSONObject dst = new JSONObject();
            Iterator<String> it = src.keys();
            while (it.hasNext()) {
                String k = it.next();
                String norm = k.toLowerCase(Locale.US).replace("-", "").replace("_", "");
                if (PRIVATE_KEYS.contains(norm)) continue;
                dst.put(k, stripPrivate(src.get(k)));
            }
            return dst;
        }
        return value;
    }

    private static boolean isGzip(byte[] b) {
        return b != null && b.length >= 2 && b[0] == 0x1F && b[1] == (byte) 0x8B;
    }

    private static byte[] gunzip(byte[] data) throws IOException {
        try (GZIPInputStream gis = new GZIPInputStream(new ByteArrayInputStream(data))) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            int total = 0;
            while ((n = gis.read(buf)) != -1) {
                total += n;
                if (total > 64 * 1024 * 1024) throw new IOException("Gzip payload too large");
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        }
    }

    private static JSONObject tryParseJsonObject(String text) {
        if (text == null) return null;
        String s = text.trim();
        if (s.isEmpty() || s.charAt(0) != '{') return null;
        try {
            return new JSONObject(s);
        } catch (Exception e) {
            return null;
        }
    }

    private static String tryUrlDecode(String text) {
        if (text == null || (!text.contains("%") && !text.contains("+"))) return text;
        try {
            return URLDecoder.decode(text, "UTF-8");
        } catch (Exception e) {
            return text;
        }
    }

    private static byte[] tryBase64(String text) {
        if (text == null) return null;
        StringBuilder compact = new StringBuilder(text.length());
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (!Character.isWhitespace(c)) compact.append(c);
        }
        if (compact.length() < 16) return null;
        int rem = compact.length() % 4;
        if (rem != 0) {
            for (int i = 0; i < 4 - rem; i++) compact.append('=');
        }
        String padded = compact.toString();
        for (Base64.Decoder dec : new Base64.Decoder[]{Base64.getDecoder(), Base64.getUrlDecoder()}) {
            try {
                byte[] res = dec.decode(padded);
                if (res != null && res.length > 0) return res;
            } catch (IllegalArgumentException ignored) {
            }
        }
        return null;
    }
}
