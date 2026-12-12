package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

class BrowserPolicyTest {
    @Test fun `web addresses normalize to HTTPS and preserve legitimate query`() {
        assertEquals("https://app.wolvesville.com/", UrlPolicy.normalize("app.wolvesville.com/"))
        assertEquals("https://example.org/game?a=1#room", UrlPolicy.normalize(" https://example.org/game?a=1#room "))
        assertEquals("https://example.org", UrlPolicy.origin("https://EXAMPLE.org:443/game"))
        assertEquals("https://example.org:8443", UrlPolicy.origin("https://example.org:8443/game"))
        assertTrue(UrlPolicy.isAllowedNavigation(TEST_URL))
    }

    @Test fun `unsafe schemes credentials and control characters are rejected`() {
        val blocked = listOf("javascript:alert(1)", "data:text/html,hi", "file:///data/data/app", "content://secret",
            "http://example.com", "https://name:password@example.org/", "https://safe.example@evil.example/",
            "intent://login", "about:blank", "https://example.org/\r\nX-Injected:yes", "https://example.org\n",
            "https://example.org:0/", "https://example.org:65536/", "https://", "//evil.example", "https://example.org./")
        blocked.forEach { url -> assertNull(url, UrlPolicy.normalize(url)) }
        assertFalse(UrlPolicy.isAllowedNavigation("example.org"))
    }

    @Test fun `visible active and game tabs cannot be automatically changed under any mode or pressure`() {
        val tabs = listOf(
            BrowserTab(id = "visible", url = TEST_URL, state = TabLifecycle.Background, lastSelectedAt = 0),
            BrowserTab(id = "active", url = TEST_URL, state = TabLifecycle.Active, lastSelectedAt = 0),
            BrowserTab(id = "game", state = TabLifecycle.Background, lastSelectedAt = 0),
        )
        PerformanceMode.entries.forEach { mode -> MemoryPressure.entries.forEach { pressure ->
            assertTrue(ResourcePolicy.plan(tabs, setOf("visible"), mode, 1_000_000, pressure).isEmpty())
        } }
    }

    @Test fun `modes have distinct conservative pause thresholds`() {
        val tab = BrowserTab(id = "background", url = TEST_URL, state = TabLifecycle.Background, lastSelectedAt = 0)
        assertTrue(ResourcePolicy.plan(listOf(tab), emptySet(), PerformanceMode.ECO, 59_999).isEmpty())
        assertEquals(TabLifecycle.Suspended, ResourcePolicy.plan(listOf(tab), emptySet(), PerformanceMode.ECO, 60_000).single().target)
        assertTrue(ResourcePolicy.plan(listOf(tab), emptySet(), PerformanceMode.BALANCED, 299_999).isEmpty())
        assertEquals(TabLifecycle.Suspended, ResourcePolicy.plan(listOf(tab), emptySet(), PerformanceMode.BALANCED, 300_000).single().target)
        assertTrue(ResourcePolicy.plan(listOf(tab), emptySet(), PerformanceMode.PERFORMANCE, 100_000_000).isEmpty())
    }

    @Test fun `critical pressure reclaims just one resident idle ordinary tab`() {
        val tabs = listOf(
            BrowserTab(id = "fresh", url = TEST_URL, state = TabLifecycle.Background, lastSelectedAt = 99_999),
            BrowserTab(id = "old", url = TEST_URL, state = TabLifecycle.Background, lastSelectedAt = 0),
            BrowserTab(id = "paused", url = TEST_URL, state = TabLifecycle.Suspended, lastSelectedAt = 0),
            BrowserTab(id = "crashed", url = TEST_URL, state = TabLifecycle.Disconnected, lastSelectedAt = 0),
            BrowserTab(id = "unloaded", url = TEST_URL, state = TabLifecycle.Unloaded, lastSelectedAt = 0),
        )
        val decisions = ResourcePolicy.plan(tabs, emptySet(), PerformanceMode.PERFORMANCE, 100_000, MemoryPressure.CRITICAL)
        assertEquals(listOf("old"), decisions.map { it.tabId })
        assertTrue(decisions.all { it.target == TabLifecycle.Unloaded })
    }

    @Test fun `clock rollback never gives a negative idle duration eviction`() {
        val tab = BrowserTab(id = "future", url = TEST_URL, state = TabLifecycle.Background, lastSelectedAt = 1_000_000)
        assertTrue(ResourcePolicy.plan(listOf(tab), emptySet(), PerformanceMode.ECO, 10, MemoryPressure.CRITICAL).isEmpty())
    }

    @Test fun `one two four eight tab models survive one hundred selections without replacement`() {
        for (count in listOf(1, 2, 4, 8)) {
            val tabs = (0 until count).map { BrowserTab(id = "tab-$it", url = TEST_URL) }
            val before = tabs.associateBy { it.id }
            var selected: String? = tabs.first().id
            repeat(100) { index ->
                selected = TabOrder.nextId(tabs, selected, if (index % 3 == 0) -1 else 1)
                assertNotNull(selected)
                assertSame(before.getValue(selected!!), tabs.first { it.id == selected })
            }
            assertEquals(count, tabs.map { it.id }.toSet().size)
        }
        // This verifies the pure selection model only; real WebView identity is tested on Android.
    }

    @Test fun `pin ordering and moves are stable within their partition`() {
        val a = BrowserTab(id = "a")
        val b = BrowserTab(id = "b", pinned = true)
        val c = BrowserTab(id = "c")
        val d = BrowserTab(id = "d", pinned = true)
        val sorted = TabOrder.pinnedFirst(listOf(a, b, c, d))
        assertEquals(listOf("b", "d", "a", "c"), sorted.map { it.id })
        assertEquals(listOf("d", "b", "a", "c"), TabOrder.move(sorted, "d", -1).map { it.id })
        assertEquals(sorted, TabOrder.move(sorted, "a", -1))
        assertSame(a, TabOrder.move(sorted, "a", 1).last())
        assertEquals(sorted, TabOrder.move(sorted, "missing", -1))
        assertNull(TabOrder.nextId(emptyList(), null, 1))
    }
}
