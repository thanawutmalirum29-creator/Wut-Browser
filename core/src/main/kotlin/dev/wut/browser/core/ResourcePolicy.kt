package dev.wut.browser.core

enum class MemoryPressure { NONE, MODERATE, CRITICAL }

data class ResourceDecision(val tabId: String, val target: TabLifecycle, val reason: String)

/**
 * Pure policy. The adapter must still apply each decision on the Android main thread.
 * Suspended means WebView.onPause; it is NOT a guarantee that JavaScript or sockets stop.
 */
object ResourcePolicy {
    fun plan(
        tabs: List<BrowserTab>,
        visibleIds: Set<String>,
        mode: PerformanceMode,
        nowMillis: Long,
        pressure: MemoryPressure = MemoryPressure.NONE,
    ): List<ResourceDecision> {
        val pauseAfter = when (mode) {
            PerformanceMode.ECO -> 60_000L
            PerformanceMode.BALANCED -> 300_000L
            PerformanceMode.PERFORMANCE -> Long.MAX_VALUE
        }
        return tabs.mapNotNull { tab ->
            if (tab.id in visibleIds || tab.keepAlive || tab.pinned || tab.state == TabLifecycle.Active ||
                tab.state == TabLifecycle.Unloaded || tab.state == TabLifecycle.Disconnected
            ) return@mapNotNull null
            val idle = (nowMillis - tab.lastSelectedAt).coerceAtLeast(0L)
            when {
                pressure == MemoryPressure.CRITICAL && idle >= 30_000L ->
                    ResourceDecision(tab.id, TabLifecycle.Unloaded, "Critical memory pressure; idle unprotected tab")
                tab.state == TabLifecycle.Background && (idle >= pauseAfter ||
                    (pressure == MemoryPressure.MODERATE && idle >= 60_000L)) ->
                    ResourceDecision(tab.id, TabLifecycle.Suspended, "Idle background tab; WebView.onPause only")
                else -> null
            }
        }
    }
}
