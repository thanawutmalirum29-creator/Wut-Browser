package dev.wut.browser

import android.content.Context
import android.os.Build
import android.os.SystemClock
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
            js(engine, "window.__upgradeDone = false; window.fixtureStorage.write(${JSONObject.quote(marker)}).then(() => window.__upgradeDone = true); 'started'")
            waitFor("Upgrade fixture written") { js(engine, "window.__upgradeDone") == "true" }
            // Chromium persists Web Storage asynchronously and has no public synchronous flush
            // API. Keep this owned fixture alive through its normal persistence interval before
            // the instrumentation runner force-stops the process. A separate fresh-process
            // preflight below verifies durability before any APK replacement is attempted.
            SystemClock.sleep(10_000)
            main { engine.persistNow() }
        }
        assertTrue("Upgrade seed final checkpoint completed", store.awaitIdle())
        checkpoint.writeText(JSONObject().put("marker", marker).put("profile", profile)
            .put("oldVersionCode", installedVersionCode()).put("oldVersionName", BuildConfig.VERSION_NAME).toString())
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
        assertEquals("The published adaptive baseline was actually seeded", "0.1.1", previous.getString("oldVersionName"))
        assertEquals(2L, previous.getLong("oldVersionCode"))
        assertEquals("Network v0.1.2 was actually installed", "0.1.2", BuildConfig.VERSION_NAME)
        assertEquals(3L, installedVersionCode())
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
        assertEquals("A v0.1.1 session without a network field uses the existing system route", NetworkSettings(), snapshot.settings.network)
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
            js(engine, "window.__migrationRead = null; window.fixtureStorage.read().then(r => window.__migrationRead = r); 'started'")
            waitFor("Migrated profile storage read") { js(engine, "window.__migrationRead !== null") == "true" }
            val storage = JSONObject(js(engine, "window.__migrationRead"))
            File(context.filesDir, "source-migration-observations.json").writeText(JSONObject()
                .put("storage", storage).put("profile", tab.profileId)
                .put("beforeVersionCode", previous.getLong("oldVersionCode"))
                .put("afterVersionCode", installedVersionCode()).put("afterVersionName", BuildConfig.VERSION_NAME)
                .put("language", snapshot.settings.language).put("performanceMode", snapshot.settings.performanceMode.name)
                .put("customResidentCap", snapshot.settings.customResidentCap)
                .put("reduceBrowserEffects", snapshot.settings.reduceBrowserEffects)
                .put("prefer60HzDisplay", snapshot.settings.prefer60HzDisplay).put("isGame", tab.isGame)
                .put("networkMode", snapshot.settings.network.mode.name).put("restoredTabCount", snapshot.tabs.size)
                .put("timestampEpochMs", System.currentTimeMillis()).toString(2))
            for (field in listOf("local", "cookie", "indexed", "cache")) {
                assertEquals("$field survives the actual source-version migration", previous.getString("marker"), storage.optString(field))
            }
        }
        assertTrue("Migrated metadata checkpoint completed", store.awaitIdle())
    }

    private fun assertPersistentData(requireUpgrade: Boolean) {
        assertTrue("Seed phase checkpoint survives installation", checkpoint.exists())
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
            js(engine, "window.__upgradeRead = null; window.fixtureStorage.read().then(r => window.__upgradeRead = r); 'started'")
            waitFor("Upgrade storage read") { js(engine, "window.__upgradeRead !== null") == "true" }
            val storage = JSONObject(js(engine, "window.__upgradeRead"))
            File(context.filesDir, "upgrade-observations-${phase()}.json").writeText(JSONObject()
                .put("storage", storage).put("profile", state.getString("profile"))
                .put("url", js(engine, "location.href")).put("installedVersionCode", installedVersionCode()).toString(2))
            for (field in listOf("local", "cookie", "indexed", "cache")) {
                assertEquals("$field survives an in-place package update", state.getString("marker"), storage.optString(field))
            }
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
