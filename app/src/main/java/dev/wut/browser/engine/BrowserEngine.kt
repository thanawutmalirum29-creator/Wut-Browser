package dev.wut.browser.engine

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ComponentCallbacks2
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SafeBrowsingResponse
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import androidx.annotation.RequiresApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.webkit.ProfileStore
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import dev.wut.browser.BuildConfig
import dev.wut.browser.core.BrowserProfile
import dev.wut.browser.core.BrowserSettings
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.DEFAULT_PROFILE
import dev.wut.browser.core.Favorite
import dev.wut.browser.core.MemoryPressure
import dev.wut.browser.core.RendererEvent
import dev.wut.browser.core.ResourcePolicy
import dev.wut.browser.core.TabLifecycle
import dev.wut.browser.core.TabOrder
import dev.wut.browser.core.WOLVESVILLE_URL
import dev.wut.browser.core.UrlPolicy
import dev.wut.browser.data.SessionStore
import java.util.UUID

/**
 * Owns WebViews independently of Compose hosts. Removing an AndroidView host only detaches a
 * WebView: select, split, resize and orientation changes never reload or destroy the instance.
 * All methods must be invoked on the main thread. The Activity owns exactly one engine.
 */
@SuppressLint("SetJavaScriptEnabled")
class BrowserEngine(private val activity: Activity, private val store: SessionStore) {
    val tabs = mutableStateListOf<BrowserTab>()
    val profiles = mutableStateListOf<BrowserProfile>()
    val favorites = mutableStateListOf<Favorite>()
    val rendererEvents = mutableStateListOf<RendererEvent>()
    var settings by mutableStateOf(BrowserSettings()); private set
    var selectedId by mutableStateOf<String?>(null); private set
    var visibleIds by mutableStateOf<Set<String>>(emptySet()); private set
    var networkAvailable by mutableStateOf(true); private set
    var webViewCount by mutableStateOf(0); private set
    var notice by mutableStateOf<String?>(null); private set
    var host: BrowserHost? = null
    val multiProfileSupported = supports(WebViewFeature.MULTI_PROFILE)
    val muteSupported = supports(WebViewFeature.MUTE_AUDIO)
    val clearDataSupported = supports(WebViewFeature.DELETE_BROWSING_DATA)
    val webViewVersion: String = runCatching { WebViewCompat.getCurrentWebViewPackage(activity)?.let { "${it.packageName} ${it.versionName}" } }.getOrNull() ?: "Unavailable"
    private val views = linkedMapOf<String, WebView>()
    private val popupOpeners = mutableMapOf<String, String>()
    private var customViewTabId: String? = null
    private val handler = Handler(Looper.getMainLooper())
    private var foreground = true
    private var disposed = false
    private val clearingProfiles = mutableSetOf<String>()
    private val managedServiceWorkers = mutableSetOf<String>()
    private val dialogs = mutableSetOf<AlertDialog>()
    private val saveRunnable = Runnable { persistNow() }
    private val policyRunnable = object : Runnable {
        override fun run() {
            if (disposed) return
            if (foreground) applyPolicy(MemoryPressure.NONE)
            handler.postDelayed(this, 15_000)
        }
    }
    private val connectivity = activity.getSystemService(ConnectivityManager::class.java)
    private val connectivityCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = updateNetwork()
        override fun onLost(network: Network) = updateNetwork()
        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) = updateNetwork()
    }
    private val assetLoader = WebViewAssetLoader.Builder()
        .addPathHandler("/test/") { path ->
            if (path.contains("..") || path.startsWith("/")) null else runCatching {
                val mime = when (path.substringAfterLast('.', "")) {
                    "html" -> "text/html"
                    "js" -> "application/javascript"
                    "json" -> "application/json"
                    "css" -> "text/css"
                    "png" -> "image/png"
                    else -> "text/plain"
                }
                WebResourceResponse(mime, "UTF-8", 200, "OK", mapOf("Cache-Control" to "no-store"), activity.assets.open("test/$path"))
            }.getOrNull()
        }.build()

    init {
        processPendingProfileDeletions()
        val snapshot = store.load()
        settings = snapshot.settings
        profiles.addAll(snapshot.profiles.ifEmpty { listOf(BrowserProfile()) })
        if (profiles.none { it.id == DEFAULT_PROFILE }) profiles.add(0, BrowserProfile())
        favorites.addAll(snapshot.favorites)
        tabs.addAll(snapshot.tabs.map { it.copy(state = TabLifecycle.Unloaded, progress = 0, error = null) })
        if (tabs.isEmpty()) tabs.add(BrowserTab())
        selectedId = snapshot.selectedTabId?.takeIf { id -> tabs.any { it.id == id } } ?: tabs.first().id
        visibleIds = setOfNotNull(selectedId)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        if (supports(WebViewFeature.START_SAFE_BROWSING)) WebViewCompat.startSafeBrowsing(activity) { }
        runCatching { connectivity.registerDefaultNetworkCallback(connectivityCallback) }
        updateNetwork()
        handler.postDelayed(policyRunnable, 15_000)
        store.storageError?.let { message(it) }
    }

    fun tab(id: String?) = tabs.firstOrNull { it.id == id }
    fun clearNotice() { notice = null }

    fun addTab(url: String = WOLVESVILLE_URL, profileId: String = DEFAULT_PROFILE): String {
        val safeUrl = normalizeUrl(url) ?: WOLVESVILLE_URL
        val record = BrowserTab(url = safeUrl, title = Uri.parse(safeUrl).host ?: "New tab", profileId = profileId)
        tabs.add(record)
        selectTab(record.id)
        persistSoon()
        return record.id
    }

    fun selectTab(id: String) {
        if (tab(id) == null) return
        val previous = selectedId
        selectedId = id
        update(id) { it.copy(lastSelectedAt = System.currentTimeMillis()) }
        visibleIds = if (visibleIds.size <= 1) setOf(id) else {
            val ordered = visibleIds.toMutableList()
            if (id !in ordered) {
                val index = ordered.indexOf(previous).takeIf { it >= 0 } ?: 0
                ordered[index] = id
            }
            ordered.toSet()
        }
        webView(id)
        syncLifecycle()
        persistSoon()
    }

    fun setVisibleTabs(ids: List<String>) {
        val valid = ids.distinct().filter { tab(it) != null }.take(4)
        if (valid.isEmpty()) return
        visibleIds = valid.toSet()
        if (selectedId !in visibleIds) selectedId = valid.first()
        valid.forEach { webView(it) }
        syncLifecycle()
        persistSoon()
    }

    /** Lazily loads restored/unloaded tabs, but never reloads a disconnected tab automatically. */
    fun webView(id: String): WebView? {
        views[id]?.let { return it }
        val record = tab(id) ?: return null
        if (record.state == TabLifecycle.Disconnected || record.profileId in clearingProfiles) return null
        return createView(record)
    }

    fun closeTab(id: String, confirmed: Boolean = false): Boolean {
        val record = tab(id) ?: return false
        if (!confirmed && (settings.protectTabs || record.pinned || record.keepAlive)) return false
        destroyView(id, saveState = false)
        store.deleteWebViewState(id)
        tabs.removeAll { it.id == id }
        val opener = popupOpeners.remove(id)
        visibleIds = visibleIds - id
        if (selectedId == id) selectedId = opener?.takeIf { tab(it) != null } ?: tabs.firstOrNull()?.id
        if (tabs.isEmpty()) {
            val newTab = BrowserTab()
            tabs.add(newTab)
            selectedId = newTab.id
        }
        if (visibleIds.isEmpty()) visibleIds = setOfNotNull(selectedId)
        syncLifecycle()
        persistSoon()
        return true
    }

    fun duplicateTab(id: String): String? = tab(id)?.let { addTab(it.url, it.profileId) }
    fun moveTab(id: String, delta: Int) {
        val reordered = TabOrder.move(tabs.toList(), id, delta)
        tabs.clear()
        tabs.addAll(reordered)
        persistSoon()
    }
    fun togglePin(id: String) {
        update(id) { it.copy(pinned = !it.pinned) }
        val reordered = TabOrder.pinnedFirst(tabs.toList())
        tabs.clear()
        tabs.addAll(reordered)
        persistSoon()
    }
    fun toggleKeepAlive(id: String) { update(id) { it.copy(keepAlive = !it.keepAlive) }; syncLifecycle(); persistSoon() }

    fun suspendTab(id: String): Boolean {
        if (id in visibleIds) { message("Visible tabs cannot be suspended. / พักแท็บที่กำลังแสดงไม่ได้"); return false }
        if (tab(id)?.keepAlive == true) { message("Turn off Keep alive before suspending this tab. / ปิดตัวเลือกคงการทำงานก่อนพักแท็บ"); return false }
        val view = views[id] ?: return false
        view.onPause()
        update(id) { it.copy(state = TabLifecycle.Suspended) }
        persistSoon()
        return true
    }

    fun unloadTab(id: String, forced: Boolean = false): Boolean {
        val record = tab(id) ?: return false
        if (id in visibleIds || (!forced && (record.keepAlive || record.pinned))) return false
        destroyView(id, saveState = true)
        update(id) { it.copy(state = TabLifecycle.Unloaded, progress = 0) }
        persistSoon()
        return true
    }

    fun recoverTab(id: String) {
        val record = tab(id) ?: return
        if (record.profileId != DEFAULT_PROFILE && !multiProfileSupported) {
            message("This WebView does not support isolated profiles. Update Android System WebView. / กรุณาอัปเดต WebView เพื่อใช้โปรไฟล์แยก")
            return
        }
        if (views.containsKey(id)) {
            update(id) { it.copy(state = if (id in visibleIds) TabLifecycle.Active else TabLifecycle.Background, error = null) }
            views[id]?.reload()
        } else {
            update(id) { it.copy(state = TabLifecycle.Unloaded, error = null) }
            webView(id)
        }
    }

    fun navigate(id: String, input: String): Boolean {
        val url = normalizeUrl(input)
        if (url == null) { message("Only HTTPS website URLs are supported. / รองรับเฉพาะ URL เว็บไซต์ HTTPS"); return false }
        store.deleteWebViewState(id)
        update(id) { it.copy(url = url, error = null, state = TabLifecycle.Unloaded) }
        val existing = views[id]
        if (existing != null) existing.loadUrl(url) else webView(id)
        persistSoon()
        return true
    }
    fun back(id: String): Boolean = views[id]?.let { if (it.canGoBack()) { it.goBack(); true } else false } ?: false
    fun forward(id: String): Boolean = views[id]?.let { if (it.canGoForward()) { it.goForward(); true } else false } ?: false
    fun reload(id: String) { recoverTab(id) }
    fun canGoBack(id: String) = views[id]?.canGoBack() == true
    fun canGoForward(id: String) = views[id]?.canGoForward() == true

    fun toggleMute(id: String): Boolean {
        if (!muteSupported) { message("Per-tab audio mute is unavailable in this WebView. / WebView นี้ไม่รองรับการปิดเสียงรายแท็บ"); return false }
        val view = webView(id) ?: return false
        val muted = !(tab(id)?.muted ?: false)
        WebViewCompat.setAudioMuted(view, muted)
        update(id) { it.copy(muted = muted) }
        persistSoon()
        return true
    }

    fun updateSettings(value: BrowserSettings) {
        settings = value
        views.forEach { (id, view) -> cookieManager(tab(id)?.profileId ?: DEFAULT_PROFILE).setAcceptThirdPartyCookies(view, value.thirdPartyCookies) }
        syncLifecycle()
        persistSoon()
    }

    fun addFavorite(name: String, url: String): Boolean {
        val valid = normalizeUrl(url) ?: return false
        favorites.add(Favorite(name = name.trim().ifEmpty { Uri.parse(valid).host ?: "Game" }, url = valid))
        persistSoon()
        return true
    }
    fun editFavorite(id: String, name: String, url: String): Boolean {
        val valid = normalizeUrl(url) ?: return false
        val index = favorites.indexOfFirst { it.id == id }
        if (index < 0) return false
        favorites[index] = favorites[index].copy(name = name.trim().ifEmpty { "Game" }, url = valid)
        persistSoon()
        return true
    }
    fun removeFavorite(id: String) { favorites.removeAll { it.id == id }; persistSoon() }
    fun moveFavorite(id: String, delta: Int) {
        val index = favorites.indexOfFirst { it.id == id }
        if (index < 0) return
        favorites.add((index + delta).coerceIn(0, favorites.lastIndex), favorites.removeAt(index))
        persistSoon()
    }

    fun createProfile(name: String, colorArgb: Long = 0xFF8576FF): String? {
        if (!multiProfileSupported) { message("MULTI_PROFILE is unavailable; only the default profile is safe. / เครื่องนี้รองรับเฉพาะโปรไฟล์เริ่มต้น"); return null }
        val id = "wut_" + UUID.randomUUID().toString().replace("-", "")
        if (runCatching { ProfileStore.getInstance().getOrCreateProfile(id) }.isFailure) {
            message("WebView could not create the profile. / WebView สร้างโปรไฟล์ไม่สำเร็จ")
            return null
        }
        profiles.add(BrowserProfile(id, name.trim().ifEmpty { "Profile ${profiles.size + 1}" }, colorArgb))
        persistSoon()
        return id
    }
    fun renameProfile(id: String, name: String) {
        val index = profiles.indexOfFirst { it.id == id }
        if (index >= 0 && name.isNotBlank()) profiles[index] = profiles[index].copy(name = name.trim())
        persistSoon()
    }

    /** An explicit profile assignment is a new browsing context and therefore must reload. */
    fun assignProfile(id: String, profileId: String): Boolean {
        if (profiles.none { it.id == profileId } || (profileId != DEFAULT_PROFILE && !multiProfileSupported)) return false
        if (tab(id)?.profileId == profileId) return true
        destroyView(id, saveState = false)
        store.deleteWebViewState(id)
        update(id) { it.copy(profileId = profileId, state = TabLifecycle.Unloaded, error = null, progress = 0) }
        if (id in visibleIds) webView(id)
        persistSoon()
        return true
    }

    fun clearProfile(profileId: String, onComplete: (Boolean) -> Unit = {}) {
        if (!clearDataSupported || (profileId != DEFAULT_PROFILE && !multiProfileSupported)) {
            message("Complete profile clearing is not supported by this WebView. / WebView นี้ยังล้างข้อมูลโปรไฟล์ทั้งหมดไม่ได้")
            onComplete(false)
            return
        }
        if (profileId in clearingProfiles) { onComplete(false); return }
        clearingProfiles.add(profileId)
        tabs.filter { it.profileId == profileId }.forEach {
            destroyView(it.id, saveState = false)
            store.deleteWebViewState(it.id)
            update(it.id) { tab -> tab.copy(state = TabLifecycle.Unloaded, progress = 0, error = null) }
        }
        runCatching {
            val storage = if (multiProfileSupported) ProfileStore.getInstance().getOrCreateProfile(profileId).webStorage else WebStorage.getInstance()
            WebStorageCompat.deleteBrowsingData(storage) {
                clearingProfiles.remove(profileId)
                persistSoon()
                message("Profile data cleared. Reopen a tab to continue. / ล้างข้อมูลโปรไฟล์แล้ว เปิดแท็บอีกครั้งเพื่อใช้งาน")
                onComplete(true)
            }
        }.onFailure {
            clearingProfiles.remove(profileId)
            message("WebView could not clear all profile data. / WebView ล้างข้อมูลโปรไฟล์ไม่สำเร็จ")
            onComplete(false)
        }
    }

    /** Loaded WebKit profiles cannot be deleted in-process on all engines. Queue exact ID deletion. */
    fun deleteProfile(id: String): Boolean {
        if (id == DEFAULT_PROFILE || !multiProfileSupported || profiles.none { it.id == id }) return false
        tabs.filter { it.profileId == id }.map { it.id }.forEach { closeTab(it, confirmed = true) }
        detachServiceWorker(id)
        profiles.removeAll { it.id == id }
        val pending = store.pendingProfileDeletions() + id
        store.setPendingProfileDeletions(pending)
        val deleted = runCatching { ProfileStore.getInstance().deleteProfile(id); true }.getOrDefault(false)
        if (deleted) store.setPendingProfileDeletions(pending - id)
        else message("Profile removed. WebView will delete its remaining storage after the app process restarts. / ลบโปรไฟล์แล้ว ข้อมูลคงค้างจะถูกลบเมื่อเริ่มโปรเซสแอปใหม่")
        persistNow()
        return true
    }

    fun onStart() {
        foreground = true
        syncLifecycle()
    }
    fun onStop() {
        foreground = false
        views.forEach { (id, view) ->
            val record = tab(id)
            if (record?.state == TabLifecycle.Disconnected) { view.onPause(); return@forEach }
            val leftActiveAt = if (record?.state == TabLifecycle.Active) System.currentTimeMillis() else record?.lastSelectedAt ?: System.currentTimeMillis()
            if (tab(id)?.keepAlive != true) {
                view.onPause()
                update(id) { it.copy(state = TabLifecycle.Suspended, lastSelectedAt = leftActiveAt) }
            } else update(id) { it.copy(state = TabLifecycle.Background, lastSelectedAt = leftActiveAt) }
        }
        saveAllWebStates()
        flushCookies()
        persistNow()
    }
    fun onMemoryPressure(level: Int) {
        val pressure = when {
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL || level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND -> MemoryPressure.CRITICAL
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW || level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE -> MemoryPressure.MODERATE
            else -> MemoryPressure.NONE
        }
        applyPolicy(pressure)
    }
    fun dispose() {
        if (disposed) return
        saveAllWebStates()
        flushCookies()
        persistNow()
        disposed = true
        handler.removeCallbacksAndMessages(null)
        runCatching { connectivity.unregisterNetworkCallback(connectivityCallback) }
        managedServiceWorkers.toList().forEach { detachServiceWorker(it) }
        dialogs.toList().forEach { it.dismiss() }
        dialogs.clear()
        views.keys.toList().forEach { destroyView(it, saveState = false) }
        host = null
    }

    fun persistNow() {
        if (disposed) return
        handler.removeCallbacks(saveRunnable)
        store.save(BrowserSnapshot(tabs.toList(), profiles.toList(), favorites.toList(), settings, selectedId))
        store.storageError?.let { if (notice != it) message(it) }
    }

    private fun createView(record: BrowserTab, load: Boolean = true): WebView? {
        if (record.profileId != DEFAULT_PROFILE && (!multiProfileSupported || profiles.none { it.id == record.profileId })) {
            update(record.id) { it.copy(state = TabLifecycle.Disconnected, error = "Isolated profile unavailable; default profile was not substituted. / โปรไฟล์แยกไม่พร้อมใช้งาน") }
            return null
        }
        return runCatching {
            val view = WebView(activity)
            // MUST be the first WebView operation. Settings access initializes the default profile.
            if (record.profileId != DEFAULT_PROFILE) WebViewCompat.setProfile(view, record.profileId)
            views[record.id] = view
            webViewCount = views.size
            with(view.settings) {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                @Suppress("DEPRECATION")
                setAllowFileAccessFromFileURLs(false)
                @Suppress("DEPRECATION")
                setAllowUniversalAccessFromFileURLs(false)
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                mediaPlaybackRequiresUserGesture = true
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(true)
                builtInZoomControls = true
                displayZoomControls = false
                useWideViewPort = true
                loadWithOverviewMode = true
                cacheMode = WebSettings.LOAD_DEFAULT
                safeBrowsingEnabled = true
                setGeolocationEnabled(true)
            }
            view.isFocusable = true
            view.isFocusableInTouchMode = true
            cookieManager(record.profileId).setAcceptThirdPartyCookies(view, settings.thirdPartyCookies)
            configureServiceWorker(record.profileId)
            view.webViewClient = client(record.id)
            view.webChromeClient = chromeClient(record.id)
            view.setDownloadListener { url, _, _, _, _ ->
                if (normalizeUrl(url) != null) host?.onExternalNavigation(url)
                else message("This download scheme is unsupported. / ไม่รองรับรูปแบบลิงก์ดาวน์โหลดนี้")
            }
            if (muteSupported) WebViewCompat.setAudioMuted(view, record.muted)
            if (load) {
                val state = store.readWebViewState(record.id)
                val restored = state != null && runCatching { view.restoreState(state) != null }.getOrDefault(false)
                if (!restored) view.loadUrl(record.url)
            }
            update(record.id) { it.copy(state = if (record.id in visibleIds) TabLifecycle.Active else TabLifecycle.Background, error = null) }
            view
        }.getOrElse {
            destroyView(record.id, saveState = false)
            update(record.id) { tab -> tab.copy(state = TabLifecycle.Disconnected, error = "WebView could not start: ${it.javaClass.simpleName}") }
            null
        }
    }

    private fun client(id: String) = object : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame) return request.url.scheme !in setOf("https", "about")
            val uri = request.url
            if (uri.scheme == "https") {
                if (!UrlPolicy.isAllowedNavigation(uri.toString())) {
                    message("Unsafe website address was blocked. / บล็อก URL เว็บไซต์ที่ไม่ปลอดภัย")
                    return true
                }
                if (uri.host.equals("accounts.google.com", ignoreCase = true)) {
                    host?.onExternalNavigation(uri.toString())
                    message("Google sign-in may reject embedded WebViews. External browser sign-in does not automatically transfer its session. / การเข้าสู่ระบบภายนอกไม่ย้ายเซสชันกลับโดยอัตโนมัติ")
                    return true
                }
                return false
            }
            if (uri.toString() == "about:blank") return false
            if (request.hasGesture() && uri.scheme in setOf("mailto", "tel", "market")) host?.onExternalNavigation(uri.toString())
            else message("Unsafe or unsupported navigation was blocked. / บล็อกการเปิด URL ที่ไม่รองรับ")
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            update(id) { it.copy(url = url ?: it.url, progress = 0, error = null, state = when {
                id in visibleIds && foreground -> TabLifecycle.Active
                it.state == TabLifecycle.Suspended -> TabLifecycle.Suspended
                else -> TabLifecycle.Background
            }) }
            persistSoon()
        }
        override fun onPageFinished(view: WebView, url: String?) {
            update(id) { it.copy(url = url ?: it.url, progress = 100) }
            saveWebState(id, view)
            persistSoon()
        }
        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            if (url != null) update(id) { it.copy(url = url) }
            persistSoon()
        }
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            update(id) { it.copy(state = TabLifecycle.Disconnected, error = "TLS certificate rejected. / ใบรับรอง HTTPS ไม่ผ่านการตรวจสอบ") }
        }
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) update(id) { it.copy(state = TabLifecycle.Disconnected, error = "Page connection failed (${error.errorCode}). / เชื่อมต่อหน้าเว็บไม่สำเร็จ") }
        }
        @RequiresApi(27)
        override fun onSafeBrowsingHit(view: WebView, request: WebResourceRequest, threatType: Int, callback: SafeBrowsingResponse) {
            callback.backToSafety(true)
            update(id) { it.copy(state = TabLifecycle.Disconnected, error = "Safe Browsing blocked this page. / Safe Browsing บล็อกหน้านี้") }
        }
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (customViewTabId == id) { customViewTabId = null; host?.onHideCustomView() }
            if (views[id] === view) {
                (view.parent as? ViewGroup)?.removeView(view)
                views.remove(id)
                webViewCount = views.size
                view.destroy()
            }
            val event = RendererEvent(id, System.currentTimeMillis(), detail.didCrash(), "Renderer ${if (detail.didCrash()) "crashed" else "was reclaimed by Android"}; priority=${detail.rendererPriorityAtExit()}")
            rendererEvents.add(0, event)
            if (rendererEvents.size > 30) rendererEvents.removeAt(rendererEvents.lastIndex)
            update(id) { it.copy(state = TabLifecycle.Disconnected, progress = 0, error = "Renderer stopped. Tap Recover to reopen. / ตัวแสดงผลหยุดทำงาน กดกู้คืนเพื่อเปิดใหม่") }
            persistSoon()
            return true
        }
    }

    private fun chromeClient(id: String) = object : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) { update(id) { it.copy(progress = newProgress) } }
        override fun onReceivedTitle(view: WebView, title: String?) {
            if (!title.isNullOrBlank()) update(id) { it.copy(title = title.take(160)) }
            persistSoon()
        }
        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            if (!isUserGesture || tabs.size >= 32) return false
            val opener = tab(id) ?: return false
            val popup = BrowserTab(url = "about:blank", title = "Popup", profileId = opener.profileId)
            tabs.add(popup)
            val popupView = createView(popup, load = false) ?: run { tabs.removeAll { it.id == popup.id }; return false }
            popupOpeners[popup.id] = id
            val transport = resultMsg.obj as? WebView.WebViewTransport ?: run { closeTab(popup.id, true); return false }
            transport.webView = popupView
            resultMsg.sendToTarget()
            selectTab(popup.id)
            return true
        }
        override fun onCloseWindow(window: WebView) {
            if (id in popupOpeners) closeTab(id, confirmed = true)
            else message("The page requested closing. Use the tab menu to confirm. / หน้าเว็บขอปิดแท็บ กรุณายืนยันจากเมนูแท็บ")
        }
        override fun onShowFileChooser(webView: WebView, filePathCallback: ValueCallback<Array<Uri>>, fileChooserParams: FileChooserParams): Boolean {
            if (id !in visibleIds || !foreground) return false
            return host?.onFileChooser(id, filePathCallback, fileChooserParams) ?: false
        }
        override fun onPermissionRequest(request: PermissionRequest) {
            if (id !in visibleIds || !foreground || request.origin.scheme != "https") request.deny()
            else host?.onPermissionRequest(id, request) ?: request.deny()
        }
        override fun onPermissionRequestCanceled(request: PermissionRequest) { host?.onPermissionRequestCanceled(id, request) }
        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            if (id !in visibleIds || !foreground || Uri.parse(origin).scheme != "https") callback.invoke(origin, false, false)
            else host?.onGeolocationPrompt(id, origin, callback) ?: callback.invoke(origin, false, false)
        }
        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (id in visibleIds && host != null && customViewTabId == null) {
                customViewTabId = id
                host?.onShowCustomView(view) {
                    customViewTabId = null
                    callback.onCustomViewHidden()
                }
            }
            else callback.onCustomViewHidden()
        }
        override fun onHideCustomView() { customViewTabId = null; host?.onHideCustomView() }
        override fun onJsAlert(view: WebView, url: String, text: String, result: JsResult): Boolean = jsDialog(id, url, text, result, false)
        override fun onJsConfirm(view: WebView, url: String, text: String, result: JsResult): Boolean = jsDialog(id, url, text, result, true)
        override fun onJsBeforeUnload(view: WebView, url: String, text: String, result: JsResult): Boolean = jsDialog(id, url, text, result, true)
        override fun onJsPrompt(view: WebView, url: String, text: String, defaultValue: String?, result: JsPromptResult): Boolean {
            if (id !in visibleIds || !foreground) { result.cancel(); return true }
            val input = EditText(activity).apply { setText(defaultValue.orEmpty()) }
            showDialog(AlertDialog.Builder(activity).setTitle(Uri.parse(url).host ?: "Website")
                .setMessage(text.take(3000)).setView(input)
                .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm(input.text.toString()) }
                .setNegativeButton(android.R.string.cancel) { _, _ -> result.cancel() }
                .setOnCancelListener { result.cancel() })
            return true
        }
    }

    private fun jsDialog(id: String, url: String, text: String, result: JsResult, confirm: Boolean): Boolean {
        if (id !in visibleIds || !foreground) { result.cancel(); return true }
        val builder = AlertDialog.Builder(activity).setTitle(Uri.parse(url).host ?: "Website").setMessage(text.take(3000))
            .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm() }.setOnCancelListener { result.cancel() }
        if (confirm) builder.setNegativeButton(android.R.string.cancel) { _, _ -> result.cancel() }
        showDialog(builder)
        return true
    }

    private fun showDialog(builder: AlertDialog.Builder) {
        val dialog = builder.create()
        dialogs.add(dialog)
        dialog.setOnDismissListener { dialogs.remove(dialog) }
        dialog.show()
    }

    private fun syncLifecycle() {
        views.forEach { (id, view) ->
            val record = tab(id) ?: return@forEach
            if (record.state == TabLifecycle.Disconnected) return@forEach
            if (foreground && id in visibleIds) {
                view.onResume()
                update(id) { it.copy(state = TabLifecycle.Active) }
            } else if (record.keepAlive || (foreground && record.state != TabLifecycle.Suspended)) {
                view.onResume()
                update(id) { it.copy(state = TabLifecycle.Background, lastSelectedAt = if (record.state == TabLifecycle.Active) System.currentTimeMillis() else it.lastSelectedAt) }
            }
        }
    }
    private fun applyPolicy(pressure: MemoryPressure) {
        ResourcePolicy.plan(tabs.toList(), visibleIds, settings.performanceMode, System.currentTimeMillis(), pressure).forEach {
            when (it.target) {
                TabLifecycle.Suspended -> suspendTab(it.tabId)
                TabLifecycle.Unloaded -> unloadTab(it.tabId)
                else -> Unit
            }
        }
    }
    private fun destroyView(id: String, saveState: Boolean) {
        val view = views.remove(id) ?: return
        if (customViewTabId == id) { customViewTabId = null; host?.onHideCustomView() }
        if (saveState) saveWebState(id, view)
        (view.parent as? ViewGroup)?.removeView(view)
        view.stopLoading()
        view.onPause()
        view.setOnTouchListener(null)
        view.webChromeClient = null
        view.webViewClient = WebViewClient()
        view.destroy()
        webViewCount = views.size
    }
    private fun saveWebState(id: String, view: WebView) {
        runCatching {
            val bundle = Bundle()
            if (view.saveState(bundle) != null) store.saveWebViewState(id, bundle)
        }
    }
    private fun saveAllWebStates() { views.forEach { (id, view) -> saveWebState(id, view) } }
    private fun cookieManager(profileId: String): CookieManager = if (multiProfileSupported) ProfileStore.getInstance().getOrCreateProfile(profileId).cookieManager else CookieManager.getInstance()
    private fun flushCookies() { profiles.forEach { if (it.id == DEFAULT_PROFILE || multiProfileSupported) runCatching { cookieManager(it.id).flush() } } }
    private fun configureServiceWorker(profileId: String) {
        if (profileId in managedServiceWorkers || !supports(WebViewFeature.SERVICE_WORKER_BASIC_USAGE)) return
        val controller = if (multiProfileSupported) ProfileStore.getInstance().getOrCreateProfile(profileId).serviceWorkerController else ServiceWorkerController.getInstance()
        if (supports(WebViewFeature.SERVICE_WORKER_FILE_ACCESS)) controller.serviceWorkerWebSettings.allowFileAccess = false
        if (supports(WebViewFeature.SERVICE_WORKER_CONTENT_ACCESS)) controller.serviceWorkerWebSettings.allowContentAccess = false
        controller.setServiceWorkerClient(object : ServiceWorkerClient() {
            override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)
        })
        managedServiceWorkers.add(profileId)
    }
    private fun detachServiceWorker(profileId: String) {
        if (!managedServiceWorkers.remove(profileId)) return
        runCatching {
            val controller = if (multiProfileSupported) ProfileStore.getInstance().getOrCreateProfile(profileId).serviceWorkerController else ServiceWorkerController.getInstance()
            controller.setServiceWorkerClient(null)
        }
    }
    private fun processPendingProfileDeletions() {
        if (!multiProfileSupported) return
        val pending = store.pendingProfileDeletions()
        val remaining = pending.filter { id -> runCatching { ProfileStore.getInstance().deleteProfile(id); false }.getOrDefault(true) }.toSet()
        if (remaining != pending) store.setPendingProfileDeletions(remaining)
    }
    private fun updateNetwork() {
        val connected = runCatching {
            connectivity.getNetworkCapabilities(connectivity.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        }.getOrDefault(false)
        handler.post { if (!disposed) networkAvailable = connected }
    }
    private fun update(id: String, transform: (BrowserTab) -> BrowserTab) {
        val index = tabs.indexOfFirst { it.id == id }
        if (index >= 0) tabs[index] = transform(tabs[index])
    }
    private fun persistSoon() { handler.removeCallbacks(saveRunnable); handler.postDelayed(saveRunnable, 350) }
    private fun message(value: String) { notice = value; host?.onMessage(value) }
    private fun supports(feature: String) = runCatching { WebViewFeature.isFeatureSupported(feature) }.getOrDefault(false)
    private fun normalizeUrl(value: String): String? = UrlPolicy.normalize(value)
}
