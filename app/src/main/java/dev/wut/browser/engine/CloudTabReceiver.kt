package dev.wut.browser.engine

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.CloudTarget
import dev.wut.browser.core.UrlPolicy
import dev.wut.browser.ui.PLAYER_HOST
import dev.wut.browser.ui.ReceiverView
import dev.wut.browser.ui.installReceiverInput
import org.json.JSONObject
import kotlinx.coroutines.launch
import kotlinx.coroutines.cancel
import java.io.ByteArrayInputStream

private const val ORIGIN = "https://$PLAYER_HOST"
private const val DOCUMENT = "$ORIGIN/receiver/unified.html"

internal data class CloudLocation(val url: String?, val title: String?, val host: String?, val online: Boolean)

/**
 * Installed receiver only. Remote sites execute on the host and cannot navigate this WebView,
 * invoke a native interface, supply scripts, or request an Android permission or file.
 * Each view has a separate native profile for its own opaque resume handle.
 */
internal class CloudTabReceiver(
    private val context: Context,
    private val origins: List<String>,
    private val location: (CloudLocation) -> Unit,
    private val alternative: (String, CloudTarget) -> Unit,
    private val lost: (WebView, RenderProcessGoneDetail) -> Unit,
    private val sample: (JSONObject) -> Unit = {},
) : WebViewClient() {
    private val paired = CloudDirectory(context.applicationContext).direct
    @Volatile private var grants: List<JSONObject> = emptyList()
    private val permitted get() = origins + grants.filter { it.optString("protocol") != "wut-peer-v2" && it.has("origin") }.map { it.getString("origin") }
    private val peerScope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.IO)
    private val mime = mapOf(
        "direct-client.js" to "application/javascript", "direct-worker.js" to "application/javascript",
        "unified.html" to "text/html", "unified.css" to "text/css", "network.json" to "application/json",
        "smart-network.js" to "application/javascript",
        "stream-budget.js" to "application/javascript", "stream-controls.js" to "application/javascript",
        "unified.js" to "application/javascript", "keyboard.js" to "application/javascript",
        "editor.js" to "application/javascript"
    )
    private val destinations get() = permitted.flatMap { listOf(it, it.replaceFirst("https:", "wss:")) }.joinToString(" ")
    private val headers get() = mapOf(
        "Cache-Control" to "no-store", "Referrer-Policy" to "no-referrer", "X-Content-Type-Options" to "nosniff",
        "Content-Security-Policy" to "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
            "script-src 'self'; style-src 'self' 'unsafe-inline'; img-src blob: data:; media-src blob:; " +
            "connect-src 'self' $destinations"
    )
    private val assets = WebViewAssetLoader.Builder().setDomain(PLAYER_HOST)
        .addPathHandler("/receiver/") { file ->
            mime[file]?.let { type ->
                WebResourceResponse(type, "utf-8", 200, "OK", headers, context.assets.open("cloud/$file"))
            }
        }.build()

    @SuppressLint("SetJavaScriptEnabled")
    fun load(view: ReceiverView, tab: BrowserTab, th: Boolean) {
        val target = requireNotNull(tab.cloud)
        view.settings.apply {
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setSupportMultipleWindows(false)
        }
        view.isSaveEnabled = false
        view.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        view.fitOnResize()
        view.installReceiverInput()
        view.webViewClient = this
        WebViewCompat.addWebMessageListener(view, "WutLocation", setOf(ORIGIN)) { _, msg, origin, main, _ ->
            if (!main || origin.toString().trimEnd('/') != ORIGIN) return@addWebMessageListener
            val data = msg.data?.takeIf { it.length <= 32768 } ?: return@addWebMessageListener
            val info = runCatching { JSONObject(data) }.getOrNull() ?: return@addWebMessageListener
            if (info.optString("issue") == "RECEIVER") {
                CloudDiagnostics.record(DirectIssue.RECEIVER)
                return@addWebMessageListener
            }
            if (info.has("sample")) {
                info.optJSONObject("sample")?.let(sample)
                return@addWebMessageListener
            }
            val url = info.optString("url").takeIf(UrlPolicy::isAllowedNavigation)
            val title = (info.opt("title") as? String)?.filterNot(Char::isISOControl)?.trim()?.take(160)?.ifBlank { null }
            val name = info.optJSONObject("host")?.optString("name") ?: info.opt("host") as? String
            val host = name?.takeUnless { it == "Cloud" }?.let { runCatching { CloudTarget(target.id, it).name }.getOrNull() }
            val alternate = info.optString("alternative")
            if (alternate.isNotEmpty()) {
                if (!view.isShown || !view.hasWindowFocus() || url == null || alternate == target.id) return@addWebMessageListener
                val choice = runCatching { CloudTarget(alternate, "Cloud") }.getOrNull() ?: return@addWebMessageListener
                if (choice.id != "auto") alternative(url, choice)
            } else {
                val online = info.optString("status") == "Online"
                view.blockChallenge = if (online) info.opt("blockChallenge") as? Boolean else null
                location(CloudLocation(url, title, host, online))
            }
        }
        WebViewCompat.addWebMessageListener(view, "WutPeer", setOf(ORIGIN)) { _, msg, origin, main, reply ->
            if (!main || origin.toString().trimEnd('/') != ORIGIN) return@addWebMessageListener
            val json = msg.data?.takeIf { it.length <= 131072 } ?: return@addWebMessageListener
            peerScope.launch {
                val request = runCatching { JSONObject(json) }.getOrNull() ?: return@launch
                val response = JSONObject().put("request", request.optString("request").take(64))
                try {
                    val id = request.getString("host")
                    require(target.id == "auto" || id == target.id)
                    val row = paired.saved().single { it.optString("protocol") == "wut-peer-v2" && it.getString("id") == id }
                    val body = request.getJSONObject("body")
                    require(body.getString("op") == "info" || (body.getString("id") == tab.id && body.getString("host") == id))
                    response.put("value", dev.wut.browser.host.PeerWire.call(row, body, paired.settings.relay, paired.settings::socketFor))
                } catch (e: Exception) {
                    val fallback = when (request.optJSONObject("body")?.optString("op")) {
                        "open" -> DirectIssue.OPEN
                        "control" -> DirectIssue.CONTROL
                        "frame" -> DirectIssue.SENDER
                        else -> DirectIssue.OFFLINE
                    }
                    response.peerFailure(e).put("issue", CloudDiagnostics.record(e.directIssue(fallback)).name)
                }
                val text = response.toString()
                view.post { runCatching { reply.postMessage(text) } }
            }
        }
        val profile = dev.wut.browser.update.StreamProfile.active(context)
        val params = Uri.Builder().appendQueryParameter("rttMs", profile.rttMs.toString())
            .appendQueryParameter("lowFps", profile.lowFps.toString())
            .appendQueryParameter("loadPercent", profile.loadPercent.toString())
            .appendQueryParameter("host", target.id)
            .appendQueryParameter("blockAds", if (AdFilter.enabled(context)) "1" else "0")
            .appendQueryParameter("url", tab.url).appendQueryParameter("id", tab.id)
            .appendQueryParameter("lang", if (th) "th" else "en").build().encodedQuery
        view.loadUrl("$DOCUMENT#$params")
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        val uri = request.url
        if (uri.scheme == "https" && uri.encodedAuthority == PLAYER_HOST && request.method == "GET" &&
            (!request.isForMainFrame || uri.encodedPath == "/receiver/unified.html")) {
            // This callback runs off the UI thread. Read capability data only
            // for the packaged receiver, never from query parameters or a JS bridge.
            if (request.isForMainFrame) grants = runCatching { paired.saved() }.getOrDefault(emptyList())
            if (!request.isForMainFrame && uri.encodedPath == "/receiver/direct-config.json") {
                val data = org.json.JSONArray(grants.map { row ->
                    if (row.optString("protocol") == "wut-peer-v2") JSONObject().put("peer", true).put("id", row.getString("id"))
                    else row
                }).toString().toByteArray()
                return WebResourceResponse("application/json", "utf-8", 200, "OK", headers, ByteArrayInputStream(data))
            }
            assets.shouldInterceptRequest(uri)?.let { return it }
        }
        if (!request.isForMainFrame && UrlPolicy.origin(uri.toString()) in permitted &&
            uri.encodedPath?.startsWith("/v1/") == true && request.method in setOf("GET", "POST", "OPTIONS")) return null
        return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(byteArrayOf()))
    }

    override fun onScaleChanged(view: WebView, oldScale: Float, newScale: Float) = view.restorePageFit()

    override fun onPageFinished(view: WebView, url: String?) {
        if (url?.substringBefore('#') != DOCUMENT) return
        (view as? ReceiverView)?.receiverReady()
        view.evaluateJavascript("""
            (() => {
              const report = info => window.WutLocation.postMessage(JSON.stringify(info || {}));
              window.addEventListener('wut-location', e => report(e.detail));
              window.addEventListener('wut-alternative', e => report({ alternative: e.detail.host, url: e.detail.url }));
              report(window.wutTab?.info());
            })()
        """.trimIndent(), null)
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        peerScope.cancel()
        lost(view, detail)
        return true
    }
}

/** Keep the WebView alive just long enough for the bounded stop request. */
internal fun ReceiverView.endSession() {
    val main = Handler(Looper.getMainLooper())
    var done = false
    val finish = Runnable {
        if (!done) {
            done = true
            destroy()
        }
    }
    main.postDelayed(finish, 1500)
    evaluateJavascript("window.wutTab?.close()") { main.postDelayed(finish, 350) }
}
