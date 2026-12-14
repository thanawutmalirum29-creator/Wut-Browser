package dev.wut.browser.data

import org.json.JSONArray
import org.json.JSONObject

/**
 * The existing encrypted array keeps its normal rows. A provisional row has no top-level
 * token, so an older reader cannot accidentally use it. Only a verified grant may replace
 * a working one. Mutations run as one read/modify/write on SessionStore's storage worker.
 */
internal class DirectGrants(private val rows: JSONArray) {
    private fun entries() = (0 until rows.length()).map { rows.getJSONObject(it) }
    fun active() = entries().filterNot { it.has("candidate") }
    fun pending() = entries().mapNotNull { it.optJSONObject("candidate") }

    private fun remove(id: String, pendingOnly: Boolean = false) {
        for (i in rows.length() - 1 downTo 0) {
            val row = rows.getJSONObject(i)
            if (row.getString("id") == id && (!pendingOnly || row.has("candidate"))) rows.remove(i)
        }
    }

    fun stage(candidate: JSONObject) {
        val id = candidate.getString("id")
        remove(id, pendingOnly = true)
        rows.put(JSONObject().put("id", id).put("candidate", candidate))
    }

    fun discard(id: String, expected: String) {
        if (pending().any { it.getString("id") == id && it.getString("token") == expected }) {
            remove(id, pendingOnly = true)
        }
    }

    fun rename(id: String, alias: String) {
        val matches = (active() + pending()).filter { it.getString("id") == id }
        require(matches.isNotEmpty())
        matches.forEach { it.put("alias", alias) }
    }

    fun forget(id: String) = remove(id)

    fun confirm(grant: JSONObject, expected: String) {
        val id = grant.getString("id")
        val current = active().firstOrNull { it.getString("id") == id }
        val candidate = pending().firstOrNull { it.getString("id") == id }
        if (candidate?.getString("token") != expected) {
            // A simultaneous directory refresh may already have promoted this exact grant.
            require(current?.getString("token") == grant.getString("token"))
            return
        }
        (current ?: candidate).optString("alias").takeIf { it.isNotBlank() }?.let { grant.put("alias", it) }
        remove(id)
        rows.put(grant)
    }
}
