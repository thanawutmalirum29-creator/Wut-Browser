package dev.wut.browser.engine

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream

/** Browser preference shared by WebView and Gecko. The cloud host instead
 * receives a boolean for each new, authenticated browser session. */
internal object AdFilter {
    private fun prefs(context: Context) = context.getSharedPreferences("web-privacy", Context.MODE_PRIVATE)
    fun enabled(context: Context) = prefs(context).getBoolean("block-ads", true)
    fun setEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean("block-ads", enabled).apply()
    }

    @Volatile private var cached: Set<String>? = null

    // WebView interception runs on a worker thread. Share one immutable list
    // across all local profiles. No URL, request header or cookie is retained.
    private fun domains(context: Context): Set<String> = cached ?: synchronized(this) {
        cached ?: context.assets.open("ad-domains.txt").bufferedReader().useLines { lines ->
            lines.filter { it.isNotEmpty() && !it.startsWith('#') }.toHashSet()
        }.also { cached = it }
    }

    fun intercept(context: Context, request: WebResourceRequest, enabled: Boolean,
                  blockChallenge: Boolean = false): WebResourceResponse? {
        if (request.isForMainFrame || (!enabled && !blockChallenge)) return null
        val uri = request.url
        if (uri.scheme != "https" && uri.scheme != "http") return null
        var host = uri.host?.lowercase()?.trimEnd('.') ?: return null
        if (host.length !in 3..253) return null
        // Optional, per live page. Never substitute a response that passes verification.
        if (blockChallenge && host == "challenges.cloudflare.com")
            return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", mapOf("Cache-Control" to "no-store"),
                ByteArrayInputStream(ByteArray(0)))
        if (!enabled) return null
        val rules = domains(context)
        while ('.' in host) {
            if (host in rules) return WebResourceResponse("text/plain", "utf-8", 204, "No Content",
                mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(ByteArray(0)))
            host = host.substringAfter('.')
        }
        return null
    }
}
