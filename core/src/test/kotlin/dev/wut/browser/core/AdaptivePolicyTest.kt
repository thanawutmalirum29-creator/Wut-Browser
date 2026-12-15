package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

class AdaptivePolicyTest {
    private val custom = BrowserSettings(performanceMode = PerformanceMode.CUSTOM, customResidentCap = 8)
    private val normal = AdaptivePerformanceState(recommendedResidentCap = 4, suggestedMaxVisiblePanes = 4)
    private fun ordinary(id: String, selectedAt: Long = 0, state: TabLifecycle = TabLifecycle.Background) =
        BrowserTab(id = id, url = TEST_URL, state = state, lastSelectedAt = selectedAt)

    @Test fun `known games default to session protection without trusting lookalike domains`() {
        assertTrue(BrowserTab().isGame)
        assertTrue(isKnownGameUrl("https://wolvesville.com/?play"))
        assertTrue(isKnownGameUrl("https://WWW.WOLVESVILLE.COM/?play"))
        assertTrue(isKnownGameUrl("https://app.wolvesville.com/"))
        listOf(TEST_URL, "https://wolvesville.com.evil.example/", "https://evilwolvesville.com/",
            "https://wolvesville.com@evil.example/", "http://wolvesville.com/", "javascript:alert(1)").forEach {
            assertFalse(it, isKnownGameUrl(it))
        }
        assertFalse(BrowserTab(url = TEST_URL).isGame)
        assertTrue(BrowserTab(url = TEST_URL, isGame = true).isGame)
        assertEquals("th", BrowserSettings().language)
        assertEquals(PerformanceMode.AUTO, BrowserSettings().performanceMode)
        assertEquals(FullscreenMode.ASK, BrowserSettings().fullscreenMode)
    }

    @Test fun `critical pressure may reclaim ordinary pinned preferences but never a game or visible tab`() {
        val tabs = listOf(
            ordinary("visible").copy(pinned = true),
            ordinary("active", state = TabLifecycle.Active),
            ordinary("game").copy(isGame = true),
            ordinary("pinned").copy(pinned = true),
            ordinary("keep", selectedAt = 1_000).copy(keepAlive = true),
        )
        val critical = normal.copy(pressure = PressureLevel.CRITICAL)
        val decisions = ResourcePolicy.planAdaptive(tabs, setOf("visible"), custom, critical, 100_000)
        assertEquals(1, decisions.size)
        assertEquals("pinned", decisions.single().tabId)
        assertEquals(TabLifecycle.Unloaded, decisions.single().target)
        assertTrue(decisions.single().reason.contains("despite pin/keep-running preference"))
        assertTrue(ResourcePolicy.planAdaptive(tabs.take(3), setOf("visible"), custom, critical, 100_000).isEmpty())
        val keepOnly = ResourcePolicy.planAdaptive(listOf(tabs.last()), emptySet(), custom, critical, 100_000)
        assertEquals("keep", keepOnly.single().tabId)
    }

    @Test fun `ordinary pin and keep preferences survive noncritical pressure even over budget`() {
        val tabs = listOf(ordinary("pinned").copy(pinned = true), ordinary("keep").copy(keepAlive = true))
        val one = custom.copy(customResidentCap = 1)
        for (level in listOf(PressureLevel.NORMAL, PressureLevel.ELEVATED, PressureLevel.CONSTRAINED)) {
            assertTrue(ResourcePolicy.planAdaptive(tabs, emptySet(), one, normal.copy(pressure = level), 1_000_000).isEmpty())
        }
    }

    @Test fun `custom eight preserves eight ordinary residents and reducing cap reclaims LRU one at a time`() {
        val tabs = (0 until 8).map { ordinary("tab-$it", selectedAt = it * 1_000L) }
        assertTrue(ResourcePolicy.planAdaptive(tabs, emptySet(), custom, normal, 1_000_000).isEmpty())
        val decisions = ResourcePolicy.planAdaptive(tabs, emptySet(), custom.copy(customResidentCap = 4), normal, 1_000_000)
        assertEquals(listOf(ResourceDecision("tab-0", TabLifecycle.Unloaded,
            "Resident WebView budget exceeded: reclaimed least-recently-used ordinary background tab")), decisions)
        val after = tabs.map { if (it.id == "tab-0") it.copy(state = TabLifecycle.Unloaded) else it }
        assertEquals("tab-1", ResourcePolicy.planAdaptive(after, emptySet(), custom.copy(customResidentCap = 4), normal, 1_000_000).single().tabId)
    }

