package dev.wut.browser.core

/** Authorization survives independently of a provider's live in-memory deletion result. */
object ProfileRetirements {
    private fun validIdentifier(id: String): Boolean = id.matches(Regex("[A-Za-z0-9_-]{1,120}"))
    fun validId(id: String): Boolean = id != DEFAULT_PROFILE && validIdentifier(id)

    fun validateIds(ids: Set<String>) {
        require(ids.all(::validId)) { "Invalid retired profile identifier" }
    }

    private fun validateReferences(snapshot: BrowserSnapshot, ids: Set<String>) {
        validateIds(ids)
        require(snapshot.profiles.none { it.id in ids } && snapshot.tabs.none { it.profileId in ids } &&
            snapshot.workspaces.none { space -> space.profiles.any { it in ids } }) {
            "Retired profile still has active references"
        }
        require(snapshot.profileOperations.none { it.profileId in ids && it.kind != ProfileOperationKind.DELETE }) {
            "Retirement conflicts with another profile operation"
        }
    }

    /** Encode only an atomic snapshot containing both the intent and removal of its references. */
    fun recordedIds(snapshot: BrowserSnapshot): Set<String> {
        // These are also the session encoder's operation invariants. Validate the whole owned
        // checkpoint before its IDs can enter an accepted, shared retirement ledger.
        require(snapshot.profileOperations.distinctBy { it.profileId }.size == snapshot.profileOperations.size)
        require(snapshot.profileOperations.distinctBy { it.token }.size == snapshot.profileOperations.size)
        require(snapshot.tabs.distinctBy { it.id }.size == snapshot.tabs.size &&
            snapshot.profiles.distinctBy { it.id }.size == snapshot.profiles.size)
        snapshot.profileOperations.forEach { operation ->
            require(validIdentifier(operation.profileId) && validIdentifier(operation.token))
            require(operation.kind != ProfileOperationKind.DELETE || operation.profileId != DEFAULT_PROFILE)
            require(operation.affectedTabIds.all(::validIdentifier))
            require(snapshot.tabs.none { it.id in operation.affectedTabIds && it.profileId != operation.profileId }) {
                "Cleanup references another profile's history"
            }
        }
        val ids = snapshot.retiredProfileIds.toSet() + snapshot.profileOperations
            .filter { it.kind == ProfileOperationKind.DELETE }.map { it.profileId }
        validateReferences(snapshot, ids)
        return ids
    }

    /** Promote only surviving exact-ID authorization from older snapshots or the legacy journal. */
    fun migrate(snapshot: BrowserSnapshot, legacyDeleteIds: Set<String> = emptySet()): BrowserSnapshot {
        validateReferences(snapshot, snapshot.retiredProfileIds)
        validateIds(legacyDeleteIds)
        val operations = snapshot.profileOperations.toMutableList()
        legacyDeleteIds.forEach { id ->
            val existing = operations.firstOrNull { it.profileId == id }
            require(existing == null || existing.kind == ProfileOperationKind.DELETE) { "Conflicting profile operations" }
            if (existing == null) operations.add(ProfileOperation(id,
                snapshot.profiles.firstOrNull { it.id == id }?.name ?: id, ProfileOperationKind.DELETE))
        }
        operations.indices.forEach { index ->
            val operation = operations[index]
            require(snapshot.tabs.none { it.id in operation.affectedTabIds && it.profileId != operation.profileId }) {
                "Cleanup history identifier belongs to another profile"
            }
            operations[index] = operation.copy(affectedTabIds = (operation.affectedTabIds +
                snapshot.tabs.filter { it.profileId == operation.profileId }.map { it.id }).distinct())
        }
        val retired = snapshot.retiredProfileIds.toSet() + operations
            .filter { it.kind == ProfileOperationKind.DELETE }.map { it.profileId }
        validateIds(retired)
        val remainingTabs = snapshot.tabs.filter { it.profileId !in retired }
        val migrated = snapshot.copy(tabs = remainingTabs,
            profiles = snapshot.profiles.filter { it.id !in retired },
            workspaces = snapshot.workspaces.filter { space -> space.profiles.none { it in retired } },
            selectedTabId = snapshot.selectedTabId?.takeIf { id -> remainingTabs.any { it.id == id } }
                ?: remainingTabs.firstOrNull()?.id,
            profileOperations = operations, retiredProfileIds = retired)
        recordedIds(migrated)
        return migrated
    }

    /** CLEAR completion must not erase newly written data again; DELETE IDs are permanently retired. */
    fun needsNativeAction(operation: ProfileOperation): Boolean =
        operation.kind == ProfileOperationKind.DELETE || !operation.nativeComplete

    /** Never create/load a profile to inspect it, and never infer deletion from an unknown name. */
    fun removeExact(id: String, names: () -> Set<String>, delete: (String) -> Boolean) {
        require(validId(id)) { "Invalid retired profile identifier" }
        if (id !in names()) return
        delete(id)
        check(id !in names()) { "Provider still lists the retired profile" }
        // Even this live absence is not a durable acknowledgement. Keep the recorded ID.
    }
}

/** New submissions preserve accepted IDs; ordered writes preserve their durable predecessors. */
class ProfileRetirementLedger {
    private var accepted: Set<String> = emptySet()
    private var committed: Set<String> = emptySet()

    @Synchronized fun restored(ids: Set<String>) {
        ProfileRetirements.validateIds(ids)
        committed = committed + ids.toSet()
        accepted = accepted + ids.toSet()
    }

    @Synchronized fun capture(snapshot: BrowserSnapshot): BrowserSnapshot {
        val owned = retaining(snapshot, accepted)
        accepted = owned.retiredProfileIds.toSet()
        return owned
    }

    /** A later accepted deletion cannot invalidate an earlier owned checkpoint before it writes. */
    @Synchronized fun prepareWrite(snapshot: BrowserSnapshot): BrowserSnapshot = retaining(snapshot, committed)

    /** Call only after the atomic write succeeds, or use restored() after an authenticated read. */
    @Synchronized fun written(snapshot: BrowserSnapshot) {
        val owned = retaining(snapshot, committed)
        require(owned.retiredProfileIds == snapshot.retiredProfileIds) { "Written snapshot omitted durable retirement authority" }
        committed = owned.retiredProfileIds.toSet()
        accepted = accepted + committed
    }

    private fun retaining(snapshot: BrowserSnapshot, ids: Set<String>): BrowserSnapshot {
        val owned = snapshot.copy(retiredProfileIds = ids + ProfileRetirements.recordedIds(snapshot))
        ProfileRetirements.recordedIds(owned)
        return owned
    }
}
