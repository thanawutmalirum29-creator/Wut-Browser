package dev.wut.browser

import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.WebViewCompat
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.CloudTarget
import dev.wut.browser.core.TEST_URL
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.CloudTabReceiver
import dev.wut.browser.ui.ReceiverView
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Real packaged receiver, no external destinations allowed by its request policy. */
@RunWith(AndroidJUnit4::class)
class UnifiedCloudDeviceTest {
    @Test fun sameMachineReceiversUseSeparateNativeProfilesAndRetainTheirOwnStorage() {
        val store = SessionStore(ApplicationProvider.getApplicationContext())
        val before = store.load()
        assertTrue(store.snapshotReadable)
        val local = BrowserTab(url = TEST_URL)
        val target = CloudTarget("a".repeat(64), "Fixture")
        val a = BrowserTab(url = TEST_URL, cloud = target, profileId = "test-" + UUID.randomUUID())
        val b = BrowserTab(url = TEST_URL, cloud = target, profileId = "test-" + UUID.randomUUID())
        store.save(BrowserSnapshot(tabs = listOf(local), selectedTabId = local.id,
            profiles = before.profiles, profileOperations = before.profileOperations))
        assertTrue(store.awaitIdle())
        try {
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                scenario.awaitSystemEngine()
                val views = mutableListOf<ReceiverView>()
                val limit = SystemClock.elapsedRealtime() + 20_000
                var ready = false
                while (!ready && SystemClock.elapsedRealtime() < limit) {
                    scenario.onActivity { ready = it.engine.networkReady }
                    SystemClock.sleep(50)
                }
                assertTrue(ready)
                fun open(tab: BrowserTab): ReceiverView {
                    lateinit var view: ReceiverView
                    val reported = CountDownLatch(1)
                    scenario.onActivity { activity ->
                        view = ReceiverView(activity)
                        views.add(view)
                        WebViewCompat.setProfile(view, tab.profileId)
                        assertEquals(tab.profileId, WebViewCompat.getProfile(view).name)
                        activity.addContentView(view, FrameLayout.LayoutParams(320, 240))
                        CloudTabReceiver(activity, emptyList(), { if (it.url == tab.url) reported.countDown() },
                            { _, _ -> fail("Unexpected host switch") }, { _, _ -> fail("Renderer lost") })
                            .load(view, tab, false)
                        assertFalse(view.settings.allowContentAccess || view.settings.allowFileAccess)
                    }
                    assertTrue("Expected URL from packaged main frame", reported.await(20, TimeUnit.SECONDS))
                    assertEquals("true", js(view, """window.isSecureContext && !!window.wutTab &&
                        new URLSearchParams(location.hash.slice(1)).get('id') === '${tab.id}'"""))
                    return view
                }
                fun close(view: ReceiverView) {
                    scenario.onActivity {
                        views.remove(view)
                        (view.parent as? ViewGroup)?.removeView(view)
                        view.destroy()
                    }
                }
                try {
                    val first = open(a)
                    val second = open(b)
                    js(first, "localStorage.setItem('test-marker','first')")
                    assertEquals("true", js(second, "localStorage.getItem('test-marker') === null"))
                    js(second, "localStorage.setItem('test-marker','second'); window.original = document; true")
                    close(first)
                    val restored = open(a)
                    assertEquals("true", js(restored, "localStorage.getItem('test-marker') === 'first'"))
                    assertEquals("true", js(second, "localStorage.getItem('test-marker') === 'second' && window.original === document"))
                } finally {
                    views.toList().forEach(::close)
                }
            }
        } finally {
            store.save(before)
            assertTrue(store.awaitIdle())
        }
    }

    private fun js(view: WebView, script: String): String {
        val done = CountDownLatch(1)
        val result = AtomicReference<String>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            view.evaluateJavascript(script) { result.set(it); done.countDown() }
        }
        assertTrue(done.await(10, TimeUnit.SECONDS))
        return result.get()
    }
}
