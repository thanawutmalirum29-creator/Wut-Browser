package dev.wut.browser.host

import dev.wut.browser.engine.fitOnResize
import dev.wut.browser.engine.restorePageFit

import android.annotation.SuppressLint
import android.app.Presentation
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Rect
import android.hardware.display.DisplayManager
import android.media.Image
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
import dev.wut.browser.ui.RemoteViewInput
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withTimeoutOrNull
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
    private val mode: HostMode = HostMode.FULL,
    initialViewport: HostViewport? = null,
    override val blockAds: Boolean = true,
    private val mainResponse: ((String) -> WebResourceResponse?)? = null,
) : HostPage {
    companion object {
        fun retireProfile(profile: String, mode: HostMode) {
            if (mode == HostMode.COMPAT || mode == HostMode.TEXT) return
            // A provider can defer profile deletion until process restart. Names are never recycled.
            runCatching {
                val store = ProfileStore.getInstance()
                if (mode == HostMode.GUEST) {
                    store.deleteProfile(profile)
                    return@runCatching
                }
                val existing = store.getProfile(profile) ?: return@runCatching
                WebStorageCompat.deleteBrowsingData(existing.webStorage) { runCatching { store.deleteProfile(profile) } }
            }
        }

        private val WIDTH = HostViewport.display.width
        private val HEIGHT = maxOf(HostViewport.display.height, HostViewport.game.height)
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

    // Keep only the latest first-party server status for this document.
    // Never persist response bodies, URLs, credentials or arbitrary error text.
    val traffic = dev.wut.browser.engine.WebRequestWindow()
    override var serverError: Int? = null
        private set
    private val handler = Handler(Looper.getMainLooper())
    // Completion must still run after preserve() cancels renderer/image-reader
    // callbacks. Native PixelCopy owns its destination until that completion.
    private val captureHandler = Handler(Looper.getMainLooper())
    // Retain one recent composition of this private display only. Two free
    // slots let acquireLatestImage discard older frames without blocking HWUI.
    private var latest: Image? = null
    private var draws = 0L
    private var cachedDraw = -1L
    private val sink = ImageReader.newInstance(WIDTH, HEIGHT, PixelFormat.RGBA_8888, 3).apply {
        setOnImageAvailableListener({ reader ->
            if (!closed) reader.acquireLatestImage()?.let { next ->
                latest?.close()
                latest = next
                draws++
            }
        }, handler)
    }
    private val display = try {
        checkNotNull(context.getSystemService(DisplayManager::class.java).createVirtualDisplay(
            "Wut Cloud tab", WIDTH, HEIGHT, 160, sink.surface,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION))
    } catch (e: Exception) { sink.close(); throw e }
    private val presentation = Presentation(context, display.display, android.R.style.Theme_Material_NoActionBar_Fullscreen)
    private val appContext = context.applicationContext
    private val script = guards + "\n" + editor + "\n;window.WutEditor.install();"
    private var view: WebView? = null
    // Set the first layout before loadUrl, including after a renderer restart.
    private var viewport = initialViewport ?: if (dev.wut.browser.core.isKnownGameUrl(location)) HostViewport.game else HostViewport.display
    private var controls: RemoteViewInput? = null
    private var publisher: TabPublisher? = null
    private var closed = false
    private var faults = 0
    private var retryAt = 0L
    private var healthySince = 0L
    private var cache: JSONObject? = null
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
            window.addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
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
        // Never fall back to the default store after a failed profile attachment.
        if (mode == HostMode.COMPAT) {
            CookieManager.getInstance().setAcceptThirdPartyCookies(page, false)
            ServiceWorkerController.getInstance().serviceWorkerWebSettings.apply {
                allowFileAccess = false
                allowContentAccess = false
                blockNetworkLoads = true
            }
        } else {
            WebViewCompat.setProfile(page, profile)
            val partition = WebViewCompat.getProfile(page)
            check(partition.name == profile)
            partition.cookieManager.setAcceptThirdPartyCookies(page, false)
            partition.serviceWorkerController.serviceWorkerWebSettings.apply {
                allowFileAccess = false
                allowContentAccess = false
                blockNetworkLoads = true
            }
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
        page.fitOnResize()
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
            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                if (view === this@HostedWebView.view) serverError = null
            }
            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
                if (view !== this@HostedWebView.view || (errorResponse.statusCode != 429 && errorResponse.statusCode !in 500..599)) return
                val site = view.url?.let { android.net.Uri.parse(it).host } ?: return
                val host = request.url.host ?: return
                fun wolves(name: String) = name == "wolvesville.com" || name.endsWith(".wolvesville.com")
                if (request.isForMainFrame || site == host || wolves(site) && wolves(host))
                    serverError = errorResponse.statusCode
            }
            override fun onPageFinished(view: WebView, url: String?) = view.restorePageFit()
            override fun onScaleChanged(view: WebView, oldScale: Float, newScale: Float) = view.restorePageFit()

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
                !HostEgress.allowed(request.url.toString())

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val target = request.url.toString()
                if (!HostEgress.allowed(target)) return WebResourceResponse(
                    "text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(byteArrayOf()))
                // Owned device tests can supply an HTTPS document only after
                // the same address check as every other main-frame request.
                val response = if (request.isForMainFrame) mainResponse?.invoke(target)
                    else dev.wut.browser.engine.AdFilter.intercept(appContext, request, blockAds, blockChallenge)
                if (response == null) traffic.observe(request)
                return response
            }

            override fun onReceivedClientCertRequest(view: WebView, request: ClientCertRequest) = request.cancel()
            override fun onReceivedHttpAuthRequest(view: WebView, handler: HttpAuthHandler, host: String?, realm: String?) =
                handler.cancel()

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                if (page === this@HostedWebView.view && url != null && HostEgress.allowed(url)) location = url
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

    internal fun profileMatches(expected: String): Boolean {
        val page = view ?: return false
        if (closed || mode == HostMode.COMPAT || mode == HostMode.TEXT || expected != profile) return false
        return runCatching { WebViewCompat.getProfile(page).name == expected }.getOrDefault(false)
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

    override fun wakeDisplay() {
        if (closed) return
        // An outstanding PixelCopy from before sleep must not refill the cache.
        generation++
        cache = null
        view?.postInvalidateOnAnimation()
    }

    override suspend fun navigate(url: String) {
        require(HostEgress.allowed(url))
        current().loadUrl(url)
        location = url
    }

    @Volatile var blockChallenge = false

    override suspend fun history(op: String) {
        val page = current()
        when (op) {
            "back" -> if (page.canGoBack()) page.goBack()
            "forward" -> if (page.canGoForward()) page.goForward()
            "reload" -> page.reload()
        }
    }

    override suspend fun resize(height: Int, viewport: HostViewport?) {
        if (height == this.height && (viewport == null || viewport == this.viewport)) return
        publisher?.close()
        if (viewport != null && viewport != this.viewport) {
            val page = current()
            controls?.cancelTouch()
            this.viewport = viewport
            latest?.close()
            latest = null
            page.layoutParams = page.layoutParams.apply {
                width = viewport.width
                this.height = viewport.height
            }
        }
        this.height = height
        generation++
        cache = null
    }

    override fun publisher(plan: VideoPlan): TabPublisher {
        val page = current()
        val size = viewport
        require(!closed && page.isAttachedToWindow && page.width == size.width && page.height == size.height)
        val position = IntArray(2).also(page::getLocationInWindow)
        val crop = Rect(position[0], position[1], position[0] + page.width, position[1] + page.height)
        require(Rect(0, 0, WIDTH, HEIGHT).contains(crop) && size.videoSize(height) == plan.size)
        publisher?.close()
        return AndroidTabPublisher(page.context.applicationContext, plan, crop) { surface ->
            if (surface != null) check(!closed && page === view && size == viewport)
            // Switch only the sink. Keep the same virtual display, WebView,
            // layout and storage partition on both negotiation and fallback.
            generation++
            cache = null
            latest?.close()
            latest = null
            if (!closed) {
                display.surface = surface ?: sink.surface
                page.postInvalidateOnAnimation()
            }
        }.also { publisher = it }
    }

    override suspend fun input(command: JSONObject) =
        controls?.input(command)?.also {
            generation++
            cache = null
        } ?: throw HostRejection("recovering")

    // Some providers cannot PixelCopy a Presentation window reliably. The
    // display sink has the same page (including WebGL), with padded RGBA rows.
    // This path runs only after PixelCopy fails. Never read the owner's screen.
    private fun copyComposition(target: Bitmap, crop: Rect): Boolean {
        val image = latest ?: return false
        val plane = image.planes.singleOrNull() ?: return false
        if (plane.pixelStride != 4 || plane.rowStride % 4 != 0 ||
            !Rect(0, 0, image.width, image.height).contains(crop)) return false
        val source = createBitmap(plane.rowStride / 4, image.height, Bitmap.Config.ARGB_8888)
        return try {
            val pixels = plane.buffer.duplicate()
            if (pixels.remaining() < source.byteCount) return false
            source.copyPixelsFromBuffer(pixels)
            Canvas(target).drawBitmap(source, crop, Rect(0, 0, target.width, target.height),
                Paint(Paint.FILTER_BITMAP_FLAG))
            true
        } finally { source.recycle() }
    }

    override suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int): JSONObject {
        val page = current()
        // Wait for the new layout to be drawn before cropping. A profile and its
        // live document stay attached through rotation and split-screen changes.
        if (page.isLayoutRequested || page.width != viewport.width || page.height != viewport.height) {
            withTimeoutOrNull(160) {
                suspendCancellableCoroutine { ready ->
                    page.postOnAnimation { page.postOnAnimation { if (ready.isActive) ready.resume(Unit) } }
                }
            }
            if (page !== view || page.width != viewport.width || page.height != viewport.height)
                throw HostRejection("recovering")
        }
        val now = SystemClock.elapsedRealtime()
        val version = generation
        val size = viewport.image(limit ?: height)
        val draw = draws
        // Allow a little request jitter at the target cadence. An unchanged
        // display needs no extra copy/encode. Periodically recheck even if the
        // device stopped reporting image callbacks.
        val frame = cache?.takeIf {
            val age = now - capturedAt
            (age < 900 / fps || (draw == cachedDraw && age < 1000)) &&
                lastHeight == size.height && lastQuality == jpeg
        } ?: run {
            val position = IntArray(2).also(page::getLocationInWindow)
            val crop = Rect(position[0], position[1], position[0] + page.width, position[1] + page.height)
            val captured = awaitCapture(createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888), Bitmap::recycle) { image, complete ->
                fun finish(status: Int) {
                    val valid = !closed && page === view && version == generation
                    val ok = valid && (status == PixelCopy.SUCCESS ||
                        runCatching { copyComposition(image, crop) }.getOrDefault(false))
                    if (!ok && valid) page.postInvalidateOnAnimation()
                    complete(if (ok) null else HostRejection("recovering"))
                }
                try {
                    PixelCopy.request(requireNotNull(presentation.window), Rect(crop), image, ::finish, captureHandler)
                } catch (_: IllegalArgumentException) {
                    finish(PixelCopy.ERROR_SOURCE_NO_DATA)
                }
            }
            captured.use { resource ->
                if (closed) throw HostRejection("recovering")
                withContext(Dispatchers.Default) {
                    val captured = SystemClock.elapsedRealtime()
                    val out = ByteArrayOutputStream(size.width * size.height / 4)
                    check(resource.value.compress(Bitmap.CompressFormat.JPEG, jpeg, out))
                    val bytes = out.toByteArray()
                    val hash = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes),
                        Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
                    JSONObject().put("hash", hash).put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
                        .put("captureMs", captured - now).put("encodeMs", SystemClock.elapsedRealtime() - captured)
                }.also {
                    if (!closed && generation == version) {
                        cache = it
                        cachedDraw = draw
                        capturedAt = now
                        lastHeight = size.height
                        lastQuality = jpeg
                    }
                }
            }
        }
        val hash = frame.getString("hash")
        return JSONObject().put("hash", hash).put("data", if (hash == known) JSONObject.NULL else frame.get("data"))
            .put("captureMs", frame.getLong("captureMs")).put("encodeMs", frame.getLong("encodeMs"))
    }

    // Only an explicit Dashboard request can sample the existing frame. No
    // PixelCopy, surface lock, viewport change or client-cache eviction here.
    override suspend fun thumbnail(): String? {
        val jpeg = cache?.optString("data") ?: return null
        return withContext(Dispatchers.Default) {
            val bytes = Base64.decode(jpeg,Base64.NO_WRAP)
            val opt = android.graphics.BitmapFactory.Options().apply { inSampleSize = 2 }
            val image = android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,opt) ?: return@withContext null
            try {
                val scale = minOf(1.0,240.0/image.width,160.0/image.height)
                val small = Bitmap.createScaledBitmap(image,(image.width*scale).toInt().coerceAtLeast(1),
                    (image.height*scale).toInt().coerceAtLeast(1),true)
                try {
                    val out = ByteArrayOutputStream()
                    if (small.compress(Bitmap.CompressFormat.JPEG,60,out)) Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP) else null
                } finally { if (small !== image) small.recycle() }
            } finally { image.recycle() }
        }
    }

    private fun detach() {
        publisher?.close()
        publisher = null
        val previous = view ?: return
        view = null
        latest?.close()
        latest = null
        controls = null
        generation++
        cache = null
        (previous.parent as? ViewGroup)?.removeView(previous)
        previous.destroy()
    }

    override fun preserve() {
        if (closed) return
        closed = true
        handler.removeCallbacksAndMessages(null)
        runCatching { detach() }
        runCatching { presentation.dismiss() }
        latest?.close()
        latest = null
        display.release()
        sink.close()
    }

    override fun close() {
        if (closed) return
        preserve()
        retireProfile(profile, mode)
    }
}
