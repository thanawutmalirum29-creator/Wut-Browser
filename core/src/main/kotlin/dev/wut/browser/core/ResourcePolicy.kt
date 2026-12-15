package dev.wut.browser.core

enum class MemoryPressure { NONE, MODERATE, CRITICAL }

/** Runtime-independent scheduling order. Visibility and lifecycle protection are separate. */
enum class TabPriority { CONTROLLED, VISIBLE, KEEP_RUNNING, ESSENTIAL, IDLE }

data class ResourceDecision(val tabId: String, val target: TabLifecycle, val reason: String)

/** Pure, bounded decisions. The engine must repeat protection checks immediately before applying. */
object ResourcePolicy {
    fun priority(controlled: Boolean, visible: Boolean, keepAlive: Boolean, essential: Boolean): TabPriority = when {
        controlled -> TabPriority.CONTROLLED
        visible -> TabPriority.VISIBLE
        keepAlive -> TabPriority.KEEP_RUNNING
        essential -> TabPriority.ESSENTIAL
        else -> TabPriority.IDLE
    }

    /** Only automatic drawing hints have a per-pane budget. Retain the selected pane's full
     * allowance and leave manual limits, site opt-in and per-view audio choices alone. */
    fun drawingPressure(pressure: PressureLevel, priority: TabPriority): PressureLevel = maxOf(pressure,
        when (priority) {
            TabPriority.CONTROLLED -> PressureLevel.NORMAL
            TabPriority.VISIBLE, TabPriority.KEEP_RUNNING -> PressureLevel.ELEVATED
            TabPriority.ESSENTIAL, TabPriority.IDLE -> PressureLevel.CONSTRAINED
        })

    fun lightweight(settings: BrowserSettings, state: AdaptivePerformanceState): Boolean =
        settings.performanceMode == PerformanceMode.ECO ||
            (settings.performanceMode == PerformanceMode.AUTO && PressureTracker.baseResidentCap(state.metrics) == 1)

    fun guidance(settings: BrowserSettings, state: AdaptivePerformanceState): ResourceGuidance {
        val base = PressureTracker.baseResidentCap(state.metrics)
        val requested = when (settings.performanceMode) {
            PerformanceMode.AUTO -> state.recommendedResidentCap
            PerformanceMode.ECO -> 1
            PerformanceMode.BALANCED -> minOf(base, 4)
            PerformanceMode.PERFORMANCE -> (base + 2).coerceIn(2, 10)
            PerformanceMode.CUSTOM -> settings.customResidentCap.coerceAtLeast(1)
        }
        val cap = when (state.pressure) {
            PressureLevel.NORMAL -> requested
            PressureLevel.ELEVATED -> minOf(requested, 4)
            PressureLevel.CONSTRAINED -> minOf(requested, 2)
            PressureLevel.CRITICAL -> 1
        }.coerceAtLeast(1)
        // The split picker can show any number of tabs. This value determines
        // only when to ask for consent to exceed the device recommendation.
        val paneBudget = if (cap >= 4) 4 else if (cap >= 2) 2 else 1
        return ResourceGuidance(
            residentCap = cap,
            maxVisiblePanes = minOf(paneBudget, state.suggestedMaxVisiblePanes.coerceIn(1, 4)),
            reduceBrowserEffects = settings.reduceBrowserEffects || lightweight(settings, state) ||
                state.metrics.isLowRamDevice == true || state.pressure != PressureLevel.NORMAL,
            reason = "${settings.performanceMode.name} resident budget $cap; ${state.pressure.name} pressure",
        )
    }

    fun residentCap(settings: BrowserSettings, state: AdaptivePerformanceState): Int = guidance(settings, state).residentCap
    fun splitLimit(settings: BrowserSettings, state: AdaptivePerformanceState): Int = guidance(settings, state).maxVisiblePanes

