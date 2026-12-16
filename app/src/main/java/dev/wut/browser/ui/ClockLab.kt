package dev.wut.browser.ui

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.webkit.WebViewAssetLoader
import dev.wut.browser.MainActivity

internal fun MainActivity.openGameLab(th: Boolean) {
    startActivity(Intent().setClassName(this, "dev.wut.browser.lab.GameLabActivity").putExtra("thai", th))
}

@Composable
internal fun ClockLabEntry(activity: MainActivity, th: Boolean) {
    if (activity.packageName == "dev.wut.browser.trial041") {
        TextButton(onClick = { activity.openGameLab(th) }) {
            Text(if (th) "ทดสอบเกม · แชร์แอปและส่งออกผล" else "Game lab · Single app and reports")
        }
        return
    }
    // This consent must not be saved with the browser session.
    var open by remember { mutableStateOf(false) }
    TextButton(onClick = { open = true }) {
        Text(if (th) "แชร์เฉพาะแอป · ทดลองด้วยนาฬิกา" else "Share one app · Clock lab")
    }
    if (!open) return
    DisposableEffect(activity) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_PAUSE) open = false
        }
        activity.lifecycle.addObserver(observer)
        onDispose { activity.lifecycle.removeObserver(observer) }
    }
    Dialog(onDismissRequest = { open = false }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding()) {
                TextButton(onClick = { open = false }) {
                    Text(if (th) "ปิดและหยุดแชร์" else "Close and stop sharing")
                }
                AndroidView(
                    factory = { context -> clockView(context, th) { open = false } },
                    modifier = Modifier.weight(1f),
                    onRelease = { it.destroy() }
                )
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
internal fun clockView(context: Context, th: Boolean, direct: Boolean = false, close: () -> Unit): WebView {
    val types = mapOf("source.html" to "text/html", "viewer.html" to "text/html",
        "source.js" to "application/javascript", "viewer.js" to "application/javascript", "style.css" to "text/css")
    val domain = "clock.wut.invalid"
    val loader = WebViewAssetLoader.Builder().setDomain(domain).addPathHandler("/") { file ->
        types[file]?.let { type ->
            val policy = "default-src 'none'; script-src 'self'; style-src 'self'; frame-src 'self'; " +
                "base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
            WebResourceResponse(type, "utf-8", 200, "OK", mapOf("Content-Security-Policy" to policy),
                context.assets.open("clock/$file"))
        }
    }.build()
    return WebView(context).apply {
        isSaveEnabled = false
        importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        settings.apply {
            allowFileAccess = false
            allowContentAccess = false
            blockNetworkLoads = true
            javaScriptEnabled = true
        }
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.isForMainFrame || request.url.host != domain || request.url.path != "/source.html"

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse =
                loader.shouldInterceptRequest(request.url)
                    ?: WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), null)

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                close()
                return true
            }
        }
        val page = if (direct) "source" else "viewer"
        loadUrl("https://$domain/$page.html?lang=" + if (th) "th" else "en")
    }
}
