package dev.wut.browser.engine

import android.os.SystemClock
import android.webkit.WebResourceRequest

/**
 * Passive per-WebView counters. The interception callback precedes the HTTP cache
 * and does not cover every service-worker fetch, redirect or WebSocket message.
 * Keep only bucket totals. WebView may call intercept on multiple IO threads.
 */
internal class WebRequestWindow {
    data class Totals(val documents: Int, val resources: Int, val limited: Int, val failures: Int) {
        val requests get() = documents + resources
    }
    private val seconds = LongArray(60) { -1L }
    private val counts = Array(60) { IntArray(4) }

    fun observe(request: WebResourceRequest) {
        val scheme = request.url.scheme
        if (scheme == "https" || scheme == "http") add(if (request.isForMainFrame) 0 else 1)
    }

    fun error(code: Int) {
        if (code == 429) add(2) else if (code in 500..599) add(3)
    }

    @Synchronized private fun add(kind: Int) {
        val now = SystemClock.elapsedRealtime() / 1000
        val slot = (now % 60).toInt()
        if (seconds[slot] != now) {
            seconds[slot] = now
            counts[slot].fill(0)
        }
        counts[slot][kind]++
    }

    @Synchronized fun totals(): Totals {
        val now = SystemClock.elapsedRealtime() / 1000
        val sum = IntArray(4)
        for (slot in seconds.indices) {
            if (seconds[slot] < 0 || now - seconds[slot] >= 60) continue
            for (kind in sum.indices) sum[kind] += counts[slot][kind]
        }
        return Totals(sum[0], sum[1], sum[2], sum[3])
    }
}
