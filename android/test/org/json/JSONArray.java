package org.json;

import java.util.ArrayList;
import java.util.List;

/** Minimal test-only org.json.JSONArray shim for desktop JVM tests. */
public class JSONArray {
    private final List<Object> list = new ArrayList<>();

    public JSONArray put(Object v) {
        list.add(v == null ? JSONObject.NULL : v);
        return this;
    }

    public int length() {
        return list.size();
    }

    public Object get(int i) {
        return list.get(i);
    }

    public JSONObject getJSONObject(int i) {
        return (JSONObject) list.get(i);
    }

    public JSONObject optJSONObject(int i) {
        if (i < 0 || i >= list.size()) return null;
        Object v = list.get(i);
        return v instanceof JSONObject ? (JSONObject) v : null;
    }

    @Override
    public String toString() {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(JSONObject.valueToString(list.get(i)));
        }
        return sb.append(']').toString();
    }
}