    /**
     * At most one lifecycle action per call, LRU within each priority. A cap is a budget, not permission
     * to discard a visible/active/game session. Protected tabs may legitimately exceed the cap.
     */
    fun planAdaptive(
        tabs: List<BrowserTab>,
        visibleIds: Set<String>,
        settings: BrowserSettings,
        state: AdaptivePerformanceState,
        nowMillis: Long,
        residentIds: Set<String>? = null,
        resumableIds: Set<String>? = null,
        approvedResidents: Int = 0,
    ): List<ResourceDecision> {
        val resident = residentIds ?: tabs.filter {
            it.state in setOf(TabLifecycle.Active, TabLifecycle.Background, TabLifecycle.Suspended)
        }.map { it.id }.toSet()
        val critical = state.pressure == PressureLevel.CRITICAL
        // Extra live tabs were explicitly requested. Revisit that choice under pressure.
        val cap = maxOf(residentCap(settings, state), if (state.pressure == PressureLevel.NORMAL) approvedResidents else 0)
        // The view registry caps real work. Never sort a potentially large saved tab list
        // on the UI thread, and never consider a remote session or either end of a popup.
        val openers = tabs.mapNotNullTo(mutableSetOf()) { it.openerTabId }
        val ordinary = tabs.asSequence().filter {
            it.id in resident && it.id !in visibleIds && !it.isGame && it.cloud == null &&
                it.openerTabId == null && it.id !in openers &&
                (it.state == TabLifecycle.Background || it.state == TabLifecycle.Suspended ||
                    it.state == TabLifecycle.Disconnected)
        }
        fun backgroundPriority(tab: BrowserTab) = priority(false, false, tab.keepAlive, tab.pinned)
        fun idle(tab: BrowserTab) = (nowMillis - tab.lastSelectedAt).coerceAtLeast(0)
        val evictAfter = when (state.pressure) {
            PressureLevel.CRITICAL -> 5_000L
            PressureLevel.CONSTRAINED -> 10_000L
            else -> 20_000L
        }
        if (resident.size > cap || critical) {
            val victim = ordinary.filter { (critical || (!it.keepAlive && !it.pinned)) && idle(it) >= evictAfter }
                .minWithOrNull(compareByDescending<BrowserTab> { backgroundPriority(it) }.thenBy { it.lastSelectedAt })
            if (victim != null) {
                val reason = when {
                    critical && (victim.keepAlive || victim.pinned) -> "Critical system pressure: reclaimed ordinary background tab despite pin/keep-running preference; game sessions protected"
                    critical -> "Critical system pressure: reclaimed ordinary background tab; game sessions protected"
                    else -> "Resident WebView budget exceeded: reclaimed least-recently-used ordinary background tab"
                }
                return listOf(ResourceDecision(victim.id, TabLifecycle.Unloaded, reason))
            }
        }
        val pauseAfter = when {
            lightweight(settings, state) -> 15_000L
            settings.performanceMode == PerformanceMode.BALANCED || settings.performanceMode == PerformanceMode.AUTO -> 300_000L
            else -> Long.MAX_VALUE
        }
        val pauseCandidate = ordinary.filter {
            it.state == TabLifecycle.Background && !it.keepAlive && !it.pinned &&
                ((pauseAfter != Long.MAX_VALUE && idle(it) >= pauseAfter) ||
                    (state.pressure >= PressureLevel.CONSTRAINED && idle(it) >= 30_000L))
        }.minByOrNull { it.lastSelectedAt }
        if (pauseCandidate != null) return listOf(ResourceDecision(pauseCandidate.id, TabLifecycle.Suspended,
            "Idle ordinary background tab; per-view onPause is not a guarantee that JavaScript or sockets stop"))

        // Gradual recovery resumes only an already resident suspended view. Never reload Unloaded.
        if (state.pressure == PressureLevel.NORMAL && resident.size <= cap && settings.performanceMode != PerformanceMode.ECO) {
            val candidate = ordinary.filter { it.state == TabLifecycle.Suspended && (resumableIds == null || it.id in resumableIds) &&
                (it.keepAlive || it.pinned || settings.performanceMode in setOf(PerformanceMode.PERFORMANCE, PerformanceMode.CUSTOM) || idle(it) < pauseAfter) }
                .minWithOrNull(compareBy<BrowserTab> { backgroundPriority(it) }.thenByDescending { it.lastSelectedAt })
            if (candidate != null) return listOf(ResourceDecision(candidate.id, TabLifecycle.Background,
                "Pressure recovered: resumed one existing background WebView without reloading"))
        }
        return emptyList()
    }

    /** Compatibility facade for existing callers; new code should pass measured adaptive state. */
    fun plan(
        tabs: List<BrowserTab>,
        visibleIds: Set<String>,
        mode: PerformanceMode,
        nowMillis: Long,
        pressure: MemoryPressure = MemoryPressure.NONE,
    ): List<ResourceDecision> = planAdaptive(tabs, visibleIds, BrowserSettings(performanceMode = mode),
        AdaptivePerformanceState(pressure = when (pressure) {
            MemoryPressure.NONE -> PressureLevel.NORMAL
            MemoryPressure.MODERATE -> PressureLevel.CONSTRAINED
            MemoryPressure.CRITICAL -> PressureLevel.CRITICAL
        }), nowMillis)
}
