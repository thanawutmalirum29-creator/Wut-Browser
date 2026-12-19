package dev.wut.browser.engine

import android.os.SystemClock
import android.webkit.WebResourceRequest
import dev.wut.browser.network.NetworkIssueKind

/**
 * Passive per-WebView counters. The interception callback precedes the HTTP cache
 * and does not cover every service-worker fetch, redirect or WebSocket message.
 * Keep only bucket totals. WebView may call intercept on multiple IO threads.
 */
internal class WebRequestWindow(private val secondsNow: () -> Long = { SystemClock.elapsedRealtime() / 1000 }) {
    data class Totals(val documents: Int, val resources: Int, val limited: Int, val failures: Int,
                      val dns: Int, val connection: Int, val timeouts: Int, val tls: Int) {
        val requests get() = documents + resources
    }
    private enum class Counter { DOCUMENT, RESOURCE, LIMITED, SERVER, DNS, CONNECTION, TIMEOUT, TLS }

    private val seconds = LongArray(60) { -1L }
    private val counts = Array(seconds.size) { IntArray(Counter.entries.size) }

    fun observe(request: WebResourceRequest) {
        val scheme = request.url.scheme
        if (scheme == "https" || scheme == "http") add(if (request.isForMainFrame) Counter.DOCUMENT else Counter.RESOURCE)
    }

    fun error(code: Int) {
        if (code == 429) add(Counter.LIMITED) else if (code in 500..599) add(Counter.SERVER)
    }

    fun networkError(kind: NetworkIssueKind) {
        when (kind) {
            NetworkIssueKind.DNS -> add(Counter.DNS)
            NetworkIssueKind.CONNECTION -> add(Counter.CONNECTION)
            NetworkIssueKind.TIMEOUT -> add(Counter.TIMEOUT)
            NetworkIssueKind.CERTIFICATE, NetworkIssueKind.TLS_HANDSHAKE -> add(Counter.TLS)
            else -> Unit
        }
    }

    @Synchronized private fun add(kind: Counter) {
        val now = secondsNow()
        val slot = (now % seconds.size).toInt()
        if (seconds[slot] != now) {
            seconds[slot] = now
            counts[slot].fill(0)
        }
        counts[slot][kind.ordinal]++
    }

    @Synchronized fun totals(): Totals {
        val now = secondsNow()
        val sum = IntArray(Counter.entries.size)
        for (slot in seconds.indices) {
            if (seconds[slot] < 0 || now - seconds[slot] >= seconds.size) continue
            for (kind in sum.indices) sum[kind] += counts[slot][kind]
        }
        return Totals(
            documents = sum[Counter.DOCUMENT.ordinal], resources = sum[Counter.RESOURCE.ordinal],
            limited = sum[Counter.LIMITED.ordinal], failures = sum[Counter.SERVER.ordinal],
            dns = sum[Counter.DNS.ordinal], connection = sum[Counter.CONNECTION.ordinal],
            timeouts = sum[Counter.TIMEOUT.ordinal], tls = sum[Counter.TLS.ordinal],
        )
    }
}
