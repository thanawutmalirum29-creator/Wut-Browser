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
        assertEquals(16, ResourcePolicy.residentCap(custom.copy(customResidentCap = 100), normal))
    }
}
