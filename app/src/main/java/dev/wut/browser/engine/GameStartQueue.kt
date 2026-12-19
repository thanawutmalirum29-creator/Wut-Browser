package dev.wut.browser.engine

import android.os.Handler
import android.os.SystemClock

/**
 * Pace cold Local game starts in a split. Does not intercept a running game's
 * traffic, retry a failed request, or schedule player input. Main thread only.
 */
internal class GameStartQueue(private val handler: Handler) {
    private val pending = linkedMapOf<String, () -> Unit>()
    private var nextStart = 0L
    private val wake = Runnable { drain() }

    var paused = false
        set(value) {
            field = value
            drain()
        }

    fun enqueue(id: String, start: () -> Unit) {
        pending[id] = start
        drain()
    }

    fun cancel(id: String) {
        if (pending.remove(id) != null && pending.isEmpty()) handler.removeCallbacks(wake)
    }

    private fun drain() {
        handler.removeCallbacks(wake)
        if (paused || pending.isEmpty()) return
        val now = SystemClock.uptimeMillis()
        if (now >= nextStart) {
            // Space from the actual start so a busy UI thread cannot release a burst.
            nextStart = now + 500L
            pending.remove(pending.keys.first())?.invoke()
        }
        if (pending.isNotEmpty()) handler.postAtTime(wake, nextStart)
    }
}
