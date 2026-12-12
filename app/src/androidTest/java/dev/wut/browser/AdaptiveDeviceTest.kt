package dev.wut.browser

import android.content.Context
import android.os.Debug
import android.os.Process
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import dev.wut.browser.core.BrowserSettings
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.PerformanceMode
import dev.wut.browser.core.PressureLevel
import dev.wut.browser.core.TEST_URL
import dev.wut.browser.core.TabLifecycle
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Controlled WebView integration tests. Injected policy scenarios are never device metrics. */
@RunWith(AndroidJUnit4::class)
class AdaptiveDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val seed = "adaptive-fixture"
    private lateinit var scenario: ActivityScenario<MainActivity>
    private lateinit var engine: BrowserEngine

    @Before fun prepare() {
        val store = SessionStore(context)
        store.deleteWebViewState(seed)
        store.save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = seed, url = TEST_URL, title = "Protected fixture", isGame = true)),
            selectedTabId = seed,
            settings = BrowserSettings(performanceMode = PerformanceMode.CUSTOM, customResidentCap = 4),
        ))
        assertTrue("Seed metadata checkpoint completed", store.awaitIdle())
        scenario = ActivityScenario.launch(MainActivity::class.java)
        scenario.onActivity { engine = it.engine }
        waitFor("Seed session startup completed") { main { engine.sessionReady && engine.networkReady } }
        main { engine.selectTab(seed) }
        ready(seed)
    }

    @After fun finish() {
        if (::scenario.isInitialized) scenario.close()
        assertTrue("Final metadata checkpoint completed", SessionStore(context).awaitIdle())
    }

    @Test fun unopenedMetadataDoesNotAllocateAndAFullBudgetPreservesGameDocuments() {
        val original = main { engine.webView(seed) }
        val document = js(seed, "window.fixtureInstanceId")
        main { engine.updateSettings(engine.settings.copy(customResidentCap = 1)) }
        val metadata = (1..7).map { main { engine.addTab(TEST_URL, isGame = false, select = false) } }
        assertEquals(8, main { engine.tabs.size })
        assertEquals("Metadata must not allocate renderer views", 1, main { engine.webViewCount })
        metadata.forEach { assertNull(main { engine.webView(it) }) }
        main { engine.selectTab(metadata.first()) }
        assertNull("Full protected budget defers a requested new view", main { engine.webView(metadata.first()) })
        assertTrue(main { metadata.first() in engine.deferredTabs })
        assertSame(original, main { engine.webView(seed) })
        assertEquals(document, js(seed, "window.fixtureInstanceId"))
        main { engine.updateSettings(engine.settings.copy(customResidentCap = 2)) }
        assertTrue("Increasing available budget allows an explicit load", main { engine.loadDeferredTab(metadata.first()) })
        ready(metadata.first())
        assertEquals(2, main { engine.webViewCount })
        assertSame(original, main { engine.webView(seed) })
        assertEquals(document, js(seed, "window.fixtureInstanceId"))
        record("lazy_admission", JSONObject().put("status", "passed").put("metadataTabs", 8)
            .put("residentBeforeExplicitLoad", 1).put("residentAfterExplicitLoad", 2))
    }

    @Test fun criticalPolicyReclaimsOrdinaryBackgroundButRetainsVisibleAndGameSessions() {
        val backgroundGame = main { engine.addTab(TEST_URL, isGame = true) }
        ready(backgroundGame)
        val ordinary = main { engine.addTab(TEST_URL, isGame = false) }
        ready(ordinary)
        main {
            engine.togglePin(ordinary)
            engine.toggleKeepAlive(ordinary)
            engine.selectTab(seed)
            ageBackgroundTabs()
        }
        val seedView = main { engine.webView(seed) }
        val gameView = main { engine.webView(backgroundGame) }
        val seedDocument = js(seed, "window.fixtureInstanceId")
        val gameDocument = js(backgroundGame, "window.fixtureInstanceId")
        main {
            val measured = engine.adaptiveState
            engine.applyAdaptivePolicyForTesting(measured.copy(pressure = PressureLevel.CRITICAL,
                recommendedResidentCap = 1, suggestedMaxVisiblePanes = 1))
            assertSame("Injected scenario must not replace measured UI metrics", measured, engine.adaptiveState)
            assertTrue(engine.lastResourceAction.orEmpty().startsWith("Instrumentation policy scenario:"))
            assertNull(engine.webView(ordinary))
            assertEquals(TabLifecycle.Unloaded, engine.tab(ordinary)?.state)
            assertTrue(ordinary in engine.deferredTabs)
            assertSame(seedView, engine.webView(seed))
            assertSame(gameView, engine.webView(backgroundGame))
            repeat(3) {
                engine.applyAdaptivePolicyForTesting(measured.copy(pressure = PressureLevel.NORMAL,
                    recommendedResidentCap = 4, suggestedMaxVisiblePanes = 4))
            }
            assertEquals("Recovery must not silently reload unloaded tabs", 2, engine.webViewCount)
            assertNull(engine.webView(ordinary))
        }
        assertEquals(seedDocument, js(seed, "window.fixtureInstanceId"))
        assertEquals(gameDocument, js(backgroundGame, "window.fixtureInstanceId"))
        record("critical_game_protection", JSONObject().put("status", "passed")
            .put("scope", "Injected policy input with real WebView lifecycle actions; not measured OS memory pressure")
            .put("ordinaryPinnedKeepAliveReclaimed", true).put("protectedDocumentsRetained", 2)
            .put("automaticReloadsAfterRecovery", 0))
    }

    @Test fun normalRecoveryDoesNotOverrideManualSuspension() {
        val ordinary = main { engine.addTab(TEST_URL, isGame = false) }
        ready(ordinary)
        val original = main { engine.webView(ordinary) }
        main {
            engine.selectTab(seed)
            assertTrue(engine.suspendTab(ordinary))
            val measured = engine.adaptiveState
            engine.applyAdaptivePolicyForTesting(measured.copy(pressure = PressureLevel.NORMAL,
                recommendedResidentCap = 4, suggestedMaxVisiblePanes = 4))
            assertEquals(TabLifecycle.Suspended, engine.tab(ordinary)?.state)
            assertSame(original, engine.webView(ordinary))
        }
        record("manual_suspend_preserved", JSONObject().put("status", "passed"))
    }

    @Test fun adaptiveSettingsAndGameFlagsSurviveEncryptedSaveAndActivityRecreation() {
        val unloaded = main { engine.addTab(TEST_URL, isGame = false, select = false) }
        val expected = main { engine.settings.copy(language = "th", theme = "light",
            performanceMode = PerformanceMode.CUSTOM, customResidentCap = 3,
            reduceBrowserEffects = true, prefer60HzDisplay = true) }
        main { engine.updateSettings(expected); engine.persistNow() }
        assertTrue("Adaptive preference checkpoint completed", SessionStore(context).awaitIdle())
        val stored = SessionStore(context).load()
        assertEquals(expected, stored.settings)
        assertTrue(stored.tabs.first { it.id == seed }.isGame)
        assertFalse(stored.tabs.first { it.id == unloaded }.isGame)
        scenario.recreate()
        scenario.onActivity { engine = it.engine }
        waitFor("Recreated session startup completed") { main { engine.sessionReady && engine.networkReady } }
        ready(seed)
        assertEquals(expected, main { engine.settings })
        assertEquals(1, main { engine.webViewCount })
        assertNull(main { engine.webView(unloaded) })
        record("adaptive_settings_persistence", JSONObject().put("status", "passed")
            .put("scope", "Encrypted storage and Activity recreation; separate host script covers process stop and relaunch"))
    }

    @Test fun repeatedOpenCloseReleasesOwnershipAndKeepsProtectedDocument() {
        main { engine.updateSettings(engine.settings.copy(customResidentCap = 2)) }
        val original = main { engine.webView(seed) }
        val document = js(seed, "window.fixtureInstanceId")
        val samples = JSONArray()
        val startWall = SystemClock.elapsedRealtime()
        val startCpu = Process.getElapsedCpuTime()
        repeat(20) { index ->
            val temporary = main { engine.addTab(TEST_URL, isGame = false) }
            ready(temporary)
            main {
                engine.selectTab(seed)
                assertTrue(engine.closeTab(temporary, confirmed = true))
                assertEquals(1, engine.webViewCount)
                assertEquals(1, engine.tabs.size)
                assertSame(original, engine.webView(seed))
                assertFalse(temporary in engine.deferredTabs)
                assertFalse(temporary in engine.restoringTabIds)
            }
            if ((index + 1) % 5 == 0) {
                val memory = Debug.MemoryInfo().also(Debug::getMemoryInfo)
                val elapsed = SystemClock.elapsedRealtime() - startWall
                val cpu = Process.getElapsedCpuTime() - startCpu
                samples.put(JSONObject().put("completedCycles", index + 1).put("appProcessPssKb", memory.totalPss)
                    .put("appProcessCpuMs", cpu).put("elapsedMs", elapsed)
                    .put("appProcessCpuPercentOneCore", 100.0 * cpu / elapsed.coerceAtLeast(1)))
            }
        }
        assertEquals(document, js(seed, "window.fixtureInstanceId"))
        record("repeated_open_close", JSONObject().put("status", "passed").put("cycles", 20)
            .put("samples", samples).put("scope", "Main app/instrumentation process. Ownership release verified; PSS trend alone cannot prove absence of leaks."))
    }

    private fun ageBackgroundTabs() {
        val past = System.currentTimeMillis() - 120_000
        engine.tabs.indices.forEach { index ->
            val tab = engine.tabs[index]
            if (tab.id !in engine.visibleIds) engine.tabs[index] = tab.copy(lastSelectedAt = past)
        }
    }

    private fun ready(id: String) {
        waitFor("View admitted and asynchronous state restored for $id") {
            main { engine.webView(id) != null && id !in engine.restoringTabIds }
        }
        waitFor("Controlled fixture ready for $id") { js(id, "typeof window.fixtureInstanceId === 'string'") == "true" }
    }

    private fun js(id: String, script: String): String {
        val result = AtomicReference<String>()
        val latch = CountDownLatch(1)
        main { requireNotNull(engine.webView(id)).evaluateJavascript(script) { result.set(it); latch.countDown() } }
        assertTrue("JavaScript callback timed out", latch.await(10, TimeUnit.SECONDS))
        return result.get()
    }

    private fun waitFor(description: String, check: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 30_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (check()) return
            SystemClock.sleep(100)
        }
        fail(description)
    }

    private fun <T> main(block: () -> T): T {
        val result = AtomicReference<T>()
        val failure = AtomicReference<Throwable?>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            try { result.set(block()) } catch (error: Throwable) { failure.set(error) }
        }
        failure.get()?.let { throw it }
        return result.get()
    }

    private fun record(name: String, value: JSONObject) {
        val file = File(context.filesDir, "device-test-evidence.json")
        val root = runCatching { JSONObject(file.readText()) }.getOrDefault(JSONObject())
        value.put("timestampEpochMs", System.currentTimeMillis())
        root.put(name, value)
        file.writeText(root.toString(2))
    }
}
