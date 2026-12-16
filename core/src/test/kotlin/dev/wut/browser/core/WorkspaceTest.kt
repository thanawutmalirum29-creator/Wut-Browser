package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

class WorkspaceTest {
    private val a = BrowserProfile(id = "a", lastUrl = TEST_URL)
    private val b = BrowserProfile(id = "b", lastUrl = WOLVESVILLE_URL, cloud = CloudTarget.Auto)
    private val space = Workspace("Games", listOf("b", "a"), 1, .35f, .6f)
    private val tab = BrowserTab(profileId = "a", url = "https://example.com/live")

    @Test fun preserveLiveDocumentAndReopenMissingProfileInSavedOrder() {
        val popup = tab.copy(id = "popup", openerTabId = tab.id)
        val panes = requireNotNull(space.resolve(listOf(popup, tab), listOf(a, b)))
        assertSame(tab, panes[space.focus])
        assertEquals(listOf("b", "a"), panes.map { it.profileId })
        assertEquals(CloudTarget.Auto, panes.first().cloud)
        assertEquals(WOLVESVILLE_URL, panes.first().url)
        assertTrue(panes.first().isGame)
        val reopened = requireNotNull(space.resolve(panes, listOf(a, b)))
        assertSame(panes.first(), reopened.first())
    }

    @Test fun refuseMissingAmbiguousAndMismatchedSessions() {
        assertNull(space.resolve(listOf(tab), listOf(a, BrowserProfile())))
        assertNull(space.resolve(listOf(tab, tab.copy(id = "copy")), listOf(a, b)))
        assertNull(space.resolve(listOf(tab.copy(cloud = CloudTarget.Auto)), listOf(a, b)))
        assertThrows(IllegalArgumentException::class.java) { space.copy(profiles = listOf("a", "a")) }
        assertThrows(IllegalArgumentException::class.java) { space.copy(rows = Float.NaN) }
    }

    @Test fun retiringProfileDropsOnlyItsPaneAndNeverResurrectsIt() {
        val single = requireNotNull(space.without("b"))
        assertEquals(listOf("a"), single.profiles)
        assertEquals(0, single.focus)
        assertNull(single.without("a"))
        val snapshot = BrowserSnapshot(profiles = listOf(a), workspaces = listOf(space), retiredProfileIds = setOf("b"))
        assertThrows(IllegalArgumentException::class.java) { ProfileRetirements.recordedIds(snapshot) }
        assertEquals(setOf("b"), ProfileRetirements.recordedIds(snapshot.copy(workspaces = listOf(single))))
    }

    @Test fun prioritizeSelectedPaneOnlyWhenSmartSplitIsEnabled() {
        val settings = BrowserSettings()
        fun budget(active: Boolean, count: Int, pressure: PressureLevel = PressureLevel.NORMAL,
                   config: BrowserSettings = settings) = ResourcePolicy.paneBudget(config, active, count, pressure)
        assertEquals(0, budget(false, 1))
        assertEquals(0, budget(true, 4, PressureLevel.ELEVATED))
        assertEquals(1, budget(false, 2))
        assertEquals(2, budget(false, 2, PressureLevel.ELEVATED))
        assertEquals(2, budget(false, 3))
        assertEquals(0, budget(false, 4, config = settings.copy(smartResources = false)))
        assertEquals(0, budget(false, 4, config = settings.copy(smartMultiScreen = false)))
    }
}
