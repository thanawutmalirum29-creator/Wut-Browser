package dev.wut.browser.data

import dev.wut.browser.core.Workspace
import org.json.JSONArray
import org.json.JSONObject

internal fun encodeWorkspaces(items: List<Workspace>) = JSONArray().apply {
    items.forEach { item ->
        put(JSONObject().put("name", item.name).put("profiles", JSONArray(item.profiles))
            .put("focus", item.focus).put("split", item.split.toDouble()).put("rows", item.rows.toDouble()))
    }
}

// Workspace metadata is optional in schema 3. A broken layout must not hide the session.
internal fun decodeWorkspaces(items: JSONArray?, available: Set<String>): List<Workspace> {
    if (items == null) return emptyList()
    return (0 until items.length()).mapNotNull { i ->
        runCatching {
            val item = items.getJSONObject(i)
            val ids = item.getJSONArray("profiles")
            require(ids.length() <= available.size)
            Workspace(item.getString("name"), List(ids.length()) { ids.getString(it) },
                item.getInt("focus"), item.getDouble("split").toFloat(), item.getDouble("rows").toFloat())
                .takeIf { available.containsAll(it.profiles) }
        }.getOrNull()
    }.distinctBy { it.name }
}
