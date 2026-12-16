package dev.wut.browser.ui

import android.annotation.SuppressLint
import android.content.Context
import android.content.SharedPreferences
import android.content.ClipboardManager
import android.content.ClipData
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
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
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.webkit.WebViewAssetLoader
import dev.wut.browser.MainActivity
import dev.wut.browser.core.PressureLevel
import java.io.ByteArrayInputStream

internal const val PLAYER_HOST = "wut-cloud.invalid"
private const val FULLSCREEN_TITLE = "Wut Cloud Play · Fullscreen"
private val cloudPaths = setOf("/api/pair", "/api/config", "/api/play", "/api/resume", "/api/stop",
    "/api/control", "/api/snapshot", "/api/frame", "/api/device", "/api/health", "/api/reserve", "/api/manage")

internal fun cloudApiAllowed(uri: Uri, method: String, mainFrame: Boolean): Boolean =
    !mainFrame && uri.scheme == "https" && !uri.host.isNullOrBlank() && !PLAYER_HOST.equals(uri.host, true) &&
        uri.userInfo == null && uri.encodedQuery == null && uri.encodedFragment == null &&
        uri.encodedPath in cloudPaths && (method == "POST" || method == "OPTIONS")

// A stalled renderer must not trap the user in fullscreen or leak a detached WebView.
private fun WebView.playerAction(script: String, complete: (Boolean) -> Unit) {
    val main = Handler(Looper.getMainLooper())
    var pending = true
    val deadline = Runnable { pending = false; complete(false) }
    main.postDelayed(deadline, 1_500)
    evaluateJavascript(script) { result ->
        if (pending) {
            pending = false
            main.removeCallbacks(deadline)
            complete(result == "true")
        }
    }
}

