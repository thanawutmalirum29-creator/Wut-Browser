package dev.wut.browser

import android.content.Context
import android.os.Build
import android.os.SystemClock
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import dev.wut.browser.core.BrowserSettings
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.Favorite
import dev.wut.browser.core.PerformanceMode
import dev.wut.browser.core.NetworkSettings
import dev.wut.browser.core.TEST_URL
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import java.io.File
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Seed, fresh-process preflight, then verification across an actual adb install -r. */
@RunWith(AndroidJUnit4::class)
class UpgradeDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val checkpoint get() = File(context.filesDir, "upgrade-checkpoint.json")
    private val tabId = "upgrade-fixture"

    @Test fun seedUpgradeData() {
        assumeTrue("Run through upgrade-device-test.sh", phase() == "seed")
        val marker = "upgrade-${UUID.randomUUID()}"
        val store = SessionStore(context)
        store.save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = tabId, url = TEST_URL, title = "Upgrade fixture", pinned = true, keepAlive = true, isGame = true)) +
                (1..7).map { BrowserTab(id = "restore-metadata-$it", url = TEST_URL, title = "Deferred fixture $it") },
            selectedTabId = tabId,
            favorites = listOf(Favorite("upgrade-favorite", "Upgrade fixture", TEST_URL)),
            settings = BrowserSettings(theme = "light", language = "en", keepScreenOn = true,
                performanceMode = PerformanceMode.CUSTOM, customResidentCap = 3,
                reduceBrowserEffects = true, prefer60HzDisplay = true),
        ))
        assertTrue("Upgrade seed metadata durably saved", store.awaitIdle())
        var profile = "Default"
        val observations = newStorageObservation().put("expectedMarker", marker)
            .put("liveFixtureSettleMs", 10_000)
            .put("runnerDelayArgumentMs", InstrumentationRegistry.getArguments().getString("delay_msec")?.toLongOrNull() ?: 0L)
            .put("durabilityScope", "Current-process readback and app metadata/cookies checkpoint; fresh-process preflight still required")
        recordObservation(observations)
        try {
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                lateinit var engine: BrowserEngine
                scenario.onActivity { engine = it.engine }
                waitFor("Upgrade seed session startup completed") { main { engine.sessionReady && engine.networkReady } }
                main {
                    if (engine.multiProfileSupported) {
                        profile = requireNotNull(engine.createProfile("Upgrade profile", 0xFF006A6A))
                        assertTrue(engine.assignProfile(tabId, profile))
                    }
                    engine.selectTab(tabId)
                }
                ready(engine)
                observations.put("profile", profile)
                val storage = fixtureStorageOperation(engine,
                    "window.fixtureStorage.write(${JSONObject.quote(marker)})", observations)
                assertStorageMarkers("immediate seed readback before process stop", marker, storage)
                observations.put("seedReadbackVerifiedAtEpochMs", System.currentTimeMillis())
                recordObservation(observations)
                // Chromium persists Web Storage asynchronously and has no public synchronous flush
                // API. Preserve the existing live-fixture interval. The harness additionally records
                // a bounded seed-only runner grace after teardown; neither interval proves durability.
                // The separate fresh-process preflight must pass before any APK replacement.
                SystemClock.sleep(10_000)
                awaitAppCheckpoint(engine, observations)
                scenario.moveToState(Lifecycle.State.DESTROYED)
                observations.put("activityDestroyedObservedAtEpochMs", System.currentTimeMillis())
                    .put("activityDestroyedObservedAtElapsedRealtimeMs", SystemClock.elapsedRealtime())
                    .put("activityStateAfterTeardown", scenario.state.name)
                recordObservation(observations)
            }
            assertTrue("Upgrade seed final checkpoint completed", store.awaitIdle())
            checkpoint.writeText(JSONObject().put("marker", marker).put("profile", profile)
                .put("oldVersionCode", installedVersionCode()).put("oldVersionName", BuildConfig.VERSION_NAME).toString())
            observations.put("seedFinishedAtEpochMs", System.currentTimeMillis())
        } catch (error: Throwable) {
            observations.put("failure", "${error.javaClass.simpleName}: ${error.message}")
            throw error
        } finally {
            recordObservation(observations)
        }
    }

    @Test fun verifyUpgradeData() {
        assumeTrue("Run through upgrade-device-test.sh", phase() == "verify")
        assertPersistentData(requireUpgrade = true)
    }

    @Test fun verifySeedBeforeUpgrade() {
        assumeTrue("Run through upgrade-device-test.sh", phase() == "preflight")
        assertPersistentData(requireUpgrade = false)
    }

    @Test fun verifyBaselineSourceMigration() {
        assumeTrue("Run through source-migration-device-test.sh", phase() == "source-migration")
        assertTrue("Baseline checkpoint survives package replacement", checkpoint.exists())
        val previous = JSONObject(checkpoint.readText())
        val versions = InstrumentationRegistry.getArguments()
        assertEquals("The pinned baseline was seeded", versions.getString("baselineName"), previous.getString("oldVersionName"))
        assertEquals(requireNotNull(versions.getString("baselineCode")).toLong(), previous.getLong("oldVersionCode"))
        assertEquals("Candidate installed", versions.getString("candidateName"), BuildConfig.VERSION_NAME)
        assertEquals(requireNotNull(versions.getString("candidateCode")).toLong(), installedVersionCode())
        val store = SessionStore(context)
        val snapshot = store.load()
        assertNull("Existing encrypted metadata remains readable", store.storageError)
        assertEquals("All adaptive metadata tabs survive the source update", 8, snapshot.tabs.size)
        val tab = snapshot.tabs.single { it.id == tabId }
        assertEquals(tabId, tab.id)
        assertEquals(TEST_URL, tab.url)
        assertEquals(previous.getString("profile"), tab.profileId)
        assertTrue(tab.pinned)
        assertTrue(tab.keepAlive)
        assertTrue("Existing explicit game protection is preserved", tab.isGame)
        assertEquals("light", snapshot.settings.theme)
        assertEquals("Existing explicit English preference is preserved", "en", snapshot.settings.language)
        assertTrue(snapshot.settings.keepScreenOn)
        assertEquals("Existing explicit performance mode is preserved", PerformanceMode.CUSTOM, snapshot.settings.performanceMode)
        assertEquals(3, snapshot.settings.customResidentCap)
        assertTrue(snapshot.settings.reduceBrowserEffects)
        assertTrue(snapshot.settings.prefer60HzDisplay)
        assertEquals("The baseline system network preference is preserved", NetworkSettings(), snapshot.settings.network)
        assertTrue(snapshot.favorites.any { it.id == "upgrade-favorite" && it.url == TEST_URL })
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            lateinit var engine: BrowserEngine
            scenario.onActivity { engine = it.engine }
            waitFor("Migrated session startup completed") { main { engine.sessionReady && engine.networkReady } }
            main { engine.selectTab(tabId) }
            ready(engine)
            assertEquals("Only the selected migration tab allocates a WebView", 1, main { engine.webViewCount })
            assertEquals("Other restored records remain metadata only", 7, main { engine.deferredTabs.size })
            if (main { engine.multiProfileSupported }) {
                assertEquals(previous.getString("profile"),
                    main { androidx.webkit.WebViewCompat.getProfile(requireNotNull(engine.webView(tabId))).name })
            }
            val observations = newStorageObservation().put("profile", tab.profileId)
                .put("expectedMarker", previous.getString("marker"))
            val storage = fixtureStorageOperation(engine, "window.fixtureStorage.read()", observations)
            recordObservation(observations
                .put("beforeVersionCode", previous.getLong("oldVersionCode"))
                .put("afterVersionCode", installedVersionCode()).put("afterVersionName", BuildConfig.VERSION_NAME)
                .put("language", snapshot.settings.language).put("performanceMode", snapshot.settings.performanceMode.name)
                .put("customResidentCap", snapshot.settings.customResidentCap)
                .put("reduceBrowserEffects", snapshot.settings.reduceBrowserEffects)
                .put("prefer60HzDisplay", snapshot.settings.prefer60HzDisplay).put("isGame", tab.isGame)
                .put("networkMode", snapshot.settings.network.mode.name).put("restoredTabCount", snapshot.tabs.size)
                .put("timestampEpochMs", System.currentTimeMillis()))
            assertStorageMarkers("actual source-version migration", previous.getString("marker"), storage)
        }
        assertTrue("Migrated metadata checkpoint completed", store.awaitIdle())
    }

    private fun assertPersistentData(requireUpgrade: Boolean) {
        val transition = if (requireUpgrade) "in-place package update" else "fresh-process preflight before APK replacement"
        assertTrue("Seed checkpoint is available for $transition", checkpoint.exists())
        val state = JSONObject(checkpoint.readText())
        if (requireUpgrade) assertTrue("A higher APK version was actually installed", installedVersionCode() > state.getLong("oldVersionCode"))
        else assertEquals("Preflight must run on the original APK", state.getLong("oldVersionCode"), installedVersionCode())
        val snapshot = SessionStore(context).load()
        val tab = requireNotNull(snapshot.tabs.firstOrNull { it.id == tabId })
        assertEquals(state.getString("profile"), tab.profileId)
        assertTrue(tab.pinned)
        assertTrue(tab.keepAlive)
        assertTrue(tab.isGame)
        assertEquals(8, snapshot.tabs.size)
        assertEquals("light", snapshot.settings.theme)
        assertEquals("en", snapshot.settings.language)
        assertTrue(snapshot.settings.keepScreenOn)
        assertEquals(PerformanceMode.CUSTOM, snapshot.settings.performanceMode)
        assertEquals(3, snapshot.settings.customResidentCap)
        assertTrue(snapshot.settings.reduceBrowserEffects)
        assertTrue(snapshot.settings.prefer60HzDisplay)
        assertTrue(snapshot.favorites.any { it.id == "upgrade-favorite" })
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            lateinit var engine: BrowserEngine
            scenario.onActivity { engine = it.engine }
            waitFor("Upgrade restored session startup completed") { main { engine.sessionReady && engine.networkReady } }
            main { engine.selectTab(tabId) }
            ready(engine)
            assertEquals("Only selected restored tab creates a WebView", 1, main { engine.webViewCount })
            assertEquals("Other restored tabs remain metadata only", 7, main { engine.deferredTabs.size })
            if (main { engine.multiProfileSupported }) {
                assertEquals("Actual WebView profile must match persisted profile", state.getString("profile"),
                    main { androidx.webkit.WebViewCompat.getProfile(requireNotNull(engine.webView(tabId))).name })
            }
            val observations = newStorageObservation().put("profile", state.getString("profile"))
                .put("expectedMarker", state.getString("marker")).put("transition", transition)
            val storage = fixtureStorageOperation(engine, "window.fixtureStorage.read()", observations)
            assertStorageMarkers(transition, state.getString("marker"), storage)
        }
        val evidence = File(context.filesDir, "device-test-evidence.json")
        val root = runCatching { JSONObject(evidence.readText()) }.getOrDefault(JSONObject())
        root.put(if (requireUpgrade) "in_place_upgrade" else "pre_upgrade_process_persistence", JSONObject().put("status", "passed")
            .put("beforeVersionCode", state.getLong("oldVersionCode"))
            .put("afterVersionCode", installedVersionCode())
            .put("isolatedProfile", state.getString("profile") != "Default")
            .put("storageChecked", "cookies, localStorage, IndexedDB, CacheStorage, encrypted tabs/settings/favorites")
            .put("timestampEpochMs", System.currentTimeMillis()))
        evidence.writeText(root.toString(2))
    }

    private fun phase(): String? = InstrumentationRegistry.getArguments().getString("upgradePhase")

    private fun newStorageObservation(): JSONObject {
        val provider = androidx.webkit.WebViewCompat.getCurrentWebViewPackage(context)
        return JSONObject().put("phase", phase()).put("installedVersionCode", installedVersionCode())
            .put("installedVersionName", BuildConfig.VERSION_NAME).put("androidApi", Build.VERSION.SDK_INT)
            .put("webViewPackage", provider?.packageName ?: JSONObject.NULL)
            .put("webViewVersion", provider?.versionName ?: JSONObject.NULL)
            .put("appDataUsableBytes", context.filesDir.usableSpace)
    }

    private fun recordObservation(observations: JSONObject) {
        val filename = if (phase() == "source-migration") "source-migration-observations.json"
            else "upgrade-observations-${phase()}.json"
        File(context.filesDir, filename).writeText(observations
            .put("observedAtEpochMs", System.currentTimeMillis()).toString(2))
    }

    private fun fixtureStorageOperation(engine: BrowserEngine, expression: String, observations: JSONObject): JSONObject {
        val startedAt = SystemClock.elapsedRealtime()
        var result = JSONObject().put("status", "not_started")
        try {
            js(engine, """
                window.__upgradeOperation = {status: 'pending', stage: 'storage'};
                (async () => {
                  const observation = window.__upgradeOperation;
                  try {
                    observation.storage = await ($expression);
                    observation.stage = 'inspection';
                    observation.fixture = await window.fixtureStorage.inspect();
                    observation.status = 'completed';
                  } catch (error) {
                    observation.error = {name: String(error && error.name), message: String(error && error.message), stack: String(error && error.stack)};
                    observation.status = 'failed';
                  }
                })();
                'started'
            """.trimIndent())
            waitFor("${phase()} fixture storage operation did not complete") {
                result = JSONObject(js(engine, "window.__upgradeOperation"))
                result.optString("status") != "pending"
            }
            assertEquals("${phase()} fixture storage operation: $result", "completed", result.optString("status"))
            return result.getJSONObject("storage")
        } catch (error: Throwable) {
            observations.put("operationFailure", "${error.javaClass.simpleName}: ${error.message}")
            throw error
        } finally {
            observations.put("operation", result).put("operationElapsedMs", SystemClock.elapsedRealtime() - startedAt)
            result.optJSONObject("storage")?.let { observations.put("storage", it) }
            result.optJSONObject("fixture")?.let { observations.put("url", it.optString("url")) }
            recordObservation(observations)
        }
    }

    private fun assertStorageMarkers(transition: String, marker: String, storage: JSONObject) {
        for (field in listOf("local", "cookie", "indexed", "cache")) {
            assertEquals("$field matches the seeded marker during $transition", marker, storage.optString(field))
        }
    }

    private fun awaitAppCheckpoint(engine: BrowserEngine, observations: JSONObject) {
        val complete = CountDownLatch(1)
        val saved = AtomicReference(false)
        val startedAt = SystemClock.elapsedRealtime()
        main {
            engine.prepareForExternalNavigation(onSaved = { saved.set(true); complete.countDown() },
                onFailure = { complete.countDown() })
        }
        val callbackReceived = complete.await(10, TimeUnit.SECONDS)
        observations.put("appCheckpoint", JSONObject().put("callbackReceived", callbackReceived)
            .put("saved", saved.get()).put("elapsedMs", SystemClock.elapsedRealtime() - startedAt)
            .put("scope", "Encrypted app metadata, navigation history and cookies only; not a Web Storage flush"))
        recordObservation(observations)
        assertTrue("Seed app checkpoint callback arrived", callbackReceived)
        assertTrue("Seed app metadata/history and cookies checkpoint succeeded", saved.get())
    }

    @Suppress("DEPRECATION")
    private fun installedVersionCode(): Long {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        return if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
    }

    private fun ready(engine: BrowserEngine) {
        main { engine.webView(tabId) }
        waitFor("Upgrade asynchronous restore completed") {
            main { tabId !in engine.restoringTabIds && engine.webView(tabId) != null }
        }
        waitFor("Upgrade fixture ready") { js(engine, "typeof window.fixtureStorage === 'object'") == "true" }
    }

    private fun js(engine: BrowserEngine, script: String): String {
        val value = AtomicReference<String>()
        val latch = CountDownLatch(1)
        main { requireNotNull(engine.webView(tabId)).evaluateJavascript(script) { value.set(it); latch.countDown() } }
        assertTrue("JavaScript result timed out", latch.await(10, TimeUnit.SECONDS))
        return value.get()
    }

    private fun waitFor(description: String, condition: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 30_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (condition()) return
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
}
