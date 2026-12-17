package dev.wut.browser

import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import dev.wut.browser.engine.BrowserEngine

// ActivityScenario reaches RESUMED before the asynchronous provider check
// finishes. Poll from the instrumentation thread so the main thread can attach
// the engine. Each test still checks its own session, route and page readiness.
internal fun ActivityScenario<MainActivity>.awaitSystemEngine(): BrowserEngine {
    val deadline = SystemClock.elapsedRealtime() + 30_000
    do {
        var result: BrowserEngine? = null
        onActivity { activity ->
            result = try { activity.engine } catch (_: UninitializedPropertyAccessException) { null }
        }
        result?.let { return it }
        SystemClock.sleep(50)
    } while (SystemClock.elapsedRealtime() < deadline)
    throw AssertionError("System WebView engine was not initialized within 30 seconds")
}