@Composable
internal fun CloudPlay(activity: MainActivity, th: Boolean, ready: Boolean, close: () -> Unit) {
    var player by remember { mutableStateOf<WebView?>(null) }
    var expanded by remember { mutableStateOf(false) }
    var navigating by remember { mutableStateOf(false) }
    var rendererLost by remember { mutableStateOf(false) }
    val constrained by remember(activity) {
        derivedStateOf { activity.engine.adaptiveState.pressure >= PressureLevel.CONSTRAINED }
    }
    // Keep browser tabs and their profiles attached underneath the separate player.
    DisposableEffect(activity) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) close() }
        activity.lifecycle.addObserver(observer)
        onDispose { activity.lifecycle.removeObserver(observer) }
    }
    Dialog(onDismissRequest = {
        // Back can restore the existing grid or leave the lobby before closing the dialog.
        val current = player
        if (current == null) close()
        else if (!navigating) {
            navigating = true
            current.playerAction("typeof window.wutBack === 'function' && window.wutBack() === true") { handled ->
                navigating = false
                if (player === current && !handled) close()
            }
        }
    }, properties = DialogProperties(
        usePlatformDefaultWidth = false, decorFitsSystemWindows = false,
        dismissOnClickOutside = false, securePolicy = SecureFlagPolicy.SecureOn
    )) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        DisposableEffect(window, expanded) {
            val bars = window?.let { WindowCompat.getInsetsController(it, it.decorView) }
            if (expanded) {
                bars?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                bars?.hide(WindowInsetsCompat.Type.systemBars())
            }
            onDispose { if (expanded) bars?.show(WindowInsetsCompat.Type.systemBars()) }
        }
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding().imePadding()) {
                if (!expanded) {
                    Row(Modifier.fillMaxWidth().padding(start = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (constrained) {
                            Text(if (th) "ทรัพยากรเครื่องเหลือน้อย ลองลดคุณภาพสตรีม"
                                else "Device under load. Try lowering stream quality.",
                                Modifier.weight(1f), color = MaterialTheme.colorScheme.error)
                        } else {
                            Text(if (th) "เล่นบนคลาวด์" else "Cloud Play", Modifier.weight(1f),
                                style = MaterialTheme.typography.titleMedium)
                        }
                        IconButton(onClick = close) {
                            Icon(Icons.Default.Close, if (th) "กลับไปที่เบราว์เซอร์" else "Return to browser")
                        }
                    }
                }
                if (rendererLost) {
                    Text(if (th) "ตัวแสดงผลหยุดทำงาน เซสชันบนเครื่องนี้หลุดแล้ว เปิด Cloud Play อีกครั้งเพื่อเชื่อมต่อใหม่"
                        else "The renderer stopped and this device lost its connections. Reopen Cloud Play to connect again.",
                        Modifier.padding(16.dp))
                } else if (ready) {
                    AndroidView(
                        // Load once. Orientation, selection and layout only resize this view.
                        factory = { context ->
                            cloudPlayer(context, th, fullscreen = { expanded = it }, onRendererLost = { view ->
                                if (view === player) {
                                    player = null
                                    expanded = false
                                    rendererLost = true
                                }
                            }).also { player = it }
                        },
                        modifier = Modifier.fillMaxSize(),
                        onRelease = { view ->
                            player = null
                            expanded = false
                            navigating = false
                            if (rendererLost) view.destroy()
                            else {
                                view.webChromeClient = null
                                // Android may skip pagehide on destroy. Ask the receiver to send
                                // its authenticated stops before dropping the peer connections.
                                view.playerAction("typeof window.onpagehide === 'function' && window.onpagehide()") {
                                    view.destroy()
                                }
                            }
                        }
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

// Only the packaged player can enable the connection, and only from its
// explicit system-keyboard button. Old WebViews still get inputmode=none.
internal class ReceiverView(context: Context) : WebView(context) {
    var deckPixels by mutableIntStateOf(0)
    private val scopedMessages = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
    private var manual = false
    private val keyboardPrefs = KeyboardPrefs.store(context)
    private val keyboardListener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        if (key == KeyboardPrefs.LANGUAGE || key == KeyboardPrefs.SYSTEM) applyKeyboardChoice()
    }

    // Only the packaged player receives these two local choices. Never inject text or site data.
    fun applyKeyboardChoice() {
        if (url?.substringBefore('?')?.substringBefore('#') !in setOf(
                "https://$PLAYER_HOST/receiver/index.html", "https://$PLAYER_HOST/receiver/unified.html")) return
        val language = KeyboardPrefs.language(keyboardPrefs).orEmpty()
        val system = keyboardPrefs.getBoolean(KeyboardPrefs.SYSTEM, false)
        evaluateJavascript("window.WutKeyboard?.configure?.($system,'$language')", null)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        keyboardPrefs.registerOnSharedPreferenceChangeListener(keyboardListener)
        applyKeyboardChoice()
    }

    override fun onDetachedFromWindow() {
        keyboardPrefs.unregisterOnSharedPreferenceChangeListener(keyboardListener)
        super.onDetachedFromWindow()
    }

    override fun onCreateInputConnection(outAttrs: EditorInfo) =
        if (manual || !scopedMessages) super.onCreateInputConnection(outAttrs) else null

    private var budget = 0
    fun setPaneBudget(value: Int, force: Boolean = false) {
        if (!force && value == budget) return
        budget = value
        evaluateJavascript("window.wutTab?.paneBudget?.($value)", null)
    }

    private var paneVisible = true
    fun setPaneVisible(value: Boolean, force: Boolean = false) {
        if (!force && paneVisible == value) return
        paneVisible = value
        if (!value) deckPixels = 0
        evaluateJavascript("window.wutTab?.visible?.($value)", null)
        if (value) applyFloatingMode()
    }

    private var floating = false
    fun setFloatingTabs(value: Boolean) {
        floating = value
        if (isAttachedToWindow) applyFloatingMode()
    }
    private fun applyFloatingMode() = evaluateJavascript("document.documentElement.classList.toggle('wut-floating', $floating)", null)
    fun receiverReady() {
        applyKeyboardChoice()
        setPaneBudget(budget, force = true)
        setPaneVisible(paneVisible, force = true)
    }

    fun systemInput(show: Boolean) {
        manual = show && isShown && hasWindowFocus()
        val manager = context.getSystemService(InputMethodManager::class.java)
        if (manual) {
            manager.restartInput(this)
            manager.showSoftInput(this, 0)
        } else manager.hideSoftInputFromWindow(windowToken, 0)
    }
}

@SuppressLint("SetJavaScriptEnabled")
internal fun cloudPlayer(
    context: Context,
    th: Boolean,
    fullscreen: (Boolean) -> Unit,
    onRendererLost: (WebView) -> Unit = {},
): WebView {
    val types = mapOf("index.html" to "text/html", "player.js" to "application/javascript",
        "editor.js" to "application/javascript", "keyboard.js" to "application/javascript",
        "remote.js" to "application/javascript", "devices.js" to "application/javascript",
        "accounts.js" to "application/javascript", "rtc.js" to "application/javascript",
        "pool.js" to "application/javascript", "manager.js" to "application/javascript",
        "layout.js" to "application/javascript", "player.css" to "text/css")
    val loader = WebViewAssetLoader.Builder().setDomain(PLAYER_HOST)
        .addPathHandler("/receiver/") { path ->
            types[path]?.let { WebResourceResponse(it, "utf-8", context.assets.open("cloud/$path")) }
        }.build()
    return ReceiverView(context).apply {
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
        installReceiverInput()
        webChromeClient = object : WebChromeClient() {
            override fun onReceivedTitle(view: WebView, title: String?) {
                fullscreen(title == FULLSCREEN_TITLE)
            }
        }
        webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String?) {
                (view as? ReceiverView)?.applyKeyboardChoice()
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // The owning AndroidView will detach and destroy this instance on release.
                onRendererLost(view)
                return true
            }

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val uri: Uri = request.url
                loader.shouldInterceptRequest(uri)?.let { return it }
                if (cloudApiAllowed(uri, request.method, request.isForMainFrame)) return null
                return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(byteArrayOf()))
            }
        }
        loadUrl("https://$PLAYER_HOST/receiver/index.html?lang=" + if (th) "th" else "en")
    }
}

