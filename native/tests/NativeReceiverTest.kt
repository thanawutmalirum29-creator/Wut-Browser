package dev.wut.browser

import android.content.Context
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import dev.wut.browser.core.*
import dev.wut.browser.data.SessionStore
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Included only by Native CI on an empty emulator with the opt-in loopback test CA. */
@RunWith(AndroidJUnit4::class)
class NativeReceiverTest {
    @Test fun opensOwnedReceiverInNewLocalProfile() {
        assertTrue(BuildConfig.WUT_NETWORK_FIXTURES)
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val device = UiDevice.getInstance(instrumentation)
        val context: Context = ApplicationProvider.getApplicationContext()
        val store = SessionStore(context)
        val origin = "https://127.0.0.1:18435"
        val fixture = "native-ui-owned"
        assertTrue(store.load().tabs.none { it.url != BLANK_PAGE })
        store.save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = fixture, url = TEST_URL, isGame = false)),
            selectedTabId = fixture,
            settings = BrowserSettings(language = "en", orientation = "portrait")
        ))
        assertTrue(store.awaitIdle())
        fun element(selector: BySelector): UiObject2 =
            requireNotNull(device.wait(Until.findObject(selector), 20_000)) { "Missing control $selector" }
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val engine = scenario.awaitSystemEngine()
            fun waitUntil(label: String, check: () -> Boolean) {
                val deadline = SystemClock.elapsedRealtime() + 40_000
                while (SystemClock.elapsedRealtime() < deadline) {
                    if (check()) return
                    SystemClock.sleep(200)
                }
                fail(label)
            }
            waitUntil("System WebView with independent profiles") {
                var ready = false
                scenario.onActivity { ready = engine.sessionReady && engine.networkReady && engine.multiProfileSupported }
                ready
            }
            element(By.desc("New tab")).click()
            element(By.text("Connect to Android host · Local")).click()
            element(By.text("Android host · Local"))
            element(By.clazz("android.widget.EditText")).text = origin
            element(By.text("Open")).click()
            var lastStep = "starting receiver"
            fun progress(step: String) {
                if (lastStep != step) android.util.Log.i("NativeTest", step)
                lastStep = step
            }
            waitUntil("Receiver invitation on the owned TLS origin in a separate Local tab") {
                val done = CountDownLatch(1)
                var verified = false
                scenario.onActivity {
                    val row = engine.tabs.singleOrNull { it.id != fixture }
                    val view = row?.let { tab -> engine.webView(tab.id) }
                    if (row == null || view == null || row.cloud != null || row.profileId == DEFAULT_PROFILE ||
                        row.id != engine.selectedId || row.url != "$origin/#wut-native") {
                        progress(when {
                            row == null -> "waiting for new tab"
                            view == null -> "waiting for WebView"
                            row.url != "$origin/#wut-native" -> "waiting for receiver URL"
                            else -> "waiting for separate selected profile"
                        })
                        done.countDown()
                    } else {
                        progress("checking invitation field on test origin")
                        view.evaluateJavascript(
                            "location.href === '$origin/#wut-native' && !!document.querySelector('#native-center[open] input[type=password]')"
                        ) { result -> verified = result == "true"; done.countDown() }
                    }
                }
                done.await(3, TimeUnit.SECONDS) && verified
            }
        }
    }
}
