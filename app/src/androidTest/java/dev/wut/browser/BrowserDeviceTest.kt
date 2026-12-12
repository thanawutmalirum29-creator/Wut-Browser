package dev.wut.browser

import android.content.Context
import android.os.Debug
import android.os.Process
import android.os.SystemClock
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.DEFAULT_PROFILE
import dev.wut.browser.core.TEST_URL
import dev.wut.browser.core.TabLifecycle
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import java.io.File
import java.util.UUID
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

/**
 * Real Android WebView tests. All load generation stays on packaged, controlled fixture pages.
 * This suite must run on Android; merely compiling it does not count as a pass.
 */
@RunWith(AndroidJUnit4::class)
class BrowserDeviceTest {
    private lateinit var scenario: ActivityScenario<MainActivity>
    private lateinit var engine: BrowserEngine
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val seed = "fixture-seed"

    @Before fun prepareControlledSession() {
        SessionStore(context).save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = seed, url = TEST_URL, title = "Controlled test")),
            selectedTabId = seed,
        ))
        scenario = ActivityScenario.launch(MainActivity::class.java)
        scenario.onActivity { engine = it.engine }
        main { engine.selectTab(seed); engine.webView(seed) }
        ready(seed)
    }

    @After fun finish() {
        if (::scenario.isInitialized) scenario.close()
    }

    @Test fun oneTwoFourEightTabsAndOneHundredSwitchesRetainWebViewsAndDocuments() {
        val ids = mutableListOf(seed)
        val metrics = JSONArray()
        for (count in listOf(1, 2, 4, 8)) {
            while (ids.size < count) ids += main { engine.addTab(TEST_URL) }
            ids.forEach(::ready)
            val before = main { ids.associateWith { requireNotNull(engine.webView(it)) } }
            val documents = ids.associateWith { javascript(it, "window.fixtureInstanceId") }
            val cpuBefore = Process.getElapsedCpuTime()
            val wallBefore = SystemClock.elapsedRealtime()
            repeat(100) { iteration -> main { engine.selectTab(ids[iteration % count]) } }
            InstrumentationRegistry.getInstrumentation().waitForIdleSync()
            // A minimum real interval makes CPU deltas interpretable; it is not a target FPS claim.
            SystemClock.sleep(500)
            val elapsed = SystemClock.elapsedRealtime() - wallBefore
            val cpu = Process.getElapsedCpuTime() - cpuBefore
            for (id in ids) {
                assertSame("Switching must reuse WebView $id", before[id], main { engine.webView(id) })
                assertEquals("Switching must not reload document $id", documents[id], javascript(id, "window.fixtureInstanceId"))
            }
            val memory = Debug.MemoryInfo().also(Debug::getMemoryInfo)
            metrics.put(JSONObject().put("tabCount", count).put("switchCount", 100)
                .put("elapsedMs", elapsed).put("appProcessCpuMs", cpu)
                .put("appProcessCpuPercentOneCore", 100.0 * cpu / elapsed.coerceAtLeast(1))
                .put("appProcessPssKb", memory.totalPss)
                .put("scope", "App/instrumentation process only; excludes out-of-process WebView renderers"))
        }
        record("tabs_and_switches", JSONObject().put("status", "passed").put("samples", metrics))
    }

    @Test fun sameProfileSharesStorageAndDifferentProfilesIsolateStorage() {
        assumeTrue("WebView provider does not support MULTI_PROFILE", main { engine.multiProfileSupported })
        val profileA = main { requireNotNull(engine.createProfile("Test A", 0xFF6750A4)) }
        val profileB = main { requireNotNull(engine.createProfile("Test B", 0xFF006A6A)) }
        val a = main { engine.addTab(TEST_URL, profileA) }
        val sameA = main { engine.addTab(TEST_URL, profileA) }
        val b = main { engine.addTab(TEST_URL, profileB) }
        listOf(a, sameA, b).forEach(::ready)
        val value = "isolation-${UUID.randomUUID()}"
        javascript(a, "window.__fixtureResult = null; window.fixtureStorage.write(${JSONObject.quote(value)}).then(() => window.fixtureStorage.read()).then(r => window.__fixtureResult = r); 'started'")
        waitFor("Storage writes completed") { javascript(a, "window.__fixtureResult !== null") == "true" }
        for (id in listOf(sameA, b)) {
            javascript(id, "window.__fixtureResult = null; window.fixtureStorage.read().then(r => window.__fixtureResult = r); 'started'")
            waitFor("Storage reads completed") { javascript(id, "window.__fixtureResult !== null") == "true" }
        }
        val same = JSONObject(javascript(sameA, "window.__fixtureResult"))
        val different = JSONObject(javascript(b, "window.__fixtureResult"))
        for (key in listOf("local", "cookie", "indexed", "cache")) {
            assertEquals("Same profile must share $key", value, same.optString(key))
            assertNotEquals("Different profile must isolate $key", value, different.optString(key))
        }
        record("profile_storage", JSONObject().put("status", "passed")
            .put("checked", JSONArray(listOf("cookies", "localStorage", "IndexedDB", "CacheStorage"))))
        main { engine.deleteProfile(profileA); engine.deleteProfile(profileB) }
    }

    @Test fun splitVisibilityAndOrientationKeepTheSameDocuments() {
        val ids = listOf(seed) + (1..3).map { main { engine.addTab(TEST_URL) } }
        ids.forEach(::ready)
        val views = main { ids.associateWith { engine.webView(it) } }
        val documents = ids.associateWith { javascript(it, "window.fixtureInstanceId") }
        for (count in listOf(1, 2, 4, 2, 1)) {
            main { engine.setVisibleTabs(ids.take(count)) }
            for (id in ids) assertSame(views[id], main { engine.webView(id) })
        }
        scenario.onActivity { engine.updateSettings(engine.settings.copy(orientation = "landscape")); it.applyWindowPreferences() }
        waitFor("Landscape configuration applied") {
            main { context.resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE }
        }
        scenario.onActivity { assertSame("Manifest configChanges should preserve activity engine", engine, it.engine) }
        scenario.onActivity { engine.updateSettings(engine.settings.copy(orientation = "portrait")); it.applyWindowPreferences() }
        waitFor("Portrait configuration applied") {
            main { context.resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_PORTRAIT }
        }
        for (id in ids) {
            assertSame(views[id], main { engine.webView(id) })
            assertEquals(documents[id], javascript(id, "window.fixtureInstanceId"))
        }
        record("split_and_rotation", JSONObject().put("status", "passed")
            .put("scope", "Engine visibility and Activity orientation; not a four-pane visual assertion"))
    }

    @Test fun clearingOneProfilePreservesAnotherProfilesStorageAndDocument() {
        assumeTrue("Profile clearing APIs unavailable", main { engine.multiProfileSupported && engine.clearDataSupported })
        val profileA = main { requireNotNull(engine.createProfile("Clear A", 0xFF6750A4)) }
        val profileB = main { requireNotNull(engine.createProfile("Keep B", 0xFF006A6A)) }
        val a = main { engine.addTab(TEST_URL, profileA) }
        val b = main { engine.addTab(TEST_URL, profileB) }
        listOf(a, b).forEach(::ready)
        for (id in listOf(a, b)) {
            javascript(id, "window.__writeDone = false; window.fixtureStorage.write(${JSONObject.quote(id)}).then(() => window.__writeDone = true); 'started'")
            waitFor("Profile marker written") { javascript(id, "window.__writeDone") == "true" }
        }
        val beforeB = javascript(b, "window.fixtureInstanceId")
        main { engine.selectTab(b) }
        val complete = CountDownLatch(1)
        val cleared = AtomicReference(false)
        main { engine.clearProfile(profileA) { cleared.set(it); complete.countDown() } }
        assertTrue("Profile deletion callback timed out", complete.await(30, TimeUnit.SECONDS))
        assertTrue("Profile data deletion succeeded", cleared.get())
        ready(a)
        for (id in listOf(a, b)) {
            javascript(id, "window.__clearRead = null; window.fixtureStorage.read().then(r => window.__clearRead = r); 'started'")
            waitFor("Read after profile clear") { javascript(id, "window.__clearRead !== null") == "true" }
        }
        val erased = JSONObject(javascript(a, "window.__clearRead"))
        val kept = JSONObject(javascript(b, "window.__clearRead"))
        for (key in listOf("local", "cookie", "indexed", "cache")) {
            assertNotEquals("Cleared profile $key is removed", a, erased.optString(key))
            assertEquals("Other profile $key is retained", b, kept.optString(key))
        }
        assertEquals(beforeB, javascript(b, "window.fixtureInstanceId"))
        record("profile_clear_scope", JSONObject().put("status", "passed")
            .put("checked", JSONArray(listOf("cookies", "localStorage", "IndexedDB", "CacheStorage", "unaffected document identity"))))
        main { engine.deleteProfile(profileA); engine.deleteProfile(profileB) }
    }

    @Test fun backgroundResumeAndMemoryPressureDoNotUnloadVisibleOrProtectedTabs() {
        val protected = main { engine.addTab(TEST_URL) }
        ready(protected)
        main { engine.toggleKeepAlive(protected); engine.selectTab(seed) }
        val seedView = main { engine.webView(seed) }
        val protectedView = main { engine.webView(protected) }
        val document = javascript(seed, "window.fixtureInstanceId")
        scenario.moveToState(Lifecycle.State.CREATED)
        scenario.moveToState(Lifecycle.State.RESUMED)
        main { engine.onMemoryPressure(android.content.ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) }
        assertSame(seedView, main { engine.webView(seed) })
        assertSame(protectedView, main { engine.webView(protected) })
        assertEquals(document, javascript(seed, "window.fixtureInstanceId"))
        assertNotEquals(TabLifecycle.Unloaded, main { engine.tabs.first { it.id == seed }.state })
        record("background_and_memory_pressure", JSONObject().put("status", "passed")
            .put("scope", "Synthetic Android trim callback, not an actual OS low-memory kill"))
    }

    @Test fun metadataRestoresAfterActivityRecreationWithSameProfileAndTabSettings() {
        val extra = main { engine.addTab(TEST_URL) }
        ready(extra)
        main { engine.togglePin(extra); engine.toggleKeepAlive(extra) }
        scenario.recreate()
        scenario.onActivity { engine = it.engine }
        val restored = main { engine.tabs.firstOrNull { it.id == extra } }
        assertNotNull(restored)
        assertTrue(restored!!.pinned)
        assertTrue(restored.keepAlive)
        assertEquals(DEFAULT_PROFILE, restored.profileId)
        ready(extra)
        record("activity_recreation", JSONObject().put("status", "passed")
            .put("scope", "Activity recreation and persisted metadata; not OS process-death simulation"))
    }

    @Test fun rendererTerminationIsReportedAndRecoveryRequiresExplicitAction() {
        val getRenderer = androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.GET_WEB_VIEW_RENDERER)
        val terminateRenderer = androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.WEB_VIEW_RENDERER_TERMINATE)
        assumeTrue("Renderer process APIs unavailable", getRenderer && terminateRenderer)
        val oldView = main { requireNotNull(engine.webView(seed)) }
        val terminated = main { androidx.webkit.WebViewCompat.getWebViewRenderProcess(oldView)?.terminate() == true }
        assumeTrue("Provider has no terminable out-of-process renderer", terminated)
        waitFor("Renderer termination callback received") {
            main { engine.tabs.first { it.id == seed }.state == TabLifecycle.Disconnected }
        }
        assertNull("Disconnected views must not reload without user action", main { engine.webView(seed) })
        assertTrue(main { engine.rendererEvents.any { it.tabId == seed } })
        main { engine.recoverTab(seed) }
        ready(seed)
        assertNotSame(oldView, main { engine.webView(seed) })
        record("renderer_termination_recovery", JSONObject().put("status", "passed")
            .put("scope", "Actual renderer terminated through AndroidX API; not a native crash injection"))
    }

    @Test fun closingTabsReleasesEngineOwnershipWithoutDestroyingTheRemainingTab() {
        val remaining = main { requireNotNull(engine.webView(seed)) }
        val temporary = (1..7).map { main { engine.addTab(TEST_URL) } }
        temporary.forEach(::ready)
        main { engine.selectTab(seed) }
        temporary.forEach { id -> main { assertTrue(engine.closeTab(id, confirmed = true)) } }
        assertEquals(1, main { engine.webViewCount })
        assertEquals(listOf(seed), main { engine.tabs.map { it.id } })
        assertSame(remaining, main { engine.webView(seed) })
        record("close_ownership", JSONObject().put("status", "passed")
            .put("scope", "Engine WebView ownership count; a long-running heap leak analysis is still required"))
    }

    private fun ready(id: String) {
        main { engine.webView(id) }
        waitFor("Controlled page loaded for $id") {
            javascript(id, "document.readyState === 'complete' && typeof window.fixtureInstanceId === 'string'") == "true"
        }
    }

    private fun javascript(id: String, script: String): String {
        val result = AtomicReference<String>()
        val latch = CountDownLatch(1)
        main { requireNotNull(engine.webView(id)).evaluateJavascript(script) { result.set(it); latch.countDown() } }
        assertTrue("JavaScript callback timed out", latch.await(10, TimeUnit.SECONDS))
        return result.get()
    }

    private fun waitFor(description: String, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 30_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (predicate()) return
            SystemClock.sleep(100)
        }
        fail(description)
    }

    private fun <T> main(block: () -> T): T {
        val result = AtomicReference<T>()
        val failure = AtomicReference<Throwable?>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            try { result.set(block()) } catch (t: Throwable) { failure.set(t) }
        }
        failure.get()?.let { throw it }
        return result.get()
    }

    private fun record(name: String, data: JSONObject) {
        val file = File(context.filesDir, "device-test-evidence.json")
        val root = runCatching { JSONObject(file.readText()) }.getOrDefault(JSONObject())
        data.put("timestampEpochMs", System.currentTimeMillis())
        root.put(name, data)
        root.put("webViewVersion", main { androidx.webkit.WebViewCompat.getCurrentWebViewPackage(context)?.versionName ?: "unavailable" })
        root.put("device", android.os.Build.MODEL)
        root.put("sdk", android.os.Build.VERSION.SDK_INT)
        file.writeText(root.toString(2))
    }
}
