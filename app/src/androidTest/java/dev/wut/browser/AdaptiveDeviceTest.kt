package dev.wut.browser

import android.content.Context
import android.graphics.Rect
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
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import dev.wut.browser.core.FullscreenMode
import dev.wut.browser.core.LocalPreset
import dev.wut.browser.core.LocalQuality
import dev.wut.browser.core.QualityScope
import dev.wut.browser.core.PerformanceMode
import dev.wut.browser.core.PressureLevel
import dev.wut.browser.core.TEST_URL
import dev.wut.browser.core.TabLifecycle
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.fixtures.SystemFullscreenNotice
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
        main {
            assertEquals(2, engine.tabWarning?.requested)
            engine.respondToTabWarning(false)
            assertEquals(seed, engine.selectedId)
            assertNull(engine.webView(metadata.first()))
            engine.selectTab(metadata.first())
            assertEquals(1, engine.tabWarning?.recommended)
            engine.respondToTabWarning(true)
            assertEquals(metadata.first(), engine.selectedId)
            assertEquals(1, engine.settings.customResidentCap)
        }
        ready(metadata.first())
        assertEquals("Explicit admission uses the tab's allocated profile", allocatedProfiles.getValue(metadata.first()),
            main { androidx.webkit.WebViewCompat.getProfile(requireNotNull(engine.webView(metadata.first()))).name })
        assertEquals(2, main { engine.webViewCount })
        assertSame(original, main { engine.webView(seed) })
        assertEquals(document, js(seed, "window.fixtureInstanceId"))
        val acceptedView = main { requireNotNull(engine.webView(metadata.first())) }
        val acceptedDocument = js(metadata.first(), "window.fixtureInstanceId")
        main {
            engine.selectTab(metadata[1])
            assertEquals("An earlier approval cannot admit a later request", 3, engine.tabWarning?.requested)
            assertEquals(1, engine.tabWarning?.recommended)
            assertEquals(metadata.first(), engine.selectedId)
            assertNull(engine.webView(metadata[1]))
            engine.respondToTabWarning(false)
            assertNull(engine.tabWarning)
            assertEquals(metadata.first(), engine.selectedId)
            assertEquals(2, engine.webViewCount)
            assertNull(engine.webView(metadata[1]))
            assertSame(original, engine.webView(seed))
            assertSame(acceptedView, engine.webView(metadata.first()))
            assertEquals("Approval must not rewrite the configured recommendation", 1, engine.settings.customResidentCap)
        }
        assertEquals(document, js(seed, "window.fixtureInstanceId"))
        assertEquals(acceptedDocument, js(metadata.first(), "window.fixtureInstanceId"))
        record("lazy_admission", JSONObject().put("status", "passed").put("metadataTabs", 8)
            .put("sessionMode", "independent").put("independentMetadataProfiles", JSONArray(allocatedProfiles.values.toList()))
            .put("pendingRegistrationsBeforeLoad", 0)
            .put("residentBeforeExplicitLoad", 1).put("residentAfterExplicitLoad", 2)
            .put("warningDeclinedPreservesSelection", true).put("acceptedRequestLoadsExactProfile", true)
            .put("subsequentRequestWarnedAgain", true).put("subsequentRequestDeclinedPreservesBothDocuments", true)
            .put("customResidentCapUnchanged", true).put("configuredResidentRecommendation", 1)
            .put("subsequentRequestedResidents", 3))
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

    @Test fun fullscreenWithTabsSwitchesLiveDocumentsAndPlainModeHidesControls() {
        main {
            engine.updateSettings(engine.settings.copy(language = "en"))
            engine.renameTab(seed, "First")
        }
        val second = main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE, isGame = true) }
        ready(second)
        main { engine.renameTab(second, "Second") }
        val before = listOf(seed, second).associateWith { js(it, "window.fixtureInstanceId") }
        val beforeViews = main { listOf(seed, second).associateWith { requireNotNull(engine.webView(it)) } }
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val configurator = Configurator.getInstance()
        val originalIdleTimeout = configurator.waitForIdleTimeout
        val staleObservations = JSONArray()
        val captures = JSONObject()
        val systemFullscreenNotices = JSONArray()
        // Only observation is retried. A physical tap is sent once, after its immutable bounds exist.
        fun bounds(selector: BySelector, description: String, movedFrom: Rect? = null): Rect {
            var result: Rect? = null
            var staleCount = 0
            var firstStaleAt: Long? = null
            waitFor(description) {
                firstStaleAt?.let { assertTrue("Stale observation recovery: $description",
                    SystemClock.elapsedRealtime() - it < 5_000) }
                try {
                    // The Android accessibility cache can still contain the plain W
                    // after Compose has drawn the new button at exactly the same bounds.
                    if ((description == "Next tab" || description == "W") && android.os.Build.VERSION.SDK_INT >= 33) {
                        InstrumentationRegistry.getInstrumentation().uiAutomation.clearCache()
                    }
                    val matches = device.findObjects(selector).mapNotNull { node ->
                        val rect = Rect(node.visibleBounds)
                        rect.takeIf { !it.isEmpty && node.isEnabled && (description != "Next tab" || node.isClickable) }
                    }
                    assertTrue("Ambiguous rendered control: $description", matches.size <= 1)
                    result = matches.singleOrNull()?.takeIf {
                        movedFrom == null || kotlin.math.abs(it.centerX() - movedFrom.centerX()) > movedFrom.width() / 2
                    }
                    result != null
                } catch (stale: StaleObjectException) {
                    if (firstStaleAt == null) firstStaleAt = SystemClock.elapsedRealtime()
                    staleCount += 1
                    staleObservations.put(JSONObject().put("control", description).put("attempt", staleCount))
                    if (staleCount >= 5) throw stale
                    false
                }
            }
            return requireNotNull(result)
        }
        fun control(label: String) = bounds(By.pkg(context.packageName).desc(label), label)
        fun text(label: String) = bounds(By.pkg(context.packageName).text(label), label)
        fun tap(rect: Rect) { assertTrue("Physical tap delivered", device.click(rect.centerX(), rect.centerY())) }
        try {
            configurator.waitForIdleTimeout = 1_000
            tap(control("Gaming mode"))
            tap(text("Full screen with tabs"))
            systemFullscreenNotices.put(SystemFullscreenNotice.awaitAcknowledged(device, "adaptive-with-tabs"))
            control("Exit full screen")
            tap(text("First"))
            waitFor("First tab selected from the full-screen strip") { main { engine.selectedId == seed } }
            scenario.onActivity { assertTrue(it.gaming); assertTrue(it.fullscreenTabs) }
            captures.put("withTabs", captureUi(device, "adaptive-fullscreen-with-tabs"))
            tap(control("Exit full screen"))
            tap(control("Gaming mode"))
            tap(text("Full screen"))
            systemFullscreenNotices.put(SystemFullscreenNotice.awaitAcknowledged(device, "adaptive-plain"))
            text("W")
            assertFalse(device.hasObject(By.pkg(context.packageName).desc("New tab")))
            scenario.onActivity { assertTrue(it.gaming); assertFalse(it.fullscreenTabs) }
            assertFalse(device.hasObject(By.pkg(context.packageName).desc("Next tab")))
            captures.put("plain", captureUi(device, "adaptive-fullscreen-plain"))
            // Stay in the same fullscreen window, then exercise the new control
            // with physical gestures against the original two live documents.
            scenario.onActivity {
                it.chooseFullscreen(FullscreenMode.FLOATING)
                assertTrue(it.gaming && it.floatingTabs && !it.fullscreenTabs)
            }
            val start = control("Next tab")
            val destination = if (start.centerX() < device.displayWidth / 2) device.displayWidth * 3 / 4 else device.displayWidth / 4
            assertTrue("Drag delivered", device.swipe(start.centerX(), start.centerY(), destination, device.displayHeight / 3, 24))
            val moved = bounds(By.pkg(context.packageName).desc("Next tab"), "Next tab", start)
            captures.put("floating", captureUi(device, "adaptive-fullscreen-floating"))
            assertTrue("Dragging moves the switcher", kotlin.math.abs(moved.centerX() - start.centerX()) > start.width() / 2)
            assertEquals("Drag must not switch", seed, main { engine.selectedId })
            tap(moved)
            waitFor("Floating control selects retained second tab") { main { engine.selectedId == second } }
            tap(control("Next tab"))
            waitFor("Floating control wraps to original tab") { main { engine.selectedId == seed } }
            scenario.onActivity { it.chooseFullscreen(FullscreenMode.PLAIN) }
            text("W")
            assertFalse(device.hasObject(By.pkg(context.packageName).desc("Next tab")))
            tap(text("W"))
            control("Gaming mode")
            val records = JSONArray()
            before.forEach { (id, document) ->
                val nativeProfileId = main {
                    val view = requireNotNull(engine.webView(id))
                    assertSame(beforeViews.getValue(id), view)
                    if (engine.multiProfileSupported) androidx.webkit.WebViewCompat.getProfile(view).name else null
                }
                val after = js(id, "window.fixtureInstanceId")
                assertEquals(document, after)
                val profileId = main { requireNotNull(engine.tab(id)).profileId }
                if (nativeProfileId != null) assertEquals(profileId, nativeProfileId)
                records.put(JSONObject().put("tabId", id).put("profileId", profileId)
                    .put("nativeProfileId", nativeProfileId ?: JSONObject.NULL)
                    .put("documentIdBefore", JSONArray("[$document]").getString(0))
                    .put("documentIdAfter", JSONArray("[$after]").getString(0))
                    .put("sameWebView", true))
            }
            record("fullscreen_modes", JSONObject().put("status", "passed")
                .put("method", "fullscreenWithTabsSwitchesLiveDocumentsAndPlainModeHidesControls")
                .put("captures", captures).put("records", records).put("selectedFromStrip", seed)
                .put("modesObserved", JSONArray(listOf("WITH_TABS", "PLAIN", "FLOATING")))
                .put("floatingSelection", JSONArray(listOf(seed, second, seed)))
                .put("dragPreservedSelection", true)
                .put("multiProfileSupported", main { engine.multiProfileSupported })
                .put("systemFullscreenNotices", systemFullscreenNotices)
                .put("staleObservationRetries", staleObservations).put("uiAutomatorIdleTimeoutMs", 1_000)
                .put("scope", "Owned local fixture, rendered mode controls and real WebView/document identity; no game graphics or public-site performance claim"))
        } catch (failure: Throwable) {
            // Preserve the actual UI before Activity cleanup, without replacing the failure.
            runCatching { captures.put("failure", captureUi(device, "adaptive-fullscreen-failure")) }
                .onFailure { captures.put("captureFailure", it.toString()) }
            runCatching { record("fullscreen_modes", JSONObject().put("status", "failed")
                .put("method", "fullscreenWithTabsSwitchesLiveDocumentsAndPlainModeHidesControls")
                .put("error", failure.toString()).put("captures", captures)
                .put("systemFullscreenNotices", systemFullscreenNotices)
                .put("staleObservationRetries", staleObservations)) }
            throw failure
        } finally {
            configurator.waitForIdleTimeout = originalIdleTimeout
        }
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
            reduceBrowserEffects = true, prefer60HzDisplay = true, fullscreenMode = FullscreenMode.WITH_TABS) }
        val originalDocument = js(seed, "window.fixtureInstanceId")
        val local = LocalQuality(LocalPreset.ULTRA, saveData = true, muteBackground = true)
        main {
            engine.updateSettings(expected)
            engine.updateLocalQuality(seed, QualityScope.SITE, LocalQuality(LocalPreset.BALANCED))
            engine.updateLocalQuality(seed, QualityScope.TAB, local)
            engine.persistNow()
        }
        waitFor("Owned page uses a reduced backing buffer without navigating") {
            js(seed, "document.querySelector('canvas').height === 144 && window.fixtureState.limits?.fps === 5") == "true"
        }
        assertEquals(originalDocument, js(seed, "window.fixtureInstanceId"))
        assertTrue("Adaptive preference checkpoint completed", SessionStore(context).awaitIdle())
        val stored = SessionStore(context).load()
        assertEquals(expected, stored.settings)
        assertTrue(stored.tabs.first { it.id == seed }.isGame)
        assertEquals(local, stored.tabs.first { it.id == seed }.localOverride)
        assertEquals(LocalQuality(LocalPreset.BALANCED),
            stored.profiles.first { it.id == DEFAULT_PROFILE }.siteQuality["https://appassets.androidplatform.net"])
        assertFalse(stored.tabs.first { it.id == unloaded }.isGame)
        assertEquals("The encrypted snapshot preserves the allocated profile", allocatedProfileId,
            stored.tabs.first { it.id == unloaded }.profileId)
        assertTrue(stored.profiles.any { it.id == allocatedProfileId })
        scenario.recreate()
        scenario.onActivity { engine = it.engine }
        waitFor("Recreated session startup completed") { main { engine.sessionReady && engine.networkReady } }
        ready(seed)
        assertEquals(expected, main { engine.settings })
        waitFor("Recreated local view received its own tab override") {
            js(seed, "document.querySelector('canvas').height === 144 && window.fixtureState.limits?.saveData") == "true"
        }
        main { engine.updateLocalQuality(seed, QualityScope.TAB, null) }
        waitFor("Site setting applies after clearing tab override") {
            js(seed, "document.querySelector('canvas').height === 160 && window.fixtureState.limits?.fps === 30") == "true"
        }
        main { engine.updateLocalQuality(seed, QualityScope.SITE, null) }
        waitFor("Original restores native rendering in place") { js(seed, "window.fixtureState.limits?.fps") == "0" }
        assertEquals(1, main { engine.webViewCount })
        assertNull(main { engine.webView(unloaded) })
        assertEquals("Recreation preserves the unloaded tab's exact profile", allocatedProfileId,
            main { engine.tab(unloaded)?.profileId })
        assertTrue(main { engine.profiles.any { it.id == allocatedProfileId } })
        record("adaptive_settings_persistence", JSONObject().put("status", "passed")
            .put("sessionMode", "independent").put("allocatedProfileId", allocatedProfileId)
            .put("fullscreenMode", expected.fullscreenMode.name)
            .put("storedFullscreenMode", stored.settings.fullscreenMode.name)
            .put("restoredFullscreenMode", main { engine.settings.fullscreenMode.name })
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
        // This class can be the first producer on a fresh controls emulator.
        root.put("sdk", android.os.Build.VERSION.SDK_INT)
        root.put("device", android.os.Build.MODEL)
        root.put("webViewVersion", main { androidx.webkit.WebViewCompat.getCurrentWebViewPackage(context)?.versionName ?: "unavailable" })
        file.writeText(root.toString(2))
    }

    private fun captureUi(device: UiDevice, name: String): JSONObject {
        val hierarchy = File(context.filesDir, "$name.xml")
        val screenshot = File(context.filesDir, "$name.png")
        device.dumpWindowHierarchy(hierarchy)
        assertTrue("Capture $name", device.takeScreenshot(screenshot))
        assertTrue(hierarchy.length() > 0 && screenshot.length() > 0)
        return JSONObject().put("hierarchy", "files/${hierarchy.name}")
            .put("screenshot", "files/${screenshot.name}")
    }
}
