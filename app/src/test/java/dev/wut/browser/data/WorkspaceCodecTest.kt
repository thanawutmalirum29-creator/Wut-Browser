package dev.wut.browser.data

import dev.wut.browser.core.Workspace
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class WorkspaceCodecTest {
    private val item = Workspace("สองจอ", listOf("secondary", "main"), 1, .65f, .44f)
    private val ids = item.profiles.toSet()

    @Test fun onlyLayoutAndProfileReferencesRoundTrip() {
        val encoded = encodeWorkspaces(listOf(item))
        assertEquals(setOf("name", "profiles", "focus", "split", "rows"), encoded.getJSONObject(0).keys().asSequence().toSet())
        assertEquals(listOf(item), decodeWorkspaces(JSONArray(encoded.toString()), ids))
    }

    @Test fun tolerateOlderSessionsAndIgnoreOnlyBrokenOrStaleLayouts() {
        assertTrue(decodeWorkspaces(null, ids).isEmpty())
        assertTrue(decodeWorkspaces(encodeWorkspaces(listOf(item)), setOf("main")).isEmpty())
        val items = encodeWorkspaces(listOf(item.copy(name = "bad"), item, item))
        items.getJSONObject(0).put("focus", 5)
        items.put(JSONObject()).put("not a layout")
        assertEquals(listOf(item), decodeWorkspaces(items, ids))
    }
}
