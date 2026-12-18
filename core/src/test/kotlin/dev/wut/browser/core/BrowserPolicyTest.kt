package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

class BrowserPolicyTest {
    @Test fun `native receiver accepts only a bare HTTPS origin`() {
        assertEquals("https://192.168.1.20:8341/#wut-native", UrlPolicy.nativeReceiver("https://192.168.1.20:8341/"))
        assertEquals("https://host.lan/#wut-native", UrlPolicy.nativeReceiver("HTTPS://HOST.lan:443"))
        for (url in listOf("localhost", "http://192.168.1.20", "https://appassets.androidplatform.net",
            "https://name@host.lan", "https://host.lan:0", "https://host.lan:", "https://host.lan:99999",
            "https://host.lan/?key", "https://host.lan/#secret", "https://host.lan/path",
            "https://host.lan/../", "file:///tmp")) assertNull(url, UrlPolicy.nativeReceiver(url))
    }

    @Test fun `link upgrades remove the parsed HTTP port without rewriting the URL suffix`() {
        assertEquals("https://example.org/a%2Fb?v=:80#p", UrlPolicy.externalLink("http://example.org:080/a%2Fb?v=:80#p"))
        assertEquals("https://[2001:db8::1]/", UrlPolicy.externalLink("HTTP://[2001:db8::1]:80/"))
        assertEquals("https://[2001:db8::80]?x", UrlPolicy.externalLink("http://[2001:db8::80]?x"))
        assertNull(UrlPolicy.externalLink("http://example.org:/"))
        assertNull(UrlPolicy.externalLink("https://example.org:?q"))
        assertNull(UrlPolicy.externalLink("http://user@example.org:080/"))
    }

    @Test fun `browser role input only opens explicit external web addresses`() {
        assertEquals("https://example.org/game?a=1#room", UrlPolicy.externalLink("http://example.org:80/game?a=1#room"))
        assertEquals("https://example.org/%2F?a=%25#x", UrlPolicy.externalLink("HTTPS://example.org/%2F?a=%25#x"))
        assertEquals("https://example.org:8443/", UrlPolicy.externalLink("https://example.org:8443/"))
        listOf("javascript:alert(1)", "file:///tmp/a", "content://private/a", "intent://example.org",
            "example.org", "http://example.org:8080", "https://user@host/", "https://example.org/\n",
            "https://wut-cloud.invalid/", "https://appassets.androidplatform.net/test/",
            "https://example.org/" + "a".repeat(8192)).forEach { assertNull(UrlPolicy.externalLink(it)) }
    }

    @Test fun `web addresses normalize to HTTPS and preserve legitimate query`() {
        assertEquals("https://app.wolvesville.com/", UrlPolicy.normalize("app.wolvesville.com/"))
        assertEquals("https://example.org/game?a=1#room", UrlPolicy.normalize(" https://example.org/game?a=1#room "))
        assertEquals("https://example.org", UrlPolicy.origin("https://EXAMPLE.org:443/game"))
        assertEquals("https://example.org:8443", UrlPolicy.origin("https://example.org:8443/game"))
        assertTrue(UrlPolicy.isAllowedNavigation(TEST_URL))
    }

    @Test fun `sign-in starts at the game and omits arbitrary redirects and query data`() {
        assertEquals(WOLVESVILLE_URL, UrlPolicy.browserSignInStart("https://www.wolvesville.com/?code=fake#state"))
        assertEquals(WOLVESVILLE_URL, UrlPolicy.browserSignInStart("https://wolvesville.com:443/game"))
        assertEquals("https://game.example:8443/", UrlPolicy.browserSignInStart("https://game.example:8443/callback/token?key=x#secret"))
        assertEquals("https://wolvesville.com.example/", UrlPolicy.browserSignInStart("https://wolvesville.com.example/auth"))
        listOf(TEST_URL, "https://accounts.google.com/o/oauth2/auth?state=demo", "https://user@game.example/",
            "about:blank", "http://game.example", "javascript:alert(1)").forEach { assertNull(UrlPolicy.browserSignInStart(it)) }
    }

    @Test fun `popup close restores the opener in its own pane and preserves unrelated focus`() {
        val tabs = listOf("other", "game", "second").map { BrowserTab(id = it) }
        fun close(visible: Set<String>, focus: String, opener: String? = "game") =
            TabOrder.afterClose(tabs, visible, focus, "popup", opener)
        assertEquals(setOf("game") to "game", close(setOf("popup"), "popup"))
        val split = linkedSetOf("popup", "second")
        assertEquals(listOf("game", "second"), close(split, "popup").first.toList())
        assertEquals("second", close(split, "second").second)
        assertEquals(setOf("second") to "second", close(split, "popup", "gone"))
        assertEquals(setOf("game") to "game", close(setOf("game", "popup"), "popup"))
        assertEquals(setOf("other") to "other", close(setOf("other"), "other"))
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
            BrowserTab(id = "game", url = WOLVESVILLE_URL, state = TabLifecycle.Background, lastSelectedAt = 0),
        )
        PerformanceMode.entries.forEach { mode -> MemoryPressure.entries.forEach { pressure ->
            assertTrue(ResourcePolicy.plan(tabs, setOf("visible"), mode, 1_000_000, pressure).isEmpty())
        } }
    }

    @Test fun `modes have distinct conservative pause thresholds`() {
        val tab = BrowserTab(id = "background", url = TEST_URL, state = TabLifecycle.Background, lastSelectedAt = 0)
        assertTrue(ResourcePolicy.plan(listOf(tab), emptySet(), PerformanceMode.ECO, 14_999).isEmpty())
        assertEquals(TabLifecycle.Suspended, ResourcePolicy.plan(listOf(tab), emptySet(), PerformanceMode.ECO, 15_000).single().target)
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
