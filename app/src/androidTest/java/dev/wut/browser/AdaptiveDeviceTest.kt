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
import dev.wut.browser.core.DEFAULT_PROFILE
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
import org.junit.Assume.assumeTrue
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
        assumeTrue("Independent default tabs require a WebView provider with MULTI_PROFILE", main { engine.multiProfileSupported })
        val original = main { engine.webView(seed) }
        val document = js(seed, "window.fixtureInstanceId")
        main { engine.updateSettings(engine.settings.copy(customResidentCap = 1)) }
        val metadata = (1..7).map { main { engine.addTab(TEST_URL, isGame = false, select = false) } }
        assertTrue("Every independent metadata tab was accepted", metadata.all { it.isNotEmpty() })
        assertEquals("Every metadata tab has a distinct ID", 7, metadata.toSet().size)
        waitFor("All independent tab registrations reached their durable checkpoint") {
            main { metadata.all { engine.tab(it) != null && it !in engine.pendingTabIds } }
        }
        val allocatedProfiles = main { metadata.associateWith { requireNotNull(engine.tab(it)).profileId } }
        assertEquals("Seven new tabs allocate seven independent profiles", 7, allocatedProfiles.values.toSet().size)
        assertTrue("New tabs do not substitute the shared Default profile", allocatedProfiles.values.none { it == DEFAULT_PROFILE })
        val stored = SessionStore(context).load()
        allocatedProfiles.forEach { (id, profileId) ->
            assertEquals("The exact independent profile is durably registered for $id", profileId,
                stored.tabs.first { it.id == id }.profileId)
            assertTrue("The durable profile registry contains $profileId", stored.profiles.any { it.id == profileId })
        }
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
        assertEquals("Explicit admission uses the tab's allocated profile", allocatedProfiles.getValue(metadata.first()),
            main { androidx.webkit.WebViewCompat.getProfile(requireNotNull(engine.webView(metadata.first()))).name })
        assertEquals(2, main { engine.webViewCount })
        assertSame(original, main { engine.webView(seed) })
        assertEquals(document, js(seed, "window.fixtureInstanceId"))
        record("lazy_admission", JSONObject().put("status", "passed").put("metadataTabs", 8)
            .put("sessionMode", "independent").put("independentMetadataProfiles", JSONArray(allocatedProfiles.values.toList()))
            .put("pendingRegistrationsBeforeLoad", 0)
            .put("residentBeforeExplicitLoad", 1).put("residentAfterExplicitLoad", 2))
    }

    @Test fun criticalPolicyReclaimsOrdinaryBackgroundButRetainsVisibleAndGameSessions() {
        val backgroundGame = main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE, isGame = true) }
        ready(backgroundGame)
        val ordinary = main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE, isGame = false) }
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
            .put("sessionMode", "sharedDefault")
            .put("scope", "Injected policy input with real WebView lifecycle actions; not measured OS memory pressure")
            .put("ordinaryPinnedKeepAliveReclaimed", true).put("protectedDocumentsRetained", 2)
            .put("automaticReloadsAfterRecovery", 0))
    }

    @Test fun normalRecoveryDoesNotOverrideManualSuspension() {
        val ordinary = main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE, isGame = false) }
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
        record("manual_suspend_preserved", JSONObject().put("status", "passed").put("sessionMode", "sharedDefault"))
    }

    @Test fun adaptiveSettingsAndGameFlagsSurviveEncryptedSaveAndActivityRecreation() {
        assumeTrue("Independent default tabs require a WebView provider with MULTI_PROFILE", main { engine.multiProfileSupported })
        val unloaded = main { engine.addTab(TEST_URL, isGame = false, select = false) }
        waitFor("Independent unloaded tab registration reached its durable checkpoint") {
            main { engine.tab(unloaded) != null && unloaded !in engine.pendingTabIds }
        }
        val allocatedProfileId = main { requireNotNull(engine.tab(unloaded)).profileId }
        assertNotEquals("A default new tab allocates an independent profile", DEFAULT_PROFILE, allocatedProfileId)
        val expected = main { engine.settings.copy(language = "th", theme = "light",
            performanceMode = PerformanceMode.CUSTOM, customResidentCap = 3,
            reduceBrowserEffects = true, prefer60HzDisplay = true) }
        main { engine.updateSettings(expected); engine.persistNow() }
        assertTrue("Adaptive preference checkpoint completed", SessionStore(context).awaitIdle())
        val stored = SessionStore(context).load()
        assertEquals(expected, stored.settings)
        assertTrue(stored.tabs.first { it.id == seed }.isGame)
        assertFalse(stored.tabs.first { it.id == unloaded }.isGame)
        assertEquals("The encrypted snapshot preserves the allocated profile", allocatedProfileId,
            stored.tabs.first { it.id == unloaded }.profileId)
        assertTrue(stored.profiles.any { it.id == allocatedProfileId })
        scenario.recreate()
        scenario.onActivity { engine = it.engine }
        waitFor("Recreated session startup completed") { main { engine.sessionReady && engine.networkReady } }
        ready(seed)
        assertEquals(expected, main { engine.settings })
        assertEquals(1, main { engine.webViewCount })
        assertNull(main { engine.webView(unloaded) })
        assertEquals("Recreation preserves the unloaded tab's exact profile", allocatedProfileId,
            main { engine.tab(unloaded)?.profileId })
        assertTrue(main { engine.profiles.any { it.id == allocatedProfileId } })
        record("adaptive_settings_persistence", JSONObject().put("status", "passed")
            .put("sessionMode", "independent").put("allocatedProfileId", allocatedProfileId)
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
            val temporary = main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE, isGame = false) }
            ready(temporary)
            main {
                assertEquals("Legacy open/close metrics use the shared Default profile", DEFAULT_PROFILE, engine.tab(temporary)?.profileId)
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
                    .put("sessionMode", "sharedDefault")
                    .put("appProcessCpuMs", cpu).put("elapsedMs", elapsed)
                    .put("appProcessCpuPercentOneCore", 100.0 * cpu / elapsed.coerceAtLeast(1)))
            }
        }
        assertEquals(document, js(seed, "window.fixtureInstanceId"))
        record("repeated_open_close", JSONObject().put("status", "passed").put("cycles", 20)
            .put("sessionMode", "sharedDefault")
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
        waitFor("Tab creation reached its durable checkpoint for $id") {
            main { engine.tab(id) != null && id !in engine.pendingTabIds }
        }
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