internal fun ReceiverView.installReceiverInput() {
    // No addJavascriptInterface. Only the packaged main frame can ask for
    // plain text via this origin-scoped port. Never installed on websites.
    if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
        WebViewCompat.addWebMessageListener(this, "WutDeck", setOf("https://$PLAYER_HOST")) {
            view, message, source, mainFrame, _ ->
            if (mainFrame && source.host == PLAYER_HOST && view.isShown) {
                message.data?.toIntOrNull()?.takeIf { it >= 0 }?.let { css ->
                    deckPixels = (css * resources.displayMetrics.density).toInt().coerceIn(0, view.height)
                }
            }
        }
        WebViewCompat.addWebMessageListener(this, "WutIme", setOf("https://$PLAYER_HOST")) {
            view, message, source, mainFrame, _ ->
            if (mainFrame && source.host == PLAYER_HOST) when (val action = message.data) {
                "show", "hide" -> systemInput(action == "show")
                "th", "en" -> if (view.isShown && view.hasWindowFocus()) {
                    KeyboardPrefs.choose(KeyboardPrefs.store(context), action)
                }
            }
        }
        WebViewCompat.addWebMessageListener(this, "WutClipboard", setOf("https://$PLAYER_HOST")) {
            view, message, source, mainFrame, reply ->
            if (mainFrame && source.host == PLAYER_HOST && view.hasWindowFocus() && view.isShown) {
                val answer = runCatching {
                    val data = JSONObject(message.data ?: "")
                    val clip = context.getSystemService(ClipboardManager::class.java)
                    when (data.getString("op")) {
                        "read" -> clip.primaryClip?.getItemAt(0)?.text?.toString().orEmpty()
                        "write" -> {
                            clip.setPrimaryClip(ClipData.newPlainText("Wut", data.getString("text")))
                            ""
                        }
                        else -> error("Unsupported")
                    }
                }
                reply.postMessage(if (answer.isSuccess) "1" + answer.getOrThrow() else "0")
            } else reply.postMessage("0")
        }
    }
}
