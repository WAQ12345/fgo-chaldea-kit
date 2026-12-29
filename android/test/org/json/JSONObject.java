package org.json;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Minimal test-only org.json.JSONObject shim for running Android capture unit tests on desktop JVM. */
public class JSONObject {
    public static final Object NULL = new Object() {
        @Override public String toString() { return "null"; }
    };

    private final Map<String, Object> map = new LinkedHashMap<>();

    public JSONObject() {}

    public JSONObject(Map<?, ?> m) {
        for (Map.Entry<?, ?> e : m.entrySet()) {
            map.put(String.valueOf(e.getKey()), e.getValue());
        }
    }

    public JSONObject(String source) {
        Parser p = new Parser(source);
        Object v = p.parseValue();
        p.skipWs();
        if (!(v instanceof JSONObject) || p.pos != p.s.length()) {
            throw new IllegalArgumentException("Invalid JSON object");
        }
        map.putAll(((JSONObject) v).map);
    }

    public JSONObject put(String k, Object v) {
        map.put(k, v == null ? NULL : v);
        return this;
    }

    public Object get(String k) {
        if (!map.containsKey(k)) throw new IllegalArgumentException("Missing key: " + k);
        return map.get(k);
    }

    public JSONObject getJSONObject(String k) {
        return (JSONObject) get(k);
    }

    public JSONArray getJSONArray(String k) {
        return (JSONArray) get(k);
    }

    public JSONObject optJSONObject(String k) {
        Object v = map.get(k);
        return v instanceof JSONObject ? (JSONObject) v : null;
    }

    public JSONArray optJSONArray(String k) {
        Object v = map.get(k);
        return v instanceof JSONArray ? (JSONArray) v : null;
    }

    public String optString(String k, String fallback) {
        Object v = map.get(k);
        return (v == null || v == NULL) ? fallback : String.valueOf(v);
    }

    public Iterator<String> keys() {
        return map.keySet().iterator();
    }

    public String toString(int indent) {
        return toString();
    }

    @Override
    public String toString() {
        StringBuilder sb = new StringBuilder("{");
        boolean first = true;
        for (Map.Entry<String, Object> e : map.entrySet()) {
            if (!first) sb.append(',');
            first = false;
            sb.append(quote(e.getKey())).append(':').append(valueToString(e.getValue()));
        }
        return sb.append('}').toString();
    }

    public static String quote(String s) {
        if (s == null) return "\"\"";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        return sb.append('"').toString();
    }

    static String valueToString(Object v) {
        if (v == null || v == NULL) return "null";
        if (v instanceof String) return quote((String) v);
        if (v instanceof Number || v instanceof Boolean || v instanceof JSONObject || v instanceof JSONArray) {
            return v.toString();
        }
        return quote(String.valueOf(v));
    }

    static final class Parser {
        final String s;
        int pos;

        Parser(String s) { this.s = s == null ? "" : s; }

        void skipWs() {
            while (pos < s.length() && Character.isWhitespace(s.charAt(pos))) pos++;
        }

        Object parseValue() {
            skipWs();
            if (pos >= s.length()) throw new IllegalArgumentException("Unexpected EOF");
            char c = s.charAt(pos);
            if (c == '{') return parseObject();
            if (c == '[') return parseArray();
            if (c == '"') return parseString();
            if (c == 't' && s.startsWith("true", pos)) { pos += 4; return Boolean.TRUE; }
            if (c == 'f' && s.startsWith("false", pos)) { pos += 5; return Boolean.FALSE; }
            if (c == 'n' && s.startsWith("null", pos)) { pos += 4; return NULL; }
            return parseNumber();
        }

        JSONObject parseObject() {
            JSONObject obj = new JSONObject();
            pos++; // '{'
            skipWs();
            if (pos < s.length() && s.charAt(pos) == '}') { pos++; return obj; }
            while (true) {
                skipWs();
                String k = parseString();
                skipWs();
                if (pos >= s.length() || s.charAt(pos++) != ':') throw new IllegalArgumentException("Expected ':'");
                obj.put(k, parseValue());
                skipWs();
                if (pos >= s.length()) throw new IllegalArgumentException("Unterminated object");
                char next = s.charAt(pos++);
                if (next == '}') return obj;
                if (next != ',') throw new IllegalArgumentException("Expected ',' or '}'");
            }
        }

        JSONArray parseArray() {
            JSONArray arr = new JSONArray();
            pos++; // '['
            skipWs();
            if (pos < s.length() && s.charAt(pos) == ']') { pos++; return arr; }
            while (true) {
                arr.put(parseValue());
                skipWs();
                if (pos >= s.length()) throw new IllegalArgumentException("Unterminated array");
                char next = s.charAt(pos++);
                if (next == ']') return arr;
                if (next != ',') throw new IllegalArgumentException("Expected ',' or ']'");
            }
        }

        String parseString() {
            if (pos >= s.length() || s.charAt(pos++) != '"') throw new IllegalArgumentException("Expected '\"'");
            StringBuilder sb = new StringBuilder();
            while (pos < s.length()) {
                char c = s.charAt(pos++);
                if (c == '"') return sb.toString();
                if (c == '\\') {
                    if (pos >= s.length()) throw new IllegalArgumentException("Bad escape");
                    char e = s.charAt(pos++);
                    switch (e) {
                        case '"': case '\\': case '/': sb.append(e); break;
                        case 'b': sb.append('\b'); break;
                        case 'f': sb.append('\f'); break;
                        case 'n': sb.append('\n'); break;
                        case 'r': sb.append('\r'); break;
                        case 't': sb.append('\t'); break;
                        case 'u':
                            sb.append((char) Integer.parseInt(s.substring(pos, pos + 4), 16));
                            pos += 4;
                            break;
                        default: throw new IllegalArgumentException("Bad escape: \\" + e);
                    }
                } else {
                    sb.append(c);
                }
            }
            throw new IllegalArgumentException("Unterminated string");
        }

        Number parseNumber() {
            int start = pos;
            while (pos < s.length()) {
                char c = s.charAt(pos);
                if ("-0123456789.eE+".indexOf(c) >= 0) pos++;
                else break;
            }
            String tok = s.substring(start, pos);
            if (tok.contains(".") || tok.contains("e") || tok.contains("E")) return Double.valueOf(tok);
            return Long.valueOf(tok);
        }
    }
}
