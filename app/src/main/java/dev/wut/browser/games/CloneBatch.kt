package dev.wut.browser.games

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import java.util.UUID

internal data class BatchResult(val completed: Int, val incomplete: Int? = null)

/** Allocate exactly one data owner per copy. Stop at the first uncertain
 * result. Never retry a potentially successful creation or roll back data. */
internal suspend fun createCopies(count: Int, allocate: suspend (String) -> Int, progress: (Int) -> Unit): BatchResult {
    require(count in 1..16)
    val created = mutableSetOf<Int>()
    repeat(count) {
        currentCoroutineContext().ensureActive()
        val slot = "Wut" + UUID.randomUUID().toString().replace("-", "").take(24)
        val id = try { allocate(slot) }
        catch (e: CancellationException) { throw e }
        catch (_: Exception) { return BatchResult(created.size) }
        if (id in -21473..-1) return BatchResult(created.size, -id)
        if (id !in 1..21473 || !created.add(id)) return BatchResult(created.size)
        progress(created.size)
    }
    return BatchResult(created.size)
}

// Freeze the exact sequence selected in the owner's dialog. AUTO never
// silently creates a managed profile, even when a clone slot is full.
internal suspend fun createProfiles(
    kinds: List<ProfileKind>,
    allocate: suspend (ProfileKind, String) -> Int,
    progress: (Int) -> Unit,
): BatchResult {
    require(kinds.size in 1..16)
    val plan = kinds.toList()
    require(plan.distinct().size == 1 || plan == listOf(ProfileKind.CLONE, ProfileKind.WORK))
    require(plan.count { it == ProfileKind.WORK } <= 1)
    val selected = plan.iterator()
    return createCopies(plan.size, { slot -> allocate(selected.next(), slot) }, progress)
}
