package dev.wut.browser

import android.content.Context
import android.os.Build
import android.os.Debug
import android.os.Process
import android.os.SystemClock
import android.util.AtomicFile
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.webkit.WebViewCompat
import dev.wut.browser.core.BrowserSettings
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.DEFAULT_PROFILE
import dev.wut.browser.core.PerformanceMode
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.fixtures.ProfileProcessMetrics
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
import org.junit.Test
import org.junit.runner.RunWith

/** Explicit opt-in, disposable-emulator endurance. No real game or account traffic. */
@RunWith(AndroidJUnit4::class)
class OwnedEnduranceDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private var scenario: ActivityScenario<MainActivity>? = null
    private lateinit var engine: BrowserEngine
    private val challenges = mutableSetOf<String>()
    private val ids = mutableListOf<String>()
    private val markers = mutableMapOf<String, String>()
    private val sessions = mutableMapOf<String, String>()
    private val documents = mutableMapOf<String, String>()
    private val profiles = mutableMapOf<String, String>()
    private val views = mutableMapOf<String, android.webkit.WebView>()
    private lateinit var output: File
    private lateinit var runId: String
    private var selectionRequests = 0
    private var actualTransitions = 0

    @After fun closeOwnedActivity() {
        scenario?.close()
        if (scenario != null) assertTrue("Final metadata checkpoint completed", SessionStore(context).awaitIdle())
    }

    @Test fun independentProfilesRetainDocumentsAndAdvancingStorageForActualDuration() {
        val arguments = InstrumentationRegistry.getArguments()
        assumeTrue("Duration lanes are explicitly opted in, never part of an ordinary quick run",
            arguments.getString("wutOwnedEndurance") == "true")
        val minutes = requireNotNull(arguments.getString("wutDurationMinutes")).toInt()
        require(minutes in listOf(1, 30, 60, 120)) { "Only protocol1 or actual30/60/120-minute lanes are defined" }
        runId = requireNotNull(arguments.getString("wutEnduranceRun"))
        require(UUID.fromString(runId).toString() == runId)
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        assertEquals("Only an actual emulator may own this destructive test fixture", "1",
            device.executeShellCommand("getprop ro.kernel.qemu").trim())
        assertEquals("This independent-session lane uses the capable API37 emulator", 37, Build.VERSION.SDK_INT)
        // Refuse an existing or unreadable session before creating evidence or
        // writing any fixture metadata. An opt-in argument alone is insufficient.
        assertFalse("A previous session directory must be preserved, never seeded over",
            File(context.noBackupFilesDir, "browser-session").exists())
        val store = SessionStore(context)
        assertTrue(store.awaitIdle())
        val previous = store.load()
        assertTrue("A fallback snapshot from a failed read is not a fresh install", store.snapshotReadable)
        assertNull(store.storageError)
        assertEquals("Only the exact empty/default snapshot may be seeded", BrowserSnapshot(), previous)
        output = File(context.filesDir, "android-endurance/$runId")
        check(!output.exists() && output.mkdirs()) { "Fresh evidence directory required" }
        val report = JSONObject().put("schema", 1).put("status", "running").put("runId", runId)
            .put("requestedMinutes", minutes).put("durationQualification", minutes != 1)
            .put("startedEpochMs", System.currentTimeMillis()).put("sdk", Build.VERSION.SDK_INT)
            .put("scope", "Eight real independent WebView profiles with owned five-store fixtures, retained Documents, native app foreground and actual monotonic time. One-minute lane validates the protocol only. No Wolvesville/gameplay, OS restart, thermal stress, external authentication, game FPS or release-signed-binary qualification.")
        val matrix = JSONArray()
        report.put("populations", matrix)
        checkpoint("status.json", report)
        try {
            val packageInfo = context.packageManager.getPackageInfo(context.packageName, 0)
            assertEquals("dev.wut.browser", context.packageName)
            assertEquals("0.1.3", packageInfo.versionName)
            assertEquals(4L, packageInfo.longVersionCode)
            device.wakeUp()
            val seed = "owned-endurance-anchor-$runId"
            store.save(BrowserSnapshot(
                tabs = listOf(BrowserTab(id = seed, url = FIXTURE, title = "Owned duration fixture", isGame = true)),
                profiles = previous.profiles, profileOperations = previous.profileOperations,
                selectedTabId = seed,
                settings = BrowserSettings(performanceMode = PerformanceMode.CUSTOM, customResidentCap = 8),
            ))
            assertTrue(store.awaitIdle())
            scenario = ActivityScenario.launch(MainActivity::class.java)
            scenario!!.onActivity { engine = it.engine }
            await("Acknowledged session/system route") { main { engine.sessionReady && engine.networkReady } }
            assertTrue("MULTI_PROFILE is mandatory, not a skipped pass", main { engine.multiProfileSupported })
            val first = open()
            main { assertTrue(engine.closeTab(seed, confirmed = true)) }
            ids += first
            for (count in listOf(1, 2, 4, 8)) {
                while (ids.size < count) ids += open()
                ids.filter { it !in markers }.forEach { id ->
                    val profile = profile(id)
                    assertNotEquals(DEFAULT_PROFILE, profile)
                    profiles[id] = profile
                    views[id] = main { requireNotNull(engine.webView(id)) }
                    documents[id] = js(id, "window.profileDocumentId")
                    sessions[id] = "owned-session-${UUID.randomUUID()}"
                    assertEquals(JSONObject.quote(sessions.getValue(id)), js(id,
                        "window.profileFixture.setSession(${JSONObject.quote(sessions.getValue(id))})"))
                    // Owned test-only heartbeat. Observed counts are diagnostics, never game FPS.
                    js(id, "window.__ownedEndurance={callbacks:0,lastPerformanceMs:performance.now()}; setInterval(()=>{window.__ownedEndurance.callbacks++;window.__ownedEndurance.lastPerformanceMs=performance.now()},1000); 'armed'")
                    markers[id] = marker(id, 0)
                    validate(id, call(id, "window.profileFixture.seed(${JSONObject.quote(markers.getValue(id))})"))
                }
                assertEquals(count, profiles.values.toSet().size)
                assertEquals(count, main { engine.webViewCount })
                val transitionsBefore = actualTransitions
                val selections = JSONArray()
                repeat(100) { index -> selections.put(select(ids[index % count])) }
                val paneCases = JSONArray()
                for (paneCount in listOf(1, minOf(2, count), minOf(4, count))) {
                    visible(ids.take(paneCount))
                    paneCases.put(JSONObject().put("requested", paneCount).put("observed", main { engine.visibleIds.size }))
                }
                val rows = JSONArray()
                ids.forEach { rows.put(observe(it)) }
                matrix.put(JSONObject().put("count", count).put("selectionRequests", 100)
                    .put("actualTransitions", actualTransitions - transitionsBefore).put("selections", selections)
                    .put("tabIds", JSONArray(ids.toList())).put("panes", paneCases)
                    .put("rows", rows).put("memory", ProfileProcessMetrics(context).capture("endurance-$count")))
                checkpoint("status.json", report)
            }
            assertEquals(8, profiles.values.toSet().size)
            assertEquals(400, selectionRequests)
            visible(ids.take(2))
            assertForeground(device)
            val started = SystemClock.elapsedRealtime()
            val cpuStarted = Process.getElapsedCpuTime()
            report.put("timedStartedElapsedMs", started).put("timedStartedEpochMs", System.currentTimeMillis())
                .put("webViewVersion", main { engine.webViewVersion }).put("initialSelectionRequests", selectionRequests)
                .put("initialActualTransitions", actualTransitions)
                .put("actualProfiles", JSONObject(profiles as Map<*, *>))
            checkpoint("status.json", report)
            var priorElapsed = 0L
            for (minute in 1..minutes) {
                val target = started + minute * 60_000L
                while (SystemClock.elapsedRealtime() < target) {
                    assertForeground(device)
                    SystemClock.sleep(minOf(5_000L, (target - SystemClock.elapsedRealtime()).coerceAtLeast(1L)))
                }
                assertForeground(device)
                val selection = select(ids[(minute - 1) % ids.size])
                if (minute % 10 == 0) visible(ids.take(if (minute % 20 == 0) 2 else 4))
                val rows = JSONArray()
                ids.forEach { id ->
                    // Check the previous committed generation before making the next write.
                    val before = observe(id)
                    markers[id] = marker(id, minute)
                    val after = call(id, "window.profileFixture.seed(${JSONObject.quote(markers.getValue(id))})")
                    validate(id, after)
                    rows.put(JSONObject().put("tabId", id).put("profileId", profiles.getValue(id))
                        .put("before", before).put("after", after))
                }
                val elapsed = SystemClock.elapsedRealtime() - started
                assertTrue("Every requested minute passes on the real Android monotonic clock", elapsed >= minute * 60_000L)
                assertTrue(elapsed > priorElapsed)
                priorElapsed = elapsed
                assertEquals(8, main { engine.webViewCount })
                val memory = Debug.MemoryInfo().also(Debug::getMemoryInfo)
                val row = JSONObject().put("minute", minute).put("elapsedMs", elapsed)
                    .put("timestampEpochMs", System.currentTimeMillis()).put("rows", rows)
                    .put("appAndInstrumentationPssKb", memory.totalPss)
                    .put("appAndInstrumentationCpuMs", Process.getElapsedCpuTime() - cpuStarted)
                    .put("foregroundPackage", device.currentPackageName).put("screenOn", device.isScreenOn)
                    .put("visibleTabs", JSONArray(main { engine.visibleIds.toList() }))
                    .put("selection", selection).put("selectionRequests", selectionRequests)
                    .put("actualTransitions", actualTransitions)
                checkpoint("checkpoint-%03d.json".format(minute), row)
                report.put("completedMinutes", minute).put("elapsedMs", elapsed).put("timedWrites", minute * 8)
                    .put("selectionRequests", selectionRequests).put("actualTransitions", actualTransitions)
                    .put("checkpointFiles", minute)
                checkpoint("status.json", report)
                InstrumentationRegistry.getInstrumentation().sendStatus(2, android.os.Bundle().apply {
                    putString("stream", "\nWUT owned endurance: $minute/$minutes minutes, 8 profiles, ${minute * 8} acknowledged generations, elapsed=${elapsed}ms\n")
                })
            }
            report.put("finalMemory", ProfileProcessMetrics(context).capture("endurance-final-$minutes"))
                .put("status", "passed").put("finishedEpochMs", System.currentTimeMillis())
            checkpoint("status.json", report)
        } catch (failure: Throwable) {
            report.put("status", "failed").put("error", failure.stackTraceToString().take(8_000))
                .put("finishedEpochMs", System.currentTimeMillis())
            checkpoint("status.json", report)
            throw failure
        }
    }

    private fun marker(id: String, minute: Int) = "owned-$runId-${ids.indexOf(id)}-$minute"
    private fun assertForeground(device: UiDevice) {
        assertTrue("Actual emulator screen stays on", device.isScreenOn)
        assertEquals("The owned app remains foreground; background time is not relabelled", context.packageName, device.currentPackageName)
    }
    private fun select(id: String): JSONObject {
        val before = main { val prior = engine.selectedId; engine.selectTab(id); assertEquals(id, engine.selectedId); prior }
        selectionRequests++
        val changed = before != id
        if (changed) actualTransitions++
        return JSONObject().put("request", selectionRequests).put("before", before ?: JSONObject.NULL)
            .put("requested", id).put("after", id).put("transition", changed)
    }
    private fun visible(chosen: List<String>) {
        main {
            engine.setVisibleTabs(chosen)
            engine.tabWarning?.let { warning ->
                assertEquals("Only this explicit owned pane expansion may be accepted", chosen.size, warning.panes)
                engine.respondToTabWarning(true)
            }
        }
        await("Explicit owned pane request is actually applied") { main { engine.visibleIds.toSet() == chosen.toSet() } }
    }
    private fun open(): String {
        val id = main { engine.addTab(FIXTURE, isGame = true) }
        assertTrue(id.isNotEmpty())
        await("Durable independent tab mapping") { main { engine.tab(id) != null && id !in engine.pendingTabIds } }
        main {
            engine.tabWarning?.let { warning ->
                assertFalse("No popup or unrelated request may be accepted", warning.popup)
                engine.respondToTabWarning(true)
            }
        }
        await("Real WebView and fixture readiness") {
            main { engine.webView(id) != null && id !in engine.restoringTabIds } && js(id, "window.profileFixtureReady === true") == "true"
        }
        return id
    }
    private fun profile(id: String): String = main {
        val expected = requireNotNull(engine.tab(id)).profileId
        assertEquals(expected, WebViewCompat.getProfile(requireNotNull(engine.webView(id))).name)
        expected
    }
    private fun observe(id: String): JSONObject {
        assertSame("Original WebView remains alive", views.getValue(id), main { engine.webView(id) })
        assertEquals(profiles.getValue(id), profile(id))
        assertEquals(documents.getValue(id), js(id, "window.profileDocumentId"))
        val value = call(id, "window.profileFixture.read()")
        validate(id, value)
        value.put("observedHeartbeat", JSONObject(js(id, "window.__ownedEndurance")))
            .put("visibilityState", js(id, "document.visibilityState"))
        return value
    }
    private fun validate(id: String, value: JSONObject) {
        for (key in listOf("cookie", "local", "indexed", "cache", "serviceWorker")) {
            assertEquals("Owned profile $id exact $key generation", markers.getValue(id), value.getString(key))
        }
        assertEquals(sessions.getValue(id), value.getString("session"))
        assertEquals(documents.getValue(id), JSONObject.quote(value.getString("documentId")))
        val worker = value.getJSONObject("worker")
        assertTrue(worker.getBoolean("registered") && worker.getBoolean("controlling") && worker.getBoolean("fetchHandled"))
        assertEquals(worker.getString("challenge"), worker.getString("replyChallenge"))
        assertTrue("A fresh real SW challenge is required", challenges.add(worker.getString("challenge")))
        assertEquals(markers.getValue(id), worker.getString("indexedMarker"))
        assertEquals(markers.getValue(id), worker.getString("cacheMarker"))
        assertEquals("https://appassets.androidplatform.net/test/profiles/", worker.getString("scope"))
        assertEquals("https://appassets.androidplatform.net/test/profiles/sw.js", worker.getString("scriptUrl"))
    }
    private fun call(id: String, expression: String): JSONObject {
        js(id, "window.__enduranceCall={done:false};Promise.resolve().then(()=>$expression).then(value=>window.__enduranceCall={done:true,value},error=>window.__enduranceCall={done:true,error:String(error)});'started'")
        await("Actual owned asynchronous storage result") { js(id, "window.__enduranceCall.done") == "true" }
        val result = JSONObject(js(id, "window.__enduranceCall"))
        assertFalse(result.toString(), result.has("error"))
        return result.getJSONObject("value")
    }
    private fun js(id: String, expression: String): String {
        val result = AtomicReference<String>()
        val done = CountDownLatch(1)
        main { requireNotNull(engine.webView(id)).evaluateJavascript(expression) { result.set(it); done.countDown() } }
        assertTrue("Native JavaScript callback", done.await(10, TimeUnit.SECONDS))
        return result.get()
    }
    private fun await(label: String, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 45_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (predicate()) return
            SystemClock.sleep(100)
        }
        fail(label)
    }
    private fun <T> main(action: () -> T): T {
        val value = AtomicReference<T>()
        val error = AtomicReference<Throwable?>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync { try { value.set(action()) } catch (failure: Throwable) { error.set(failure) } }
        error.get()?.let { throw it }
        return value.get()
    }
    private fun checkpoint(name: String, value: JSONObject) {
        val file = AtomicFile(File(output, name))
        val stream = file.startWrite()
        try { stream.write((value.toString(2) + "\n").toByteArray(Charsets.UTF_8)); file.finishWrite(stream) }
        catch (failure: Throwable) { file.failWrite(stream); throw failure }
    }
    companion object { private const val FIXTURE = "https://appassets.androidplatform.net/test/profiles/index.html" }
}