    @Test fun `resident identity set excludes metadata only tabs from memory reclamation`() {
        val tabs = listOf(ordinary("metadata-only"), ordinary("real", 1_000), ordinary("future", 200_000))
        val actualResidents = setOf("real", "future")
        val decisions = ResourcePolicy.planAdaptive(tabs, emptySet(), custom, normal.copy(pressure = PressureLevel.CRITICAL), 100_000,
            residentIds = actualResidents)
        assertEquals("real", decisions.single().tabId)
        assertTrue(ResourcePolicy.planAdaptive(tabs, emptySet(), custom, normal.copy(pressure = PressureLevel.CRITICAL), 100_000,
            residentIds = setOf("future")).isEmpty())
    }

    @Test fun `recovery resumes one existing automatically paused view and leaves manual pause and unloaded tabs alone`() {
        val tabs = listOf(
            ordinary("auto-old", 1_000, TabLifecycle.Suspended),
            ordinary("auto-new", 2_000, TabLifecycle.Suspended),
            ordinary("manual", 3_000, TabLifecycle.Suspended),
            ordinary("unloaded", 4_000, TabLifecycle.Unloaded),
        )
        val resumable = setOf("auto-old", "auto-new", "unloaded")
        val decisions = ResourcePolicy.planAdaptive(tabs, emptySet(), custom, normal, 100_000, resumableIds = resumable)
        assertEquals(1, decisions.size)
        assertEquals("auto-new", decisions.single().tabId)
        assertEquals(TabLifecycle.Background, decisions.single().target)
        assertTrue(ResourcePolicy.planAdaptive(tabs, emptySet(), custom, normal, 100_000, resumableIds = emptySet()).isEmpty())
        assertTrue(ResourcePolicy.planAdaptive(tabs, emptySet(), custom, normal.copy(pressure = PressureLevel.ELEVATED), 100_000,
            resumableIds = resumable).isEmpty())
    }

    @Test fun `low RAM auto and eco reduce UI work and pause only ordinary idle pages`() {
        val small = PressureTracker().update(DeviceMetrics(totalMemoryBytes = 2L * 1024 * 1024 * 1024))
        val reportedLowRam = PressureTracker().update(DeviceMetrics(
            totalMemoryBytes = 8L * 1024 * 1024 * 1024, isLowRamDevice = true))
        val threeGiB = PressureTracker().update(DeviceMetrics(totalMemoryBytes = 3L * 1024 * 1024 * 1024))
        val auto = BrowserSettings()
        assertEquals(1, ResourcePolicy.residentCap(auto, small))
        assertTrue(ResourcePolicy.guidance(auto, small).reduceBrowserEffects)
        assertTrue(ResourcePolicy.lightweight(auto, small))
        assertTrue("Android's low-RAM classification also selects the conservative path",
            ResourcePolicy.lightweight(auto, reportedLowRam))
        assertEquals(1, ResourcePolicy.residentCap(auto, reportedLowRam))
        assertFalse("The measured-memory threshold is below three GiB", ResourcePolicy.lightweight(auto, threeGiB))
        assertFalse(ResourcePolicy.lightweight(auto, normal))
        assertEquals(1, ResourcePolicy.residentCap(auto.copy(performanceMode = PerformanceMode.ECO), normal))
        val tabs = listOf(ordinary("game").copy(isGame = true), ordinary("page"))
        assertTrue(ResourcePolicy.planAdaptive(tabs, emptySet(), auto, small, 14_999, approvedResidents = 2).isEmpty())
        val action = ResourcePolicy.planAdaptive(tabs, emptySet(), auto, small, 15_000, approvedResidents = 2).single()
        assertEquals("page", action.tabId)
        assertEquals(TabLifecycle.Suspended, action.target)
    }

    @Test fun `acceptance keeps extra tabs live under normal conditions until pressure warrants reclaim`() {
        val tabs = (1..33).map { ordinary("page-$it") }.mapIndexed { index, tab ->
            when (index) {
                0 -> tab.copy(isGame = true)
                1 -> tab.copy(state = TabLifecycle.Active)
                else -> tab
            }
        }
        val visible = setOf("page-3")
        val one = custom.copy(customResidentCap = 1)
        assertTrue(ResourcePolicy.planAdaptive(tabs, visible, one, normal, 90_000, approvedResidents = 33).isEmpty())
        for (pressure in listOf(PressureLevel.ELEVATED, PressureLevel.CONSTRAINED, PressureLevel.CRITICAL)) {
            val decision = ResourcePolicy.planAdaptive(tabs, visible, one, normal.copy(pressure = pressure),
                90_000, approvedResidents = 33).single()
            assertEquals("Pressure may reclaim only the first ordinary unprotected resident", "page-4", decision.tabId)
            assertEquals(TabLifecycle.Unloaded, decision.target)
            assertTrue(ResourcePolicy.planAdaptive(tabs.take(3), visible, one, normal.copy(pressure = pressure),
                90_000, approvedResidents = 33).isEmpty())
        }
    }

