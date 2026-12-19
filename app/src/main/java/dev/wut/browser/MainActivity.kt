package dev.wut.browser

import android.Manifest
import android.app.AlertDialog
import android.app.role.RoleManager
import android.os.Build
import dev.wut.browser.core.UrlPolicy
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import dev.wut.browser.core.FullscreenMode
import dev.wut.browser.core.ResourcePolicy
import dev.wut.browser.core.PressureLevel
import dev.wut.browser.core.NetworkSnapshot
import dev.wut.browser.core.NetworkDiagnosticState
import dev.wut.browser.diagnostics.DiagnosticsSampler
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.engine.BrowserHost
import dev.wut.browser.network.AndroidNetworkMonitor
import dev.wut.browser.network.ManualNetworkDiagnostics
import dev.wut.browser.ui.BrowserScreen
import dev.wut.browser.runtime.*
import dev.wut.browser.core.EngineChoice
import dev.wut.browser.core.EngineRoute
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity(), BrowserHost {
    companion object { const val GAME_REQUESTS = "dev.wut.browser.GAME_REQUESTS" }
    internal lateinit var engines: BrowserEngineManager
        private set
    internal var gecko: GeckoViewEngine? = null
        private set

    lateinit var engine: BrowserEngine; private set
    lateinit var diagnostics: DiagnosticsSampler; private set
    lateinit var networkDiagnostics: ManualNetworkDiagnostics; private set
    private lateinit var networkMonitor: AndroidNetworkMonitor
    var networkSnapshot by mutableStateOf(NetworkSnapshot()); private set
    var networkDiagnosticState by mutableStateOf(NetworkDiagnosticState()); private set
    var gaming by mutableStateOf(false)
    var fullscreenPicker by mutableStateOf(false); private set
    var fullscreenTabs by mutableStateOf(false); private set
    var floatingTabs by mutableStateOf(false); private set
    var newTabRequested by mutableStateOf(false)
    var closeRequested by mutableStateOf<String?>(null)
    var customView by mutableStateOf<View?>(null); private set
    var monitorVisible = false
    private var customCallback: WebChromeClient.CustomViewCallback? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var fileTabId: String? = null
    private var fileOrigin: String? = null
    private var permissionCompletion: ((Map<String, Boolean>) -> Unit)? = null
    private val siteDialogs = mutableSetOf<AlertDialog>()
    private val activeWebPermissions = mutableSetOf<PermissionRequest>()
    private val permissionDialogs = mutableMapOf<PermissionRequest, AlertDialog>()

    private val picker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = fileCallback
        fileCallback = null
        val valid = isVisibleOrigin(fileTabId, fileOrigin)
        val uris = if (result.resultCode == RESULT_OK && valid) {
            WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
                ?.filter { it.scheme == "content" }
                ?.toTypedArray()?.takeIf { it.isNotEmpty() }
        } else null
        callback?.onReceiveValue(uris)
        fileTabId = null
        fileOrigin = null
    }
    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val completion = permissionCompletion
        permissionCompletion = null
        completion?.invoke(it)
    }

    var incomingUrl by mutableStateOf<String?>(null)
        private set

    fun consumeIncomingUrl() { incomingUrl = null }

    var reviewGameRequests by mutableStateOf(false)

    private fun acceptExternalLink(request: Intent) {
        // Navigation only. The manager reads real requests from the private host.
        if (request.action == GAME_REQUESTS) reviewGameRequests = true
        if (request.action != Intent.ACTION_VIEW) return
        val url = request.dataString?.let(UrlPolicy::externalLink)
        if (url == null) onMessage(tr("Unsupported web link", "ไม่รองรับลิงก์นี้"))
        else incomingUrl = url
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        acceptExternalLink(intent)
    }

    private val browserRole = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { }

    fun requestDefaultBrowser() {
        if (Build.VERSION.SDK_INT >= 29) {
            val roles = getSystemService(RoleManager::class.java)
            if (roles != null && roles.isRoleAvailable(RoleManager.ROLE_BROWSER) && !roles.isRoleHeld(RoleManager.ROLE_BROWSER)) {
                if (runCatching { browserRole.launch(roles.createRequestRoleIntent(RoleManager.ROLE_BROWSER)) }.isSuccess) return
            }
        }
        runCatching { startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) }
            .onFailure { onMessage(tr("Default apps unavailable", "ไม่พบการตั้งค่าแอปเริ่มต้น")) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
            acceptExternalLink(intent)
            if (intent.action == Intent.ACTION_MAIN && dev.wut.browser.games.WorkCopy.requested(this) != null)
                reviewGameRequests = true
        }
        setContent { NativeStartup() }
        lifecycleScope.launch {
            val report = withContext(Dispatchers.Default) { CompatibilityDiagnostics.inspect(applicationContext) }
            if (isFinishing || isDestroyed) return@launch
            engines = BrowserEngineManager(this@MainActivity, report)
            val failed = engines.route == EngineRoute.SYSTEM
            if (failed) {
                try {
                    openSystem(savedInstanceState)
                    return@launch
                } catch (_: RuntimeException) {
                    // A provider can disappear between the feature query and initialization.
                } catch (_: LinkageError) {
                    // An installed provider may lack native libraries for this process ABI.
                }
            }
            if (engines.route == EngineRoute.GECKO) {
                gecko = GeckoViewEngine(this@MainActivity)
                if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) gecko?.foreground(false)
            }
            setContent { NativeAppShell(this@MainActivity, gecko, failed) }
        }
    }

    internal fun selectEngine(choice: EngineChoice) {
        if (::engine.isInitialized) engine.prepareForExternalNavigation { engines.confirm(choice) }
        else if (gecko != null) gecko?.beforeSwitch {
            if (!isFinishing && !isDestroyed) engines.confirm(choice)
        } else engines.confirm(choice)
    }

    private fun openSystem(savedInstanceState: Bundle?) {
        gaming = savedInstanceState?.getBoolean("wutGaming", false) ?: false
        fullscreenTabs = savedInstanceState?.getBoolean("wutFullscreenTabs", false) ?: false
        floatingTabs = savedInstanceState?.getBoolean("wutFloatingTabs", false) ?: false
        engine = SystemWebViewEngine().open(this, resume = savedInstanceState?.getBoolean("wutHadSelection") == true)
        engine.host = this
        diagnostics = DiagnosticsSampler(this)
        networkDiagnostics = ManualNetworkDiagnostics(this, currentRoute = { engine.appliedNetworkRoute }) {
            networkDiagnosticState = it
        }
        networkMonitor = AndroidNetworkMonitor(this) { snapshot ->
            if (networkSnapshot.routeVersion != snapshot.routeVersion) networkDiagnostics.cancel("network_changed")
            networkSnapshot = snapshot
            engine.updateNetworkAvailability(snapshot.available && snapshot.blocked != true)
        }
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) networkMonitor.start()
        else engine.onStop()
        setContent { BrowserScreen(this, engine, diagnostics) }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("wutHadSelection", ::engine.isInitialized && engine.selectedId != null)
        outState.putBoolean("wutGaming", gaming)
        outState.putBoolean("wutFullscreenTabs", fullscreenTabs)
        outState.putBoolean("wutFloatingTabs", floatingTabs)
        super.onSaveInstanceState(outState)
    }

    override fun onStart() {
        super.onStart()
        gecko?.foreground(true)
        if (::engine.isInitialized) engine.onStart()
        if (::networkMonitor.isInitialized) networkMonitor.start()
        if (::diagnostics.isInitialized && monitorVisible) diagnostics.start()
    }
    internal val systemBrowser get() = if (::engine.isInitialized) engine else null
    internal val gameShare by lazy { dev.wut.browser.ui.GameShare(this) }

    override fun onPause() {
        gameShare.stop()
        super.onPause()
    }
    override fun onStop() {
        if (::networkDiagnostics.isInitialized) networkDiagnostics.cancel("app_backgrounded")
        if (::networkMonitor.isInitialized) networkMonitor.stop()
        gecko?.foreground(false)
        if (::engine.isInitialized) engine.onStop()
        if (::diagnostics.isInitialized) diagnostics.stop()
        super.onStop()
    }
    override fun onDestroy() {
        fileCallback?.onReceiveValue(null)
        fileCallback = null
        permissionCompletion?.invoke(emptyMap())
        permissionCompletion = null
        siteDialogs.toList().forEach { it.dismiss() }
        siteDialogs.clear()
        activeWebPermissions.toList().forEach { runCatching { it.deny() } }
        activeWebPermissions.clear()
        permissionDialogs.clear()
        onHideCustomView()
        if (::diagnostics.isInitialized) diagnostics.dispose()
        if (::networkDiagnostics.isInitialized) networkDiagnostics.dispose()
        if (::networkMonitor.isInitialized) networkMonitor.dispose()
        gecko?.close()
        if (::engine.isInitialized) { engine.host = null; engine.dispose() }
        super.onDestroy()
    }
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        gecko?.trim(level)
        if (::engine.isInitialized) engine.onMemoryPressure(level)
    }

    @Suppress("DEPRECATION")
    fun applyWindowPreferences() {
        val full = gaming || customView != null
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (full) controller.hide(WindowInsetsCompat.Type.systemBars())
        else controller.show(WindowInsetsCompat.Type.systemBars())
        if (engine.settings.keepScreenOn && full) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val request60Hz = engine.settings.prefer60HzDisplay || engine.adaptiveState.pressure >= PressureLevel.CONSTRAINED ||
            ResourcePolicy.lightweight(engine.settings, engine.adaptiveState)
        val preferredRate = if (request60Hz) 60f else 0f
        if (window.attributes.preferredRefreshRate != preferredRate) {
            window.attributes = window.attributes.apply { preferredRefreshRate = preferredRate }
        }
        requestedOrientation = when (engine.settings.orientation) {
            "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    fun requestFullscreen() {
        val mode = engine.settings.fullscreenMode
        if (mode == FullscreenMode.ASK) fullscreenPicker = true else chooseFullscreen(mode)
    }

    fun chooseFullscreen(mode: FullscreenMode, remember: Boolean = false) {
        require(mode != FullscreenMode.ASK)
        fullscreenPicker = false
        fullscreenTabs = mode == FullscreenMode.WITH_TABS
        floatingTabs = mode == FullscreenMode.FLOATING
        if (remember) engine.updateSettings(engine.settings.copy(fullscreenMode = mode))
        if (customView == null) gaming = true
        applyWindowPreferences()
    }

    fun leaveFullscreen() {
        fullscreenPicker = false
        gaming = false
        onHideCustomView()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (!::engine.isInitialized || !engine.sessionReady) return super.onKeyDown(keyCode, event)
        if (event.isCtrlPressed) {
            when (keyCode) {
                KeyEvent.KEYCODE_TAB -> { switchTab(if (event.isShiftPressed) -1 else 1); return true }
                KeyEvent.KEYCODE_T -> { newTabRequested = true; return true }
                KeyEvent.KEYCODE_W -> { closeRequested = engine.selectedId; return true }
                KeyEvent.KEYCODE_R -> { engine.selectedId?.let { engine.reload(it) }; return true }
            }
        }
        if (keyCode == KeyEvent.KEYCODE_F11) {
            if (gaming || customView != null) leaveFullscreen() else requestFullscreen()
            return true
        }
        if (keyCode == KeyEvent.KEYCODE_ESCAPE && (gaming || customView != null)) {
            leaveFullscreen(); return true
        }
        return super.onKeyDown(keyCode, event)
    }

    fun switchTab(direction: Int) {
        val all = engine.tabs
        if (all.size < 2) return
        val index = all.indexOfFirst { it.id == engine.selectedId }.coerceAtLeast(0)
        engine.selectTab(all[Math.floorMod(index + direction, all.size)].id)
    }

    override fun onMessage(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    fun openNetworkSettings(vpn: Boolean) {
        engine.prepareForExternalNavigation(onSaved = {
            if (!isFinishing && !isDestroyed && lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
                try { startActivity(Intent(if (vpn) Settings.ACTION_VPN_SETTINGS else Settings.ACTION_WIRELESS_SETTINGS)) }
                catch (_: Exception) { onMessage(tr("Android settings are unavailable on this device.", "อุปกรณ์นี้ไม่สามารถเปิดหน้าตั้งค่า Android ได้")) }
            }
        })
    }

    override fun onFileChooser(tabId: String, callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        fileCallback?.onReceiveValue(null)
        fileCallback = null
        if (tabId !in engine.visibleIds) return false
        fileCallback = callback
        fileTabId = tabId
        fileOrigin = origin(engine.tab(tabId)?.url)
        val accepted = params.acceptTypes.filter { it.isNotBlank() && '/' in it }.toTypedArray()
        val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = accepted.singleOrNull() ?: "*/*"
            if (accepted.isNotEmpty()) putExtra(Intent.EXTRA_MIME_TYPES, accepted)
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        }
        engine.prepareForExternalNavigation(onSaved = saved@{
            if (isFinishing || isDestroyed || fileCallback !== callback) return@saved
            if (!isVisibleOrigin(tabId, fileOrigin)) {
                fileCallback = null; fileTabId = null; fileOrigin = null; callback.onReceiveValue(null)
                return@saved
            }
            try { picker.launch(Intent.createChooser(intent, tr("Choose files", "เลือกไฟล์"))) }
            catch (_: Exception) { fileCallback = null; fileTabId = null; fileOrigin = null; callback.onReceiveValue(null) }
        }, onFailure = {
            if (fileCallback === callback) {
                fileCallback = null; fileTabId = null; fileOrigin = null; callback.onReceiveValue(null)
            }
        })
        return true
    }

    override fun onPermissionRequest(tabId: String, request: PermissionRequest) {
        val requestOrigin = origin(request.origin.toString())
        val mapping = mapOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE to Manifest.permission.CAMERA,
            PermissionRequest.RESOURCE_AUDIO_CAPTURE to Manifest.permission.RECORD_AUDIO)
        if (!isVisibleOrigin(tabId, requestOrigin) || request.resources.any { it !in mapping } || permissionCompletion != null) {
            request.deny(); return
        }
        val resources = request.resources.toList()
        val names = resources.map { if (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE) tr("camera", "กล้อง") else tr("microphone", "ไมโครโฟน") }
        activeWebPermissions.add(request)
        permissionDialogs[request] = siteDialog(requestOrigin ?: "", tr("Allow access to ${names.joinToString()} for this visit?", "อนุญาตใช้${names.joinToString()}ในการเข้าชมครั้งนี้หรือไม่?"),
            deny = {
                permissionDialogs.remove(request)
                if (activeWebPermissions.remove(request)) runCatching { request.deny() }
            }) {
            permissionDialogs.remove(request)
            if (request !in activeWebPermissions) return@siteDialog
            requestAndroid(resources.mapNotNull { mapping[it] }) { grants ->
                if (!activeWebPermissions.remove(request)) return@requestAndroid
                if (!isVisibleOrigin(tabId, requestOrigin)) { runCatching { request.deny() }; return@requestAndroid }
                val allowed = resources.filter { grants[mapping[it]] == true }
                runCatching { if (allowed.isEmpty()) request.deny() else request.grant(allowed.toTypedArray()) }
            }
        }
    }

    override fun onPermissionRequestCanceled(tabId: String, request: PermissionRequest) {
        activeWebPermissions.remove(request)
        permissionDialogs.remove(request)?.dismiss()
    }

    override fun onGeolocationPrompt(tabId: String, origin: String, callback: GeolocationPermissions.Callback) {
        val siteOrigin = origin(origin)
        if (!isVisibleOrigin(tabId, siteOrigin) || permissionCompletion != null) { callback.invoke(origin, false, false); return }
        siteDialog(siteOrigin ?: "", tr("Allow location for this visit?", "อนุญาตใช้ตำแหน่งในการเข้าชมครั้งนี้หรือไม่?"),
            deny = { callback.invoke(origin, false, false) }) {
            requestAndroid(listOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION)) { grants ->
                val allowed = isVisibleOrigin(tabId, siteOrigin) && grants.values.any { it }
                callback.invoke(origin, allowed, false)
            }
        }
    }

    private fun requestAndroid(required: List<String>, complete: (Map<String, Boolean>) -> Unit) {
        if (permissionCompletion != null) { complete(emptyMap()); return }
        val granted = required.associateWith { ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED }
        if (granted.values.all { it }) { complete(granted); return }
        permissionCompletion = complete
        permissions.launch(required.toTypedArray())
    }

    private fun siteDialog(title: String, message: String, deny: () -> Unit, allow: () -> Unit): AlertDialog {
        var decided = false
        val dialog = AlertDialog.Builder(this).setTitle(title).setMessage(message)
            .setNegativeButton(tr("Deny", "ไม่อนุญาต")) { _, _ -> decided = true; deny() }
            .setPositiveButton(tr("Allow", "อนุญาต")) { _, _ -> decided = true; allow() }.create()
        dialog.setOnDismissListener { siteDialogs.remove(dialog); if (!decided) deny() }
        siteDialogs.add(dialog)
        dialog.show()
        return dialog
    }

    fun openExternal(url: String) = onExternalNavigation(url)
    override fun onExternalNavigation(url: String) = confirmExternal(url)

    override fun onBrowserSignIn(tabId: String, startUrl: String) {
        if (tabId in engine.visibleIds && engine.signInStart(tabId) == startUrl) confirmExternal(startUrl, tabId)
    }

    private fun confirmExternal(url: String, signInTab: String? = null) {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return
        if (uri.scheme !in setOf("https", "mailto", "tel", "market")) {
            onMessage(tr("This external link is not supported.", "ไม่รองรับลิงก์ภายนอกนี้")); return
        }
        val label = uri.host ?: uri.scheme ?: ""
        val title = if (signInTab != null) tr("Sign in with Google", "เข้าสู่ระบบด้วย Google")
            else tr("Open outside Wut Browser?", "เปิดนอก Wut Browser หรือไม่?")
        val explanation = if (signInTab != null) tr(
            "Open the game in your browser, then tap Google there and continue playing in that window. Close it to return to the original tab. Browser sign-in stays separate from Wut profiles. Your browser uses its own network settings; Wut's proxy setting does not apply there. To play inside Wut, use another sign-in method supported by the game.",
            "เปิดหน้าเกมในเบราว์เซอร์ระบบ แล้วกด Google อีกครั้งเพื่อเข้าสู่ระบบและเล่นต่อในหน้าต่างนั้น ปิดหน้าต่างเพื่อกลับแท็บเดิมใน Wut บัญชีที่ล็อกอินจะอยู่ในเบราว์เซอร์ระบบ เบราว์เซอร์ระบบใช้การตั้งค่าเครือข่ายของตัวเอง การตั้งค่าพร็อกซีของ Wut ไม่ได้ใช้กับหน้าต่างนั้น หากต้องการเล่นใน Wut ให้เลือกวิธีอื่นที่เกมรองรับ")
        else tr("The external app uses its own session and network settings.",
            "แอปภายนอกใช้เซสชันและการตั้งค่าเครือข่ายของตัวเอง")
        val dialog = AlertDialog.Builder(this).setTitle(title)
            .setMessage(label + "\n\n" + explanation)
            .setNegativeButton(if (signInTab != null) tr("Back to game", "กลับเกม") else tr("Cancel", "ยกเลิก"), null)
            .setPositiveButton(if (signInTab != null) tr("Open game", "เปิดหน้าเกม") else tr("Open", "เปิด")) { _, _ ->
                engine.prepareForExternalNavigation {
                    if (isFinishing || isDestroyed) return@prepareForExternalNavigation
                    if (signInTab != null && (!engine.networkReady || signInTab !in engine.visibleIds ||
                            engine.signInStart(signInTab) != url || !lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)))
                        return@prepareForExternalNavigation
                    runCatching {
                        if (uri.scheme == "https") {
                            val browser = CustomTabsIntent.Builder().setShowTitle(true).build()
                            // A default Wut Browser must never route an external sign-in back to itself.
                            val provider = CustomTabsClient.getPackageName(this, null)?.takeUnless { it == packageName }
                            if (provider != null) {
                                browser.intent.setPackage(provider)
                                browser.launchUrl(this, uri)
                            } else {
                                val outside = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
                                startActivity(Intent.createChooser(outside, title)
                                    .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(componentName)))
                            }
                        } else startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
                    }.onFailure { onMessage(tr("No app can open this link.", "ไม่มีแอปที่เปิดลิงก์นี้ได้")) }
                }
            }.create()
        dialog.setOnDismissListener { siteDialogs.remove(dialog) }
        siteDialogs.add(dialog)
        dialog.show()
    }

    override fun onShowCustomView(view: View, callback: WebChromeClient.CustomViewCallback) {
        if (customView != null) { callback.onCustomViewHidden(); return }
        customView = view; customCallback = callback
        if (!gaming) requestFullscreen()
        applyWindowPreferences()
    }
    override fun onHideCustomView() {
        fullscreenPicker = false
        val callback = customCallback
        customCallback = null
        (customView?.parent as? android.view.ViewGroup)?.removeView(customView)
        customView = null
        callback?.onCustomViewHidden()
        if (::engine.isInitialized) applyWindowPreferences()
    }

    private fun isVisibleOrigin(tabId: String?, expected: String?) = expected != null && tabId in engine.visibleIds && origin(engine.tab(tabId)?.url) == expected
    private fun origin(value: String?): String? = runCatching {
        val uri = Uri.parse(value ?: return null)
        if (uri.scheme != "https" || uri.host == null || uri.userInfo != null) null
        else "https://${uri.host!!.lowercase()}:${if (uri.port == -1) 443 else uri.port}"
    }.getOrNull()
    private fun tr(en: String, th: String): String {
        val lang = if (::engine.isInitialized) engine.settings.language else "system"
        return if (lang == "th" || (lang == "system" && resources.configuration.locales[0].language == "th")) th else en
    }
}
