package dev.wut.browser.engine

import android.annotation.SuppressLint
import android.app.Activity
import dev.wut.browser.ui.WebsiteView
import dev.wut.browser.ui.ReceiverView
import dev.wut.browser.core.CloudTarget
import dev.wut.browser.core.LocalQuality
import dev.wut.browser.core.QualityScope
import dev.wut.browser.core.localQuality
import dev.wut.browser.performance.LocalPageQuality
import org.json.JSONObject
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
import dev.wut.browser.core.Workspace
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
import dev.wut.browser.core.ProfileOperation
import dev.wut.browser.core.ProfileOperationKind
import dev.wut.browser.core.ProfileOperationStatus
import dev.wut.browser.core.ProfileRetirements
import dev.wut.browser.core.RendererEvent
import dev.wut.browser.core.ResourcePolicy
import dev.wut.browser.core.LocalPreset
import dev.wut.browser.core.ResourceGuidance
import dev.wut.browser.core.TabLifecycle
import dev.wut.browser.core.TabOrder
import dev.wut.browser.core.BLANK_PAGE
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
import java.lang.ref.WeakReference
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

data class TabWarning(
    val requested: Int,
    val recommended: Int,
    val panes: Int,
    val recommendedPanes: Int,
    val popup: Boolean,
)

/**
 * Owns WebViews independently of Compose hosts. Removing an AndroidView host only detaches a
 * WebView: select, split, resize and orientation changes never reload or destroy the instance.
 * All methods must be invoked on the main thread. The Activity owns exactly one engine.
 */
@SuppressLint("SetJavaScriptEnabled")
class BrowserEngine(private val activity: Activity, private val store: SessionStore, resumeSelection: Boolean = false) {
    val tabs = mutableStateListOf<BrowserTab>()
    val profiles = mutableStateListOf<BrowserProfile>()
    val favorites = mutableStateListOf<Favorite>()
    val rendererEvents = mutableStateListOf<RendererEvent>()
    val networkIssues = mutableStateListOf<WebViewNetworkIssue>()
    var settings by mutableStateOf(BrowserSettings()); private set
    var selectedId by mutableStateOf<String?>(null); private set
    // Set equality ignores order, but restoring the same panes in another order must redraw.
    var visibleIds by mutableStateOf<Set<String>>(emptySet(), androidx.compose.runtime.referentialEqualityPolicy()); private set
    val workspaces = mutableStateListOf<Workspace>()
    var splitRatio by mutableStateOf(.5f)
    var rowRatio by mutableStateOf(.5f)
    var networkAvailable by mutableStateOf(true); private set
    var webViewCount by mutableStateOf(0); private set
    var notice by mutableStateOf<String?>(null); private set
    var sessionReady by mutableStateOf(false); private set
    internal var rendererFailed by mutableStateOf(false); private set
    var startupFailureReason by mutableStateOf<String?>(null); private set
    var networkState by mutableStateOf(WebViewNetworkState()); private set
    private var networkConfigurationPending by mutableStateOf(true)
    // Process-wide proxy observations cannot prove that this engine saved its configuration.
    // Keep that local durability decision independent from the controller's mutable status.
    private var durableNetworkConfiguration by mutableStateOf(false)
    val networkReady: Boolean get() = usable() && durableNetworkConfiguration && !networkConfigurationPending &&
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
    /** No native profile or WebView is created while its tab/profile mapping is unacknowledged. */
    var pendingTabIds by mutableStateOf<Set<String>>(emptySet()); private set
    var failedPendingTabIds by mutableStateOf<Set<String>>(emptySet()); private set
    var profileOperationStates by mutableStateOf<Map<String, ProfileOperation>>(emptyMap()); private set
    val clearingProfileIds: Set<String> get() = profileOperationStates.values
        .filter { it.kind == ProfileOperationKind.CLEAR }.map { it.profileId }.toSet()
    val pendingProfileDeletionIds: Set<String> get() = profileOperationStates.values
        .filter { it.kind == ProfileOperationKind.DELETE }.map { it.profileId }.toSet()
    var savingForExternal by mutableStateOf(false); private set
    var host: BrowserHost? = null
    val multiProfileSupported = supports(WebViewFeature.MULTI_PROFILE)
    internal val cloudDirectory by lazy { CloudDirectory(activity.applicationContext) }
    internal val cloudSupported get() = multiProfileSupported && supports(WebViewFeature.WEB_MESSAGE_LISTENER) &&
        networkReady && settings.network.mode == NetworkMode.SYSTEM
    private val cloudRestarts = mutableMapOf<String, Int>()
    private val pendingCloudNavigation = mutableSetOf<String>()
    val muteSupported = supports(WebViewFeature.MUTE_AUDIO)
    val clearDataSupported = supports(WebViewFeature.DELETE_BROWSING_DATA)
    val webViewVersion: String = runCatching { WebViewCompat.getCurrentWebViewPackage(activity)?.let { "${it.packageName} ${it.versionName}" } }.getOrNull() ?: "Unavailable"
    private val editor by lazy {
        activity.assets.open("cloud/editor.js").bufferedReader().use { it.readText() } +
            "\n;window.WutEditor.install()"
    }
    internal fun selectedWebsite(): WebsiteView? = views[selectedId] as? WebsiteView
    internal fun selectedReceiver(): ReceiverView? = views[selectedId] as? ReceiverView

    internal var roomEpoch = 0L
        private set

    internal fun cancelRoomGesture() { roomEpoch++ }
    private val roomDocuments = mutableMapOf<String, Long>()
    internal fun roomDocument(id: String) = roomDocuments[id] ?: 0L

    /** Focus only. Keep the pane set, split fractions and resident WebViews unchanged. */
    internal fun focusVisiblePane(id: String) {
        if (!usable() || id !in visibleIds || tab(id) == null) return
        selectedId = id
        syncLifecycle()
    }

    /** Never create or reconnect a tab to service a room button. */
    internal fun roomView(id: String): WebView? {
        if (!usable() || !foreground || !networkReady || id !in visibleIds || isPopup(id) ||
            id in pendingTabIds || id in restoringTabIds || id in pendingMainFrameUrls ||
            customViewTabId != null || savingForExternal) return null
        val record = tab(id) ?: return null
        if (record.profileId in profileOperationStates || record.state != TabLifecycle.Active ||
            record.progress != 100 || record.error != null ||
            !dev.wut.browser.core.RoomControls.allowed(record.url)) return null
        val view = views[id] ?: return null
        if (!view.isShown || !view.isAttachedToWindow || !view.hasWindowFocus() ||
            view.width < 1 || view.height < 1) return null
        return when (view) {
            is WebsiteView -> view.takeIf { record.cloud == null && !it.sharing &&
                dev.wut.browser.core.RoomControls.allowed(it.url) && it.progress == 100 }
            is ReceiverView -> view.takeIf { record.cloud != null && it.deckPixels == 0 &&
                it.url?.substringBefore('#') == "https://wut-cloud.invalid/receiver/unified.html" }
            else -> null
        }
    }

