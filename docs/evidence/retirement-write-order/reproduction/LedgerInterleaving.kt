import dev.wut.browser.core.*

fun main() {
    val a = ProfileOperation("owned-a", "A", ProfileOperationKind.DELETE, token = "delete-a")
    val b = ProfileOperation("owned-b", "B", ProfileOperationKind.DELETE, token = "delete-b")
    val afterA = BrowserSnapshot(
        tabs = listOf(BrowserTab(id = "tab-b", profileId = "owned-b")),
        profiles = listOf(BrowserProfile(), BrowserProfile("owned-b", "B")),
        selectedTabId = "tab-b", profileOperations = listOf(a))
    val afterB = afterA.copy(tabs = emptyList(), profiles = listOf(BrowserProfile()),
        selectedTabId = null, profileOperations = listOf(a, b))

    val sequential = ProfileRetirementLedger()
    val sequentialA = sequential.capture(afterA)
    check(sequential.capture(sequentialA).retiredProfileIds == setOf("owned-a"))
    val sequentialB = sequential.capture(afterB)
    check(sequential.capture(sequentialB).retiredProfileIds == setOf("owned-a", "owned-b"))

    val interleaved = ProfileRetirementLedger()
    // SessionStore.save pre-queue capture for deletion A.
    val ownedA = interleaved.capture(afterA)
    // A later main-thread save captures deletion B before A's queued worker recapture.
    val ownedB = interleaved.capture(afterB)
    val error = runCatching { interleaved.capture(ownedA) }.exceptionOrNull()
    check(error is IllegalArgumentException)
    check(error.message == "Retired profile still has active references")
    // The newer valid checkpoint remains accepted despite the preceding rejection.
    check(interleaved.capture(ownedB).retiredProfileIds == setOf("owned-a", "owned-b"))
    check(ownedA.retiredProfileIds == setOf("owned-a"))
    check(ownedA.profiles.any { it.id == "owned-b" })
    println("{\"status\":\"reproduced\",\"sequentialCheckpointsAccepted\":true," +
        "\"olderAcceptedCheckpointRejectedAfterNewerCapture\":true," +
        "\"exceptionClass\":\"${error.javaClass.name}\",\"exceptionMessage\":\"${error.message}\"," +
        "\"newerCheckpointStillAccepted\":true,\"actualSessionStoreOrKeystoreExecuted\":false}")
}
