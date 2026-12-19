package dev.wut.browser

import android.content.Context
import android.graphics.Bitmap
import android.util.Base64
import android.net.Uri
import android.os.Debug
import android.os.Process
import android.os.SystemClock
import android.webkit.WebView
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserSettings
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.DEFAULT_PROFILE
import dev.wut.browser.core.TEST_URL
import dev.wut.browser.core.WOLVESVILLE_URL
import dev.wut.browser.core.RoomCommand
import dev.wut.browser.core.roomMask
import dev.wut.browser.engine.RoomActions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import dev.wut.browser.core.PerformanceMode
import dev.wut.browser.core.TabLifecycle
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.engine.BrowserHost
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
        val store = SessionStore(context)
        store.save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = seed, url = TEST_URL, title = "Controlled test")),
            selectedTabId = seed,
            settings = BrowserSettings(performanceMode = PerformanceMode.CUSTOM, customResidentCap = 8),
        ))
        assertTrue("Initial encrypted session checkpoint completed", store.awaitIdle())
        scenario = ActivityScenario.launch(MainActivity::class.java)
        engine = scenario.awaitSystemEngine()
        waitFor("Encrypted session startup completed") { main { engine.sessionReady && engine.networkReady } }
        main {
            assertNull("Cold startup must not select a saved website", engine.selectedId)
            assertEquals(0, engine.webViewCount)
            assertNull(engine.webView(seed))
            engine.selectTab(seed)
            engine.webView(seed)
        }
        ready(seed)
    }

    @After fun finish() {
        if (::scenario.isInitialized) scenario.close()
        assertTrue("Final encrypted session checkpoint completed", SessionStore(context).awaitIdle())
    }

    // Local HTML only. Disable network access before assigning the allowed origin.
    private fun game(body: String): String {
        val id = main { engine.addTab(TEST_URL, isGame = true) }
        ready(id)
        val html = """<!doctype html><html><head><meta charset="utf-8">
          <meta name="viewport" content="width=device-width,initial-scale=1">
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
          <style>button{display:block;width:160px;height:60px}</style></head>
          <body><script>window.taps = []</script>$body</body></html>"""
        main {
            val view = requireNotNull(engine.webView(id))
            view.settings.blockNetworkLoads = true
            view.loadDataWithBaseURL(WOLVESVILLE_URL, html, "text/html", "UTF-8", WOLVESVILLE_URL)
        }
        waitFor("Offline game fixture ready") {
            main { engine.tab(id)?.url == WOLVESVILLE_URL && engine.tab(id)?.progress == 100 } &&
                javascript(id, "Array.isArray(window.taps)") == "true"
        }
        return id
    }

    @Test fun startAndReplayReachSplitGamesWithoutHidingEitherPane() {
        assumeTrue(main { engine.multiProfileSupported })
        val ids = List(2) {
            game("""<button>เชิญ</button><button id="play">เริ่มเกม</button>
                <script>
                  const play = document.getElementById('play')
                  window.eventsSeen = []
                  for (const type of ['pointerdown','pointerup','pointercancel','click']) {
                    document.addEventListener(type, e => eventsSeen.push([type,e.target.id,e.clientX,e.clientY]))
                  }
                  play.onclick = function () {
                    window.taps.push(play.textContent)
                    play.textContent = 'เล่นกับเพื่อนอีกครั้ง'
                  }
                </script>""")
        }
        main { engine.setVisibleTabs(ids) }
        waitFor("Both game surfaces are attached") {
            main { ids.all { id ->
                val page = engine.roomResident(id)
                page != null && engine.roomReady(id, page) && !page.isLayoutRequested &&
                    (page.parent as? android.view.View)?.let { it.width > 0 && it.height > 0 && !it.isLayoutRequested } == true
            } }
        }
        val pages = main { ids.map { requireNotNull(engine.roomResident(it)) } }
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val ball = By.desc("คำสั่งด่วน ลากเพื่อย้าย")
        val focus = main { engine.selectedId }
        fun bounds() = pages.map { page ->
            val rect = android.graphics.Rect()
            (page.parent as? android.view.View)?.getGlobalVisibleRect(rect)
            rect
        }
        val before = main {
            // Only expose the browser's own buttons to UiAutomator, not the HTML labels.
            pages.forEach { it.importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS }
            bounds()
        }
        assertTrue(before.all { !it.isEmpty })
        var moved = false
        val observer = android.view.ViewTreeObserver.OnPreDrawListener {
            if (engine.selectedId != focus || bounds() != before) moved = true
            true
        }
        main { pages.first().rootView.viewTreeObserver.addOnPreDrawListener(observer) }
        try {
            val commands = listOf("เริ่มเกม", "เล่นกับเพื่อนอีกครั้ง")
            val probe = context.assets.open("room-probe.js").bufferedReader().use { it.readText() }
            for ((i, label) in commands.withIndex()) {
                val command = if (i == 0) RoomCommand.START else RoomCommand.REPLAY
                waitFor("Quick actions available") { device.hasObject(ball) }
                device.findObject(ball).click()
                val control = By.pkg(context.packageName).text(label)
                waitFor("Command visible: $label") { device.hasObject(control) }
                device.findObject(control).click()
                val expected = JSONArray(commands.take(i + 1)).toString()
                try {
                    waitFor("$label completed on both tabs") {
                        ids.all { javascript(it, "window.taps") == expected } && device.hasObject(ball)
                    }
                } catch (failure: AssertionError) {
                    // Only the two offline fixtures. Report the actual event sequence,
                    // viewport and hit test so a missed tap is distinct from a repeated one.
                    val state = ids.map { id ->
                        val frame = javascript(id, "[window.taps,window.eventsSeen,document.hidden,innerWidth,innerHeight,visualViewport.scale]")
                        val hit = javascript(id, "$probe('${command.name}',false,null,null)")
                        "$frame target=$hit"
                    }
                    throw AssertionError("${failure.message}. Frames: $state, changed=$moved, ball=${device.hasObject(ball)}", failure)
                }
                main {
                    assertFalse("A pane moved or focus changed during $label", moved)
                    assertEquals(ids, engine.visibleIds.toList())
                    ids.forEachIndexed { index, id -> assertSame(pages[index], engine.roomResident(id)) }
                }
            }
        } finally {
            main { pages.first().rootView.viewTreeObserver.removeOnPreDrawListener(observer) }
        }
    }

    @Test fun roomButtonsReachHiddenAndSuspendedGamesWithoutSwitchingTabs() {
        lateinit var activity: MainActivity
        scenario.onActivity { activity = it }
        val actions = RoomActions(activity, engine)
        fun send(command: RoomCommand) = runBlocking {
            withContext(Dispatchers.Main) { actions.send(command) }
        }
        val invitation = """<div id="dialog" role="dialog"><h2>คำเชิญใหม่</h2>
            <button onclick="taps.push('cancel')">ยกเลิก</button>
            <button onclick="taps.push('join')">เข้าร่วม</button></div>"""
        val mail = game("""<button aria-label="คำเชิญใหม่"
            onclick="taps.push('mail');this.remove();document.getElementById('dialog').hidden=false">✉</button>""" +
            invitation.replace("role=", "hidden role="))
        val opened = game(invitation)
        // No text, accessibility labels or actual game assets on this tab. Change
        // its pixels only when the delivered event is inside the expected control.
        val frames = JSONArray()
        for (state in listOf("lobby", "invitation", "room", "continue", "replay")) {
            val height = if (state in listOf("continue", "replay")) 966 else 746
            val bitmap = Bitmap.createBitmap(roomMask(state), 574, height, Bitmap.Config.ARGB_8888)
            val png = java.io.ByteArrayOutputStream()
            try { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, png)) } finally { bitmap.recycle() }
            frames.put("data:image/png;base64," + Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP))
        }
        val canvas = game("""<canvas width="574" height="746"
                style="position:fixed;top:0;left:0;width:min(100vw,76vh);height:auto"></canvas>
            <script>
              const page = document.querySelector('canvas'), ctx = page.getContext('2d')
              const targets = [['mail',10,575,110,666],['join',445,463,545,487],['start',418,546,566,624],
                ['continue',92,549,482,647],['replay',157,876,493,960]]
              const images = ($frames).map(src => {const img = new Image(); img.src=src; return img})
              let i = 0
              function paint() {
                if (i === images.length) return ctx.clearRect(0,0,page.width,page.height)
                page.height = images[i].naturalHeight
                page.style.width = page.height === 746 ? 'min(100vw,76vh)' : 'min(100vw,58vh)'
                ctx.drawImage(images[i],0,0)
              }
              Promise.all(images.map(img => img.decode())).then(() => {
                paint()
                page.onclick = event => {
                  const x=event.offsetX*page.width/page.clientWidth, y=event.offsetY*page.height/page.clientHeight
                  if (i >= targets.length) return taps.push('extra')
                  const [label,l,t,r,b]=targets[i]
                  if (x<l || x>r || y<t || y>b) return taps.push('miss')
                  taps.push(label); i++; paint()
                }
                window.painted = true
              })
            </script>""")
        waitFor("Anonymous canvas frames decoded") { javascript(canvas, "window.painted") == "true" }
        val room = game("""<button>เชิญ</button><button id="go">เริ่มเกม</button>
            <script>document.getElementById('go').onclick = function () {
              taps.push(['start','continue','replay'][taps.length])
              this.textContent = ['เริ่มเกม','ดำเนินการต่อ','เล่นกับเพื่อนอีกครั้ง','จบ'][taps.length]
            }</script>""")
        waitFor("No background view is attached to the visible window") {
            main { activity.hasWindowFocus() && engine.roomResident(mail)?.parent == null &&
                engine.roomResident(canvas)?.parent == null &&
                engine.roomResident(opened)?.parent == null && engine.roomResident(room)?.isShown == true }
        }
        main { assertTrue(engine.suspendTab(opened)) }
        val views = main { listOf(mail, opened, canvas, room, seed).associateWith { engine.roomResident(it) } }
        val result = send(RoomCommand.INVITE)
        assertEquals("All game tabs, excluding the non-game tab", 4, result.total)
        assertEquals("Hidden invitation dispatch: $result, envelope=" + javascript(mail, "taps.join(',')") +
            ", dialog=" + javascript(opened, "taps.join(',')") +
            ", canvas=" + javascript(canvas, "taps.join(',')"), 3, result.sent)
        waitFor("Envelope before Join, with no repeated touches") {
            javascript(mail, "taps.join(',')") == "\"mail,join\"" &&
                javascript(canvas, "taps.join(',')") == "\"mail,join\"" &&
                javascript(opened, "taps.join(',')") == "\"join\""
        }
        assertEquals("\"\"", javascript(room, "taps.join(',')"))
        main {
            assertEquals(room, engine.selectedId)
            assertEquals(setOf(room), engine.visibleIds)
            assertEquals(TabLifecycle.Suspended, engine.tab(opened)?.state)
            for (id in listOf(mail, opened, canvas)) assertNull(engine.roomResident(id)?.parent)
            engine.selectTab(seed)
        }
        waitFor("All games are now in the background") {
            main { engine.roomResident(room)?.parent == null && engine.roomResident(seed)?.isShown == true }
        }
        for ((command, expected) in listOf(RoomCommand.START to "start",
            RoomCommand.CONTINUE to "start,continue", RoomCommand.REPLAY to "start,continue,replay")) {
            val dispatch = send(command)
            assertEquals("$command on hidden room: $dispatch, canvas=" + javascript(canvas, "taps.join(',')"),
                2, dispatch.sent)
            assertEquals(4, dispatch.total)
            assertEquals("\"$expected\"", javascript(room, "taps.join(',')"))
            assertEquals("\"mail,join,$expected\"", javascript(canvas, "taps.join(',')"))
        }
        assertEquals("\"mail,join\"", javascript(mail, "taps.join(',')"))
        assertEquals("\"mail,join,start,continue,replay\"", javascript(canvas, "taps.join(',')"))
        assertEquals("\"join\"", javascript(opened, "taps.join(',')"))
        main {
            assertEquals(TabLifecycle.Suspended, engine.tab(opened)?.state)
            assertEquals(seed, engine.selectedId)
            assertEquals(setOf(seed), engine.visibleIds)
            views.forEach { (id, before) -> assertSame(before, engine.roomResident(id)) }
        }
    }

    @Test fun lastTabAndNewLocalTabsStayBlankUntilNavigation() {
        assumeTrue(main { engine.multiProfileSupported })
        val first = main {
            assertTrue(engine.closeTab(seed, confirmed = true))
            assertTrue(engine.tabs.isEmpty())
            assertTrue(engine.visibleIds.isEmpty())
            assertNull(engine.selectedId)
            assertEquals(listOf(DEFAULT_PROFILE), engine.profiles.map { it.id })
            engine.addTab()
        }
        val second = main { engine.addTab() }
        waitFor("Blank tab mappings saved") { main { engine.pendingTabIds.isEmpty() } }
        val store = SessionStore(context)
        assertTrue(store.awaitIdle())
        assertEquals(setOf(first, second), store.load().tabs.map { it.id }.toSet())
        main {
            assertEquals(0, engine.webViewCount)
            assertTrue(engine.tabs.all { it.url == "about:blank" && !it.isGame && it.cloud == null && it.muted })
            assertTrue(engine.navigate(second, TEST_URL))
        }
        ready(second)
        assertEquals(1, main { engine.webViewCount })
    }

    @Test fun oneTwoFourEightTabsAndOneHundredSwitchesRetainWebViewsAndDocuments() {
        val ids = mutableListOf(seed)
        val metrics = JSONArray()
        for (count in listOf(1, 2, 4, 8)) {
            while (ids.size < count) ids += main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE) }
            ids.forEach(::ready)
            assertTrue("Legacy switch metrics use the shared Default profile",
                main { ids.all { engine.tab(it)?.profileId == DEFAULT_PROFILE } })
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
                .put("sessionMode", "sharedDefault")
                .put("elapsedMs", elapsed).put("appProcessCpuMs", cpu)
                .put("appProcessCpuPercentOneCore", 100.0 * cpu / elapsed.coerceAtLeast(1))
                .put("appProcessPssKb", memory.totalPss)
                .put("performanceMode", "CUSTOM").put("requestedResidentCap", 8)
                .put("measuredPressure", main { engine.adaptiveState.pressure.name })
                .put("effectiveResidentCap", main { engine.resourceGuidance.residentCap })
                .put("scope", "App/instrumentation process only; excludes out-of-process WebView renderers"))
        }
        record("tabs_and_switches", JSONObject().put("status", "passed")
            .put("sessionMode", "sharedDefault").put("samples", metrics))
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
        exerciseBottomKeyboard()
        val ids = listOf(seed) + (1..3).map { main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE) } }
        ids.forEach(::ready)
        val views = main { ids.associateWith { engine.webView(it) } }
        val documents = ids.associateWith { javascript(it, "window.fixtureInstanceId") }
        val visibility = JSONArray()
        for (count in listOf(1, 2, 4, 2, 1)) {
            main {
                val budget = engine.resourceGuidance.maxVisiblePanes
                engine.setVisibleTabs(ids.take(count))
                assertEquals(ids.take(count).toSet(), engine.visibleIds)
                visibility.put(JSONObject().put("requested", count).put("visible", engine.visibleIds.size)
                    .put("measuredPaneBudget", budget))
            }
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
            .put("sessionMode", "sharedDefault")
            .put("visibility", visibility)
            .put("scope", "Engine visibility, adaptive expansion gates and Activity orientation; a gated four-pane request is not a four-pane pass"))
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
        main { assertTrue("Cleared profile requires an explicit reload", engine.loadDeferredTab(a)) }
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
        val protected = main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE, isGame = true) }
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
            .put("sessionMode", "sharedDefault")
            .put("scope", "Synthetic Android trim callback; protected fixture explicitly marked as a game; not an actual OS low-memory kill"))
    }

    @Test fun metadataRestoresAfterActivityRecreationWithSameProfileAndTabSettings() {
        assumeTrue("Independent default tabs require a WebView provider with MULTI_PROFILE", main { engine.multiProfileSupported })
        val extra = main { engine.addTab(TEST_URL) }
        ready(extra)
        val allocatedProfileId = main { requireNotNull(engine.tab(extra)).profileId }
        assertNotEquals("A default new tab allocates an independent profile", DEFAULT_PROFILE, allocatedProfileId)
        assertEquals("The new WebView uses the allocated profile", allocatedProfileId,
            main { androidx.webkit.WebViewCompat.getProfile(requireNotNull(engine.webView(extra))).name })
        main { engine.togglePin(extra); engine.toggleKeepAlive(extra) }
        scenario.recreate()
        engine = scenario.awaitSystemEngine()
        waitFor("Recreated session startup completed") { main { engine.sessionReady && engine.networkReady } }
        val restored = main { engine.tabs.firstOrNull { it.id == extra } }
        assertNotNull(restored)
        assertTrue(restored!!.pinned)
        assertTrue(restored.keepAlive)
        assertEquals("Recreation preserves the exact allocated profile", allocatedProfileId, restored.profileId)
        ready(extra)
        val actualProfileId = main { androidx.webkit.WebViewCompat.getProfile(requireNotNull(engine.webView(extra))).name }
        assertEquals("The recreated WebView reloads the same independent profile", allocatedProfileId, actualProfileId)
        record("activity_recreation", JSONObject().put("status", "passed")
            .put("sessionMode", "independent").put("allocatedProfileId", allocatedProfileId)
            .put("restoredProfileId", restored.profileId).put("actualWebViewProfileId", actualProfileId)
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
        val temporary = (1..7).map { main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE) } }
        temporary.forEach(::ready)
        main { engine.selectTab(seed) }
        temporary.forEach { id -> main { assertTrue(engine.closeTab(id, confirmed = true)) } }
        assertEquals(1, main { engine.webViewCount })
        assertEquals(listOf(seed), main { engine.tabs.map { it.id } })
        assertSame(remaining, main { engine.webView(seed) })
        record("close_ownership", JSONObject().put("status", "passed")
            .put("sessionMode", "sharedDefault")
            .put("scope", "Engine WebView ownership count; a long-running heap leak analysis is still required"))
    }

    @Test fun canceledFilePickerReturnsNullAfterDurableCheckpointWithoutReloadingThePage() {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val original = main { engine.webView(seed) }
        val document = javascript(seed, "window.fixtureInstanceId")
        val callback = watchFileCallback()
        main { engine.togglePin(seed) }
        try {
            tapFixtureFileInput(device)
            waitFor("System file picker opened") { pickerIsVisible(device) }
            capturePicker(device, "cancel-open")
            val saved = SessionStore(context).load()
            assertTrue("Tab changes were durably saved before leaving the app", saved.tabs.first { it.id == seed }.pinned)
            repeat(3) {
                if (callback.first.count > 0) {
                    device.pressBack()
                    callback.first.await(2, TimeUnit.SECONDS)
                }
            }
            assertTrue("Cancel returns the pending WebView callback", callback.first.await(10, TimeUnit.SECONDS))
            assertNull("Cancel must not grant any content URI", callback.second.get())
            waitFor("Browser returned after cancel") { device.currentPackageName == context.packageName }
            assertFalse(main { engine.savingForExternal })
            assertSame(original, main { engine.webView(seed) })
            assertEquals(document, javascript(seed, "window.fixtureInstanceId"))
            assertEquals("0", javascript(seed, "document.getElementById('upload').files.length"))
            record("file_picker_cancel", JSONObject().put("status", "passed")
                .put("scope", "Real fixture input gesture, system picker, encrypted checkpoint and null cancellation callback"))
        } finally {
            capturePicker(device, "cancel-final")
        }
    }

    @Test fun selectingControlledDownloadReturnsAContentUriAndTheFixtureFilename() {
        assumeTrue("Controlled file is seeded only by scripts/device-tests.sh",
            InstrumentationRegistry.getArguments().getString("wutUploadFixture") == "true")
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val callback = watchFileCallback()
        val document = javascript(seed, "window.fixtureInstanceId")
        try {
            tapFixtureFileInput(device)
            waitFor("System picker opened for fixture selection") { pickerIsVisible(device) }
            capturePicker(device, "select-open")
            // ACTION_GET_CONTENT may first expose Android's app chooser on a fresh emulator.
            waitFor("Documents UI or Files app choice appeared") {
                device.currentPackageName.orEmpty().endsWith("documentsui") || device.findObject(By.text("Files")) != null
            }
            val filesApp = device.findObject(By.text("Files"))
            if (device.currentPackageName == "android" && filesApp != null) filesApp.click()
            waitFor("Documents UI opened") { device.currentPackageName.orEmpty().endsWith("documentsui") }
            if (device.findObject(By.text("wut-upload-fixture.txt")) == null) {
                val roots = device.findObject(By.desc("Show roots")) ?: device.findObject(By.desc("Navigate up"))
                if (roots != null) roots.click()
                waitFor("Downloads root available") { device.findObject(By.text("Downloads")) != null }
                device.findObject(By.text("Downloads")).click()
            }
            waitFor("Owned fixture appears in Downloads") { device.findObject(By.text("wut-upload-fixture.txt")) != null }
            device.findObject(By.text("wut-upload-fixture.txt")).click()
            if (!callback.first.await(2, TimeUnit.SECONDS)) {
                val confirm = device.findObject(By.text("OPEN")) ?: device.findObject(By.text("SELECT"))
                confirm?.click()
            }
            assertTrue("Selected file returned to the WebView", callback.first.await(15, TimeUnit.SECONDS))
            val uris = requireNotNull(callback.second.get())
            assertEquals(1, uris.size)
            assertEquals("content", uris.single().scheme)
            waitFor("Controlled filename appears in the page") {
                javascript(seed, "document.getElementById('file-result').textContent.includes('wut-upload-fixture.txt')") == "true"
            }
            assertEquals(document, javascript(seed, "window.fixtureInstanceId"))
            assertEquals("1", javascript(seed, "document.getElementById('upload').files.length"))
            record("file_picker_selection", JSONObject().put("status", "passed")
                .put("scope", "One host-seeded synthetic Downloads file selected through Android UI; local fixture displayed its filename; no contents transmitted"))
        } finally {
            capturePicker(device, "select-final")
        }
    }

    private fun watchFileCallback(): Pair<CountDownLatch, AtomicReference<Array<Uri>?>> {
        val complete = CountDownLatch(1)
        val received = AtomicReference<Array<Uri>?>(null)
        main {
            val original = requireNotNull(engine.host)
            engine.host = object : BrowserHost by original {
                override fun onFileChooser(tabId: String, callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
                    return original.onFileChooser(tabId, ValueCallback { uris ->
                        received.set(uris)
                        callback.onReceiveValue(uris)
                        complete.countDown()
                    }, params)
                }
            }
        }
        return complete to received
    }

    @Suppress("DEPRECATION")
    private fun exerciseBottomKeyboard() {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val view = main { requireNotNull(engine.selectedWebsite()) }
        val document = javascript(seed, "window.fixtureInstanceId")
        javascript(seed, """(() => {
            const field = document.getElementById('marker')
            field.value = ''
            field.scrollIntoView({block:'end'})
            field.addEventListener('keydown', e => { if (e.key === 'Enter') { field.value = ''; e.preventDefault() } })
        })()""")
        InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        val dimensions = "[innerWidth, innerHeight, document.getElementById('canvas').width, document.getElementById('canvas').height]"
        val viewport = javascript(seed, dimensions)
        val center = JSONObject(javascript(seed, """(() => {
            const r = document.getElementById('marker').getBoundingClientRect()
            return { x:r.left+r.width/2, y:r.top+r.height/2 }
        })()"""))
        val point = main {
            val origin = IntArray(2).also(view::getLocationOnScreen)
            (origin[0] + center.getDouble("x") * view.scale).toInt() to (origin[1] + center.getDouble("y") * view.scale).toInt()
        }
        assertTrue(device.click(point.first, point.second))
        waitFor("Owned chat field activates bottom keyboard") { main { view.kind == "text" && view.preview?.value == "" } }
        val enter = By.pkg(context.packageName).desc("Enter")
        waitFor("Enter key visible at bottom edge") {
            val bounds = device.findObject(enter)?.visibleBounds
            bounds != null && bounds.centerY() > device.displayHeight * .75
        }
        main { view.edit("insert", "ไทย Wut 7!") }
        waitFor("Actual field and its preview agree") {
            main { view.preview?.value == "ไทย Wut 7!" } &&
                javascript(seed, "document.activeElement.value === 'ไทย Wut 7!'") == "true"
        }
        assertEquals(viewport, javascript(seed, dimensions))
        main { view.edit("extend", "ArrowLeft") }
        waitFor("Shift + left selects the last character") {
            main { view.preview?.let { it.end == it.value.length && it.start == it.end - 1 } == true }
        }
        main { view.edit("extend", "ArrowRight") }
        waitFor("Reverse shift selection returns to its original anchor") {
            main { view.preview?.let { it.start == it.end && it.end == it.value.length } == true }
        }
        main { view.edit("key", "Backspace") }
        waitFor("Backspace reflected") { main { view.preview?.value == "ไทย Wut 7" } }
        device.findObject(enter).click()
        waitFor("Page cleared field after Enter") { main { view.preview?.value == "" } }
        javascript(seed, """(() => {
            const field = document.createElement('input')
            field.id = 'test-private-field'
            field.type = 'password'
            field.style.position = 'fixed'
            document.body.append(field)
            field.focus({preventScroll:true})
        })()""")
        main { view.edit("insert", "owned-test") }
        waitFor("A sensitive focus change cannot expose a preview") {
            main { view.kind == "password" && view.preview == dev.wut.browser.ui.InputPreview.Masked }
        }
        assertEquals("true", javascript(seed, """(() => {
            const field = document.getElementById('test-private-field')
            field.type = 'text'
            field.select()
            const safe = WutEditor.preview()?.masked && WutEditor.edit({op:'copy'}) === ''
            field.remove()
            return safe
        })()"""))
        main { view.dismissKeys() }
        assertEquals(viewport, javascript(seed, dimensions))
        assertEquals(document, javascript(seed, "window.fixtureInstanceId"))
    }

    @Suppress("DEPRECATION")
    private fun tapFixtureFileInput(device: UiDevice) {
        javascript(seed, "document.getElementById('upload').scrollIntoView({block:'center'}); true")
        InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        val center = JSONObject(javascript(seed,
            "(() => { const r = document.getElementById('upload').getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()"))
        val point = main {
            val view = requireNotNull(engine.webView(seed))
            val origin = IntArray(2).also(view::getLocationOnScreen)
            (origin[0] + center.getDouble("x") * view.scale).toInt() to
                (origin[1] + center.getDouble("y") * view.scale).toInt()
        }
        assertTrue("A real user gesture reaches the owned fixture input", device.click(point.first, point.second))
    }

    private fun capturePicker(device: UiDevice, label: String) {
        runCatching { device.takeScreenshot(File(context.filesDir, "picker-$label.png")) }
        runCatching { device.dumpWindowHierarchy(File(context.filesDir, "picker-$label.xml")) }
    }

    private fun pickerIsVisible(device: UiDevice): Boolean = device.currentPackageName?.let {
        it == "android" || it.endsWith("documentsui")
    } == true

    private fun ready(id: String) {
        waitFor("Session ready before page lookup") { main { engine.sessionReady && engine.networkReady } }
        waitFor("Tab creation reached its durable checkpoint for $id") {
            main { engine.tab(id) != null && id !in engine.pendingTabIds }
        }
        main { engine.webView(id) }
        waitFor("Asynchronous view restoration completed for $id") {
            main { id !in engine.restoringTabIds && engine.webView(id) != null }
        }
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