    private val views = linkedMapOf<String, WebView>()
    private val popupOpeners = mutableStateMapOf<String, String>()
    private var approvedResidents = 0
    var tabWarning by mutableStateOf<TabWarning?>(null); private set
    private var warningDecision: ((Boolean) -> Unit)? = null
    private var customViewTabId: String? = null
    private val handler = Handler(Looper.getMainLooper())
    internal val fpsReport = FpsReport()
    private var foreground = true
    private var disposed = false
    private var ownsSession = false
    private val pendingTabTokens = mutableMapOf<String, String>()
    private val requestedTabLoads = mutableSetOf<String>()
    private data class PendingPopup(val openerId: String, val openerView: WebView, val message: Message,
                                    val openerUrl: String? = openerView.url)
    private val pendingPopups = mutableMapOf<String, PendingPopup>()
    private val operationJournal = linkedMapOf<String, ProfileOperation>()
    private val retiredProfileIds = linkedSetOf<String>()
    private val operationSubscriptions = mutableMapOf<String, () -> Unit>()
    private val operationCallbacks = mutableMapOf<String, (Boolean) -> Unit>()
    private val operationTimeouts = mutableMapOf<String, Runnable>()
    private val operationCheckpoints = mutableSetOf<String>()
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
    private val pageQuality = mutableStateMapOf<String, LocalPageQuality>()
    private val knownCookieManagers = mutableMapOf<String, CookieManager>()
    private val checkpointBusy = AtomicBoolean(false)
    private var lastDurableCheckpointAt = 0L
    private var lastCriticalMetadataCheckpointAt: Long? = null
    private val checkpointExecutor = Executors.newSingleThreadExecutor { task ->
        Thread(task, "Wut-cookie-checkpoint").apply { isDaemon = true }
    }
    private val saveRunnable = Runnable { persistNow() }
    private val adaptiveManager = AdaptivePerformanceManager(activity.applicationContext) { state ->
        if (!disposed) {
            val pressureChanged = adaptiveState.pressure != state.pressure
            adaptiveState = state
            if (pressureChanged) {
                if (state.pressure >= PressureLevel.CONSTRAINED && foreground) message(
                    if (settings.language == "th") "ทรัพยากรเครื่องตึงตัว ดูสถานะได้ในเมนูประสิทธิภาพ"
                    else "High resource use. See Performance for details.")
                refreshLocalQuality()
            }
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
        ownsSession = SessionEngineOwner.claim(store.coordinationKey, this)
        if (!ownsSession) {
            // Two Activity instances must not write competing snapshots or continue using a
            // profile while its other owner clears it. Preserve the existing owner's game.
            sessionReady = true
            networkConfigurationPending = false
            networkState = WebViewNetworkState(status = NetworkApplyStatus.BLOCKED,
                message = "Another browser window owns this session. Return to that window. / มีหน้าต่างเบราว์เซอร์อื่นใช้เซสชันนี้อยู่ กรุณากลับไปที่หน้าต่างนั้น")
            startupFailureReason = networkState.message
            notice = networkState.message
        } else {
            stopObservingNetwork = WebViewNetworkController.observe { if (!disposed) networkState = it }
            store.onStorageError = { if (!disposed) message(it) }
            store.loadAsync { snapshot ->
                if (!disposed) {
                    if (!store.snapshotReadable) {
                        settings = snapshot.settings.copy(network = NetworkSettings(mode = NetworkMode.UNAVAILABLE))
                        sessionReady = true
                        networkConfigurationPending = false
                        networkState = WebViewNetworkState(status = NetworkApplyStatus.BLOCKED,
                            message = store.storageError ?: "Session storage is unavailable. / ไม่สามารถอ่านข้อมูลเซสชัน")
                        startupFailureReason = networkState.message
                        message(networkState.message)
                        return@loadAsync
                    }
                    settings = snapshot.settings
                    retiredProfileIds.addAll(snapshot.retiredProfileIds)
                    profiles.addAll(snapshot.profiles.ifEmpty { listOf(BrowserProfile()) })
                    if (profiles.none { it.id == DEFAULT_PROFILE }) profiles.add(0, BrowserProfile())
                    snapshot.profileOperations.forEach(::putProfileOperation)
                    favorites.addAll(snapshot.favorites)
                    workspaces.addAll(snapshot.workspaces)
                    tabs.addAll(snapshot.tabs.map { tab ->
                        val unavailable = profiles.none { it.id == tab.profileId } || (tab.profileId != DEFAULT_PROFILE && !multiProfileSupported)
                        tab.copy(muted = !resumeSelection || tab.muted, state = if (unavailable) TabLifecycle.Disconnected else TabLifecycle.Unloaded, progress = 0,
                            error = if (unavailable) "The saved profile is unavailable. Its ID was preserved; no replacement session was opened. / โปรไฟล์ที่บันทึกไว้ไม่พร้อมใช้งาน คงรหัสเดิมไว้และไม่ได้เปิดเซสชันอื่นแทน" else null)
                    })
                    tabs.forEach { tab -> tab.openerTabId?.let { popupOpeners[tab.id] = it } }
                    sessionReady = true
                    reconcileRetiredProfiles()
                    // A cold launch restores metadata only. No implicit tab or independent
                    // profile is created until the user explicitly opens one.
                    selectedId = if (resumeSelection) snapshot.selectedTabId?.takeIf { id ->
                        tabs.any { it.id == id }
                    } else null
                    visibleIds = setOfNotNull(selectedId)
                    tabs.filter { it.id != selectedId }.forEach {
                        deferredTabs[it.id] = "Restored tab metadata. Select this tab to load it. / คืนรายการแท็บแล้ว เลือกแท็บเพื่อโหลด"
                    }
                    // Migration has already checkpointed the combined journal and removed
                    // retired references. Resolve only exact recorded IDs before any view loads.
                    profileOperationStates.values.toList().forEach { checkpointProfileOperation(it) }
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
        if (value.mode != NetworkMode.SYSTEM && views.values.any { it is ReceiverView }) {
            message("Close cloud tabs before changing network mode. / ปิดแท็บคลาวด์ก่อนเปลี่ยนโหมดเครือข่าย")
            onComplete(false)
            return false
        }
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
        dev.wut.browser.update.UpdateJobs.routeChanging()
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

    /** Explicit sharing is reserved for existing debug instrumentation positive controls. */
    fun addTab(url: String = BLANK_PAGE, profileId: String? = null, isGame: Boolean? = null,
               select: Boolean = true, cloud: CloudTarget? = null, gameId: String? = null): String {
        if (!usable() || (profileId != null && (!BuildConfig.DEBUG || cloud != null))) return ""
        if (cloud != null && !cloudSupported) {
            message("Public cloud is unavailable. / คลาวด์สาธารณะยังไม่พร้อมใช้งาน")
            return ""
        }
        val safeUrl = tabUrl(url, cloud) ?: run { message("Only HTTPS website URLs are supported. / รองรับเฉพาะ URL เว็บไซต์ HTTPS"); return "" }
        val profile = if (profileId == null) {
            if (!multiProfileSupported) { independentProfileUnavailable(); return "" }
            val game = favorites.firstOrNull { it.id == gameId && it.url == safeUrl }
            if (gameId != null && game == null) return ""
            val label = if (game == null) nextSessionName() else
                "${game.name} · ${1 + profiles.count { it.gameId == game.id }}"
            reserveProfile(label, lastUrl = safeUrl, cloud = cloud, gameId = gameId)
        } else {
            if (!canUseProfile(profileId)) return ""
            profiles.firstOrNull { it.id == profileId && it.cloud == null } ?: return ""
        }
        val record = BrowserTab(cloud = cloud, url = safeUrl, title = Uri.parse(safeUrl).host ?: "New tab", profileId = profile.id)
            .let { if (profile.gameId != null) it.copy(isGame = true) else if (isGame == null) it else it.copy(isGame = isGame) }
        addTabRecord(record, select)
        return record.id
    }

    private fun addTabRecord(record: BrowserTab, select: Boolean) {
        tabs.add(record)
        rememberProfileLocation(record)
        pendingTabIds = pendingTabIds + record.id
        // Keep the opener visible while saving an over-budget tab. Cancellation leaves only metadata.
        val askAfterSave = select && settings.smartResources && views.size >= resourceGuidance.residentCap
        if (select && !askAfterSave) selectTab(record.id)
        checkpointTab(record.id, requestLoad = select && !askAfterSave, selectAfterSave = askAfterSave)
    }

    /** Reserve metadata only. The provider first sees this ID after a tab mapping is durable. */
    private fun reserveProfile(name: String, colorArgb: Long = 0xFF8576FF, lastUrl: String = BLANK_PAGE,
                               cloud: CloudTarget? = null, gameId: String? = null): BrowserProfile {
        var id: String
        do { id = "wut_" + UUID.randomUUID().toString().replace("-", "") }
        while (profiles.any { it.id == id } || id in profileOperationStates || id in retiredProfileIds)
        return BrowserProfile(id, name.trim().take(160).ifEmpty { nextSessionName() }, colorArgb,
            gameId = gameId, instanceId = gameId?.let { UUID.randomUUID().toString() },
            lastUrl = lastUrl, lastTitle = Uri.parse(lastUrl).host ?: "New tab", cloud = cloud).also(profiles::add)
    }

    private fun nextSessionName(): String = if (settings.language == "th") "เซสชัน ${profiles.count { it.id != DEFAULT_PROFILE } + 1}"
        else "Session ${profiles.count { it.id != DEFAULT_PROFILE } + 1}"

    private fun checkpointTab(id: String, requestLoad: Boolean, selectAfterSave: Boolean = false) {
        val record = tab(id) ?: return
        val token = UUID.randomUUID().toString()
        pendingTabTokens[id] = token
        pendingTabIds = pendingTabIds + id
        failedPendingTabIds = failedPendingTabIds - id
        if (requestLoad) requestedTabLoads.add(id)
        update(id) { it.copy(error = null, state = TabLifecycle.Unloaded, progress = 0) }
        deferredTabs[id] = "Saving this tab's profile before loading. / กำลังบันทึกโปรไฟล์ของแท็บก่อนโหลด"
        persistNow()
        store.flushAsync(5_000) { saved ->
            if (!usable() || pendingTabTokens[id] != token || tab(id)?.profileId != record.profileId) return@flushAsync
            if (!saved) {
                failedPendingTabIds = failedPendingTabIds + id
                val reason = "The tab's profile could not be saved. Retry saving before loading. / บันทึกโปรไฟล์ของแท็บไม่สำเร็จ กรุณาลองบันทึกอีกครั้งก่อนโหลด"
                update(id) { it.copy(error = reason) }
                deferredTabs[id] = reason
                if (id in pendingPopups) cancelPendingPopup(id)
                return@flushAsync
            }
            pendingTabTokens.remove(id)
            pendingTabIds = pendingTabIds - id
            failedPendingTabIds = failedPendingTabIds - id
            deferredTabs[id] = "Not loaded yet. Select Load to open this tab. / ยังไม่โหลด เลือกโหลดเพื่อเปิดแท็บ"
            if (id in pendingPopups) completePendingPopup(id)
            else if (id in requestedTabLoads) resumeRequestedTabLoad(id)
            else if (selectAfterSave && foreground) selectTab(id)
        }
    }

    private fun resumeRequestedTabLoad(id: String) {
        if (id !in requestedTabLoads || id in pendingTabIds || id in pendingPopups || !networkReady) return
        requestedTabLoads.remove(id)
        loadTab(id, userRequested = true)
    }

    private fun forgetPendingTab(id: String) {
        pendingTabTokens.remove(id)
        pendingTabIds = pendingTabIds - id
        failedPendingTabIds = failedPendingTabIds - id
        requestedTabLoads.remove(id)
    }

    fun isPopup(id: String) = id in popupOpeners
    fun signInStart(id: String) = tab(id)?.takeIf { it.cloud == null }?.let { UrlPolicy.browserSignInStart(it.url) }

    /** No automatic allocation, permanent opt-out, or approval shared with a later request. */
    private fun requestCapacity(
        additional: Int,
        panes: Int = 0,
        popup: Boolean = false,
        decide: (Boolean) -> Unit,
    ) {
        val budget = resourceGuidance
        val projected = views.size + additional
        if ((!settings.smartResources && !popup) || (additional == 0 || projected <= budget.residentCap) && panes <= budget.maxVisiblePanes) {
            decide(true)
            return
        }
        if (warningDecision != null || !foreground) {
            decide(false)
            return
        }
        tabWarning = TabWarning(projected, budget.residentCap, panes, budget.maxVisiblePanes, popup)
        warningDecision = { accepted ->
            val proceed = accepted && usable() && foreground && networkReady
            decide(proceed)
            if (proceed) approvedResidents = views.size
        }
    }

    fun respondToTabWarning(accept: Boolean) {
        val decision = warningDecision ?: return
        warningDecision = null
        tabWarning = null
        decision(accept)
    }

    fun selectTab(id: String) {
        if (!usable()) return
        val record = tab(id) ?: return
        if (id in pendingPopups) return
        if (networkReady && id !in views && id !in pendingTabIds && record.state != TabLifecycle.Disconnected) {
            if (settings.smartResources && views.size >= resourceGuidance.residentCap) deferForCapacity(id)
            requestCapacity(1) { if (it) showTab(id) }
        } else showTab(id)
    }

    private fun showTab(id: String) {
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
        loadTab(id, userRequested = true, approved = true)
        persistSoon()
    }

    fun setVisibleTabs(ids: List<String>) {
        if (!usable()) return
        val valid = ids.distinct().filter { tab(it) != null && it !in pendingPopups }
        if (valid.isEmpty()) return
        val additional = valid.count { it !in views && tab(it)?.state != TabLifecycle.Disconnected }
        val expansion = if (valid.size > visibleIds.size) valid.size else 0
        requestCapacity(additional, panes = expansion) { accepted ->
            if (!accepted || valid.any { tab(it) == null }) return@requestCapacity
            displayPanes(valid, selectedId)
        }
    }

    private fun displayPanes(ids: List<String>, focus: String?) {
        visibleIds = ids.toSet()
        selectedId = focus?.takeIf { it in visibleIds } ?: ids.first()
        syncLifecycle()
        ids.forEach { loadTab(it, userRequested = true, approved = true) }
        persistSoon()
    }

    fun saveWorkspace(label: String): Boolean {
        val name = label.trim()
        if (!usable() || name.isEmpty() || name.length > 60 || name.any(Char::isISOControl)) return false
        val panes = visibleIds.map { tab(it) ?: return false }
        val ids = panes.map { it.profileId }
        val focus = panes.indexOfFirst { it.id == selectedId }
        if (focus < 0 || ids.distinct().size != ids.size ||
            panes.any { it.openerTabId != null || it.id in pendingTabIds || !canUseProfile(it.profileId) } ||
            ids.any { id -> tabs.count { it.profileId == id && it.openerTabId == null } != 1 }) {
            message("Choose one saved top-level tab per profile. / เลือกแท็บหลักที่บันทึกแล้วหนึ่งแท็บต่อโปรไฟล์")
            return false
        }
        val saved = Workspace(name, ids, focus, splitRatio, rowRatio)
        val index = workspaces.indexOfFirst { it.name == name }
        if (index < 0) workspaces.add(saved) else workspaces[index] = saved
        persistNow()
        return true
    }

    fun removeWorkspace(space: Workspace) {
        if (usable() && workspaces.remove(space)) persistNow()
    }

    fun openWorkspace(space: Workspace) {
        if (!usable() || !foreground || space !in workspaces) return
        if (!networkReady) { message(networkState.message); return }
        fun resolve(): List<BrowserTab>? {
            if (!space.profiles.all(::canUseProfile)) return null
            return space.resolve(tabs, profiles)?.takeIf { panes ->
                panes.all { it.id !in pendingTabIds && tabUrl(it.url, it.cloud) != null &&
                    (it.cloud == null || cloudSupported) }
            }
        }
        fun unavailable() = message("Workspace unavailable. Check profiles and Cloud access. / เปิดชุดจอไม่ได้ ตรวจโปรไฟล์และการเชื่อมต่อคลาวด์")
        val panes = resolve() ?: return unavailable()
        fun cost(records: List<BrowserTab>) = records.count {
            it.id !in views && it.url != BLANK_PAGE && it.state != TabLifecycle.Disconnected
        }
        val additional = cost(panes)
        val projected = views.size + additional
        requestCapacity(additional, panes = panes.size) { accepted ->
            if (!accepted || space !in workspaces) return@requestCapacity
            // Recheck ownership after the warning. A missing profile never falls back to Default.
            val current = resolve()
            if (current == null || views.size + cost(current) > projected) {
                unavailable()
                return@requestCapacity
            }
            val missing = current.filter { tab(it.id) == null }
            val ids = current.map { it.id }
            val previous = visibleIds
            val previousFocus = selectedId
            fun show() {
                if (!usable() || !foreground || !networkReady || space !in workspaces ||
                    visibleIds !== previous || previousFocus != selectedId) return
                val checked = resolve()
                if (checked == null || checked.map { it.id } != ids || views.size + cost(checked) > projected) {
                    unavailable()
                    return
                }
                splitRatio = space.split
                rowRatio = space.rows
                displayPanes(ids, ids[space.focus])
                if (settings.smartResources && projected > resourceGuidance.residentCap)
                    approvedResidents = maxOf(approvedResidents, views.size)
            }
            if (missing.isEmpty()) show() else {
                // Reserve only metadata. Wait for the same durable tab/profile checkpoints
                // as a single reopened tab before any new WebView can be allocated.
                missing.forEach { addTabRecord(it, select = false) }
                store.flushAsync(5_000) { saved ->
                    if (saved) show() else if (usable()) unavailable()
                }
            }
        }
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

    private fun loadTab(id: String, userRequested: Boolean, approved: Boolean = false): WebView? {
        if (!usable()) return null
        if (id in pendingPopups) return null
        if (id in pendingTabIds) {
            if (userRequested) {
                requestedTabLoads.add(id)
                if (id in failedPendingTabIds) checkpointTab(id, requestLoad = true)
            }
            return null
        }
        val record = tab(id) ?: return null
        if (record.profileId in profileOperationStates) {
            if (userRequested) message(profileBlockedMessage(record.profileId))
            return null
        }
        views[id]?.let { return it }
        if (record.url == BLANK_PAGE && record.openerTabId == null) return null
        if (!networkReady) {
            if (userRequested) message(networkState.message)
            return null
        }
        if (record.state == TabLifecycle.Disconnected) return null
        if (!userRequested && id in deferredTabs) return null
        if (!approved && settings.smartResources && views.size >= resourceGuidance.residentCap) {
            deferForCapacity(id)
            if (userRequested) requestCapacity(1) { accepted ->
                if (accepted && tab(id)?.profileId == record.profileId) loadTab(id, userRequested = true, approved = true)
            }
            return null
        }
        deferredTabs.remove(id)
        return createView(record)
    }

    private fun deferForCapacity(id: String) {
        val reason = "Loading another tab needs more memory. Select Load to review the risk. / แท็บนี้จะใช้หน่วยความจำเพิ่ม กดโหลดเพื่อดูความเสี่ยง"
        deferredTabs[id] = reason
        lastResourceAction = reason
    }

    private fun inPopupSession(id: String) = id in popupOpeners || id in popupOpeners.values

    private fun reclaimOrdinaryTab(id: String, reason: String): Boolean {
        val record = tab(id) ?: return false
        if (id in visibleIds || record.state == TabLifecycle.Active || record.isGame || record.cloud != null || inPopupSession(id) || id !in views) return false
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
        removeTabRecord(id)
        if (selectedId == null) selectedId = tabs.firstOrNull()?.id
        if (visibleIds.isEmpty()) visibleIds = setOfNotNull(selectedId)
        syncLifecycle()
        persistNow()
        return true
    }

    /** Remove only the tab. Its profile and top-level reopening location remain owned metadata. */
    private fun removeTabRecord(id: String) {
        val record = tab(id) ?: return
        rememberProfileLocation(record)
        pendingPopups.filterValues { it.openerId == id }.keys.toList().forEach { cancelPendingPopup(it, persist = false) }
        pendingPopups.remove(id)?.let(::rejectPopupTransport)
        forgetPendingTab(id)
        destroyView(id, saveState = false, stopCloud = true)
        cloudRestarts.remove(id)
        store.deleteWebViewState(id)
        deferredTabs.remove(id)
        policySuspendedIds.remove(id)
        roomDocuments.remove(id)
        viewGenerations.remove(id)
        tabs.removeAll { it.id == id }
        val opener = popupOpeners.remove(id)
        if (tabs.isEmpty()) {
            visibleIds = emptySet()
            selectedId = null
        } else {
            val parent = opener?.takeIf { tab(it)?.profileId == record.profileId }
            val (panes, focus) = TabOrder.afterClose(tabs, visibleIds, selectedId, id, parent)
            visibleIds = panes
            selectedId = focus
        }
    }

    /** Duplicate the address/label into a fresh session; never copy storage or a live document. */
    fun duplicateTab(id: String): String? {
        if (!usable()) return null
        val original = tab(id) ?: return null
        val url = tabUrl(original.url, original.cloud) ?: return null
        if (!multiProfileSupported) { independentProfileUnavailable(); return null }
        val profile = reserveProfile(nextSessionName(), lastUrl = url, cloud = original.cloud)
        val duplicate = BrowserTab(url = url, title = original.title, profileId = profile.id, cloud = original.cloud,
            isGame = original.isGame, userTitle = original.userTitle)
        addTabRecord(duplicate, select = true)
        return duplicate.id
    }

    fun renameTab(id: String, name: String): Boolean {
        if (!usable() || tab(id) == null) return false
        val label = name.filterNot(Char::isISOControl).trim().take(160).takeIf(String::isNotEmpty)
        update(id) { it.copy(userTitle = label) }
        persistNow()
        return true
    }

    /** Reuse exactly this retained profile, preferring its existing top-level tab when present. */
    fun reopenProfile(id: String): String? {
        if (!usable() || !canUseProfile(id)) return null
        tabs.filter { it.profileId == id && it.openerTabId == null }.maxByOrNull { it.lastSelectedAt }?.let {
            selectTab(it.id)
            return it.id
        }
        val profile = profiles.first { it.id == id }
        val url = tabUrl(profile.lastUrl, profile.cloud) ?: return null
        val record = BrowserTab(url = url, title = profile.lastTitle, profileId = id, userTitle = profile.lastUserTitle, cloud = profile.cloud)
            .let { if (profile.gameId != null) it.copy(isGame = true) else it }
        addTabRecord(record, select = true)
        return record.id
    }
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
        if (!usable() || tab(id)?.cloud != null) return false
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
        if (record.cloud != null || id in visibleIds || (!forced && (record.keepAlive || record.pinned || record.isGame))) return false
        destroyView(id, saveState = true)
        update(id) { it.copy(state = TabLifecycle.Unloaded, progress = 0) }
        deferredTabs[id] = "Memory released. Select Load to restore this tab. / คืนหน่วยความจำแล้ว เลือกโหลดเพื่อเปิดแท็บอีกครั้ง"
        persistSoon()
        return true
    }

    fun recoverTab(id: String) {
        if (!usable()) return
        if (id in pendingTabIds) { loadDeferredTab(id); return }
        tab(id)?.profileId?.let { if (!canUseProfile(it)) return }
        if (!networkReady) { message(networkState.message); return }
        val record = tab(id) ?: return
        if (record.profileId != DEFAULT_PROFILE && !multiProfileSupported) {
            message("This WebView does not support isolated profiles. Update Android System WebView. / กรุณาอัปเดต WebView เพื่อใช้โปรไฟล์แยก")
            return
        }
        if (record.cloud != null && views.containsKey(id)) {
            views[id]?.evaluateJavascript("window.wutTab?.reload()", null)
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
        val record = tab(id) ?: return false
        if (!canUseProfile(record.profileId)) return false
        if (!networkReady) { message(networkState.message); return false }
        val url = normalizeUrl(input)
        if (url == null) { message("Only HTTPS website URLs are supported. / รองรับเฉพาะ URL เว็บไซต์ HTTPS"); return false }
        cancelRestore(id)
        store.deleteWebViewState(id)
        val knownGame = BrowserTab(url = url).isGame
        update(id) { it.copy(url = url, isGame = it.isGame || knownGame, error = null,
            state = if (id in views && id in visibleIds && foreground) TabLifecycle.Active else if (id in views) TabLifecycle.Background else TabLifecycle.Unloaded) }
        if (id in pendingTabIds) { checkpointTab(id, requestLoad = true); return true }
        val existing = views[id]
        when {
            existing == null -> loadTab(id, userRequested = true)
            existing is ReceiverView && record.progress != 100 -> pendingCloudNavigation.add(id)
            existing is ReceiverView -> existing.evaluateJavascript("window.wutTab?.navigate(${JSONObject.quote(url)})", null)
            else -> loadMainFrame(id, existing, url)
        }
        persistSoon()
        return true
    }
    fun back(id: String): Boolean =
        navigateHistory(id, -1) || (isPopup(id) && closeTab(id, confirmed = true))
    fun forward(id: String): Boolean = navigateHistory(id, 1)

    private fun navigateHistory(id: String, offset: Int): Boolean {
        if (!usable() || !networkReady) return false
        if (id in pendingTabIds || tab(id)?.profileId in profileOperationStates) return false
        val view = views[id] ?: return false
        if (view is ReceiverView) {
            view.evaluateJavascript(if (offset < 0) "window.wutTab?.back()" else "window.wutTab?.forward()", null)
            return true
        }
        if (!view.canGoBackOrForward(offset)) return false
        val history = view.copyBackForwardList()
        beginMainFrameNavigation(id, history.getItemAtIndex(history.currentIndex + offset)?.url, mayBeFragment = true)
        view.goBackOrForward(offset)
        return true
    }
    fun reload(id: String) { recoverTab(id) }
    fun cloudKeyboard(id: String) {
        if (id in visibleIds && foreground) (views[id] as? ReceiverView)?.evaluateJavascript("window.wutTab?.keyboard()", null)
    }
    fun canGoBack(id: String) = isPopup(id) || views[id] is ReceiverView || views[id]?.canGoBack() == true
    fun canGoForward(id: String) = views[id] is ReceiverView || views[id]?.canGoForward() == true

    fun qualityFor(record: BrowserTab): LocalQuality? =
        record.localQuality(profiles.firstOrNull { it.id == record.profileId }, settings)

    fun supportsQuality(id: String) = pageQuality[id]?.optedIn

    fun updateLocalQuality(id: String, scope: QualityScope, value: LocalQuality?) {
        if (!usable()) return
        val record = tab(id) ?: return
        if (record.profileId in profileOperationStates || qualityFor(record) == null) return
        val index = profiles.indexOfFirst { it.id == record.profileId }
        when (scope) {
            QualityScope.DEFAULT -> settings = settings.copy(localDefault = value ?: LocalQuality())
            QualityScope.TAB -> update(id) { it.copy(localOverride = value) }
            QualityScope.SITE -> {
                val origin = UrlPolicy.origin(record.url) ?: return
                val profile = profiles[index]
                val sites = profile.siteQuality.toMutableMap()
                if (value == null) sites.remove(origin)
                else sites[origin] = value
                profiles[index] = profile.copy(siteQuality = sites)
            }
        }
        refreshLocalQuality()
        persistSoon()
    }

    private fun paneBudget(id: String) = ResourcePolicy.paneBudget(settings, id == selectedId,
        visibleIds.size, adaptiveState.pressure)

    private fun refreshLocalQuality() = views.forEach { (id, view) ->
        if (view is ReceiverView) view.setPaneBudget(paneBudget(id)) else applyLocalQuality(id, view)
    }

    private fun applyLocalQuality(id: String, view: WebView) {
        if (view !is WebsiteView) return
        val record = tab(id) ?: return
        val q = qualityFor(record)
        val hidden = !foreground || id !in visibleIds
        if (muteSupported) WebViewCompat.setAudioMuted(view, record.muted || hidden && q?.muteBackground == true)
        if (q == null || record.progress != 100 || record.error != null ||
            UrlPolicy.origin(record.url) != view.url?.let(UrlPolicy::origin)) return
        val priority = ResourcePolicy.priority(!hidden && selectedId == id, !hidden, record.keepAlive,
            record.pinned || record.isGame || inPopupSession(id))
        val pressure = if (!settings.smartResources) PressureLevel.NORMAL
            else if (q.preset == LocalPreset.AUTO) when {
                priority != dev.wut.browser.core.TabPriority.VISIBLE -> ResourcePolicy.drawingPressure(adaptiveState.pressure, priority)
                paneBudget(id) == 2 -> maxOf(adaptiveState.pressure, PressureLevel.CONSTRAINED)
                paneBudget(id) == 1 -> maxOf(adaptiveState.pressure, PressureLevel.ELEVATED)
                else -> adaptiveState.pressure
            }
            else adaptiveState.pressure
        pageQuality[id]?.request(view, q.resolve(pressure, hidden, record.keepAlive))
    }

    fun toggleMute(id: String): Boolean {
        if (!usable()) return false
        if (!muteSupported) { message("Per-tab audio mute is unavailable in this WebView. / WebView นี้ไม่รองรับการปิดเสียงรายแท็บ"); return false }
        val muted = !(tab(id) ?: return false).muted
        update(id) { it.copy(muted = muted) }
        views[id]?.let { view ->
            if (view is WebsiteView) applyLocalQuality(id, view) else WebViewCompat.setAudioMuted(view, muted)
        }
        persistSoon()
        return true
    }

    fun updateSettings(value: BrowserSettings) {
        if (!usable()) return
        if (value.network != settings.network) message("Use Apply network settings to change the route. / ใช้ปุ่มนำการตั้งค่าเครือข่ายไปใช้เพื่อเปลี่ยนเส้นทาง")
        if (value.performanceMode != settings.performanceMode || value.customResidentCap != settings.customResidentCap)
            approvedResidents = 0
        settings = value.copy(network = settings.network)
        views.forEach { (id, view) -> cookieManager(tab(id)?.profileId ?: DEFAULT_PROFILE).setAcceptThirdPartyCookies(view, view !is ReceiverView && value.thirdPartyCookies) }
        syncLifecycle()
        applyAdaptivePolicy(adaptiveState)
        persistSoon()
    }

    fun addFavorite(name: String, url: String, group: String = "", icon: String = "🎮"): Boolean {
        if (!usable()) return false
        val valid = normalizeUrl(url) ?: return false
        favorites.add(Favorite(name = name.trim().ifEmpty { Uri.parse(valid).host ?: "Game" }, url = valid,
            group = group.trim().take(48), icon = icon.ifBlank { "🎮" }.take(12)))
        persistSoon()
        return true
    }
    fun editFavorite(id: String, name: String, url: String, group: String? = null, icon: String? = null): Boolean {
        if (!usable()) return false
        val valid = normalizeUrl(url) ?: return false
        val index = favorites.indexOfFirst { it.id == id }
        if (index < 0) return false
        favorites[index] = favorites[index].copy(name = name.trim().ifEmpty { "Game" }, url = valid,
            group = group?.trim()?.take(48) ?: favorites[index].group, icon = icon?.ifBlank { "🎮" }?.take(12) ?: favorites[index].icon)
        persistSoon()
        return true
    }
    fun removeFavorite(id: String) {
        if (!usable()) return
        favorites.removeAll { it.id == id }
        // Removing the launcher never deletes a signed-in profile.
        profiles.forEachIndexed { index, profile ->
            if (profile.gameId == id) profiles[index] = profile.copy(gameId = null, instanceId = null)
        }
        persistNow()
    }
    fun moveInstance(id: String, delta: Int) {
        if (!usable()) return
        val row = profiles.firstOrNull { it.id == id && it.gameId != null } ?: return
        val siblings = profiles.filter { it.gameId == row.gameId }
        val other = siblings.getOrNull(siblings.indexOf(row) + delta) ?: return
        val index = profiles.indexOf(other)
        profiles[profiles.indexOf(row)] = other
        profiles[index] = row
        persistSoon()
    }
    fun moveFavorite(id: String, delta: Int) {
        if (!usable()) return
        val index = favorites.indexOfFirst { it.id == id }
        if (index < 0) return
        favorites.add((index + delta).coerceIn(0, favorites.lastIndex), favorites.removeAt(index))
        persistSoon()
    }

    fun createProfile(name: String, colorArgb: Long = 0xFF8576FF): String? {
        if (!usable()) return null
        if (!multiProfileSupported) { independentProfileUnavailable(); return null }
        val profile = reserveProfile(name, colorArgb)
        persistNow()
        return profile.id
    }
    fun renameProfile(id: String, name: String) {
        if (!usable()) return
        if (id in profileOperationStates) { message(profileBlockedMessage(id)); return }
        val index = profiles.indexOfFirst { it.id == id }
        if (index >= 0 && name.isNotBlank()) profiles[index] = profiles[index].copy(name = name.filterNot(Char::isISOControl).trim().take(160))
        persistSoon()
    }

    /** An explicit profile assignment is a new browsing context and therefore must reload. */
    fun assignProfile(id: String, profileId: String): Boolean {
        if (!BuildConfig.DEBUG || !usable() || tab(id)?.cloud != null || profiles.any { it.id == profileId && it.cloud != null }) return false
        val original = tab(id) ?: return false
        if (original.profileId in profileOperationStates || ProfileClearCoordinator.isRunning(store.coordinationKey, original.profileId)) {
            message(profileBlockedMessage(original.profileId)); return false
        }
        // Explicit reassignment also recovers a blocked missing/unsupported source profile.
        // The destination must itself be known, supported and free of pending operations.
        if (!canUseProfile(profileId)) return false
        if (original.profileId == profileId) return true
        rememberProfileLocation(original)
        pendingPopups.filterValues { it.openerId == id }.keys.toList().forEach { cancelPendingPopup(it, persist = false) }
        pendingPopups.remove(id)?.let(::rejectPopupTransport)
        popupOpeners.remove(id)
        forgetPendingTab(id)
        destroyView(id, saveState = false)
        store.deleteWebViewState(id)
        update(id) { it.copy(profileId = profileId, openerTabId = null, localOverride = null, state = TabLifecycle.Unloaded, error = null, progress = 0) }
        checkpointTab(id, requestLoad = id in visibleIds)
        return true
    }

    fun clearProfile(profileId: String, onComplete: (Boolean) -> Unit = {}) {
        if (!usable()) { onComplete(false); return }
        if (!canUseProfile(profileId)) { onComplete(false); return }
        if (!clearDataSupported) {
            message("Complete profile clearing is not supported by this WebView. / WebView นี้ยังล้างข้อมูลโปรไฟล์ทั้งหมดไม่ได้")
            onComplete(false)
            return
        }
        val profile = profiles.first { it.id == profileId }
        profiles[profiles.indexOf(profile)] = profile.copy(siteQuality = emptyMap())
        val operation = ProfileOperation(profileId, profile.name, ProfileOperationKind.CLEAR,
            affectedTabIds = tabs.filter { it.profileId == profileId }.map { it.id })
        putProfileOperation(operation)
        operationCallbacks[operation.token] = onComplete
        tabs.filter { it.profileId == profileId }.map { it.id }.forEach { id ->
            if (id in pendingPopups) cancelPendingPopup(id, persist = false)
            else {
                forgetPendingTab(id)
                destroyView(id, saveState = false, stopCloud = true)
                store.deleteWebViewState(id)
                update(id) { it.copy(state = TabLifecycle.Unloaded, progress = 0, error = null, localOverride = null) }
                deferredTabs[id] = "Profile clearing is pending. Loading is blocked until completion is saved. / รอการล้างข้อมูลโปรไฟล์และบันทึกผล จึงยังโหลดไม่ได้"
            }
        }
        detachServiceWorker(profileId)
        knownCookieManagers.remove(profileId)
        checkpointProfileOperation(operation)
    }

    /** Loaded WebKit profiles cannot be deleted in-process on all engines. Queue exact ID deletion. */
    fun deleteProfile(id: String): Boolean {
        if (!usable()) return false
        if (id == DEFAULT_PROFILE || !canUseProfile(id)) return false
        val profile = profiles.first { it.id == id }
        val operation = ProfileOperation(id, profile.name, ProfileOperationKind.DELETE,
            affectedTabIds = tabs.filter { it.profileId == id }.map { it.id })
        putProfileOperation(operation)
        tabs.filter { it.profileId == id }.map { it.id }.forEach(::removeTabRecord)
        detachServiceWorker(id)
        knownCookieManagers.remove(id)
        profiles.removeAll { it.id == id }
        val remaining = workspaces.mapNotNull { it.without(id) }
        workspaces.clear()
        workspaces.addAll(remaining)
        if (selectedId == null) selectedId = tabs.firstOrNull()?.id
        if (visibleIds.isEmpty()) visibleIds = setOfNotNull(selectedId)
        syncLifecycle()
        // This checkpoint atomically contains the retirement and removed references.
        // A native deletion is never attempted merely because a profile is absent from the UI.
        checkpointProfileOperation(operation)
        return true
    }

    fun retryProfileOperation(id: String): Boolean {
        if (!usable()) return false
        val operation = profileOperationStates[id] ?: return false
        if (operation.token in operationCheckpoints) return false
        val native = ProfileClearCoordinator.result(store.coordinationKey, id, operation.token)
        if (native == ProfileClearCoordinator.Result.RUNNING) {
            message("The provider has not finished clearing this profile. It remains blocked. / WebView ยังล้างโปรไฟล์ไม่เสร็จ จึงยังบล็อกการใช้งาน")
            return false
        }
        if (native == ProfileClearCoordinator.Result.FAILED && !operation.nativeComplete) {
            message("The clearing result is uncertain. Restart the app process before retrying. / ผลการล้างยังไม่แน่นอน กรุณาเริ่มโปรเซสแอปใหม่ก่อนลองอีกครั้ง")
            return false
        }
        if (!ProfileRetirements.needsNativeAction(operation)) finalizeProfileOperation(operation)
        else {
            val retry = operation.copy(status = ProfileOperationStatus.SAVING, error = null)
            putProfileOperation(retry)
            checkpointProfileOperation(retry)
        }
        return true
    }

    private fun putProfileOperation(operation: ProfileOperation) {
        if (operation.kind == ProfileOperationKind.DELETE) {
            require(ProfileRetirements.validId(operation.profileId))
            retiredProfileIds.add(operation.profileId)
        }
        operationJournal[operation.profileId] = operation
        profileOperationStates = profileOperationStates + (operation.profileId to operation)
    }

    private fun currentOperation(operation: ProfileOperation): ProfileOperation? =
        profileOperationStates[operation.profileId]?.takeIf { it.token == operation.token }

    /** Loaded from an atomic app checkpoint; provider name removal alone is not durable. */
    private fun reconcileRetiredProfiles() {
        retiredProfileIds.toList().forEach { id ->
            runCatching {
                check(multiProfileSupported) { "Native profile operations are unavailable" }
                val native = ProfileStore.getInstance()
                ProfileRetirements.removeExact(id, { native.allProfileNames.toSet() }, native::deleteProfile)
            }.onFailure {
                val operation = operationJournal[id] ?: ProfileOperation(id, id, ProfileOperationKind.DELETE)
                putProfileOperation(operation.copy(status = ProfileOperationStatus.PENDING_RESTART,
                    nativeComplete = false,
                    error = "WebView has not finished retiring this profile. Its exact ID remains queued for recovery. / WebView ยังลบโปรไฟล์นี้ไม่เสร็จ คงรหัสเดิมไว้เพื่อกู้คืนการลบ"))
            }
        }
    }

    private fun checkpointProfileOperation(operation: ProfileOperation) {
        if (!operationCheckpoints.add(operation.token)) return
        if (operation.affectedTabIds.any { id -> tab(id)?.let { it.profileId != operation.profileId } == true }) {
            failProfileOperation(operation, "A saved history identifier now belongs to another profile. Cleanup was blocked. / รหัสประวัติที่บันทึกไว้เป็นของโปรไฟล์อื่น จึงหยุดการล้างข้อมูล")
            return
        }
        operation.affectedTabIds.forEach(store::deleteWebViewState)
        persistNow()
        store.flushAsync(5_000) { saved ->
            if (!usable() || currentOperation(operation) == null) return@flushAsync
            operationCheckpoints.remove(operation.token)
            if (saved) resumeProfileOperation(requireNotNull(currentOperation(operation)))
            else failProfileOperation(operation, "Profile changes could not be saved. Retry saving before continuing. / บันทึกการเปลี่ยนแปลงโปรไฟล์ไม่สำเร็จ กรุณาลองบันทึกอีกครั้ง")
        }
    }

    /** Called only for a durable intent, including intents recovered before startup loads views. */
    private fun resumeProfileOperation(operation: ProfileOperation) {
        if (!usable() || currentOperation(operation) == null) return
        if (!ProfileRetirements.needsNativeAction(operation)) { finalizeProfileOperation(operation); return }
        if (!multiProfileSupported && operation.profileId != DEFAULT_PROFILE ||
            operation.kind == ProfileOperationKind.CLEAR && !clearDataSupported) {
            putProfileOperation(operation.copy(status = ProfileOperationStatus.UNSUPPORTED,
                error = "This WebView cannot finish this profile operation. Update WebView and restart. / WebView นี้ดำเนินการกับโปรไฟล์ไม่สำเร็จ กรุณาอัปเดตและเริ่มใหม่"))
            persistNow()
            operationCallbacks.remove(operation.token)?.invoke(false)
            return
        }
        if (operation.kind == ProfileOperationKind.DELETE) {
            if (operation.profileId == DEFAULT_PROFILE || profiles.any { it.id == operation.profileId } ||
                tabs.any { it.profileId == operation.profileId } || ProfileClearCoordinator.isRunning(store.coordinationKey, operation.profileId)) {
                failProfileOperation(operation, "Profile retirement conflicts with an active reference. Its storage was preserved. / พบโปรไฟล์ที่ยังใช้งานอยู่ จึงคงข้อมูลไว้")
                return
            }
            runCatching {
                val nativeProfiles = ProfileStore.getInstance()
                ProfileRetirements.removeExact(operation.profileId,
                    { nativeProfiles.allProfileNames.toSet() }, nativeProfiles::deleteProfile)
            }
                .onSuccess { finalizeProfileOperation(operation.copy(nativeComplete = true)) }
                .onFailure {
                    putProfileOperation(operation.copy(status = ProfileOperationStatus.PENDING_RESTART,
                        error = "WebView kept this profile loaded or rejected deletion. Cleanup remains queued for a process restart. / WebView ยังถือโปรไฟล์อยู่หรือปฏิเสธการลบ จึงรอลบเมื่อเริ่มโปรเซสใหม่"))
                    persistNow()
                }
            return
        }
        if (profiles.none { it.id == operation.profileId }) {
            failProfileOperation(operation, "The recorded profile is unavailable. No other profile was cleared. / ไม่พบโปรไฟล์ที่ระบุ จึงไม่ได้ล้างโปรไฟล์อื่น")
            return
        }
        val clearing = operation.copy(status = ProfileOperationStatus.CLEARING, error = null)
        putProfileOperation(clearing)
        persistNow()
        val accepted = ProfileClearCoordinator.start(store.coordinationKey, operation.profileId, operation.token) { done ->
            val storage = if (multiProfileSupported) ProfileStore.getInstance().getOrCreateProfile(operation.profileId).webStorage
                else WebStorage.getInstance()
            WebStorageCompat.deleteBrowsingData(storage) { done() }
        }
        if (!accepted) {
            failProfileOperation(operation, "Another clear operation still owns this profile. Restart before retrying. / ยังมีการล้างโปรไฟล์ครั้งก่อนอยู่ กรุณาเริ่มใหม่ก่อนลองอีกครั้ง")
            return
        }
        operationSubscriptions.remove(operation.profileId)?.invoke()
        operationTimeouts.remove(operation.token)?.let(handler::removeCallbacks)
        val timeout = Runnable {
            val current = currentOperation(operation) ?: return@Runnable
            if (!usable() || current.nativeComplete) return@Runnable
            putProfileOperation(current.copy(error = "The provider has not acknowledged completion. This profile remains blocked. / WebView ยังไม่ยืนยันว่าล้างเสร็จ จึงยังบล็อกโปรไฟล์นี้"))
            persistNow()
            operationCallbacks.remove(operation.token)?.invoke(false)
        }
        operationTimeouts[operation.token] = timeout
        handler.postDelayed(timeout, 30_000)
        operationSubscriptions[operation.profileId] = ProfileClearCoordinator.observe(store.coordinationKey, operation.profileId, operation.token) { result ->
            if (!usable() || currentOperation(operation) == null) return@observe
            when (result) {
                ProfileClearCoordinator.Result.RUNNING -> Unit
                ProfileClearCoordinator.Result.COMPLETE -> {
                    operationTimeouts.remove(operation.token)?.let(handler::removeCallbacks)
                    finalizeProfileOperation(requireNotNull(currentOperation(operation)).copy(nativeComplete = true))
                }
                ProfileClearCoordinator.Result.FAILED -> {
                    operationTimeouts.remove(operation.token)?.let(handler::removeCallbacks)
                    failProfileOperation(operation, "WebView did not confirm a complete clear. This profile remains blocked until recovery. / WebView ไม่ยืนยันว่าล้างข้อมูลครบ จึงยังบล็อกโปรไฟล์ไว้")
                }
            }
        }
    }

    private fun failProfileOperation(operation: ProfileOperation, reason: String) {
        if (!usable()) return
        val current = currentOperation(operation) ?: return
        operationCheckpoints.remove(operation.token)
        putProfileOperation(current.copy(status = ProfileOperationStatus.FAILED, error = reason,
            nativeComplete = current.nativeComplete || operation.nativeComplete))
        persistNow()
        message(reason)
        operationCallbacks.remove(operation.token)?.invoke(false)
    }

    private fun finalizeProfileOperation(operation: ProfileOperation) {
        if (!usable() || currentOperation(operation) == null || !operationCheckpoints.add(operation.token)) return
        val completed = operation.copy(status = ProfileOperationStatus.FINALIZING, nativeComplete = true, error = null)
        putProfileOperation(completed)
        // CLEAR completion is never replayed. DELETE completion removes the pending UI operation,
        // while the permanent exact-ID retirement stays in every checkpoint for future processes.
        persistNow()
        store.flushAsync(5_000) first@{ saved ->
            if (!usable() || currentOperation(operation) == null) return@first
            if (!saved) {
                failProfileOperation(completed, "Completion could not be saved. The profile remains blocked; retry saving. / บันทึกผลไม่สำเร็จ จึงยังบล็อกโปรไฟล์ กรุณาลองบันทึกอีกครั้ง")
                return@first
            }
            operationJournal.remove(operation.profileId)
            persistNow()
            store.flushAsync(5_000) final@{ removed ->
                if (!usable() || currentOperation(operation) == null) return@final
                if (!removed) {
                    failProfileOperation(completed, "The completion checkpoint is pending. Retry saving to unlock this profile. / ยังบันทึกผลขั้นสุดท้ายไม่สำเร็จ กรุณาลองบันทึกเพื่อปลดบล็อกโปรไฟล์")
                    return@final
                }
                profileOperationStates = profileOperationStates - operation.profileId
                operationCheckpoints.remove(operation.token)
                operationSubscriptions.remove(operation.profileId)?.invoke()
                operationTimeouts.remove(operation.token)?.let(handler::removeCallbacks)
                ProfileClearCoordinator.forget(store.coordinationKey, operation.profileId, operation.token)
                if (operation.kind == ProfileOperationKind.CLEAR) {
                    tabs.filter { it.profileId == operation.profileId }.forEach { tab ->
                        deferredTabs[tab.id] = "Profile data cleared. Select Load to continue. / ล้างข้อมูลโปรไฟล์แล้ว เลือกโหลดเพื่อใช้งานต่อ"
                    }
                    message("Profile data cleared and completion saved. Reopen a tab to continue. / ล้างข้อมูลโปรไฟล์และบันทึกผลแล้ว เปิดแท็บอีกครั้งเพื่อใช้งาน")
                }
                operationCallbacks.remove(operation.token)?.invoke(true)
            }
        }
    }

    fun onStart() {
        if (!foreground) fpsReport.lifecycle(true)
        foreground = true
        syncLifecycle()
        if (usable()) {
            adaptiveManager.start()
            cloudRestarts.keys.toList().filter { it in visibleIds && it !in views }.forEach(::restartCloudTab)
        }
    }
    fun onStop() {
        roomEpoch++
        if (foreground) fpsReport.lifecycle(false)
        foreground = false
        refreshLocalQuality()
        views.values.filterIsInstance<ReceiverView>().forEach { it.setPaneVisible(false) }
        respondToTabWarning(false)
        adaptiveManager.stop()
        if (!sessionReady) return
        views.forEach { (id, view) ->
            val record = tab(id) ?: return@forEach
            if (record.state == TabLifecycle.Disconnected) return@forEach
            val leftActiveAt = if (record.state == TabLifecycle.Active) System.currentTimeMillis() else record.lastSelectedAt
            if (id !in visibleIds && record.state != TabLifecycle.Active && !record.isGame && record.cloud == null && !inPopupSession(id) && !record.keepAlive && !record.pinned) {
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
        pendingPopups.keys.toList().forEach { cancelPendingPopup(it, persist = false) }
        saveAllWebStates()
        persistNow()
        respondToTabWarning(false)
        disposed = true
        operationSubscriptions.values.toList().forEach { it() }
        operationSubscriptions.clear()
        operationCallbacks.clear()
        operationTimeouts.clear()
        pendingTabTokens.clear()
        requestedTabLoads.clear()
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
        if (ownsSession) SessionEngineOwner.release(store.coordinationKey, this)
        ownsSession = false
    }

    fun persistNow() {
        if (!usable()) return
        handler.removeCallbacks(saveRunnable)
        store.save(BrowserSnapshot(tabs.toList(), profiles.toList(), favorites.toList(), settings, selectedId,
            profileOperations = operationJournal.values.toList(), retiredProfileIds = retiredProfileIds.toSet(),
            workspaces = workspaces.toList()))
        store.storageError?.let { if (notice != it) message(it) }
    }

    private fun createView(record: BrowserTab, load: Boolean = true): WebView? {
        if (!networkReady || record.id in pendingTabIds || record.profileId in profileOperationStates || record.profileId in retiredProfileIds ||
            ProfileClearCoordinator.isRunning(store.coordinationKey, record.profileId)) return null
        if (record.profileId != DEFAULT_PROFILE && (!multiProfileSupported || profiles.none { it.id == record.profileId })) {
            update(record.id) { it.copy(state = TabLifecycle.Disconnected, error = "Isolated profile unavailable; default profile was not substituted. / โปรไฟล์แยกไม่พร้อมใช้งาน") }
            return null
        }
        if (record.cloud != null) return createCloudView(record)
        var created: WebView? = null
        return runCatching {
            val view = WebsiteView(activity)
            created = view
            // MUST be the first WebView operation. Settings access initializes the default profile.
            if (record.profileId != DEFAULT_PROFILE) WebViewCompat.setProfile(view, record.profileId)
            view.installEditor(editor)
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
            rendererFailed = true
            if (views[record.id] == null) runCatching { created?.destroy() }
            destroyView(record.id, saveState = false)
            update(record.id) { tab -> tab.copy(state = TabLifecycle.Disconnected, error = "WebView could not start: ${it.javaClass.simpleName}") }
            null
        }
    }

    private fun createCloudView(record: BrowserTab): WebView? {
        val id = record.id
        // Never restore the cloud URL into a local browser if configuration/capability disappeared.
        if (!cloudSupported || record.profileId == DEFAULT_PROFILE ||
            profiles.none { it.id == record.profileId && it.cloud?.id == record.cloud?.id } ||
            tabs.any { it.id != id && it.profileId == record.profileId }) {
            update(id) { it.copy(state = TabLifecycle.Disconnected, error =
                "Cloud tab unavailable. Check WebView, gateway and system route. / แท็บคลาวด์ไม่พร้อม โปรดตรวจ WebView เกตเวย์ และเครือข่ายระบบ") }
            return null
        }
        var created: ReceiverView? = null
        return runCatching {
            val view = ReceiverView(activity)
            created = view
            WebViewCompat.setProfile(view, record.profileId)
            views[id] = view
            webViewCount = views.size
            cookieManager(record.profileId).setAcceptThirdPartyCookies(view, false)
            if (muteSupported) WebViewCompat.setAudioMuted(view, record.muted)
            update(id) { it.copy(state = if (foreground && id in visibleIds) TabLifecycle.Active else TabLifecycle.Background,
                progress = 0, error = null) }
            CloudTabReceiver(activity, cloudDirectory.origins, location = { info ->
                if (views[id] === view) {
                    val current = tab(id)
                    if (current != null) {
                        val pending = id in pendingCloudNavigation
                        if (info.online && pendingCloudNavigation.remove(id)) view.evaluateJavascript("window.wutTab?.navigate(${JSONObject.quote(current.url)})", null)
                        val next = current.copy(url = if (pending) current.url else info.url ?: current.url,
                            title = info.title ?: current.title, progress = if (info.online) 100 else 0,
                            cloud = info.host?.let { current.cloud?.copy(name = it) } ?: current.cloud)
                        if (current != next) { update(id) { next }; persistSoon() }
                    }
                }
            }, alternative = { url, target ->
                if (views[id] === view && foreground && id in visibleIds && id == selectedId) {
                    addTab(url, cloud = target)
                }
            }, sample = { values ->
                if (foreground && views[id] === view && id == selectedId && id in visibleIds)
                    fpsReport.record(values, view, activity)
            }, lost = { lost, detail ->
                if (views[id] === lost) {
                    client(id).onRenderProcessGone(lost, detail)
                    cloudRestarts[id] = (cloudRestarts[id] ?: 0) + 1
                    val delay = when (cloudRestarts[id]) { 1 -> 1000L; 2 -> 3000L; 3 -> 9000L; else -> null }
                    if (delay != null) {
                        update(id) { it.copy(error = "Recovering cloud tab… / กำลังกู้คืนแท็บคลาวด์…") }
                        handler.postDelayed({ restartCloudTab(id) }, delay)
                    }
                }
            }).load(view, record, settings.language == "th")
            view.setPaneBudget(paneBudget(id))
            view.setPaneVisible(foreground && id in visibleIds)
            handler.postDelayed({ if (views[id] === view) cloudRestarts.remove(id) }, 60_000)
            view
        }.getOrElse {
            if (views[id] == null) runCatching { created?.destroy() }
            destroyView(id, saveState = false)
            update(id) { it.copy(state = TabLifecycle.Disconnected, error = "Cloud receiver unavailable / ตัวรับคลาวด์ไม่พร้อม") }
            null
        }
    }

    private fun restartCloudTab(id: String) {
        if (!usable() || !foreground || !cloudSupported || id in views || id !in cloudRestarts ||
            (cloudRestarts[id] ?: 0) > 3 || tab(id)?.cloud == null || tab(id)?.state != TabLifecycle.Disconnected) return
        recoverTab(id)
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
                    // A detached authorization URL cannot post back to window.opener.
                    // Finish WebView's callback before removing the popup that requested it.
                    val parent = popupOpeners[id]?.takeIf { tab(it)?.profileId == tab(id)?.profileId }
                    val source = parent ?: id
                    val page = tab(source) ?: return true
                    val start = UrlPolicy.browserSignInStart(page.url)
                    if (isPopup(id) || page.isGame || uri.path.orEmpty().startsWith("/o/oauth2/")) {
                        handler.post {
                            if (!usable() || views[id] !== view || id !in visibleIds || !foreground) return@post
                            if (isPopup(id)) closeTab(id, confirmed = true)
                            if (source in visibleIds && start != null && signInStart(source) == start)
                                host?.onBrowserSignIn(source, start)
                            else message("Return to the original site to sign in. / กลับไปที่เว็บไซต์ต้นทางเพื่อเข้าสู่ระบบ")
                        }
                    } else if (foreground && id in visibleIds) host?.onExternalNavigation(uri.toString())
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
            roomDocuments[id] = roomDocument(id) + 1
            pageQuality.remove(id)?.reset()
            (view as? WebsiteView)?.dismissKeys()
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
            (view as? WebsiteView)?.loaded(editor)
            clearMatchingMainFrame(id, url)
            update(id) { it.copy(url = url ?: it.url, progress = 100) }
            pageQuality.remove(id)?.reset()
            pageQuality[id] = LocalPageQuality()
            applyLocalQuality(id, view)
            saveWebState(id, view)
            persistSoon()
        }
        override fun onPageCommitVisible(view: WebView, url: String?) {
            if (views[id] !== view) return
            clearMatchingMainFrame(id, url)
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
            pageQuality.remove(id)?.reset()
            cancelRestore(id)
            policySuspendedIds.remove(id)
            if (customViewTabId == id) { customViewTabId = null; host?.onHideCustomView() }
            if (views[id] === view) {
                (view.parent as? ViewGroup)?.removeView(view)
                views.remove(id)
                approvedResidents = minOf(approvedResidents, views.size)
                webViewCount = views.size
                view.destroy()
            }
            if (tab(id)?.cloud == null) rendererFailed = true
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
            if (views[id] !== view || !foreground || id !in visibleIds || !networkReady || !isUserGesture) return false
            val opener = tab(id) ?: return false
            if (opener.profileId in profileOperationStates || pendingPopups.values.any { it.openerView === view } ||
                resultMsg.obj !is WebView.WebViewTransport) return false
            val popup = BrowserTab(url = "about:blank", title = "Popup", profileId = opener.profileId,
                isGame = opener.isGame, openerTabId = id)
            tabs.add(popup)
            popupOpeners[popup.id] = id
            pendingPopups[popup.id] = PendingPopup(id, view, resultMsg)
            // Accept the request, then answer its transport only after its exact mapping is saved.
            // Closing/reassigning the opener or leaving this Activity rejects the pending transport.
            checkpointTab(popup.id, requestLoad = false)
            return true
        }
        override fun onCloseWindow(window: WebView) {
            if (views[id] !== window) return
            if (isPopup(id)) closeTab(id, confirmed = true)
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
        if (customViewTabId != null && customViewTabId != selectedId) host?.onHideCustomView()
        views.forEach { (id, view) ->
            val record = tab(id) ?: return@forEach
            if (record.state == TabLifecycle.Disconnected) return@forEach
            if (view is ReceiverView) {
                view.setPaneBudget(paneBudget(id))
                view.setPaneVisible(foreground && id in visibleIds)
            } else applyLocalQuality(id, view)
            if (foreground && id in visibleIds) {
                if (record.state != TabLifecycle.Active) view.onResume()
                policySuspendedIds.remove(id)
                update(id) { it.copy(state = TabLifecycle.Active) }
            } else if (((record.isGame || record.cloud != null || record.keepAlive || id in visibleIds) &&
                    (record.state != TabLifecycle.Suspended || id in policySuspendedIds)) ||
                (foreground && record.state != TabLifecycle.Suspended)) {
                if (record.state == TabLifecycle.Background) return@forEach
                if (record.state == TabLifecycle.Suspended) view.onResume()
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
        if (!settings.smartResources) return
        if (state.pressure != PressureLevel.NORMAL && !instrumentation) approvedResidents = 0
        if (views.isEmpty()) return
        // Never overwrite encrypted history with a blank view awaiting its restore callback.
        val protectedIds = visibleIds + popupOpeners.keys + popupOpeners.values +
            restoringTabIds + pendingTabIds + pendingPopups.keys + pendingPopups.values.map { it.openerId }
        if (views.keys.all { it in protectedIds }) return
        // The synchronous planner never retains or mutates the live view sets.
        val decisions = ResourcePolicy.planAdaptive(tabs.toList(), protectedIds, settings, state,
            System.currentTimeMillis(), residentIds = views.keys, resumableIds = policySuspendedIds,
            approvedResidents = approvedResidents)
        val decision = decisions.firstOrNull() ?: return
        val record = tab(decision.tabId) ?: return
        val view = views[record.id] ?: return
        // Defence in depth: a stale policy decision cannot discard a newly visible/game tab.
        if (record.id in protectedIds || record.state == TabLifecycle.Active || record.isGame || record.cloud != null) return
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
        requestedTabLoads.toList().forEach(::resumeRequestedTabLoad)
    }

    private fun loadMainFrame(id: String, view: WebView, url: String) {
        if (!usable() || views[id] !== view || id in pendingTabIds || tab(id)?.profileId in profileOperationStates) return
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

    private fun destroyView(id: String, saveState: Boolean, stopCloud: Boolean = false) {
        pageQuality.remove(id)?.reset()
        pendingCloudNavigation.remove(id)
        val wasRestoring = id in restoringTabIds
        cancelRestore(id)
        policySuspendedIds.remove(id)
        val view = views.remove(id) ?: return
        approvedResidents = minOf(approvedResidents, views.size)
        if (customViewTabId == id) { customViewTabId = null; host?.onHideCustomView() }
        if (saveState && !wasRestoring) saveWebState(id, view)
        (view.parent as? ViewGroup)?.removeView(view)
        if (view is ReceiverView && stopCloud) {
            view.setOnTouchListener(null)
            view.endSession()
            webViewCount = views.size
            return
        }
        view.stopLoading()
        view.onPause()
        view.setOnTouchListener(null)
        view.webChromeClient = null
        view.webViewClient = WebViewClient()
        view.destroy()
        webViewCount = views.size
    }
    private fun saveWebState(id: String, view: WebView) {
        if (id in restoringTabIds || view is ReceiverView) return
        runCatching {
            val bundle = Bundle()
            if (view.saveState(bundle) != null) store.saveWebViewState(id, bundle)
        }
    }
    private fun saveAllWebStates() { views.forEach { (id, view) -> saveWebState(id, view) } }
    private fun cookieManager(profileId: String): CookieManager = knownCookieManagers.getOrPut(profileId) {
        check(profileId == DEFAULT_PROFILE || multiProfileSupported) { "Isolated cookies cannot use Default" }
        if (multiProfileSupported) ProfileStore.getInstance().getOrCreateProfile(profileId).cookieManager else CookieManager.getInstance()
    }
    private fun configureServiceWorker(profileId: String) {
        if (profileId in managedServiceWorkers || !supports(WebViewFeature.SERVICE_WORKER_BASIC_USAGE)) return
        check(profileId == DEFAULT_PROFILE || multiProfileSupported) { "Isolated service workers cannot use Default" }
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
    private fun completePendingPopup(id: String) {
        val pending = pendingPopups[id] ?: return
        requestCapacity(1, popup = true) { accepted ->
            if (pendingPopups[id] !== pending) return@requestCapacity
            val record = tab(id)
            val source = pending.openerId
            if (!accepted || !usable() || !foreground || !networkReady || record == null ||
                source !in visibleIds || views[source] !== pending.openerView || pending.openerView.url != pending.openerUrl ||
                tab(source)?.profileId != record.profileId || record.profileId in profileOperationStates) {
                cancelPendingPopup(id)
                return@requestCapacity
            }
            // The mapping is durable. WebViewTransport requires a new view with no prior navigation.
            val view = createView(record, load = false) ?: run {
                cancelPendingPopup(id)
                return@requestCapacity
            }
            deferredTabs.remove(id)
            pendingPopups.remove(id)
            runCatching {
                (pending.message.obj as WebView.WebViewTransport).webView = view
                pending.message.sendToTarget()
            }.onSuccess {
                if (customViewTabId != null) host?.onHideCustomView()
                if (selectedId != source) showTab(source)
                showTab(id)
            }.onFailure {
                removeTabRecord(id)
                persistNow()
            }
        }
    }

    private fun cancelPendingPopup(id: String, persist: Boolean = true) {
        val pending = pendingPopups.remove(id) ?: return
        rejectPopupTransport(pending)
        removeTabRecord(id)
        if (persist) persistNow()
    }

    private fun rejectPopupTransport(pending: PendingPopup) {
        runCatching {
            (pending.message.obj as? WebView.WebViewTransport)?.webView = null
            pending.message.sendToTarget()
        }
    }

    private fun rememberProfileLocation(tab: BrowserTab) {
        if (tab.openerTabId != null || tabUrl(tab.url, tab.cloud) == null) return
        val index = profiles.indexOfFirst { it.id == tab.profileId }
        if (index >= 0) profiles[index] = profiles[index].copy(lastUrl = tab.url,
            lastTitle = tab.title.take(160), lastUserTitle = tab.userTitle)
    }

    private fun independentProfileUnavailable() = message(
        "Update Android System WebView before creating isolated tabs. / อัปเดต Android System WebView ก่อนสร้างแท็บแยกโปรไฟล์")

    private fun canUseProfile(id: String): Boolean {
        if (id in profileOperationStates || id in retiredProfileIds || ProfileClearCoordinator.isRunning(store.coordinationKey, id)) {
            message(profileBlockedMessage(id)); return false
        }
        if (profiles.none { it.id == id }) {
            message("This saved profile is unavailable. Default was not substituted. / ไม่พบโปรไฟล์ที่บันทึกไว้ จึงไม่ได้ใช้ Default แทน")
            return false
        }
        if (id != DEFAULT_PROFILE && !multiProfileSupported) { independentProfileUnavailable(); return false }
        return true
    }

    private fun profileBlockedMessage(id: String): String = profileOperationStates[id]?.error
        ?: "This profile is being saved, cleared or retired. Loading is blocked until completion. / โปรไฟล์กำลังบันทึก ล้างข้อมูล หรือลบ จึงยังโหลดไม่ได้"

    private fun update(id: String, transform: (BrowserTab) -> BrowserTab) {
        if (!usable()) return
        val index = tabs.indexOfFirst { it.id == id }
        if (index >= 0) {
            val before = tabs[index]
            val after = transform(before)
            tabs[index] = after
            if (before.url != after.url || before.title != after.title || before.userTitle != after.userTitle || before.profileId != after.profileId)
                rememberProfileLocation(after)
        }
    }
    private fun persistSoon() { if (!usable()) return; handler.removeCallbacks(saveRunnable); handler.postDelayed(saveRunnable, 350) }
    private fun usable() = ownsSession && sessionReady && !disposed && store.snapshotReadable
    private fun message(value: String) { notice = value; host?.onMessage(value) }
    private fun supports(feature: String) = runCatching { WebViewFeature.isFeatureSupported(feature) }.getOrDefault(false)
    // Only a local tab record may carry this internal placeholder. External
    // intents, navigation, favorites and Cloud continue to require HTTPS.
    private fun tabUrl(value: String, cloud: CloudTarget?) =
        if (cloud == null && value == BLANK_PAGE) value else normalizeUrl(value)

    private fun normalizeUrl(value: String): String? = UrlPolicy.normalize(value)
}

/** Single metadata writer per directory; a second Activity must not overwrite the owner's state. */
private object SessionEngineOwner {
    private val owners = mutableMapOf<String, WeakReference<BrowserEngine>>()
    fun claim(key: String, engine: BrowserEngine): Boolean {
        if (owners[key]?.get()?.let { it !== engine } == true) return false
        owners[key] = WeakReference(engine)
        return true
    }
    fun release(key: String, engine: BrowserEngine) {
        if (owners[key]?.get() === engine) owners.remove(key)
    }
}

/**
 * Owns only provider completion state, never an Activity, WebView or snapshot. An Activity can
 * detach while a clear runs; its replacement observes the same token instead of starting another
 * non-atomic deletion. A new process resumes the still-durable blocked operation before loading.
 */
private object ProfileClearCoordinator {
    enum class Result { RUNNING, COMPLETE, FAILED }
    private data class Entry(val token: String, var result: Result = Result.RUNNING,
        val listeners: MutableMap<String, (Result) -> Unit> = linkedMapOf())
    private val entries = mutableMapOf<Pair<String, String>, Entry>()
    private val main = Handler(Looper.getMainLooper())

    fun start(directory: String, profileId: String, token: String, invoke: (() -> Unit) -> Unit): Boolean {
        val key = directory to profileId
        entries[key]?.let {
            if (it.token == token) return true
            // Disposal can follow durable journal removal before the old observer forgets this
            // completed entry. A newly journaled token may replace COMPLETE, never an uncertain
            // RUNNING/FAILED operation. Its old callback cannot publish into the new token.
            if (it.result != Result.COMPLETE) return false
        }
        val entry = Entry(token)
        entries[key] = entry
        try { invoke { publish(key, token, Result.COMPLETE) } }
        catch (_: Exception) { publish(key, token, Result.FAILED) }
        return true
    }

    fun result(directory: String, profileId: String, token: String): Result? =
        entries[directory to profileId]?.takeIf { it.token == token }?.result

    fun isRunning(directory: String, profileId: String): Boolean = entries[directory to profileId]?.result == Result.RUNNING

    fun observe(directory: String, profileId: String, token: String, listener: (Result) -> Unit): () -> Unit {
        val key = directory to profileId
        val entry = entries[key]?.takeIf { it.token == token } ?: return {}
        val subscription = UUID.randomUUID().toString()
        entry.listeners[subscription] = listener
        listener(entry.result)
        return { entries[key]?.takeIf { it.token == token }?.listeners?.remove(subscription); Unit }
    }

    fun forget(directory: String, profileId: String, token: String) {
        val key = directory to profileId
        entries[key]?.takeIf { it.token == token && it.result != Result.RUNNING }?.let { entries.remove(key) }
    }

    private fun publish(key: Pair<String, String>, token: String, result: Result) {
        if (Looper.myLooper() != Looper.getMainLooper()) { main.post { publish(key, token, result) }; return }
        val entry = entries[key]?.takeIf { it.token == token } ?: return
        if (entry.result == Result.COMPLETE) return
        entry.result = result
        entry.listeners.values.toList().forEach { it(result) }
    }
}
