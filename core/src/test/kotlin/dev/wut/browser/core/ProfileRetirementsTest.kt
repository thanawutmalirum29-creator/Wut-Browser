package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

class ProfileRetirementsTest {
    private val retired = "wut_retired"
    private val sibling = "wut_sibling"
    private val unknown = "wut_native_only"

    /** Models separate provider live state and delayed disk writes, not Android timing. */
    private class DeferredProvider(initial: Map<String, String>) {
        private var disk = initial.toMap()
        private var live = initial.toMutableMap()
        val deleted = mutableListOf<String>()
        fun names() = live.keys.toSet()
        fun delete(id: String): Boolean {
            deleted += id
            return live.remove(id) != null
        }
        fun processLoss() { live = disk.toMutableMap() }
        fun flush() { disk = live.toMap() }
        fun value(id: String) = live[id]
    }

    @Test fun completedDeletionReconcilesAfterProviderRollsBackAcrossProcessLoss() {
        val provider = DeferredProvider(mapOf(DEFAULT_PROFILE to "default", retired to "retired data",
            sibling to "account stays", unknown to "unregistered stays"))
        val pending = BrowserSnapshot(profiles = listOf(BrowserProfile(), BrowserProfile(sibling)),
            tabs = listOf(BrowserTab(id = "live_tab", profileId = sibling)),
            profileOperations = listOf(ProfileOperation(retired, "Owned retired", ProfileOperationKind.DELETE)))
        val durableIntent = ProfileRetirements.migrate(pending)
        ProfileRetirements.removeExact(retired, provider::names, provider::delete)
        assertFalse(retired in provider.names())
        // App completion is durable, while the provider has not flushed its own names list.
        val durableUiCompletion = durableIntent.copy(profileOperations = emptyList())
        provider.processLoss()
        assertTrue(retired in provider.names())
        val restored = ProfileRetirements.migrate(durableUiCompletion)
        restored.retiredProfileIds.forEach { ProfileRetirements.removeExact(it, provider::names, provider::delete) }
        assertFalse(retired in provider.names())
        assertEquals(setOf(retired), restored.retiredProfileIds)
        assertTrue(restored.profileOperations.isEmpty())
        assertEquals(listOf(retired, retired), provider.deleted)
        assertEquals("account stays", provider.value(sibling))
        assertEquals("unregistered stays", provider.value(unknown))
        assertEquals("default", provider.value(DEFAULT_PROFILE))
        provider.flush()
        provider.processLoss()
        restored.retiredProfileIds.forEach { ProfileRetirements.removeExact(it, provider::names, provider::delete) }
        assertEquals("Already absent IDs are never opened or deleted again", 2, provider.deleted.size)
    }

    @Test fun completedDeleteRetriesButCompletedClearDoesNotReplay() {
        val clear = ProfileOperation(sibling, "Retained account", ProfileOperationKind.CLEAR, nativeComplete = true)
        val deletion = ProfileOperation(retired, "Deleted account", ProfileOperationKind.DELETE, nativeComplete = true)
        val snapshot = ProfileRetirements.migrate(BrowserSnapshot(
            profiles = listOf(BrowserProfile(), BrowserProfile(sibling)), profileOperations = listOf(clear, deletion)))
        assertFalse(ProfileRetirements.needsNativeAction(clear))
        assertTrue(ProfileRetirements.needsNativeAction(clear.copy(nativeComplete = false)))
        assertTrue(ProfileRetirements.needsNativeAction(deletion))
        assertEquals(setOf(retired), snapshot.retiredProfileIds)
        val provider = DeferredProvider(mapOf(retired to "stale native deletion", sibling to "new data after clear"))
        snapshot.retiredProfileIds.forEach { ProfileRetirements.removeExact(it, provider::names, provider::delete) }
        assertEquals(listOf(retired), provider.deleted)
        assertEquals("new data after clear", provider.value(sibling))
    }

    @Test fun legacyAuthorizationMovesOnlyItsExactReferencesIntoTheAtomicSnapshot() {
        val original = BrowserSnapshot(profiles = listOf(BrowserProfile(), BrowserProfile(retired), BrowserProfile(sibling)),
            tabs = listOf(BrowserTab(id = "retired_tab", profileId = retired), BrowserTab(id = "kept_tab", profileId = sibling)),
            selectedTabId = "retired_tab")
        val migrated = ProfileRetirements.migrate(original, setOf(retired))
        assertEquals(setOf(retired), migrated.retiredProfileIds)
        assertEquals(listOf("retired_tab"), migrated.profileOperations.single().affectedTabIds)
        assertEquals(ProfileOperationKind.DELETE, migrated.profileOperations.single().kind)
        assertEquals(listOf("kept_tab"), migrated.tabs.map { it.id })
        assertEquals(setOf(DEFAULT_PROFILE, sibling), migrated.profiles.map { it.id }.toSet())
        assertEquals("kept_tab", migrated.selectedTabId)
        assertEquals(setOf(retired), ProfileRetirements.recordedIds(migrated))
        assertEquals("The caller's original snapshot is not mutated", 2, original.tabs.size)
    }

