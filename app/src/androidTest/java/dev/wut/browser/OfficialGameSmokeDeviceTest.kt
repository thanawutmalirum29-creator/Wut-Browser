package dev.wut.browser

import android.content.Context
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import dev.wut.browser.core.BrowserSettings
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.WOLVESVILLE_URL
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.network.ManualNetworkDiagnostics
import java.io.File
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONObject
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/** One explicitly opted-in navigation. No game scripts, clicks, credentials or gameplay. */
@RunWith(AndroidJUnit4::class)
class OfficialGameSmokeDeviceTest {
    @Test fun openOneOfficialWolvesvillePageForVisualReview() {
        assumeTrue("Official network smoke is opt-in only",
            InstrumentationRegistry.getArguments().getString("wutRealGameSmoke") == "true")
        val context = ApplicationProvider.getApplicationContext<Context>()
        val store = SessionStore(context)
        val id = "official-game-smoke"
        store.deleteWebViewState(id)
        store.save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = id, url = WOLVESVILLE_URL, title = "Wolvesville", isGame = true)),
            selectedTabId = id,
            settings = BrowserSettings(language = "en"),
        ))
        assertTrue("Smoke session checkpoint completed", store.awaitIdle())
        val result = JSONObject().put("requestedUrl", WOLVESVILLE_URL).put("tabCount", 1)
            .put("login", "not tested").put("gameplay", "not tested")
            .put("actions", "One official URL navigation and one optional observational native DNS/TCP/TLS probe; no clicks, game JavaScript or credentials")
            .put("nativeDiagnostic", JSONObject().put("status", "not_started"))
            .put("visualReviewRequired", true)
        val started = SystemClock.elapsedRealtime()
        var scenario: ActivityScenario<MainActivity>? = null
        var engine: BrowserEngine? = null
        var failure: Throwable? = null
        try {
            scenario = ActivityScenario.launch(MainActivity::class.java)
            scenario.onActivity { engine = it.engine }
            waitFor("Encrypted smoke session and network route ready", 30_000) {
                main { engine?.let { it.sessionReady && it.networkReady } == true }
            }
            val browser = requireNotNull(engine)
            main { browser.selectTab(id) }
            waitFor("Official URL load completed", 60_000) {
                main {
                    val tab = browser.tab(id)
                    tab != null && tab.progress == 100 && id !in browser.restoringTabIds &&
                        browser.webView(id) != null && tab.error == null
                }
            }
            val observedUrl = main { browser.webView(id)?.url.orEmpty() }
            val uri = java.net.URI(observedUrl)
            assertEquals("https", uri.scheme)
            assertTrue("Navigation stayed on the official Wolvesville host",
                uri.host == "wolvesville.com" || uri.host == "www.wolvesville.com")
            assertEquals("Only one real-game tab was opened", 1, main { browser.tabs.size })
            // Bounded rendering allowance; this is not a timing or game-FPS assertion.
            SystemClock.sleep(8_000)
            result.put("status", "official_url_completed_loading")
            // One separately reported TLS-only probe exercises named DNS when Android can
            // establish the effective SYSTEM route. External failure never changes smoke pass.
            result.put("nativeDiagnostic", observeNativeDiagnostic(context, browser))
        } catch (error: Throwable) {
            failure = error
            result.put("status", "unable_to_confirm_official_load")
                .put("failure", "${error.javaClass.simpleName}: ${error.message}")
        } finally {
            engine?.let { browser ->
                main {
                    result.put("observedUrl", browser.webView(id)?.url ?: JSONObject.NULL)
                        .put("title", browser.tab(id)?.title ?: JSONObject.NULL)
                        .put("progress", browser.tab(id)?.progress ?: JSONObject.NULL)
                        .put("mainFrameError", browser.tab(id)?.error ?: JSONObject.NULL)
                        .put("webViewVersion", browser.webViewVersion)
                }
            }
            val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
            result.put("screenshotCaptured", runCatching {
                device.takeScreenshot(File(context.filesDir, "official-game-smoke.png"))
            }.getOrDefault(false))
            result.put("hierarchyCaptured", runCatching {
                device.dumpWindowHierarchy(File(context.filesDir, "official-game-smoke.xml")); true
            }.getOrDefault(false))
            result.put("elapsedMs", SystemClock.elapsedRealtime() - started)
                .put("timestampEpochMs", System.currentTimeMillis())
                .put("device", android.os.Build.MODEL).put("sdk", android.os.Build.VERSION.SDK_INT)
            File(context.filesDir, "official-game-smoke.json").writeText(result.toString(2))
            scenario?.close()
            store.awaitIdle()
        }
        failure?.let { throw it }
    }

    private fun observeNativeDiagnostic(context: Context, engine: BrowserEngine): JSONObject {
        val observed = JSONObject().put("scope", "One manual SYSTEM-route DNS/TCP/TLS probe; no HTTP request, game ping, packet-loss or gameplay measurement")
            .put("startedEpochMs", System.currentTimeMillis())
        val probe = main { ManualNetworkDiagnostics(context, { engine.appliedNetworkRoute }, {}) }
        return try {
            observed.put("accepted", main { probe.start(WOLVESVILLE_URL) })
            val deadline = SystemClock.elapsedRealtime() + ManualNetworkDiagnostics.TOTAL_TIMEOUT_MS + 2_000
            while (SystemClock.elapsedRealtime() < deadline && main { probe.state.running }) SystemClock.sleep(100)
            if (main { probe.state.running }) main { probe.cancel() }
            val state = main { probe.state }
            observed.put("status", state.status.name).put("message", state.message ?: JSONObject.NULL)
                .put("route", state.route?.kind?.name ?: JSONObject.NULL)
                .put("origin", state.origin?.displayOrigin ?: JSONObject.NULL)
                .put("elapsedMs", state.elapsedMillis ?: JSONObject.NULL)
                .put("stages", JSONArray(state.stages.map {
                    JSONObject().put("kind", it.kind.name).put("status", it.status.name)
                        .put("elapsedMs", it.elapsedMillis ?: JSONObject.NULL).put("detail", it.detail ?: JSONObject.NULL)
                })).put("endedEpochMs", System.currentTimeMillis())
        } catch (error: Exception) {
            observed.put("status", "observational_probe_unavailable").put("errorClass", error.javaClass.simpleName)
        } finally { main { probe.dispose() } }
    }

    private fun waitFor(description: String, durationMs: Long, check: () -> Boolean) {
        val until = SystemClock.elapsedRealtime() + durationMs
        while (SystemClock.elapsedRealtime() < until) {
            if (check()) return
            SystemClock.sleep(250)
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