    @Test fun `guidance clamps custom requests under measured pressure and only adjusts browser effects`() {
        assertEquals(8, ResourcePolicy.residentCap(custom, normal))
        assertEquals(4, ResourcePolicy.splitLimit(custom, normal))
        assertFalse(ResourcePolicy.guidance(custom, normal).reduceBrowserEffects)
        assertEquals(4, ResourcePolicy.residentCap(custom, normal.copy(pressure = PressureLevel.ELEVATED)))
        assertEquals(2, ResourcePolicy.residentCap(custom, normal.copy(pressure = PressureLevel.CONSTRAINED)))
        val critical = normal.copy(pressure = PressureLevel.CRITICAL, suggestedMaxVisiblePanes = 1)
        assertEquals(1, ResourcePolicy.residentCap(custom, critical))
        assertEquals(1, ResourcePolicy.splitLimit(custom, critical))
        assertTrue(ResourcePolicy.guidance(custom, critical).reduceBrowserEffects)
        assertTrue(ResourcePolicy.guidance(custom.copy(reduceBrowserEffects = true), normal).reduceBrowserEffects)
        assertEquals(1, ResourcePolicy.residentCap(custom.copy(customResidentCap = -20), normal))
        assertEquals(100, ResourcePolicy.residentCap(custom.copy(customResidentCap = 100), normal))
    }

    @Test fun `a large custom budget remains intact across pressure and recovery`() {
        val settings = custom.copy(customResidentCap = 137)
        val tabs = List(40) { ordinary("resident-$it") }
        val pressure = normal.copy(pressure = PressureLevel.CONSTRAINED)
        assertTrue(ResourcePolicy.planAdaptive(tabs, emptySet(), settings, normal, 100_000).isEmpty())
        assertEquals(2, ResourcePolicy.residentCap(settings, pressure))
        assertEquals(TabLifecycle.Unloaded, ResourcePolicy.planAdaptive(tabs, emptySet(), settings, pressure, 100_000).single().target)
        assertTrue(ResourcePolicy.planAdaptive(tabs, tabs.map { it.id }.toSet(), settings, pressure, 100_000).isEmpty())
        assertEquals(137, ResourcePolicy.residentCap(settings, normal))
    }

    @Test fun `critical reclamation exhausts idle residents before pinned and keep running`() {
        val critical = normal.copy(pressure = PressureLevel.CRITICAL)
        val protected = listOf(ordinary("game").copy(isGame = true), ordinary("opener"),
            ordinary("popup").copy(openerTabId = "opener"), ordinary("remote").copy(cloud = CloudTarget.Auto),
            ordinary("visible"), ordinary("input", state = TabLifecycle.Active))
        val idle = ordinary("idle", selectedAt = 20_000)
        val pin = ordinary("pinned", selectedAt = 10_000).copy(pinned = true)
        val keep = ordinary("keep").copy(keepAlive = true)
        fun next(vararg rows: BrowserTab) = ResourcePolicy.planAdaptive(protected + rows, setOf("visible"),
            custom, critical, 100_000).singleOrNull()?.tabId
        assertEquals("idle", next(keep, pin, ordinary("newer", 30_000), idle))
        assertEquals("pinned", next(keep, pin))
        assertEquals("keep", next(keep))
        assertNull(next())
    }

    @Test fun `recovery gives a kept resident priority without undoing a manual suspension`() {
        val keep = ordinary("keep", 1, TabLifecycle.Suspended).copy(keepAlive = true)
        val others = listOf(ordinary("recent", 90_000, TabLifecycle.Suspended),
            ordinary("manual", 95_000, TabLifecycle.Suspended).copy(keepAlive = true))
        val next = ResourcePolicy.planAdaptive(others + keep, emptySet(), custom, normal, 100_000,
            resumableIds = setOf("keep", "recent"))
        assertEquals("keep", next.single().tabId)
        assertEquals(TabLifecycle.Background, next.single().target)
    }

    @Test fun `automatic drawing budgets prioritize controlled and visible panes and never override heat limits`() {
        val tiers = listOf(ResourcePolicy.priority(true, true, true, true), ResourcePolicy.priority(false, true, true, true),
            ResourcePolicy.priority(false, false, true, true), ResourcePolicy.priority(false, false, false, true),
            ResourcePolicy.priority(false, false, false, false))
        assertEquals(TabPriority.entries, tiers)
        fun requests(pressure: PressureLevel) = tiers.map { tier ->
            LocalQuality(LocalPreset.AUTO).resolve(ResourcePolicy.drawingPressure(pressure, tier),
                tier > TabPriority.VISIBLE, tier == TabPriority.KEEP_RUNNING).fps
        }
        assertEquals(listOf(60, 30, 30, 15, 15), requests(PressureLevel.NORMAL))
        assertEquals(listOf(5, 5, 5, 5, 5), requests(PressureLevel.CRITICAL))
    }
}
