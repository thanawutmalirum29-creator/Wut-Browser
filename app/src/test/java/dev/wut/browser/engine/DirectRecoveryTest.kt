package dev.wut.browser.engine

import dev.wut.browser.data.DirectGrants
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class DirectRecoveryTest {
    private val id = "45".repeat(32)
    private val ticket = JSONObject().put("origin", "https://host.example.com").put("id", id)
        .put("token", "ab".repeat(32)).put("expires", 1000L).put("alias", "untrusted")
    private val seed = "01".repeat(32)
    private fun candidate() = DirectHosts.directGrant(ticket, seed)

    @Test fun pendingMatchesWut1HostAndSurvivesRestartWithoutExposingTheInvite() {
        val rows = JSONArray()
        val book = DirectGrants(rows)
        book.stage(candidate())
        assertTrue(book.active().isEmpty())
        val serialized = rows.toString()
        for (secret in listOf(ticket.getString("token"), seed, "untrusted", "expires")) {
            assertFalse(serialized.contains(secret))
        }
        val restored = DirectGrants(JSONArray(serialized))
        val verified = restored.pending().single()
        val expected = "baa7d0e9ca69da49fd157089124042386daf168f8bbfa5280ecd722556e18e99"
        assertEquals(expected, verified.getString("token"))
        restored.confirm(verified, expected)
        assertTrue(restored.pending().isEmpty())
        assertEquals(expected, restored.active().single().getString("token"))
    }

    @Test fun rePairDoesNotOverwriteWorkingAccessOrUndoRenameOrForget() {
        val old = candidate().put("token", "ff".repeat(32)).put("alias", "My host")
        val book = DirectGrants(JSONArray().put(old))
        val first = candidate()
        book.stage(first)
        val newer = DirectHosts.directGrant(ticket, "aa".repeat(32))
        book.stage(newer)
        assertThrows(IllegalArgumentException::class.java) { book.confirm(first, first.getString("token")) }
        book.discard(id, first.getString("token"))
        assertEquals(old, book.active().single())
        assertEquals(newer, book.pending().single())
        book.rename(id, "บ้าน")
        book.confirm(newer, newer.getString("token"))
        assertEquals("บ้าน", book.active().single().getString("alias"))
        book.stage(first)
        book.forget(id)
        assertThrows(IllegalArgumentException::class.java) { book.confirm(first, first.getString("token")) }
        assertTrue(book.active().isEmpty() && book.pending().isEmpty())
    }

    @Test fun legacyGrantCanReplaceOnlyItsOwnPlaceholder() {
        val book = DirectGrants(JSONArray())
        val placeholder = candidate()
        val legacy = candidate().put("token", "bb".repeat(32))
        book.stage(placeholder)
        book.confirm(legacy, placeholder.getString("token"))
        assertEquals(legacy, book.active().single())
        assertTrue(book.pending().isEmpty())
    }
}