    @Test fun unknownNativeNamesNeverBecomeAuthorization() {
        val provider = DeferredProvider(mapOf(DEFAULT_PROFILE to "default", unknown to "native-only account"))
        val restored = ProfileRetirements.migrate(BrowserSnapshot())
        restored.retiredProfileIds.forEach { ProfileRetirements.removeExact(it, provider::names, provider::delete) }
        assertTrue(provider.deleted.isEmpty())
        assertEquals(setOf(DEFAULT_PROFILE, unknown), provider.names())
    }

    @Test fun corruptRetirementMetadataFailsBeforeAnyNativeAction() {
        for (invalid in listOf(DEFAULT_PROFILE, "", "../other", "space name", "x".repeat(121))) {
            assertThrows(IllegalArgumentException::class.java) {
                ProfileRetirements.migrate(BrowserSnapshot(retiredProfileIds = setOf(invalid)))
            }
        }
        assertThrows(IllegalArgumentException::class.java) {
            ProfileRetirements.migrate(BrowserSnapshot(profiles = listOf(BrowserProfile(retired)), retiredProfileIds = setOf(retired)))
        }
        assertThrows(IllegalArgumentException::class.java) {
            ProfileRetirements.migrate(BrowserSnapshot(tabs = listOf(BrowserTab(profileId = retired)), retiredProfileIds = setOf(retired)))
        }
        assertThrows(IllegalArgumentException::class.java) {
            ProfileRetirements.migrate(BrowserSnapshot(profileOperations = listOf(
                ProfileOperation(retired, "Conflict", ProfileOperationKind.CLEAR)), retiredProfileIds = setOf(retired)))
        }
    }

    @Test fun legacyDeleteCannotBorrowAnotherProfilesHistoryOrClearAuthorization() {
        assertThrows(IllegalArgumentException::class.java) {
            ProfileRetirements.migrate(BrowserSnapshot(profileOperations = listOf(
                ProfileOperation(retired, "Clear", ProfileOperationKind.CLEAR))), setOf(retired))
        }
        assertThrows(IllegalArgumentException::class.java) {
            ProfileRetirements.migrate(BrowserSnapshot(tabs = listOf(BrowserTab(id = "kept_history", profileId = sibling)),
                profileOperations = listOf(ProfileOperation(retired, "Delete", ProfileOperationKind.DELETE,
                    affectedTabIds = listOf("kept_history")))))
        }
    }

    @Test fun aSuccessfulNativeReturnStillRequiresExactLiveAbsence() {
        var calls = 0
        val snapshot = BrowserSnapshot(retiredProfileIds = setOf(retired))
        assertThrows(IllegalStateException::class.java) {
            ProfileRetirements.removeExact(retired, { setOf(retired, unknown) }) { calls++; true }
        }
        assertEquals(1, calls)
        assertEquals(setOf(retired), snapshot.retiredProfileIds)
    }

    @Test fun migrationOwnsItsRetirementSet() {
        val input = mutableSetOf(retired)
        val snapshot = ProfileRetirements.migrate(BrowserSnapshot(retiredProfileIds = input))
        input.clear()
        input += unknown
        assertEquals(setOf(retired), snapshot.retiredProfileIds)
    }

    @Test fun staleAndCoalescedSnapshotsKeepAcceptedAndDurableRetirements() {
        val ledger = ProfileRetirementLedger()
        ledger.restored(setOf(retired))
        val olderSnapshot = BrowserSnapshot(settings = BrowserSettings(language = "en"))
        val acceptedIds = mutableSetOf(unknown)
        val newer = ledger.capture(olderSnapshot.copy(retiredProfileIds = acceptedIds))
        acceptedIds.clear()
        assertEquals(setOf(retired, unknown), newer.retiredProfileIds)
        // A newly submitted older snapshot cannot erase an already accepted ID.
        val coalesced = ledger.capture(olderSnapshot)
        assertEquals(setOf(retired, unknown), coalesced.retiredProfileIds)
        assertEquals("en", coalesced.settings.language)
        assertTrue(coalesced.profileOperations.isEmpty())
    }

