package dev.wut.browser

import android.net.Uri
import android.os.SystemClock
import android.view.MotionEvent
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.TEST_URL
import dev.wut.browser.data.SessionStore
import dev.wut.browser.ui.clockView
import dev.wut.browser.ui.cloudApiAllowed
import dev.wut.browser.ui.cloudPlayer
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Real packaged WebView and request policy. No external host or game is contacted. */
@RunWith(AndroidJUnit4::class)
class CloudPlayerDeviceTest {
    // For software-only emulators without hardware acceleration. CI and
    // physical devices retain the existing deadlines by default.
    private val timeoutScale = InstrumentationRegistry.getArguments().getString("wutTimeoutScale")
        ?.toLongOrNull()?.coerceIn(1L, 12L) ?: 1L

    @Test fun packagedReceiverKeepsDocumentAcrossResize() {
        val target = "https://host.invalid:9443/api/"
        for (endpoint in listOf("pair", "device", "config", "play", "resume", "stop", "snapshot", "frame", "control")) {
            val uri = Uri.parse(target + endpoint)
            assertTrue(cloudApiAllowed(uri, "POST", false))
            assertTrue(cloudApiAllowed(uri, "OPTIONS", false))
            assertFalse(cloudApiAllowed(uri, "POST", true))
            assertFalse(cloudApiAllowed(uri, "GET", false))
        }
        for (url in listOf(
            "http://host.invalid/api/play", "https://wut-cloud.invalid/api/pair",
            "https://user@host.invalid/api/stop", target + "pair?secret", target + "resume#fragment",
            target + "%70lay", target + "admin",
        )) assertFalse(cloudApiAllowed(Uri.parse(url), "POST", false))

        // Launch the underlying browser on the packaged fixture too. Preserve pending
        // profile operations from the other tests in this disposable device suite.
        val store = SessionStore(ApplicationProvider.getApplicationContext())
        val previous = store.load()
        assertTrue(store.snapshotReadable)
        val tab = BrowserTab(id = "cloud-receiver-fixture", url = TEST_URL, title = "Receiver")
        store.save(BrowserSnapshot(tabs = listOf(tab), selectedTabId = tab.id,
            profiles = previous.profiles, profileOperations = previous.profileOperations))
        assertTrue(store.awaitIdle())
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.awaitSystemEngine()
            lateinit var view: WebView
            val expanded = AtomicBoolean()
            await("System route applied before attaching receiver") {
                var ready = false
                scenario.onActivity { ready = it.engine.sessionReady && it.engine.networkReady }
                ready
            }
            scenario.onActivity { activity ->
                assertNull(activity.engine.selectedWebsite())
                assertEquals(0, activity.engine.webViewCount)
                activity.engine.selectTab(tab.id)
            }
            lateinit var website: WebView
            await("Browser tab created") {
                var ready = false
                scenario.onActivity { activity ->
                    activity.engine.selectedWebsite()?.let { website = it; ready = true }
                }
                ready
            }
            await("Direct tab loaded the local Wut editor") {
                js(website, "document.readyState === 'complete' && !!window.WutEditor") == "true"
            }
            // Match a user's tap. A programmatic focus without an active
            // WebView can set activeElement without firing the focus event.
            scenario.onActivity { website.requestFocus() }
            assertEquals("Direct tab suppression, focus, edit, value", "[true,true,true,true]", js(website, """(() => {
                const field = document.createElement('textarea')
                document.body.prepend(field)
                field.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, composed:true, pointerType:'touch'}))
                const suppressed = field.inputMode === 'none'
                field.focus()
                const active = WutEditor.current() === field
                const edited = WutEditor.edit({op:'insert',text:'ไทย 42'})
                return [suppressed, active, edited, field.value === 'ไทย 42']
            })()"""))
            scenario.onActivity {
                assertNull(website.onCreateInputConnection(EditorInfo()))
                view = cloudPlayer(it, th = true, fullscreen = expanded::set)
                it.addContentView(view, FrameLayout.LayoutParams(360, 640))
                assertFalse(view.settings.allowFileAccess)
                assertFalse(view.settings.allowContentAccess)
                assertFalse(view.isSaveEnabled)
            }
            try {
                await("Packaged receiver initialized in portrait") {
                    js(view, """document.readyState === 'complete' && document.documentElement.lang === 'th'
                        && window.isSecureContext && typeof window.wutBack === 'function'
                        && innerHeight > innerWidth""") == "true"
                }
                assertEquals("false", js(view, "window.wutBack()"))
                assertEquals("true", js(view, """(() => {
                    const pin = document.getElementById('usePin')
                    const field = document.getElementById('key')
                    pin.click()
                    const numeric = field.type === 'password' && field.inputMode === 'numeric' && field.maxLength === 6
                    pin.click()
                    field.blur()
                    return numeric && field.maxLength === 128
                })()"""))
                assertEquals("true", js(view, """(() => {
                    const grid = tileLayout([1,1,1,1], '4', 2, false)
                    return grid.length === 4 && grid.every(box => box.width === 0.5 && box.height === 0.5)
                        && grid[3].left === 0.5 && grid[3].top === 0.5
                })()"""))
                assertEquals("true", js(view, """(() => {
                    const field = document.getElementById('key')
                    field.focus()
                    WutEditor.suppress(field)
                    WutEditor.edit({op:'insert',text:'กุ้ง'})
                    WutEditor.edit({op:'all'})
                    const secure = field.inputMode === 'none' && field.value.length === 4 &&
                        WutEditor.edit({op:'copy'}) === '' &&
                        JSON.stringify(WutEditor.preview()) === '{"masked":true}' &&
                        JSON.stringify(WutEditor.preview(field, true)) === '{"masked":true}'
                    field.value = ''
                    field.blur()
                    return secure && typeof WutKeyboard.open === 'function'
                })()"""))
                // Exercise the same JS transition and Back handler used by the UI, without
                // fabricating a live server or counting this as a stream test.
                js(view, "window.testDocument = document; zoom(true)")
                await("Fullscreen signal delivered to Android") { expanded.get() }
                scenario.onActivity { view.layoutParams = FrameLayout.LayoutParams(640, 360) }
                await("WebView updated to landscape") { js(view, "innerWidth > innerHeight") == "true" }
                assertEquals("true", js(view, "window.testDocument === document"))
                assertEquals("true", js(view, "window.wutBack()"))
                await("Native fullscreen exits") { !expanded.get() }
                scenario.onActivity { view.layoutParams = FrameLayout.LayoutParams(360, 640) }
                await("WebView returned to portrait") { js(view, "innerHeight > innerWidth") == "true" }
                assertEquals("true", js(view, "window.testDocument === document"))
            } finally {
                scenario.onActivity {
                    (view.parent as? ViewGroup)?.removeView(view)
                    view.destroy()
                }
            }
        }
        assertTrue(store.awaitIdle())
    }

    @Test fun clockPreviewNeedsConsentAndClearsOnStop() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.awaitSystemEngine()
            await("Browser ready before opening the local viewer") {
                var ready = false
                scenario.onActivity { ready = it.engine.sessionReady && it.engine.networkReady }
                ready
            }
            lateinit var view: WebView
            val lost = AtomicBoolean()
            scenario.onActivity { activity ->
                view = clockView(activity, th = true) { lost.set(true) }
                activity.addContentView(view, FrameLayout.LayoutParams(-1, -1))
                assertTrue(view.settings.blockNetworkLoads)
                assertFalse(view.settings.allowContentAccess || view.settings.allowFileAccess || view.isSaveEnabled)
            }
            try {
                fun state(name: String) = await("Clock viewer reaches $name") {
                    assertFalse("Clock renderer was lost", lost.get())
                    js(view, "document.querySelector('#status')?.dataset.state === '$name'") == "true"
                }
                state("idle")
                js(view, "document.querySelector('#open').click()")
                assertEquals("false", js(view, "!!document.querySelector('iframe')"))
                tapClock(view, "open")
                state("waiting")
                await("The separate clock is ready to give consent") {
                    js(view, "document.querySelector('iframe')?.contentDocument?.querySelector('#share')?.hidden === false") == "true"
                }
                assertEquals("0", js(view, "document.querySelector('canvas').width"))
                tapClock(view, "share", inSource = true)
                state("live")
                assertEquals("[960,540]", js(view, "Array.from(document.querySelectorAll('canvas')).flatMap(c => [c.width,c.height])"))
                tapClock(view, "pause", inSource = true)
                state("stalled")
                assertEquals("true", js(view, "!!document.querySelector('#last').textContent && document.querySelector('canvas').hidden"))
                tapClock(view, "pause", inSource = true)
                state("live")
                tapClock(view, "stop")
                state("idle")
                assertEquals("true", js(view, """!document.querySelector('iframe') &&
                    !document.querySelector('canvas').width && !document.querySelector('#last').textContent"""))
            } finally {
                scenario.onActivity {
                    (view.parent as? ViewGroup)?.removeView(view)
                    view.destroy()
                }
            }
        }
    }

    // Route Android touch events to the packaged controls. A script-generated
    // click cannot authorize the sender. Coordinates are local to this WebView.
    @Suppress("DEPRECATION")
    private fun tapClock(view: WebView, id: String, inSource: Boolean = false) {
        js(view, """(() => {
            const frame = $inSource ? document.querySelector('iframe') : null
            const button = (frame?.contentDocument || document).getElementById('$id')
            window.clockPoint = null
            button.scrollIntoView({block:'center', behavior:'instant'})
            requestAnimationFrame(() => requestAnimationFrame(() => {
                const r = button.getBoundingClientRect(), f = frame?.getBoundingClientRect()
                window.clockPoint = [(f?.left || 0) + r.left + r.width/2, (f?.top || 0) + r.top + r.height/2]
            }))
        })()""")
        await("Clock button is laid out") { js(view, "!!window.clockPoint") == "true" }
        val point = org.json.JSONArray(js(view, "window.clockPoint"))
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            val x = point.getDouble(0).toFloat() * view.scale
            val y = point.getDouble(1).toFloat() * view.scale
            val down = SystemClock.uptimeMillis()
            for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
                val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0)
                try { view.dispatchTouchEvent(event) } finally { event.recycle() }
            }
        }
    }

    private fun js(view: WebView, script: String): String {
        val done = CountDownLatch(1)
        val result = AtomicReference<String>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            view.evaluateJavascript(script) { result.set(it); done.countDown() }
        }
        assertTrue("Receiver JavaScript callback timed out", done.await(10 * timeoutScale, TimeUnit.SECONDS))
        return result.get()
    }

    private fun await(message: String, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 20_000 * timeoutScale
        while (SystemClock.elapsedRealtime() < deadline) {
            if (predicate()) return
            SystemClock.sleep(100)
        }
        fail(message)
    }
}
