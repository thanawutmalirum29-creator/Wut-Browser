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

/** Two phases orchestrated by scripts/upgrade-device-test.sh across an actual adb install -r. */
@RunWith(AndroidJUnit4::class)
class UpgradeDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val checkpoint get() = File(context.filesDir, "upgrade-checkpoint.json")
    private val tabId = "upgrade-fixture"

    @Test fun seedUpgradeData() {
        assumeTrue("Run through upgrade-device-test.sh", phase() == "seed")
        val marker = "upgrade-${UUID.randomUUID()}"
        SessionStore(context).save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = tabId, url = TEST_URL, title = "Upgrade fixture", pinned = true, keepAlive = true)),
            selectedTabId = tabId,
            favorites = listOf(Favorite("upgrade-favorite", "Upgrade fixture", TEST_URL)),
            settings = BrowserSettings(theme = "light", language = "en", keepScreenOn = true),
        ))
        var profile = "Default"
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            lateinit var engine: BrowserEngine
            scenario.onActivity {
                engine = it.engine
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
        assertEquals("light", snapshot.settings.theme)
        assertEquals("en", snapshot.settings.language)
        assertTrue(snapshot.settings.keepScreenOn)
        assertTrue(snapshot.favorites.any { it.id == "upgrade-favorite" })
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            lateinit var engine: BrowserEngine
            scenario.onActivity { engine = it.engine; engine.selectTab(tabId) }
            ready(engine)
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