    @Test fun twoAcceptedDeletesKeepTheirOrderedCheckpointAndDurabilityBoundaries() {
        val ledger = ProfileRetirementLedger()
        val deleteA = ProfileOperation(retired, "First deletion", ProfileOperationKind.DELETE)
        val deleteB = ProfileOperation(sibling, "Second deletion", ProfileOperationKind.DELETE)
        val first = ledger.capture(BrowserSnapshot(
            profiles = listOf(BrowserProfile(), BrowserProfile(sibling), BrowserProfile(unknown)),
            tabs = listOf(BrowserTab(id = "still_live", profileId = sibling)), profileOperations = listOf(deleteA)))
        val second = ledger.capture(BrowserSnapshot(profiles = listOf(BrowserProfile(), BrowserProfile(unknown)),
            profileOperations = listOf(deleteA, deleteB)))

        // This is an older owned write, not a new submission restoring an accepted retired ID.
        val checkpointA = ledger.prepareWrite(first)
        assertEquals(setOf(retired), checkpointA.retiredProfileIds)
        assertEquals(sibling, checkpointA.tabs.single().profileId)
        ledger.written(checkpointA)
        val checkpointB = ledger.prepareWrite(second)
        assertEquals(setOf(retired, sibling), checkpointB.retiredProfileIds)
        ledger.written(checkpointB)
        assertEquals(setOf(DEFAULT_PROFILE, unknown), checkpointB.profiles.map { it.id }.toSet())

        assertThrows(IllegalArgumentException::class.java) { ledger.prepareWrite(first) }
        assertThrows(IllegalArgumentException::class.java) { ledger.capture(first) }
        assertEquals(setOf(retired, sibling), ledger.prepareWrite(BrowserSnapshot()).retiredProfileIds)
    }

    @Test fun aPreparedButUnwrittenCheckpointDoesNotBecomeDurableAuthority() {
        val ledger = ProfileRetirementLedger()
        ledger.restored(setOf(retired))
        val pending = ledger.capture(BrowserSnapshot(retiredProfileIds = setOf(sibling)))
        assertEquals(setOf(retired, sibling), ledger.prepareWrite(pending).retiredProfileIds)
        // A failed atomic write does not call written(). Existing disk authority is unchanged.
        assertEquals(setOf(retired), ledger.prepareWrite(BrowserSnapshot()).retiredProfileIds)
        assertThrows(IllegalArgumentException::class.java) {
            ledger.capture(BrowserSnapshot(profiles = listOf(BrowserProfile(sibling))))
        }
        val retry = ledger.capture(BrowserSnapshot())
        ledger.written(ledger.prepareWrite(retry))
        assertEquals(setOf(retired, sibling), ledger.prepareWrite(BrowserSnapshot()).retiredProfileIds)
    }

    @Test fun authenticatedColdAuthorityRejectsTheWholeConflictingProposalBeforeReservation() {
        val ledger = ProfileRetirementLedger()
        ledger.restored(setOf(retired))
        assertThrows(IllegalArgumentException::class.java) {
            ledger.capture(BrowserSnapshot(profiles = listOf(BrowserProfile(retired)),
                retiredProfileIds = setOf(sibling)))
        }
        val legitimate = ledger.capture(BrowserSnapshot(profiles = listOf(BrowserProfile(), BrowserProfile(sibling))))
        assertEquals(setOf(retired), legitimate.retiredProfileIds)
        assertTrue(sibling in legitimate.profiles.map { it.id })
    }

    @Test fun anOldWriterCannotRestoreAProfileWithAnAcceptedRetiredId() {
        val ledger = ProfileRetirementLedger()
        ledger.capture(BrowserSnapshot(profileOperations = listOf(
            ProfileOperation(retired, "Owned delete", ProfileOperationKind.DELETE))))
        assertThrows(IllegalArgumentException::class.java) {
            ledger.capture(BrowserSnapshot(profiles = listOf(BrowserProfile(retired)),
                tabs = listOf(BrowserTab(profileId = retired))))
        }
        assertEquals(setOf(retired), ledger.capture(BrowserSnapshot()).retiredProfileIds)
    }

    @Test fun rejectedMalformedSnapshotsCannotAuthorizeADeletionInALaterValidSave() {
        val deletion = ProfileOperation(retired, "Malformed request", ProfileOperationKind.DELETE)
        val invalid = listOf(
            BrowserSnapshot(profileOperations = listOf(deletion.copy(token = "invalid token"))),
            BrowserSnapshot(profileOperations = listOf(deletion.copy(affectedTabIds = listOf("../history")))),
            BrowserSnapshot(tabs = listOf(BrowserTab(id = "owned_elsewhere", profileId = sibling)),
                profileOperations = listOf(deletion.copy(affectedTabIds = listOf("owned_elsewhere")))),
            BrowserSnapshot(profileOperations = listOf(deletion, deletion.copy(token = "another_token"))),
            BrowserSnapshot(profileOperations = listOf(deletion, deletion.copy(profileId = unknown))),
            BrowserSnapshot(profiles = listOf(BrowserProfile(sibling), BrowserProfile(sibling)),
                profileOperations = listOf(deletion)),
            BrowserSnapshot(tabs = listOf(BrowserTab(id = "same_tab"), BrowserTab(id = "same_tab")),
                profileOperations = listOf(deletion)),
        )
        invalid.forEach { snapshot ->
            val ledger = ProfileRetirementLedger()
            assertThrows(IllegalArgumentException::class.java) { ledger.capture(snapshot) }
            assertTrue("Rejected input must not poison a later unrelated checkpoint",
                ledger.capture(BrowserSnapshot()).retiredProfileIds.isEmpty())
        }
    }
}
