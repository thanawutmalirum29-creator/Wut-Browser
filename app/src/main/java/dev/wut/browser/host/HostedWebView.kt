package dev.wut.browser.host

import android.annotation.SuppressLint
import android.app.Presentation
import android.content.Context
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.graphics.Rect
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.*
import androidx.core.graphics.createBitmap
import androidx.webkit.ProfileStore
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import dev.wut.browser.ui.RemoteViewInput
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * A private, owned display keeps the WebView attached while the owner uses other apps.
 * PixelCopy reads only this presentation window. No MediaProjection or screen access.
 */
internal class HostedWebView(
    context: Context,
    private val profile: String,
    private var height: Int,
    private var location: String,
    editor: String,
    private val mainResponse: ((String) -> WebResourceResponse?)? = null,
) : HostPage {
    companion object {
        private val WIDTH = HostViewport.display.width
        private val HEIGHT = HostViewport.display.height
        fun retireProfile(profile: String) {
            // Called for both live and saved tabs. A provider can defer profile
            // deletion until process restart. Names are never recycled.
            require(profile.matches(Regex("host-[0-9a-f-]{36}")))
            runCatching {
                val store = ProfileStore.getInstance()
                val existing = store.getProfile(profile) ?: return@runCatching
                WebStorageCompat.deleteBrowsingData(existing.webStorage) { runCatching { store.deleteProfile(profile) } }
            }
        }

        fun supported() = listOf(
            WebViewFeature.MULTI_PROFILE, WebViewFeature.MUTE_AUDIO, WebViewFeature.PROXY_OVERRIDE,
            WebViewFeature.DOCUMENT_START_SCRIPT, WebViewFeature.DELETE_BROWSING_DATA,
            WebViewFeature.SERVICE_WORKER_BASIC_USAGE, WebViewFeature.SERVICE_WORKER_FILE_ACCESS,
            WebViewFeature.SERVICE_WORKER_CONTENT_ACCESS, WebViewFeature.SERVICE_WORKER_BLOCK_NETWORK_LOADS
        ).all { WebViewFeature.isFeatureSupported(it) }

        private val guards = """
            ;(() => {
              // WebRTC and WebTransport are outside the scope of an HTTP proxy.
              for (const api of ['RTCPeerConnection','webkitRTCPeerConnection','WebTransport']) {
                Object.defineProperty(window, api, {value:undefined, configurable:false});
              }
              for (const api of ['clipboard','share','credentials']) {
                Object.defineProperty(Navigator.prototype, api, {value:undefined, configurable:false});
              }
              for (const event of ['copy','cut','paste']) {
                document.addEventListener(event, e => e.preventDefault(), true);
              }
            })();
        """.trimIndent()
    }

    private val handler = Handler(Looper.getMainLooper())
    // Completion must still run after preserve() cancels renderer/image-reader
    // callbacks. Native PixelCopy owns its destination until that completion.
    private val captureHandler = Handler(Looper.getMainLooper())
    private val sink = ImageReader.newInstance(WIDTH, HEIGHT, PixelFormat.RGBA_8888, 2).apply {
        setOnImageAvailableListener({ it.acquireLatestImage()?.close() }, handler)
    }
    private val display = try {
        checkNotNull(context.getSystemService(DisplayManager::class.java).createVirtualDisplay(
            "Wut Cloud tab", WIDTH, HEIGHT, 160, sink.surface,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION))
    } catch (e: Exception) { sink.close(); throw e }
    private val presentation = Presentation(context, display.display, android.R.style.Theme_Material_NoActionBar_Fullscreen)
    private val script = guards + "\n" + editor + "\n;window.WutEditor.install();"
    private var view: WebView? = null
    private var viewport = HostViewport.display
    private var controls: RemoteViewInput? = null
    private var closed = false
    private var faults = 0
    private var retryAt = 0L
    private var healthySince = 0L
    private var cache: JSONObject? = null
    private var regionBase: FrameTiles? = null
    private var lastMode = FrameMode.FULL
    private var capturedAt = 0L
    private var generation = 0L
    private var lastQuality = 0
    private var lastHeight = 0
    override val url get() = location
    override val title get() = view?.title.orEmpty()

    init {
        try {
            require(profile.matches(Regex("host-[0-9a-f-]{36}")) && HostEgress.allowed(location))
            val window = requireNotNull(presentation.window)
            window.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
            window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN)
            presentation.setCancelable(false)
            attach()
            presentation.show()
        } catch (e: Exception) { preserve(); throw e }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun attach() {
        if (closed) return
        val page = object : WebView(presentation.context) {
            override fun onCreateInputConnection(outAttrs: EditorInfo) = null
        }
        view = page
        WebViewCompat.setProfile(page, profile)
        val partition = WebViewCompat.getProfile(page)
        check(partition.name == profile)
        partition.cookieManager.setAcceptThirdPartyCookies(page, false)
        partition.serviceWorkerController.serviceWorkerWebSettings.apply {
            allowFileAccess = false
            allowContentAccess = false
            blockNetworkLoads = true
        }
        WebViewCompat.setAudioMuted(page, true)
        page.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = true
        }
        page.isSaveEnabled = false
        page.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        page.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        page.setOnLongClickListener { true }
        page.setDownloadListener { _, _, _, _, _ -> }
        WebViewCompat.addDocumentStartJavaScript(page, script, setOf("*"))
        page.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) = request.deny()
            override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
                result.cancel(); return true
            }
            override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
                result.cancel(); return true
            }
            override fun onJsPrompt(view: WebView, url: String?, message: String?, defaultValue: String?,
                                    result: JsPromptResult): Boolean { result.cancel(); return true }
            override fun onJsBeforeUnload(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
                result.confirm(); return true
            }
        }
        page.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
                !HostEgress.allowed(request.url.toString())

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val target = request.url.toString()
                if (!HostEgress.allowed(target)) return WebResourceResponse(
                    "text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(byteArrayOf()))
                // Owned device tests can supply an HTTPS document only after
                // the same address check as every other main-frame request.
                return if (request.isForMainFrame) mainResponse?.invoke(target) else null
            }

            override fun onReceivedClientCertRequest(view: WebView, request: ClientCertRequest) = request.cancel()
            override fun onReceivedHttpAuthRequest(view: WebView, handler: HttpAuthHandler, host: String?, realm: String?) =
                handler.cancel()

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                if (page === this@HostedWebView.view && url != null && HostEgress.allowed(url)) {
                    invalidateCapture()
                    location = url
                }
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (page === this@HostedWebView.view) {
                    detach()
                    retryRenderer()
                }
                return true
            }
        }
        controls = RemoteViewInput(page) { !closed && view === page && page.isAttachedToWindow }
        presentation.setContentView(page, ViewGroup.LayoutParams(viewport.width, viewport.height))
        page.loadUrl(location)
        healthySince = SystemClock.elapsedRealtime()
    }

    private fun retryRenderer() {
        if (closed || view != null) return
        val delay = HostBackoff.delayMs(faults++)
        retryAt = SystemClock.elapsedRealtime() + delay
        handler.postDelayed({ health() }, delay)
    }

    override fun health() {
        if (closed) return
        val time = SystemClock.elapsedRealtime()
        if (view != null) {
            if (time - healthySince > 60_000) faults = 0
        } else if (time >= retryAt) {
            runCatching { attach() }.onFailure { detach(); retryRenderer() }
        }
    }

    private fun current() = view ?: throw HostRejection("recovering")

    private fun invalidateCapture(keepBase: Boolean = false) {
        generation++
        cache = null
        if (!keepBase) regionBase = null
    }

    override fun navigate(url: String) {
        require(HostEgress.allowed(url))
        invalidateCapture()
        current().loadUrl(url)
        location = url
    }

    override fun history(op: String) {
        val page = current()
        invalidateCapture()
        when (op) {
            "back" -> if (page.canGoBack()) page.goBack()
            "forward" -> if (page.canGoForward()) page.goForward()
            "reload" -> page.reload()
        }
    }

    override fun resize(height: Int, viewport: HostViewport?) {
        if (viewport != null && viewport != this.viewport) {
            val page = current()
            controls?.cancelTouch()
            this.viewport = viewport
            page.layoutParams = page.layoutParams.apply {
                width = viewport.width
                this.height = viewport.height
            }
        }
        this.height = height
        invalidateCapture()
    }

    override suspend fun input(command: JSONObject) =
        controls?.input(command)?.also {
            invalidateCapture(keepBase = true)
        } ?: throw HostRejection("recovering")

    private suspend fun capture(page: WebView, size: HostViewport): CapturedResource<Bitmap> {
        val position = IntArray(2).also(page::getLocationInWindow)
        val crop = Rect(position[0], position[1], position[0] + page.width, position[1] + page.height)
        return awaitCapture(createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888), Bitmap::recycle) { image, complete ->
            PixelCopy.request(requireNotNull(presentation.window), crop, image, { status ->
                complete(if (status == PixelCopy.SUCCESS) null else HostRejection("recovering"))
            }, captureHandler)
        }
    }

    private data class Encoded(val full: JSONObject, val tiles: FrameTiles?, val patch: JSONObject?)

    // Called off the UI thread while the captured bitmap is owned exclusively
    // by this operation. A failed optional analysis leaves the JPEG usable.
    private fun encode(image: Bitmap, jpeg: Int, mode: FrameMode, previous: FrameTiles?, known: String): Encoded {
        val out = ByteArrayOutputStream()
        check(image.compress(Bitmap.CompressFormat.JPEG, jpeg, out))
        val bytes = out.toByteArray()
        val data = Base64.encodeToString(bytes, Base64.NO_WRAP)
        val full = JSONObject().put("data", data)
        if (mode == FrameMode.REGION) {
            try {
                val tiles = FrameTiles.scan(image.width, image.height, jpeg) { strip, y, rows ->
                    image.getPixels(strip, 0, image.width, 0, y, image.width, rows)
                }
                if (tiles != null) {
                    val patch = tiles.smallerPatch(previous, known, data) { x, y, width, height ->
                        val crop = Bitmap.createBitmap(image, x, y, width, height)
                        try {
                            out.reset()
                            if (crop.compress(Bitmap.CompressFormat.PNG, 100, out))
                                Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                            else null
                        } finally { if (crop !== image) crop.recycle() }
                    }
                    return Encoded(full.put("hash", tiles.hash), tiles, patch)
                }
            } catch (_: Exception) {
                // The next opted-in full frame will establish a fresh baseline.
            } catch (_: OutOfMemoryError) {
                // The additional crop and its encoder are optional on low RAM.
            }
        }
        val hash = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes),
            Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        return Encoded(full.put("hash", hash), null, null)
    }

    override suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int, mode: FrameMode): JSONObject {
        val page = current()
        // Wait for the new layout to be drawn before cropping. A profile and its
        // live document stay attached through rotation and split-screen changes.
        if (page.isLayoutRequested || page.width != viewport.width || page.height != viewport.height) {
            suspendCancellableCoroutine<Unit> { ready ->
                page.postOnAnimation { page.postOnAnimation { if (ready.isActive) ready.resume(Unit) } }
            }
            if (page !== view || page.width != viewport.width || page.height != viewport.height)
                throw HostRejection("recovering")
        }
        val now = SystemClock.elapsedRealtime()
        val version = generation
        val size = viewport.image(limit ?: height)
        var patch: JSONObject? = null
        val frame = cache?.takeIf { lastMode == mode && now - capturedAt < 1000 / fps &&
            lastHeight == size.height && lastQuality == jpeg } ?: run {
            capture(page, size).use { resource ->
                if (closed) throw HostRejection("recovering")
                val previous = regionBase
                val encoded = withContext(Dispatchers.Default) {
                    val captured = SystemClock.elapsedRealtime()
                    encode(resource.value, jpeg, mode, previous, known).also {
                        it.full.put("captureMs", captured - now).put("encodeMs", SystemClock.elapsedRealtime() - captured)
                    }
                }
                if (!closed && generation == version) {
                    // Cache only an independently decodable image. A dropped
                    // patch, stale hash or probe must never strand the client.
                    cache = encoded.full
                    if (mode != FrameMode.PROBE) regionBase = encoded.tiles
                    patch = encoded.patch
                    capturedAt = now
                    lastHeight = size.height
                    lastQuality = jpeg
                    lastMode = mode
                }
                encoded.full
            }
        }
        // An input, navigation, resize or renderer restart can supersede a
        // capture while the encoder runs off the main thread.
        if (closed || generation != version) throw HostRejection("busy")
        val hash = frame.getString("hash")
        val reply = patch ?: JSONObject().put("data", if (hash == known) JSONObject.NULL else frame.get("data"))
        return reply.put("hash", hash)
            .put("captureMs", frame.getLong("captureMs")).put("encodeMs", frame.getLong("encodeMs"))
    }

    // Explicit, foreground dashboard requests only. Sample directly into a
    // small destination. A suspended/slow client must not freeze the monitor.
    override suspend fun thumbnail(): String? {
        val page = view ?: return null
        if (page.isLayoutRequested || page.width != viewport.width || page.height != viewport.height) return null
        val version = generation
        val size = viewport.image(minOf(160, 240 * viewport.height / viewport.width))
        return capture(page, size).use { resource ->
            withContext(Dispatchers.Default) {
                val out = ByteArrayOutputStream()
                if (resource.value.compress(Bitmap.CompressFormat.JPEG,60,out))
                    Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP)
                else null
            }
        }.takeIf { !closed && generation == version }
    }

    private fun detach() {
        val previous = view ?: return
        view = null
        controls = null
        invalidateCapture()
        (previous.parent as? ViewGroup)?.removeView(previous)
        previous.destroy()
    }

    override fun preserve() {
        if (closed) return
        closed = true
        handler.removeCallbacksAndMessages(null)
        runCatching { detach() }
        runCatching { presentation.dismiss() }
        display.release()
        sink.close()
    }

    override fun close() {
        if (closed) return
        preserve()
        retireProfile(profile)
    }
}
