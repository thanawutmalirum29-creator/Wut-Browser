package dev.wut.browser.engine

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.SystemClock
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
import androidx.compose.runtime.mutableStateMapOf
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
import dev.wut.browser.core.AppliedNetworkRoute
import dev.wut.browser.core.AdaptivePerformanceState
import dev.wut.browser.core.DeviceMetrics
import dev.wut.browser.core.DEFAULT_PROFILE
import dev.wut.browser.core.Favorite
import dev.wut.browser.core.NetworkMode
import dev.wut.browser.core.NetworkPolicy
import dev.wut.browser.core.NetworkSettings
import dev.wut.browser.core.PressureLevel
import dev.wut.browser.core.RendererEvent
import dev.wut.browser.core.ResourcePolicy
import dev.wut.browser.core.ResourceGuidance
import dev.wut.browser.core.TabLifecycle
import dev.wut.browser.core.TabOrder
import dev.wut.browser.core.WOLVESVILLE_URL
import dev.wut.browser.core.UrlPolicy
import dev.wut.browser.data.SessionStore
import dev.wut.browser.performance.AdaptivePerformanceManager
import dev.wut.browser.network.NetworkApplyStatus
import dev.wut.browser.network.NetworkFrameScope
import dev.wut.browser.network.NetworkIssueKind
import dev.wut.browser.network.WebViewNetworkController
import dev.wut.browser.network.WebViewNetworkIssue
import dev.wut.browser.network.WebViewNetworkState
import java.net.URI
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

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
    val networkIssues = mutableStateListOf<WebViewNetworkIssue>()
    var settings by mutableStateOf(BrowserSettings()); private set
    var selectedId by mutableStateOf<String?>(null); private set
    var visibleIds by mutableStateOf<Set<String>>(emptySet()); private set
    var networkAvailable by mutableStateOf(true); private set
    var webViewCount by mutableStateOf(0); private set
    var notice by mutableStateOf<String?>(null); private set
    var sessionReady by mutableStateOf(false); private set
    var networkState by mutableStateOf(WebViewNetworkState()); private set
    private var networkConfigurationPending by mutableStateOf(true)
    // Process-wide proxy observations cannot prove that this engine saved its configuration.
    // Keep that local durability decision independent from the controller's mutable status.
    private var durableNetworkConfiguration by mutableStateOf(false)
    val networkReady: Boolean get() = sessionReady && !disposed && durableNetworkConfiguration && !networkConfigurationPending &&
        networkState.status == NetworkApplyStatus.READY && networkState.applied == settings.network
    val appliedNetworkRoute: AppliedNetworkRoute? get() = if (networkReady)
        networkState.applied?.let { AppliedNetworkRoute(it, networkState.revision) } else null
    val proxyOverrideSupported: Boolean get() = WebViewNetworkController.proxyOverrideSupported
    var adaptiveState by mutableStateOf(AdaptivePerformanceState()); private set
    val adaptiveSample: DeviceMetrics get() = adaptiveState.metrics
    val resourceGuidance: ResourceGuidance get() = ResourcePolicy.guidance(settings, adaptiveState)
    val reducedEffects: Boolean get() = resourceGuidance.reduceBrowserEffects
    var lastResourceAction by mutableStateOf<String?>(null); private set
    val deferredTabs = mutableStateMapOf<String, String>()
    var restoringTabIds by mutableStateOf<Set<String>>(emptySet()); private set
    var savingForExternal by mutableStateOf(false); private set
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
    private val policySuspendedIds = mutableSetOf<String>()
    private val viewGenerations = mutableMapOf<String, Long>()
    private val pendingMainFrameUrls = mutableMapOf<String, String>()
    private data class RejectedMainFrame(val url: String, val message: String)
    private val rejectedMainFrames = mutableMapOf<String, RejectedMainFrame>()
    private val waitingForNetworkRestore = mutableSetOf<String>()
    private var stopObservingNetwork: (() -> Unit)? = null
    private var safeBrowsingStarted = false
    private var networkApplicationGeneration = 0L
    private val knownCookieManagers = mutableMapOf<String, CookieManager>()
    private val checkpointBusy = AtomicBoolean(false)
    private var lastDurableCheckpointAt = 0L
    private var lastCriticalMetadataCheckpointAt: Long? = null
    private var pendingProfileDeletionIds = emptySet<String>()
    private val checkpointExecutor = Executors.newSingleThreadExecutor { task ->
        Thread(task, "Wut-cookie-checkpoint").apply { isDaemon = true }
    }
    private val saveRunnable = Runnable { persistNow() }
    private val adaptiveManager = AdaptivePerformanceManager(activity.applicationContext) { state ->
        if (!disposed) {
            adaptiveState = state
            applyAdaptivePolicy(state)
        }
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
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        stopObservingNetwork = WebViewNetworkController.observe { if (!disposed) networkState = it }
        store.onStorageError = { if (!disposed) message(it) }
        processPendingProfileDeletions {
            store.loadAsync { snapshot ->
                if (!disposed) {
                    settings = if (store.snapshotReadable) snapshot.settings else snapshot.settings.copy(
                        network = NetworkSettings(mode = NetworkMode.UNAVAILABLE))
                    profiles.addAll(snapshot.profiles.ifEmpty { listOf(BrowserProfile()) })
                    if (profiles.none { it.id == DEFAULT_PROFILE }) profiles.add(0, BrowserProfile())
                    favorites.addAll(snapshot.favorites)
                    tabs.addAll(snapshot.tabs.map { it.copy(state = TabLifecycle.Unloaded, progress = 0, error = null) })
                    if (tabs.isEmpty()) tabs.add(BrowserTab())
                    selectedId = snapshot.selectedTabId?.takeIf { id -> tabs.any { it.id == id } } ?: tabs.first().id
                    visibleIds = setOfNotNull(selectedId)
                    tabs.filter { it.id != selectedId }.forEach {
                        deferredTabs[it.id] = "Restored tab metadata. Select this tab to load it. / คืนรายการแท็บแล้ว เลือกแท็บเพื่อโหลด"
                    }
                    sessionReady = true
                    applyNetworkConfiguration(settings.network, saveAfterAcknowledgement = false)
                    if (foreground) adaptiveManager.start()
                    store.storageError?.let { message(it) }
                }
            }
        }
    }

    fun tab(id: String?) = tabs.firstOrNull { it.id == id }
    fun clearNotice() { notice = null }
    fun clearNetworkIssues() { networkIssues.clear() }

    /** The Activity's foreground monitor owns network callbacks; losing a route never reloads a game. */
    fun updateNetworkAvailability(available: Boolean) { if (!disposed) networkAvailable = available }

    fun applyNetworkSettings(value: NetworkSettings, onComplete: (Boolean) -> Unit = {}): Boolean {
        if (!usable() || networkConfigurationPending) { onComplete(false); return false }
        NetworkPolicy.validate(value)?.let {
            message(WebViewNetworkController.validationMessage(it))
            onComplete(false)
            return false
        }
        return applyNetworkConfiguration(NetworkPolicy.normalize(value), saveAfterAcknowledgement = true, onComplete = onComplete)
    }

    fun retryNetworkSettings() {
        if (!usable() || networkConfigurationPending) return
        applyNetworkConfiguration(networkState.requested ?: settings.network,
            saveAfterAcknowledgement = true)
    }

    private fun applyNetworkConfiguration(
        value: NetworkSettings,
        saveAfterAcknowledgement: Boolean,
        onComplete: (Boolean) -> Unit = {},
    ): Boolean {
        durableNetworkConfiguration = false
        networkConfigurationPending = true
        val generation = ++networkApplicationGeneration
        return WebViewNetworkController.apply(value) { acknowledged ->
            if (disposed || generation != networkApplicationGeneration) return@apply
            if (!acknowledged) {
                networkConfigurationPending = false
                message(networkState.message)
                onComplete(false)
                return@apply
            }
            val applied = WebViewNetworkController.state.applied ?: run {
                networkConfigurationPending = false
                onComplete(false)
                return@apply
            }
            settings = settings.copy(network = applied)
            fun finish(saved: Boolean) {
                if (disposed || generation != networkApplicationGeneration) return
                durableNetworkConfiguration = saved
                networkConfigurationPending = false
                networkState = if (saved) WebViewNetworkController.state else WebViewNetworkController.state.copy(
                    status = NetworkApplyStatus.BLOCKED, applied = null,
                    message = "The route was acknowledged but settings could not be saved securely. New navigations remain blocked; retry saving before leaving the app. / ยืนยันเส้นทางแล้วแต่บันทึกการตั้งค่าอย่างปลอดภัยไม่สำเร็จ จึงยังบล็อกหน้าใหม่ กรุณาลองบันทึกอีกครั้งก่อนออกจากแอป")
                if (saved && !safeBrowsingStarted && supports(WebViewFeature.START_SAFE_BROWSING)) {
                    safeBrowsingStarted = true
                    WebViewCompat.startSafeBrowsing(activity) { }
                }
                if (saved) resumeNetworkRestores()
                if (!saved) message(networkState.message)
                onComplete(saved)
            }
            if (saveAfterAcknowledgement) {
                networkState = WebViewNetworkController.state.copy(status = NetworkApplyStatus.APPLYING, applied = null,
                    message = "Saving the acknowledged network configuration securely. / กำลังบันทึกการตั้งค่าเครือข่ายที่ยืนยันแล้วอย่างปลอดภัย")
                persistNow()
                store.flushAsync(3_000, ::finish)
            } else finish(true)
        }
    }

    fun addTab(url: String = WOLVESVILLE_URL, profileId: String = DEFAULT_PROFILE, isGame: Boolean? = null, select: Boolean = true): String {
        if (!usable()) return ""
        val safeUrl = normalizeUrl(url) ?: WOLVESVILLE_URL
        val record = BrowserTab(url = safeUrl, title = Uri.parse(safeUrl).host ?: "New tab", profileId = profileId)
            .let { if (isGame == null) it else it.copy(isGame = isGame) }
        tabs.add(record)
        if (select) selectTab(record.id)
        else deferredTabs[record.id] = "Not loaded yet. Select this tab to open it. / ยังไม่โหลด เลือกแท็บเพื่อเปิด"
        persistSoon()
        return record.id
    }

    fun selectTab(id: String) {
        if (!usable()) return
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
        syncLifecycle()
        loadTab(id, userRequested = true)
        persistSoon()
    }

    fun setVisibleTabs(ids: List<String>) {
        if (!usable()) return
        val valid = ids.distinct().filter { tab(it) != null }.take(4)
        if (valid.isEmpty()) return
        // A lowered budget never removes already-visible panes. It only gates an expansion.
        val current = visibleIds.filter { tab(it) != null }
        if (valid.size > current.size && valid.size > resourceGuidance.maxVisiblePanes) {
            message("This resource budget allows ${resourceGuidance.maxVisiblePanes} panes. Existing panes stay open. / งบทรัพยากรปัจจุบันแนะนำ ${resourceGuidance.maxVisiblePanes} ช่อง โดยไม่ปิดช่องที่เปิดอยู่")
            return
        }
        visibleIds = valid.toSet()
        if (selectedId !in visibleIds) selectedId = valid.first()
        syncLifecycle()
        valid.forEach { loadTab(it, userRequested = true) }
        persistSoon()
    }

    /** Lazily loads restored/unloaded tabs, but never reloads a disconnected tab automatically. */
    fun webView(id: String): WebView? {
        if (!usable()) return null
        views[id]?.let { return it }
        if (id in deferredTabs) return null
        return loadTab(id, userRequested = false)
    }

    /** A deliberate request; no recovery tick silently reloads a discarded document. */
    fun loadDeferredTab(id: String): Boolean = loadTab(id, userRequested = true) != null

    private fun loadTab(id: String, userRequested: Boolean, load: Boolean = true): WebView? {
        if (!usable()) return null
        views[id]?.let { return it }
        if (!networkReady) {
            if (userRequested) message(networkState.message)
            return null
        }
        val record = tab(id) ?: return null
        if (disposed || record.state == TabLifecycle.Disconnected || record.profileId in clearingProfiles) return null
        if (!userRequested && id in deferredTabs) return null
        if (!admitView(record, userRequested)) return null
        deferredTabs.remove(id)
        return createView(record, load)
    }

    /** A budget limits new allocations; it never authorizes destroying a protected session. */
    private fun admitView(record: BrowserTab, userRequested: Boolean): Boolean {
        val cap = resourceGuidance.residentCap
        if (views.size < cap) return true
        val critical = adaptiveState.pressure == PressureLevel.CRITICAL
        val candidates = tabs.filter {
            it.id in views && it.id !in visibleIds && it.state != TabLifecycle.Active && !it.isGame &&
                (critical || (!it.keepAlive && !it.pinned))
        }.sortedBy { it.lastSelectedAt }
        // Do not discard an ordinary tab if the remaining protected set already fills the budget.
        if (userRequested && candidates.isNotEmpty() && views.size - candidates.size < cap) {
            val victim = candidates.first()
            val reason = if (critical && (victim.keepAlive || victim.pinned))
                "Critical pressure: released an ordinary background tab despite pin/keep-running preference; game tabs stay protected. / ทรัพยากรวิกฤต คืนหน่วยความจำแท็บทั่วไปเบื้องหลังแม้ปักหมุดหรือคงการทำงาน โดยคงแท็บเกมไว้"
            else "Released the least-recently-used ordinary background tab to open the requested tab. / คืนหน่วยความจำแท็บทั่วไปเบื้องหลังที่ใช้น้อยสุดเพื่อเปิดแท็บที่เลือก"
            if (reclaimOrdinaryTab(victim.id, reason) && critical && (victim.keepAlive || victim.pinned)) message(reason)
            if (views.size < cap) return true
        }
        val reason = "Resident budget $cap is full (${views.size} WebViews). Games and visible tabs remain open. Close an unused tab or adjust the budget, then choose Load. / ใช้งบ WebView $cap เต็มแล้ว (${views.size} รายการ) คงเกมและแท็บที่มองเห็นไว้ ปิดแท็บที่ไม่ใช้หรือปรับงบแล้วเลือกโหลด"
        deferredTabs[record.id] = reason
        update(record.id) { it.copy(state = TabLifecycle.Unloaded, progress = 0) }
        lastResourceAction = reason
        if (userRequested) message(reason)
        return false
    }

    private fun reclaimOrdinaryTab(id: String, reason: String): Boolean {
        val record = tab(id) ?: return false
        if (id in visibleIds || record.state == TabLifecycle.Active || record.isGame || id !in views) return false
        destroyView(id, saveState = true)
        update(id) { it.copy(state = TabLifecycle.Unloaded, progress = 0) }
        deferredTabs[id] = "$reason\nSelect Load to restore this tab. / เลือกโหลดเพื่อเปิดแท็บอีกครั้ง"
        lastResourceAction = reason
        persistSoon()
        return true
    }

    fun closeTab(id: String, confirmed: Boolean = false): Boolean {
        if (!usable()) return false
        val record = tab(id) ?: return false
        if (!confirmed && (settings.protectTabs || record.pinned || record.keepAlive)) return false
        destroyView(id, saveState = false)
        store.deleteWebViewState(id)
        deferredTabs.remove(id)
        policySuspendedIds.remove(id)
        viewGenerations.remove(id)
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

    fun duplicateTab(id: String): String? = if (usable()) tab(id)?.let { addTab(it.url, it.profileId, isGame = it.isGame) } else null
    fun moveTab(id: String, delta: Int) {
        if (!usable()) return
        val reordered = TabOrder.move(tabs.toList(), id, delta)
        tabs.clear()
        tabs.addAll(reordered)
        persistSoon()
    }
    fun togglePin(id: String) {
        if (!usable()) return
        update(id) { it.copy(pinned = !it.pinned) }
        val reordered = TabOrder.pinnedFirst(tabs.toList())
        tabs.clear()
        tabs.addAll(reordered)
        persistSoon()
    }
    fun toggleKeepAlive(id: String) { if (!usable()) return; update(id) { it.copy(keepAlive = !it.keepAlive) }; syncLifecycle(); persistSoon() }
    fun toggleGame(id: String) {
        if (!usable()) return
        update(id) { it.copy(isGame = !it.isGame) }
        syncLifecycle()
        persistSoon()
    }

    fun suspendTab(id: String): Boolean {
        if (!usable()) return false
        if (id in visibleIds) { message("Visible tabs cannot be suspended. / พักแท็บที่กำลังแสดงไม่ได้"); return false }
        if (tab(id)?.keepAlive == true) { message("Turn off Keep alive before suspending this tab. / ปิดตัวเลือกคงการทำงานก่อนพักแท็บ"); return false }
        val view = views[id] ?: return false
        policySuspendedIds.remove(id)
        view.onPause()
        update(id) { it.copy(state = TabLifecycle.Suspended) }
        persistSoon()
        return true
    }

    fun unloadTab(id: String, forced: Boolean = false): Boolean {
        if (!usable()) return false
        val record = tab(id) ?: return false
        if (id in visibleIds || (!forced && (record.keepAlive || record.pinned || record.isGame))) return false
        destroyView(id, saveState = true)
        update(id) { it.copy(state = TabLifecycle.Unloaded, progress = 0) }
        deferredTabs[id] = "Memory released. Select Load to restore this tab. / คืนหน่วยความจำแล้ว เลือกโหลดเพื่อเปิดแท็บอีกครั้ง"
        persistSoon()
        return true
    }

    fun recoverTab(id: String) {
        if (!usable()) return
        if (!networkReady) { message(networkState.message); return }
        val record = tab(id) ?: return
        if (record.profileId != DEFAULT_PROFILE && !multiProfileSupported) {
            message("This WebView does not support isolated profiles. Update Android System WebView. / กรุณาอัปเดต WebView เพื่อใช้โปรไฟล์แยก")
            return
        }
        if (views.containsKey(id)) {
            val wasRestoring = id in restoringTabIds
            cancelRestore(id)
            policySuspendedIds.remove(id)
            update(id) { it.copy(state = if (id in visibleIds) TabLifecycle.Active else TabLifecycle.Background, error = null) }
            views[id]?.onResume()
            views[id]?.let { view ->
                // A rejected pre-commit navigation can leave WebView.url at its previous page.
                // Explicit recovery retries the requested address instead of reloading that page.
                val failedBeforeCommit = record.error != null && canonicalMainUrl(view.url) != canonicalMainUrl(record.url)
                if (wasRestoring || failedBeforeCommit) loadMainFrame(id, view, record.url) else {
                    beginMainFrameNavigation(id, view.url ?: record.url)
                    view.reload()
                }
            }
        } else {
            update(id) { it.copy(state = TabLifecycle.Unloaded, error = null) }
            loadTab(id, userRequested = true)
        }
    }

    fun navigate(id: String, input: String): Boolean {
        if (!usable()) return false
        if (!networkReady) { message(networkState.message); return false }
        val url = normalizeUrl(input)
        if (url == null) { message("Only HTTPS website URLs are supported. / รองรับเฉพาะ URL เว็บไซต์ HTTPS"); return false }
        cancelRestore(id)
        store.deleteWebViewState(id)
        val knownGame = BrowserTab(url = url).isGame
        update(id) { it.copy(url = url, isGame = it.isGame || knownGame, error = null,
            state = if (id in views && id in visibleIds && foreground) TabLifecycle.Active else if (id in views) TabLifecycle.Background else TabLifecycle.Unloaded) }
        val existing = views[id]
        if (existing != null) loadMainFrame(id, existing, url) else loadTab(id, userRequested = true)
        persistSoon()
        return true
    }
    fun back(id: String): Boolean = navigateHistory(id, -1)
    fun forward(id: String): Boolean = navigateHistory(id, 1)

    private fun navigateHistory(id: String, offset: Int): Boolean {
        if (!usable() || !networkReady) return false
        val view = views[id] ?: return false
        if (!view.canGoBackOrForward(offset)) return false
        val history = view.copyBackForwardList()
        beginMainFrameNavigation(id, history.getItemAtIndex(history.currentIndex + offset)?.url, mayBeFragment = true)
        view.goBackOrForward(offset)
        return true
    }
    fun reload(id: String) { recoverTab(id) }
    fun canGoBack(id: String) = views[id]?.canGoBack() == true
    fun canGoForward(id: String) = views[id]?.canGoForward() == true

    fun toggleMute(id: String): Boolean {
        if (!usable()) return false
        if (!muteSupported) { message("Per-tab audio mute is unavailable in this WebView. / WebView นี้ไม่รองรับการปิดเสียงรายแท็บ"); return false }
        val view = webView(id) ?: return false
        val muted = !(tab(id)?.muted ?: false)
        WebViewCompat.setAudioMuted(view, muted)
        update(id) { it.copy(muted = muted) }
        persistSoon()
        return true
    }

    fun updateSettings(value: BrowserSettings) {
        if (!usable()) return
        if (value.network != settings.network) message("Use Apply network settings to change the route. / ใช้ปุ่มนำการตั้งค่าเครือข่ายไปใช้เพื่อเปลี่ยนเส้นทาง")
        settings = value.copy(network = settings.network)
        views.forEach { (id, view) -> cookieManager(tab(id)?.profileId ?: DEFAULT_PROFILE).setAcceptThirdPartyCookies(view, value.thirdPartyCookies) }
        syncLifecycle()
        applyAdaptivePolicy(adaptiveState)
        persistSoon()
    }

    fun addFavorite(name: String, url: String): Boolean {
        if (!usable()) return false
        val valid = normalizeUrl(url) ?: return false
        favorites.add(Favorite(name = name.trim().ifEmpty { Uri.parse(valid).host ?: "Game" }, url = valid))
        persistSoon()
        return true
    }
    fun editFavorite(id: String, name: String, url: String): Boolean {
        if (!usable()) return false
        val valid = normalizeUrl(url) ?: return false
        val index = favorites.indexOfFirst { it.id == id }
        if (index < 0) return false
        favorites[index] = favorites[index].copy(name = name.trim().ifEmpty { "Game" }, url = valid)
        persistSoon()
        return true
    }
    fun removeFavorite(id: String) { if (!usable()) return; favorites.removeAll { it.id == id }; persistSoon() }
    fun moveFavorite(id: String, delta: Int) {
        if (!usable()) return
        val index = favorites.indexOfFirst { it.id == id }
        if (index < 0) return
        favorites.add((index + delta).coerceIn(0, favorites.lastIndex), favorites.removeAt(index))
        persistSoon()
    }

    fun createProfile(name: String, colorArgb: Long = 0xFF8576FF): String? {
        if (!usable()) return null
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
        if (!usable()) return
        val index = profiles.indexOfFirst { it.id == id }
        if (index >= 0 && name.isNotBlank()) profiles[index] = profiles[index].copy(name = name.trim())
        persistSoon()
    }

    /** An explicit profile assignment is a new browsing context and therefore must reload. */
    fun assignProfile(id: String, profileId: String): Boolean {
        if (!usable()) return false
        if (profiles.none { it.id == profileId } || (profileId != DEFAULT_PROFILE && !multiProfileSupported)) return false
        if (tab(id)?.profileId == profileId) return true
        destroyView(id, saveState = false)
        store.deleteWebViewState(id)
        update(id) { it.copy(profileId = profileId, state = TabLifecycle.Unloaded, error = null, progress = 0) }
        deferredTabs[id] = "Profile changed. Load this tab to start the chosen session. / เปลี่ยนโปรไฟล์แล้ว โหลดแท็บเพื่อเริ่มเซสชันที่เลือก"
        if (id in visibleIds) loadTab(id, userRequested = true)
        persistSoon()
        return true
    }

    fun clearProfile(profileId: String, onComplete: (Boolean) -> Unit = {}) {
        if (!usable()) { onComplete(false); return }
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
            deferredTabs[it.id] = "Profile data cleared. Load this tab to continue. / ล้างข้อมูลโปรไฟล์แล้ว เลือกโหลดเพื่อใช้งานต่อ"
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
        if (!usable()) return false
        if (id == DEFAULT_PROFILE || !multiProfileSupported || profiles.none { it.id == id }) return false
        tabs.filter { it.profileId == id }.map { it.id }.forEach { closeTab(it, confirmed = true) }
        detachServiceWorker(id)
        profiles.removeAll { it.id == id }
        val pending = pendingProfileDeletionIds + id
        pendingProfileDeletionIds = pending
        store.setPendingProfileDeletions(pending)
        val deleted = runCatching { ProfileStore.getInstance().deleteProfile(id); true }.getOrDefault(false)
        if (deleted) {
            knownCookieManagers.remove(id)
            pendingProfileDeletionIds = pending - id
            store.setPendingProfileDeletions(pendingProfileDeletionIds)
        }
        else message("Profile removed. WebView will delete its remaining storage after the app process restarts. / ลบโปรไฟล์แล้ว ข้อมูลคงค้างจะถูกลบเมื่อเริ่มโปรเซสแอปใหม่")
        persistNow()
        return true
    }

    fun onStart() {
        foreground = true
        syncLifecycle()
        if (sessionReady) adaptiveManager.start()
    }
    fun onStop() {
        foreground = false
        adaptiveManager.stop()
        if (!sessionReady) return
        views.forEach { (id, view) ->
            val record = tab(id) ?: return@forEach
            if (record.state == TabLifecycle.Disconnected) return@forEach
            val leftActiveAt = if (record.state == TabLifecycle.Active) System.currentTimeMillis() else record.lastSelectedAt
            if (id !in visibleIds && record.state != TabLifecycle.Active && !record.isGame && !record.keepAlive && !record.pinned) {
                view.onPause()
                if (record.state != TabLifecycle.Suspended) policySuspendedIds.add(id)
                update(id) { it.copy(state = TabLifecycle.Suspended, lastSelectedAt = leftActiveAt) }
            } else if (record.state != TabLifecycle.Suspended) {
                // Preserve game/visible contexts. Android may still throttle or terminate the process.
                update(id) { it.copy(state = TabLifecycle.Background, lastSelectedAt = leftActiveAt) }
            }
        }
        if (SystemClock.elapsedRealtime() - lastDurableCheckpointAt < 1_500) persistNow()
        else prepareForExternalNavigation()
    }
    fun onMemoryPressure(level: Int) { adaptiveManager.onTrimMemory(level) }

    /**
     * Durable app metadata/history + cookies checkpoint, without blocking the UI. The public
     * WebView API has no LocalStorage/IndexedDB flush guarantee; those stores remain engine-owned.
     */
    fun prepareForExternalNavigation(onSaved: () -> Unit = {}) = prepareForExternalNavigation(onSaved, onFailure = {})

    fun prepareForExternalNavigation(onSaved: () -> Unit, onFailure: () -> Unit) {
        if (!usable()) { onFailure(); return }
        if (!checkpointBusy.compareAndSet(false, true)) {
            message("A secure checkpoint is still in progress. Try again shortly. / กำลังบันทึกข้อมูลอย่างปลอดภัย กรุณาลองใหม่สักครู่")
            onFailure()
            return
        }
        savingForExternal = true
        saveAllWebStates()
        persistNow()
        val cookies = knownCookieManagers.values.toList()
        var complete = false
        var cookiesInFlight = false
        lateinit var watchdog: Runnable
        fun finish(success: Boolean) {
            if (complete || disposed) return
            complete = true
            savingForExternal = false
            handler.removeCallbacks(watchdog)
            if (!cookiesInFlight) checkpointBusy.set(false)
            if (success) {
                lastDurableCheckpointAt = SystemClock.elapsedRealtime()
                onSaved()
            } else {
                message("The checkpoint could not finish safely. The external action was not opened; please retry. / บันทึกข้อมูลไม่สำเร็จ จึงยังไม่เปิดแอปภายนอก กรุณาลองใหม่")
                onFailure()
            }
        }
        watchdog = Runnable { finish(false) }
        handler.postDelayed(watchdog, 5_000)
        store.flushAsync(3_000) { saved ->
            if (complete || disposed) { if (!cookiesInFlight) checkpointBusy.set(false); return@flushAsync }
            if (!saved) { finish(false); return@flushAsync }
            cookiesInFlight = true
            checkpointExecutor.execute {
                val flushed = runCatching { cookies.forEach { it.flush() }; true }.getOrDefault(false)
                handler.post {
                    cookiesInFlight = false
                    checkpointBusy.set(false)
                    finish(flushed)
                }
            }
        }
    }
    fun dispose() {
        if (disposed) return
        saveAllWebStates()
        persistNow()
        disposed = true
        networkApplicationGeneration++
        stopObservingNetwork?.invoke()
        stopObservingNetwork = null
        adaptiveManager.dispose()
        store.onStorageError = null
        handler.removeCallbacksAndMessages(null)
        managedServiceWorkers.toList().forEach { detachServiceWorker(it) }
        dialogs.toList().forEach { it.dismiss() }
        dialogs.clear()
        views.keys.toList().forEach { destroyView(it, saveState = false) }
        // onDestroy can immediately follow onStop before its queued checkpoint callback runs.
        // Preserve the supported cookie flush even then; do not hold the UI while it writes.
        val cookies = knownCookieManagers.values.toList()
        checkpointExecutor.execute { cookies.forEach { runCatching { it.flush() } } }
        knownCookieManagers.clear()
        checkpointExecutor.shutdown()
        host = null
    }

    fun persistNow() {
        if (!usable()) return
        handler.removeCallbacks(saveRunnable)
        store.save(BrowserSnapshot(tabs.toList(), profiles.toList(), favorites.toList(), settings, selectedId))
        store.storageError?.let { if (notice != it) message(it) }
    }

    private fun createView(record: BrowserTab, load: Boolean = true): WebView? {
        if (!networkReady) return null
        if (record.profileId != DEFAULT_PROFILE && (!multiProfileSupported || profiles.none { it.id == record.profileId })) {
            update(record.id) { it.copy(state = TabLifecycle.Disconnected, error = "Isolated profile unavailable; default profile was not substituted. / โปรไฟล์แยกไม่พร้อมใช้งาน") }
            return null
        }
        var created: WebView? = null
        return runCatching {
            val view = WebView(activity)
            created = view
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
            cancelRestore(record.id)
            val generation = viewGenerations[record.id]
            update(record.id) { it.copy(state = if (foreground && record.id in visibleIds) TabLifecycle.Active else TabLifecycle.Background, error = null) }
            if (load) {
                restoringTabIds = restoringTabIds + record.id
                restoreNavigation(record.id, view, generation)
            }
            view
        }.getOrElse {
            if (views[record.id] == null) runCatching { created?.destroy() }
            destroyView(record.id, saveState = false)
            update(record.id) { tab -> tab.copy(state = TabLifecycle.Disconnected, error = "WebView could not start: ${it.javaClass.simpleName}") }
            null
        }
    }

    private fun client(id: String) = object : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (views[id] !== view) return true
            if (!request.isForMainFrame) return request.url.scheme !in setOf("https", "about")
            val uri = request.url
            if (uri.scheme == "https") {
                if (!networkReady) { message(networkState.message); return true }
                if (!UrlPolicy.isAllowedNavigation(uri.toString())) {
                    message("Unsafe website address was blocked. / บล็อก URL เว็บไซต์ที่ไม่ปลอดภัย")
                    return true
                }
                if (uri.host.equals("accounts.google.com", ignoreCase = true)) {
                    host?.onExternalNavigation(uri.toString())
                    message("Google sign-in may reject embedded WebViews. External browser sign-in does not automatically transfer its session. / การเข้าสู่ระบบภายนอกไม่ย้ายเซสชันกลับโดยอัตโนมัติ")
                    return true
                }
                beginMainFrameNavigation(id, uri.toString(), mayBeFragment = true)
                return false
            }
            if (uri.toString() == "about:blank") {
                // An explicit accepted blank navigation is different from a delayed initial
                // blank callback: it intentionally replaces the previous navigation/error.
                beginMainFrameNavigation(id, uri.toString())
                return false
            }
            if (request.hasGesture() && uri.scheme in setOf("mailto", "tel", "market")) host?.onExternalNavigation(uri.toString())
            else message("Unsafe or unsupported navigation was blocked. / บล็อกการเปิด URL ที่ไม่รองรับ")
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            if (views[id] !== view) return
            val canonical = canonicalMainUrl(url)
            // A delayed initial about:blank callback must not replace an armed HTTPS attempt.
            if (canonical == null && (id in pendingMainFrameUrls || id in rejectedMainFrames)) return
            val rejected = rejectedMainFrames[id]?.takeIf { it.url == canonical }
            if (rejected == null) rejectedMainFrames.remove(id)
            if (canonical != null) pendingMainFrameUrls[id] = canonical else pendingMainFrameUrls.remove(id)
            update(id) { it.copy(url = url ?: it.url, progress = 0, error = rejected?.message, state = when {
                rejected != null && it.state == TabLifecycle.Disconnected -> TabLifecycle.Disconnected
                id in visibleIds && foreground -> TabLifecycle.Active
                it.state == TabLifecycle.Suspended -> TabLifecycle.Suspended
                else -> TabLifecycle.Background
            }) }
            persistSoon()
        }
        override fun onPageFinished(view: WebView, url: String?) {
            if (views[id] !== view) return
            if (!matchesPendingMainFrame(id, url)) return
            clearMatchingMainFrame(id, url)
            update(id) { it.copy(url = url ?: it.url, progress = 100) }
            saveWebState(id, view)
            persistSoon()
        }
        override fun onPageCommitVisible(view: WebView, url: String?) {
            if (views[id] === view) clearMatchingMainFrame(id, url)
        }
        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            if (views[id] !== view) return
            if (!matchesPendingMainFrame(id, url)) return
            if (url != null) update(id) { it.copy(url = url) }
            persistSoon()
        }
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            if (views[id] !== view) return
            val failedUrl = canonicalMainUrl(error.url)
            val scope = if (failedUrl != null && pendingMainFrameUrls[id] == failedUrl)
                NetworkFrameScope.LIKELY_MAIN_FRAME else NetworkFrameScope.RESOURCE_OR_UNKNOWN
            val reasons = certificateReasons(error)
            val certificate = error.certificate
            val issuer = certificate?.issuedBy?.cName?.let(::safeCertificateField) ?: "unavailable / ไม่มีข้อมูล"
            val subject = certificate?.issuedTo?.cName?.let(::safeCertificateField) ?: "unavailable / ไม่มีข้อมูล"
            val notBefore = certificate?.validNotBeforeDate?.toInstant()?.toString() ?: "unavailable"
            val notAfter = certificate?.validNotAfterDate?.toInstant()?.toString() ?: "unavailable"
            val classification = if (scope == NetworkFrameScope.LIKELY_MAIN_FRAME)
                "Pending main-page URL matched before commit; this is an inference because the TLS callback has no frame flag. / URL ตรงกับหน้าหลักที่กำลังโหลดก่อนแสดงผล แต่เป็นเพียงการประเมินเพราะ API ไม่ระบุชนิดเฟรม"
            else "Resource or frame unknown; the page has not been marked disconnected. / เป็นทรัพยากรหรือไม่ทราบเฟรม จึงไม่ระบุว่าทั้งหน้าขาดการเชื่อมต่อ"
            recordNetworkIssue(id, error.url, NetworkIssueKind.CERTIFICATE, error.primaryError, scope,
                "Certificate rejected / ปฏิเสธใบรับรอง: $reasons\n" +
                    "Subject CN / ชื่อในใบรับรอง: $subject; issuer CN / ผู้ออก: $issuer\n" +
                    "Validity UTC / ช่วงอายุ UTC: $notBefore → $notAfter\n$classification")
            // onReceivedSslError can also describe a subresource. Only a later callback with
            // request.isForMainFrame may authoritatively mark the whole tab Disconnected.
            if (scope == NetworkFrameScope.LIKELY_MAIN_FRAME && failedUrl != null) {
                val detail = "TLS certificate rejected (main page inferred). / ปฏิเสธใบรับรอง TLS (คาดว่าเป็นหน้าหลัก)\n$reasons"
                rejectedMainFrames[id] = RejectedMainFrame(failedUrl, detail)
                update(id) { it.copy(error = detail) }
            }
        }
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (views[id] !== view) return
            val (kind, detail) = describeWebError(error.errorCode)
            val scope = if (request.isForMainFrame) NetworkFrameScope.MAIN_FRAME else NetworkFrameScope.RESOURCE_OR_UNKNOWN
            recordNetworkIssue(id, request.url.toString(), kind, error.errorCode, scope, detail)
            if (request.isForMainFrame) {
                // A late failed request must not disconnect a newer, explicitly armed navigation.
                if (!matchesPendingMainFrame(id, request.url.toString())) return
                clearMatchingMainFrame(id, request.url.toString())
                update(id) { it.copy(state = TabLifecycle.Disconnected, error = "$detail (${error.errorCode})") }
            }
        }
        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
            if (views[id] !== view) return
            val code = errorResponse.statusCode
            val scope = if (request.isForMainFrame) NetworkFrameScope.MAIN_FRAME else NetworkFrameScope.RESOURCE_OR_UNKNOWN
            recordNetworkIssue(id, request.url.toString(), NetworkIssueKind.HTTP_STATUS, code, scope,
                "The server returned HTTP $code. The response may contain the website's own error page. / เซิร์ฟเวอร์ตอบ HTTP $code โดยเนื้อหาอาจเป็นหน้าแจ้งข้อผิดพลาดของเว็บไซต์")
        }
        @RequiresApi(27)
        override fun onSafeBrowsingHit(view: WebView, request: WebResourceRequest, threatType: Int, callback: SafeBrowsingResponse) {
            callback.backToSafety(true)
            if (views[id] !== view) return
            recordNetworkIssue(id, request.url.toString(), NetworkIssueKind.SAFE_BROWSING, threatType,
                if (request.isForMainFrame) NetworkFrameScope.MAIN_FRAME else NetworkFrameScope.RESOURCE_OR_UNKNOWN,
                "Safe Browsing blocked an unsafe resource. / Safe Browsing บล็อกทรัพยากรที่ไม่ปลอดภัย")
            if (request.isForMainFrame) update(id) { it.copy(state = TabLifecycle.Disconnected, error = "Safe Browsing blocked this page. / Safe Browsing บล็อกหน้านี้") }
        }
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (views[id] !== view) return true
            cancelRestore(id)
            policySuspendedIds.remove(id)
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
        override fun onProgressChanged(view: WebView, newProgress: Int) { if (views[id] === view) update(id) { it.copy(progress = newProgress) } }
        override fun onReceivedTitle(view: WebView, title: String?) {
            if (views[id] !== view) return
            if (!title.isNullOrBlank()) update(id) { it.copy(title = title.take(160)) }
            persistSoon()
        }
        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            if (views[id] !== view || !networkReady || !isUserGesture || tabs.size >= 32) return false
            val opener = tab(id) ?: return false
            val popup = BrowserTab(url = "about:blank", title = "Popup", profileId = opener.profileId, isGame = opener.isGame)
            tabs.add(popup)
            val popupView = loadTab(popup.id, userRequested = true, load = false) ?: run {
                tabs.removeAll { it.id == popup.id }
                deferredTabs.remove(popup.id)
                return false
            }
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
                policySuspendedIds.remove(id)
                update(id) { it.copy(state = TabLifecycle.Active) }
            } else if (((record.isGame || record.keepAlive || id in visibleIds) &&
                    (record.state != TabLifecycle.Suspended || id in policySuspendedIds)) ||
                (foreground && record.state != TabLifecycle.Suspended)) {
                view.onResume()
                policySuspendedIds.remove(id)
                update(id) { it.copy(state = TabLifecycle.Background, lastSelectedAt = if (record.state == TabLifecycle.Active) System.currentTimeMillis() else it.lastSelectedAt) }
            }
        }
    }

    private fun applyAdaptivePolicy(state: AdaptivePerformanceState, instrumentation: Boolean = false) {
        if (!usable()) return
        try {
            applyAdaptiveDecision(state, instrumentation)
        } finally {
            if (state.pressure == PressureLevel.CRITICAL) {
                val now = SystemClock.elapsedRealtime()
                val previous = lastCriticalMetadataCheckpointAt
                if (previous == null || now - previous >= 30_000) {
                    lastCriticalMetadataCheckpointAt = now
                    // Queue the small session snapshot even if all views are protected. Any
                    // reclaimed view's history was already queued; do not capture every Bundle.
                    // This is not a durability acknowledgement: abrupt process death can interrupt it.
                    persistNow()
                }
            }
        }
    }

    private fun applyAdaptiveDecision(state: AdaptivePerformanceState, instrumentation: Boolean) {
        val decisions = ResourcePolicy.planAdaptive(tabs.toList(), visibleIds, settings, state,
            System.currentTimeMillis(), residentIds = views.keys.toSet(), resumableIds = policySuspendedIds.toSet())
        val decision = decisions.firstOrNull() ?: return
        val record = tab(decision.tabId) ?: return
        val view = views[record.id] ?: return
        // Defence in depth: a stale policy decision cannot discard a newly visible/game tab.
        if (record.id in visibleIds || record.state == TabLifecycle.Active || record.isGame) return
        if (decision.target in setOf(TabLifecycle.Suspended, TabLifecycle.Unloaded) &&
            state.pressure != PressureLevel.CRITICAL && (record.pinned || record.keepAlive)) return
        val reason = if (instrumentation) "Instrumentation policy scenario: ${decision.reason}" else decision.reason
        when (decision.target) {
            TabLifecycle.Suspended -> {
                if (record.state != TabLifecycle.Background) return
                view.onPause()
                policySuspendedIds.add(record.id)
                update(record.id) { it.copy(state = TabLifecycle.Suspended) }
                lastResourceAction = reason
                persistSoon()
            }
            TabLifecycle.Unloaded -> {
                if (reclaimOrdinaryTab(record.id, reason) && state.pressure == PressureLevel.CRITICAL && (record.pinned || record.keepAlive))
                    message("$reason / ทรัพยากรวิกฤต ระบบคืนหน่วยความจำแท็บทั่วไปแม้ตั้งค่าปักหมุดหรือคงการทำงาน โดยคงเกมไว้")
            }
            TabLifecycle.Background -> {
                if (record.id !in policySuspendedIds || record.state != TabLifecycle.Suspended) return
                view.onResume()
                policySuspendedIds.remove(record.id)
                update(record.id) { it.copy(state = TabLifecycle.Background) }
                lastResourceAction = reason
                persistSoon()
            }
            else -> Unit
        }
    }

    /** Tests inject policy inputs only; the performance UI continues to show real device samples. */
    fun applyAdaptivePolicyForTesting(state: AdaptivePerformanceState) {
        check(BuildConfig.DEBUG) { "Instrumentation policy inputs are unavailable in release builds" }
        applyAdaptivePolicy(state, instrumentation = true)
    }

    private fun restoreNavigation(id: String, view: WebView, generation: Long?) {
        store.readWebViewStateAsync(id) { state ->
            if (disposed || views[id] !== view || viewGenerations[id] != generation) return@readWebViewStateAsync
            if (!networkReady) {
                // Keep the existing view blank until the pending process-wide route is confirmed.
                // Re-read the encrypted history later instead of retaining a large Bundle here.
                waitingForNetworkRestore.add(id)
                return@readWebViewStateAsync
            }
            waitingForNetworkRestore.remove(id)
            restoringTabIds = restoringTabIds - id
            val target = tab(id)?.url ?: return@readWebViewStateAsync
            // Certificate callbacks can precede onPageStarted, including during restoration.
            beginMainFrameNavigation(id, target)
            val history = if (state != null) runCatching { view.restoreState(state) }.getOrNull() else null
            if (history == null) loadMainFrame(id, view, target)
            else history.currentItem?.url?.let { restoredUrl ->
                if (canonicalMainUrl(restoredUrl) != pendingMainFrameUrls[id]) beginMainFrameNavigation(id, restoredUrl)
                update(id) { it.copy(url = restoredUrl) }
            }
        }
    }

    private fun resumeNetworkRestores() {
        waitingForNetworkRestore.toList().forEach { id ->
            val view = views[id]
            if (view == null || tab(id) == null) waitingForNetworkRestore.remove(id)
            else restoreNavigation(id, view, viewGenerations[id])
        }
    }

    private fun loadMainFrame(id: String, view: WebView, url: String) {
        beginMainFrameNavigation(id, url, mayBeFragment = true)
        view.loadUrl(url)
    }

    /** Arm exact intent before invoking WebView: TLS rejection may precede onPageStarted. */
    private fun beginMainFrameNavigation(id: String, url: String?, mayBeFragment: Boolean = false) {
        val canonical = canonicalMainUrl(url)
        val current = views[id]?.url
        val fragmentOnly = mayBeFragment && canonical != null && id !in pendingMainFrameUrls &&
            id !in rejectedMainFrames && canonicalMainUrl(current) == canonical &&
            current != null && url != null && Uri.parse(current).fragment != Uri.parse(url).fragment
        rejectedMainFrames.remove(id)
        if (canonical == null || fragmentOnly) pendingMainFrameUrls.remove(id)
        else pendingMainFrameUrls[id] = canonical
        update(id) { it.copy(error = null) }
    }

    private fun matchesPendingMainFrame(id: String, url: String?): Boolean {
        val pending = pendingMainFrameUrls[id]
        if (pending != null) return pending == canonicalMainUrl(url)
        // Initial blank events after a rejected HTTPS attempt do not replace its address/error.
        return id !in rejectedMainFrames || canonicalMainUrl(url) != null
    }

    private fun clearMatchingMainFrame(id: String, url: String?) {
        if (pendingMainFrameUrls[id] != null && pendingMainFrameUrls[id] == canonicalMainUrl(url))
            pendingMainFrameUrls.remove(id)
    }

    private fun recordNetworkIssue(id: String, url: String?, kind: NetworkIssueKind, code: Int?, scope: NetworkFrameScope, detail: String) {
        val origin = safeOrigin(url)
        val now = System.currentTimeMillis()
        val last = networkIssues.firstOrNull()
        if (last?.tabId == id && last.origin == origin && last.kind == kind && last.errorCode == code &&
            last.frameScope == scope && now - last.timestamp < 5_000) return
        networkIssues.add(0, WebViewNetworkIssue(now, id, origin, kind, code, scope, detail.take(1800)))
        if (networkIssues.size > 32) networkIssues.removeAt(networkIssues.lastIndex)
    }

    private fun safeOrigin(value: String?): String = runCatching {
        if (value == null || value.length > 16384 || value.any(Char::isISOControl)) return@runCatching null
        val uri = URI(value)
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        if (scheme !in setOf("https", "http") || uri.rawUserInfo != null) return@runCatching null
        val host = NetworkPolicy.normalizedHost(uri.host ?: return@runCatching null) ?: return@runCatching null
        val defaultPort = if (scheme == "https") 443 else 80
        val port = if (uri.port == -1) defaultPort else uri.port
        if (port !in 1..65535) return@runCatching null
        "$scheme://${if (':' in host) "[$host]" else host}${if (port == defaultPort) "" else ":$port"}"
    }.getOrNull() ?: "Unknown origin / ไม่ทราบต้นทาง"

    /** Matching key only: never displayed or exported because a navigation URL can contain tokens. */
    private fun canonicalMainUrl(value: String?): String? = runCatching {
        if (value == null || value.length > 16384 || value.any(Char::isISOControl)) return@runCatching null
        val uri = URI(value)
        if (!uri.scheme.equals("https", true) || uri.rawUserInfo != null) return@runCatching null
        val host = NetworkPolicy.normalizedHost(uri.host ?: return@runCatching null) ?: return@runCatching null
        val port = if (uri.port == -1) 443 else uri.port
        if (port !in 1..65535) return@runCatching null
        Uri.Builder().scheme("https").encodedAuthority(NetworkPolicy.authority(host, port))
            .encodedPath(uri.rawPath.orEmpty().ifEmpty { "/" }).encodedQuery(uri.rawQuery).build().toString()
    }.getOrNull()

    private fun safeCertificateField(value: String): String = value.filterNot(Char::isISOControl).trim().take(120)

    private fun certificateReasons(error: SslError): String {
        val reasons = listOf(
            SslError.SSL_NOTYETVALID to "Certificate is not yet valid / ใบรับรองยังไม่ถึงวันเริ่มใช้งาน",
            SslError.SSL_EXPIRED to "Certificate expired / ใบรับรองหมดอายุ",
            SslError.SSL_IDMISMATCH to "Hostname does not match certificate / ชื่อเว็บไซต์ไม่ตรงกับใบรับรอง",
            SslError.SSL_UNTRUSTED to "Certificate authority is not trusted / ไม่เชื่อถือผู้ออกใบรับรอง",
            SslError.SSL_DATE_INVALID to "Certificate date is invalid / วันที่ในใบรับรองไม่ถูกต้อง",
            SslError.SSL_INVALID to "Certificate validation failed / ตรวจสอบใบรับรองไม่ผ่าน",
        ).filter { error.hasError(it.first) }.map { it.second }
        return reasons.joinToString("; ").ifEmpty { "Certificate validation failed / ตรวจสอบใบรับรองไม่ผ่าน" }
    }

    private fun describeWebError(code: Int): Pair<NetworkIssueKind, String> = when (code) {
        WebViewClient.ERROR_HOST_LOOKUP -> NetworkIssueKind.DNS to "Server or proxy DNS lookup failed. / ค้นหา DNS ของเซิร์ฟเวอร์หรือพร็อกซีไม่สำเร็จ"
        WebViewClient.ERROR_CONNECT -> NetworkIssueKind.CONNECTION to "Connection to the server or proxy failed. / เชื่อมต่อเซิร์ฟเวอร์หรือพร็อกซีไม่สำเร็จ"
        WebViewClient.ERROR_TIMEOUT -> NetworkIssueKind.TIMEOUT to "The WebView request timed out. / คำขอของ WebView หมดเวลารอ"
        WebViewClient.ERROR_FAILED_SSL_HANDSHAKE -> NetworkIssueKind.TLS_HANDSHAKE to "TLS negotiation failed; this callback does not identify the exact certificate or protocol cause. / เจรจา TLS ไม่สำเร็จ โดย API นี้ไม่ได้ระบุสาเหตุด้านใบรับรองหรือโปรโตคอลอย่างแน่นอน"
        WebViewClient.ERROR_PROXY_AUTHENTICATION -> NetworkIssueKind.PROXY_AUTHENTICATION to "Proxy authentication is required or failed. This mode accepts no proxy credentials and will not fall back to direct access. / พร็อกซีต้องการการยืนยันตัวตนหรือยืนยันไม่ผ่าน โหมดนี้ไม่รับข้อมูลเข้าสู่ระบบพร็อกซีและจะไม่เชื่อมต่อตรงสำรอง"
        WebViewClient.ERROR_AUTHENTICATION -> NetworkIssueKind.OTHER to "Website authentication failed. / การยืนยันตัวตนกับเว็บไซต์ไม่สำเร็จ"
        WebViewClient.ERROR_REDIRECT_LOOP -> NetworkIssueKind.OTHER to "WebView detected a redirect loop. / WebView พบการเปลี่ยนเส้นทางวนซ้ำ"
        WebViewClient.ERROR_IO -> NetworkIssueKind.CONNECTION to "WebView could not read or write the connection. / WebView รับหรือส่งข้อมูลผ่านการเชื่อมต่อไม่สำเร็จ"
        else -> NetworkIssueKind.OTHER to "WebView could not load this resource. / WebView โหลดทรัพยากรนี้ไม่สำเร็จ"
    }

    private fun cancelRestore(id: String) {
        viewGenerations[id] = (viewGenerations[id] ?: 0L) + 1L
        pendingMainFrameUrls.remove(id)
        rejectedMainFrames.remove(id)
        waitingForNetworkRestore.remove(id)
        restoringTabIds = restoringTabIds - id
    }

    private fun destroyView(id: String, saveState: Boolean) {
        val wasRestoring = id in restoringTabIds
        cancelRestore(id)
        policySuspendedIds.remove(id)
        val view = views.remove(id) ?: return
        if (customViewTabId == id) { customViewTabId = null; host?.onHideCustomView() }
        if (saveState && !wasRestoring) saveWebState(id, view)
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
        if (id in restoringTabIds) return
        runCatching {
            val bundle = Bundle()
            if (view.saveState(bundle) != null) store.saveWebViewState(id, bundle)
        }
    }
    private fun saveAllWebStates() { views.forEach { (id, view) -> saveWebState(id, view) } }
    private fun cookieManager(profileId: String): CookieManager = knownCookieManagers.getOrPut(profileId) {
        if (multiProfileSupported) ProfileStore.getInstance().getOrCreateProfile(profileId).cookieManager else CookieManager.getInstance()
    }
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
    private fun processPendingProfileDeletions(onComplete: () -> Unit) {
        store.pendingProfileDeletionsAsync { pending ->
            if (!disposed) {
                pendingProfileDeletionIds = pending
                if (multiProfileSupported) {
                    val remaining = pending.filter { id -> runCatching { ProfileStore.getInstance().deleteProfile(id); false }.getOrDefault(true) }.toSet()
                    pendingProfileDeletionIds = remaining
                    if (remaining != pending) store.setPendingProfileDeletions(remaining)
                }
                onComplete()
            }
        }
    }
    private fun update(id: String, transform: (BrowserTab) -> BrowserTab) {
        if (!usable()) return
        val index = tabs.indexOfFirst { it.id == id }
        if (index >= 0) tabs[index] = transform(tabs[index])
    }
    private fun persistSoon() { if (!usable()) return; handler.removeCallbacks(saveRunnable); handler.postDelayed(saveRunnable, 350) }
    private fun usable() = sessionReady && !disposed
    private fun message(value: String) { notice = value; host?.onMessage(value) }
    private fun supports(feature: String) = runCatching { WebViewFeature.isFeatureSupported(feature) }.getOrDefault(false)
    private fun normalizeUrl(value: String): String? = UrlPolicy.normalize(value)
}
