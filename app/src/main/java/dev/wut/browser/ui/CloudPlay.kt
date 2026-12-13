package dev.wut.browser.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.webkit.WebViewAssetLoader
import dev.wut.browser.MainActivity
import java.io.ByteArrayInputStream

private const val PLAYER_HOST = "wut-cloud.invalid"

@Composable
internal fun CloudPlay(activity: MainActivity, th: Boolean, ready: Boolean, close: () -> Unit) {
    // Keep browser tabs and their profiles attached underneath the separate player.
    DisposableEffect(activity) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) close() }
        activity.lifecycle.addObserver(observer)
        onDispose { activity.lifecycle.removeObserver(observer) }
    }
    Dialog(onDismissRequest = close, properties = DialogProperties(
        usePlatformDefaultWidth = false, securePolicy = SecureFlagPolicy.SecureOn
    )) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding().imePadding()) {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(if (th) "เล่นบนคลาวด์" else "Cloud Play", Modifier.weight(1f),
                        style = MaterialTheme.typography.titleMedium)
                    IconButton(onClick = close) {
                        Icon(Icons.Default.Close, if (th) "กลับไปที่เบราว์เซอร์" else "Return to browser")
                    }
                }
                if (ready) {
                    AndroidView(
                        factory = { cloudPlayer(it, th) }, modifier = Modifier.fillMaxSize(),
                        onRelease = { it.stopLoading(); it.destroy() }
                    )
                } else {
                    Text(if (th) "ต้องใช้เครือข่ายระบบที่พร้อมใช้งาน WebRTC อาจไม่ผ่าน HTTP Proxy ของแอป"
                        else "A ready system route is required. WebRTC may bypass the app HTTP proxy.",
                        Modifier.padding(16.dp))
                }
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
internal fun cloudPlayer(context: Context, th: Boolean): WebView {
    val types = mapOf("index.html" to "text/html", "player.js" to "application/javascript", "player.css" to "text/css")
    val loader = WebViewAssetLoader.Builder().setDomain(PLAYER_HOST)
        .addPathHandler("/receiver/") { path ->
            types[path]?.let { WebResourceResponse(it, "utf-8", context.assets.open("cloud/$path")) }
        }.build()
    return WebView(context).apply {
        setBackgroundColor(Color.rgb(12, 15, 25))
        isSaveEnabled = false
        importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        keepScreenOn = true
        settings.apply {
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val uri: Uri = request.url
                loader.shouldInterceptRequest(uri)?.let { return it }
                if (!request.isForMainFrame && uri.scheme == "https" && uri.host != PLAYER_HOST &&
                    uri.path in setOf("/api/config", "/api/play", "/api/stop") &&
                    request.method in setOf("POST", "OPTIONS")) return null
                return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(byteArrayOf()))
            }
        }
        loadUrl("https://$PLAYER_HOST/receiver/index.html?lang=" + if (th) "th" else "en")
    }
}
