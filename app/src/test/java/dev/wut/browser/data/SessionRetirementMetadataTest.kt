package dev.wut.browser.data

import dev.wut.browser.core.*
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class SessionRetirementMetadataTest {
    private val id = "wut_retired"
    private val deletion = ProfileOperation(id, "Owned deleted profile", ProfileOperationKind.DELETE, nativeComplete = true)

    @Test fun schemaTwoDeletionIsPromotedBeforeNativeRecoveryAndSurvivesUiCompletion() {
        val oldIds = SessionStore.decodeRetiredProfileIds(JSONObject(), 2, listOf(deletion))
        val migrated = ProfileRetirements.migrate(BrowserSnapshot(profileOperations = listOf(deletion), retiredProfileIds = oldIds))
        val completed = migrated.copy(profileOperations = emptyList())
        val serialized = JSONObject().put("retiredProfileIds", SessionStore.encodeRetiredProfileIds(completed)).toString()
        assertEquals(setOf(id), SessionStore.decodeRetiredProfileIds(JSONObject(serialized), 3, emptyList()))
        assertEquals(setOf(id), SessionStore.decodeRetiredProfileIds(JSONObject(serialized), 3, listOf(deletion)))
        assertTrue(completed.profileOperations.isEmpty())
    }

    @Test fun schemaOneWithoutAuthorizationCannotInventNativeRetirements() {
        assertTrue(SessionStore.decodeRetiredProfileIds(JSONObject(), 1, emptyList()).isEmpty())
        assertEquals("[]", SessionStore.encodeRetiredProfileIds(BrowserSnapshot()).toString())
    }

    @Test fun schemaThreeRequiresStrictCompleteRetirementMetadata() {
        val invalid = listOf(JSONObject(), JSONObject().put("retiredProfileIds", "not an array"),
            JSONObject().put("retiredProfileIds", JSONArray().put(id).put(id)),
            JSONObject().put("retiredProfileIds", JSONArray().put(7)),
            JSONObject().put("retiredProfileIds", JSONArray().put(DEFAULT_PROFILE)),
            JSONObject().put("retiredProfileIds", JSONArray().put("../unowned")))
        invalid.forEach { json ->
            assertThrows(Exception::class.java) { SessionStore.decodeRetiredProfileIds(json, 3, emptyList()) }
        }
        assertThrows(IllegalArgumentException::class.java) {
            SessionStore.decodeRetiredProfileIds(JSONObject().put("retiredProfileIds", JSONArray()), 3, listOf(deletion))
        }
        assertThrows(IllegalArgumentException::class.java) {
            SessionStore.decodeRetiredProfileIds(JSONObject().put("retiredProfileIds", JSONArray().put(id)), 2, emptyList())
        }
    }

    @Test fun encodingRejectsRetiredProfileReuseAndPreservesUnrelatedClearCompletion() {
        assertThrows(IllegalArgumentException::class.java) {
            SessionStore.encodeRetiredProfileIds(BrowserSnapshot(profiles = listOf(BrowserProfile(id)), retiredProfileIds = setOf(id)))
        }
        val clear = ProfileOperation("wut_other", "Other profile", ProfileOperationKind.CLEAR, nativeComplete = true)
        val snapshot = BrowserSnapshot(profileOperations = listOf(clear), retiredProfileIds = setOf(id))
        val json = JSONObject().put("retiredProfileIds", SessionStore.encodeRetiredProfileIds(snapshot))
        assertEquals(setOf(id), SessionStore.decodeRetiredProfileIds(json, 3, listOf(clear)))
        assertFalse(ProfileRetirements.needsNativeAction(clear))
    }
}
