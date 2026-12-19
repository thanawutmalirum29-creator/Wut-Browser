@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.ExperimentalFoundationApi::class)

package dev.wut.browser.ui

import android.view.MotionEvent
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.LocalOverscrollFactory
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import dev.wut.browser.runtime.EngineSettings
import dev.wut.browser.runtime.NativeCloudPanel
import dev.wut.browser.BuildConfig
import dev.wut.browser.MainActivity
import dev.wut.browser.core.*
import dev.wut.browser.diagnostics.DiagnosticsSampler
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.engine.GameHealth
import dev.wut.browser.engine.RoomActions
import dev.wut.browser.host.HostViewport
import dev.wut.browser.engine.RoomDispatch
import dev.wut.browser.engine.RoomStep
import dev.wut.browser.engine.CloudMachine
import dev.wut.browser.engine.DirectFailure
import dev.wut.browser.engine.DirectIssue
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

private val PaneHeaderHeight = 36.dp

private val SwitcherAccent = Color(0xFF52F2CA)

@Composable
fun BrowserScreen(activity: MainActivity, engine: BrowserEngine, diagnostics: DiagnosticsSampler) {
    val config = LocalConfiguration.current
    val th = engine.settings.language == "th" || (engine.settings.language == "system" && config.locales[0].language == "th")
    fun t(en: String, thai: String) = if (th) thai else en
    val tablet = config.smallestScreenWidthDp >= 600
    val dark = when (engine.settings.theme) { "light" -> false; "dark" -> true; else -> isSystemInDarkTheme() }
    val colors = browserColors(dark)
    engine.startupFailureReason?.let { reason ->
        BackHandler { activity.finish() }
        MaterialTheme(colorScheme = colors) {
            Surface(Modifier.fillMaxSize()) {
                Box(Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp), contentAlignment = Alignment.Center) {
                    Column(Modifier.widthIn(max = 520.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        Text("WUT", fontSize = 32.sp, fontWeight = FontWeight.Black, color = MaterialTheme.colorScheme.primary)
                        Text(t("This window cannot open the saved session", "หน้าต่างนี้ยังเปิดเซสชันที่บันทึกไว้ไม่ได้"), style = MaterialTheme.typography.titleLarge)
                        Text(reason, style = MaterialTheme.typography.bodyMedium)
                        Text(t("Your existing files have been preserved. If Wut Browser is already open, return to that window. Otherwise close and reopen the app; if the problem remains, keep its app data for recovery.",
                            "แอปเก็บไฟล์เดิมไว้ หาก Wut Browser เปิดอยู่ในหน้าต่างอื่น ให้กลับไปที่หน้าต่างนั้น มิฉะนั้นให้ปิดแล้วเปิดแอปใหม่ หากยังพบปัญหา ให้เก็บข้อมูลแอปไว้เพื่อกู้คืน"), style = MaterialTheme.typography.bodyMedium)
                        Button(onClick = { activity.finish() }) { Text(t("Close this window", "ปิดหน้าต่างนี้")) }
                    }
                }
            }
        }
        return
    }
    if (!engine.sessionReady) {
        MaterialTheme(colorScheme = colors) {
            Surface(Modifier.fillMaxSize()) {
                Box(Modifier.fillMaxSize().safeDrawingPadding(), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("WUT", fontSize = 32.sp, fontWeight = FontWeight.Black, color = MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.height(14.dp))
                        CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
                        Text(t("Restoring your tab list…", "กำลังกู้คืนรายการแท็บ…"), Modifier.padding(14.dp), fontSize = 13.sp)
                    }
                }
            }
        }
        return
    }
    var dismissedFailure by remember { mutableStateOf(false) }
    val prefs = remember(activity) { activity.getSharedPreferences("host-setup", 0) }
    var setup by rememberSaveable { mutableStateOf(!prefs.getBoolean("offered",false)) }
    val gameSizes = remember { mutableStateMapOf<String,HostViewport>() }
    var changingSize by remember { mutableStateOf(false) }
    var chooseApps by remember { mutableStateOf(false) }
    val appTabs = remember(prefs) {
        savedAppTabs(prefs.getString("sharedTabs", null).orEmpty()).toMutableStateList()
    }
    fun saveApps() { prefs.edit().putString("sharedTabs",tabBookmarks(appTabs)).apply() }
    var activeApp by remember { mutableStateOf<SharedAppTab?>(null) }
    fun playApp(tab: SharedAppTab) {
        if (appTabs.none { it.id == tab.id }) { appTabs.add(tab); saveApps() }
        activeApp = tab
        chooseApps = false
        activity.leaveFullscreen()
    }
    LaunchedEffect(engine.selectedId) { activeApp = null }
    var panel by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(activity.reviewGameRequests) {
        if (activity.reviewGameRequests) {
            activity.reviewGameRequests = false
            activity.leaveFullscreen()
            panel = "androidGames"
        }
    }
    var chooseAgent by remember { mutableStateOf(false) }
    var nativeCloud by remember { mutableStateOf(false) }
    var cloudPlay by remember { mutableStateOf(false) }
    var tabMenu by remember { mutableStateOf<String?>(null) }
    var newTab by activity::newTabRequested
    var newTabUrl by remember { mutableStateOf("") }
    var libraryGame by remember { mutableStateOf<Favorite?>(null) }
    var newTabGame by remember { mutableStateOf(false) }
    var renamingTab by remember { mutableStateOf<String?>(null) }
    var tabName by remember { mutableStateOf("") }
    var chooserSlot by remember { mutableStateOf<Int?>(null) }
    var splitPicker by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<Pair<String, () -> Unit>?>(null) }
    val selected = engine.tab(engine.selectedId)
    val reducedEffects by remember(engine) { derivedStateOf { engine.resourceGuidance.reduceBrowserEffects } }
    val full = activity.gaming || activity.customView != null
    val showTabs = full && activity.fullscreenTabs
    val website = engine.selectedWebsite()
    var deckHeight by remember(website) { mutableIntStateOf(0) }
    val popup = selected?.takeIf { engine.isPopup(it.id) }
    val lightweight by remember(engine) { derivedStateOf { ResourcePolicy.lightweight(engine.settings, engine.adaptiveState) } }
    val pressure by remember(engine) { derivedStateOf { engine.adaptiveState.pressure } }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val visible = engine.visibleIds.filter { engine.tab(it) != null }
    val roomNotice = remember { SnackbarHostState() }
    var lastCommand by remember { mutableStateOf<Pair<RoomCommand, RoomDispatch>?>(null) }
    var showResults by remember { mutableStateOf(false) }
    val roomActions = remember(activity, engine) { RoomActions(activity, engine) }
    val focusManager = LocalFocusManager.current
    var roomPanel by remember(visible, selected?.id, full, panel, cloudPlay, newTab, activity.customView) {
        mutableStateOf(false)
    }
    var report by remember { mutableStateOf<Map<String,GameHealth>?>(null) }
    var review by remember { mutableStateOf<ScreenReview?>(null) }
    var touched by remember { mutableIntStateOf(0) }
    val reviewing = review != null && selected != null && selected.id in visible && activity.customView == null
    fun leaveReview() {
        val previous = review ?: return
        review = null
        touched = 0
        if (engine.visibleIds.toList() != previous.layout) engine.setVisibleTabs(previous.layout)
        engine.focusVisiblePane(previous.focus)
    }
    fun showReview(id: String) {
        touched = 0
        if (id in engine.visibleIds) engine.focusVisiblePane(id) else engine.selectTab(id)
    }
    fun beginReview(ids: List<String>, automatic: Boolean) {
        val valid = ids.distinct().filter { engine.tab(it) != null }
        val origin = engine.selectedId ?: return
        report = null
        if (valid.isEmpty()) return
        review = ScreenReview(visible, origin, valid, automatic)
        showReview(valid.first())
    }
    LaunchedEffect(review, selected?.id, touched, reviewing) {
        val queue = review ?: return@LaunchedEffect
        val id = selected?.id ?: return@LaunchedEffect
        if (!reviewing || !queue.automatic || touched == 0 || id !in queue.ids) return@LaunchedEffect
        var clear = 0
        repeat(60) {
            delay(550)
            clear = if (roomActions.reviewState(id) == GameHealth.NORMAL) clear + 1 else 0
            if (clear >= 2 && review === queue && engine.selectedId == id) {
                val next = queue.ids.dropWhile { it != id }.drop(1).firstOrNull { engine.tab(it) != null }
                if (next == null) leaveReview() else showReview(next)
                return@LaunchedEffect
            }
        }
    }
    var roomStep by remember { mutableStateOf<RoomStep?>(null) }
    DisposableEffect(visible, selected?.id, full, panel, nativeCloud, cloudPlay, newTab, tabMenu, splitPicker, confirm,
        chooserSlot, activity.fullscreenPicker, activity.customView, reviewing) {
        onDispose { engine.cancelRoomGesture() }
    }
    fun inspectScreens(verify: Boolean) {
        if (roomStep != null || reviewing) return
        val epoch = engine.roomEpoch
        scope.launch(start = CoroutineStart.UNDISPATCHED) {
            val result = try { roomActions.checkScreens { roomStep = it } } finally { roomStep = null }
            if (epoch != engine.roomEpoch) return@launch
            val queue = result.filterValues { it == GameHealth.VERIFY }.keys.toList()
            when {
                verify && queue.isNotEmpty() -> beginReview(queue, true)
                verify && result.isEmpty() -> beginReview(visible, false)
                else -> report = result
            }
        }
    }
    fun roomCommand(command: RoomCommand) {
        if (roomStep != null || reviewing) return
        val epoch = engine.roomEpoch
        // Snapshot all open game tabs on this tap, before yielding to the next frame.
        scope.launch(start = CoroutineStart.UNDISPATCHED) {
            val dispatch = try {
                roomActions.send(command) { roomStep = it }
            } finally {
                roomStep = null
            }
            if (epoch != engine.roomEpoch) return@launch
            snackbar.currentSnackbarData?.dismiss()
            lastCommand = command to dispatch
            val details = t("Details", "ดูผล")
            if (roomNotice.showSnackbar(dispatch.summary(command, th), actionLabel = details,
                    duration = SnackbarDuration.Short) == SnackbarResult.ActionPerformed) showResults = true
        }
    }
    fun openIndependent(url: String, isGame: Boolean) {
        if (engine.multiProfileSupported) engine.addTab(url, isGame = isGame)
        else { newTabUrl = url; newTabGame = isGame; newTab = true }
    }
    // Reuse the ordinary independent-tab flow, after session restore. Never navigate an existing
    // cloud session, overwrite an active tab, or accept profile or proxy settings from an intent.
    LaunchedEffect(activity.incomingUrl, newTab) {
        val url = activity.incomingUrl ?: return@LaunchedEffect
        // Keep an open game/profile draft intact. NewTabDialog remembers its initial URL and
        // host until it closes, so handing off a link to that same instance would lose it.
        if (newTab) return@LaunchedEffect
        activity.consumeIncomingUrl()
        panel = null
        cloudPlay = false
        if (activity.customView != null) activity.onHideCustomView()
        activity.gaming = false
        openIndependent(url, isGame = false)
    }
    LaunchedEffect(activity.gaming, lightweight, engine.settings.keepScreenOn, engine.settings.orientation, engine.settings.prefer60HzDisplay, pressure, activity.customView) { activity.applyWindowPreferences() }
    LaunchedEffect(engine.notice) { engine.notice?.let { snackbar.showSnackbar(it); engine.clearNotice() } }
    UpdateNotice(activity, th, snackbar, visible = !full && !cloudPlay && panel == null && !newTab) {
        panel = "updates"
    }
    LaunchedEffect(engine.appliedNetworkRoute) { activity.networkDiagnostics.cancel("route_changed") }
    DisposableEffect(panel == "network") {
        onDispose { activity.networkDiagnostics.cancel("panel_closed") }
    }
    BackHandler {
        when {
            roomPanel -> roomPanel = false
            activeApp != null -> activeApp = null
            activity.customView != null -> activity.onHideCustomView()
            reviewing -> leaveReview()
            popup != null -> engine.back(popup.id)
            activity.gaming -> activity.leaveFullscreen()
            panel != null -> panel = null
            selected != null && engine.back(selected.id) -> Unit
            else -> confirm = t("Leave Wut Browser? Your tabs will be restored when you return.", "ออกจาก Wut Browser หรือไม่? แอปจะจดจำแท็บไว้เมื่อกลับมา") to { activity.moveTaskToBack(true) }
        }
    }

    MaterialTheme(colorScheme = colors) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Box(Modifier.fillMaxSize().then(if (full) Modifier.displayCutoutPadding().imePadding() else Modifier.safeDrawingPadding())) {
                Column(Modifier.fillMaxSize()) {
                    @Composable fun tabs() = TabStrip(engine, th, reducedEffects, appTabs, activeApp,
                        onApp = { activeApp = it },
                        menu = { panel = "menu" }, split = { splitPicker = true },
                        onLongPress = { tabMenu = it },
                        onAdd = { newTabUrl = ""; newTabGame = false; newTab = true },
                        onExit = if (showTabs) activity::leaveFullscreen else null)
                    if (!reviewing && (showTabs || (!full && tablet))) tabs()
                    if (!reviewing && !full && tablet && activeApp == null) AddressBar(engine, th) { panel = "settings" }
                    if (setup && !full && !reviewing) {
                        fun finishSetup() { prefs.edit().putBoolean("offered",true).apply(); setup = false }
                        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                            TextButton({ finishSetup(); panel = "hostSetup" },Modifier.weight(1f)) {
                                Text(t("Set up host · stream apps", "ตั้งค่าโฮสต์ · สตรีมแอป"))
                            }
                            TextButton({ finishSetup() }) { Text(t("Skip","ข้าม")) }
                        }
                    }
                    if (!engine.networkAvailable && !full) Text(t("Offline · existing games may disconnect", "ออฟไลน์ · เกมอาจขาดการเชื่อมต่อ"), Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.errorContainer).padding(6.dp), fontSize = 12.sp)
                    if (!engine.networkReady && !full) Text(t("Network configuration is not ready · tap to review", "การตั้งค่าเครือข่ายยังไม่พร้อม · แตะเพื่อตรวจสอบ"),
                        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.secondaryContainer).clickable { panel = "network" }.padding(8.dp), fontSize = 12.sp)
                    if (popup != null) {
                        Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).padding(horizontal = 8.dp),
                            verticalAlignment = Alignment.CenterVertically) {
                            Text(UrlPolicy.origin(popup.url) ?: t("Popup", "ป๊อปอัป"), Modifier.weight(1f),
                                fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            TextButton(onClick = { engine.closeTab(popup.id, confirmed = true) }) {
                                Icon(Icons.AutoMirrored.Filled.ArrowBack, null, Modifier.size(18.dp))
                                Text(t("Back to site", "กลับเว็บเดิม"))
                            }
                        }
                    }
                    Box(Modifier.weight(1f).fillMaxWidth()) {
                        // Only manual review changes the grid. Command progress is an overlay.
                        val headers = remember(visible, full, reviewing) { mutableStateMapOf<String, Rect>() }
                        SplitContent(engine, visible, if (reviewing) selected.id else null, th, full, gameSizes,
                            onHeader = { id, bounds -> headers[id] = bounds },
                            onReviewTouch = { touched++ }, onChoose = { chooserSlot = it },
                            onExpand = { engine.setVisibleTabs(listOf(it)) })
                        val startPage = visible.size == 1 && selected != null && selected.id in visible &&
                            selected.url == BLANK_PAGE && selected.cloud == null && selected.openerTabId == null &&
                            selected.error == null && selected.id !in engine.failedPendingTabIds &&
                            engine.profileOperationStates[selected.profileId] == null
                        if ((engine.tabs.isEmpty() || startPage) && activeApp == null && !full && !reviewing) {
                            GameHub(th, play = { openIndependent(WOLVESVILLE_URL, isGame = true) },
                                newTab = { newTabUrl = ""; newTabGame = false; newTab = true },
                                games = { panel = "games" }, apps = { chooseApps = true }, cloud = { cloudPlay = true },
                                manage = { panel = "androidGames" }, settings = { panel = "settings" })
                        }
                        val localHeight = if (website != null && website.kind.isNotEmpty() && !website.manual) deckHeight else 0
                        val receiver = engine.selectedReceiver()
                        val keyboardHeight = maxOf(localHeight, receiver?.deckPixels ?: 0)
                        if (!reviewing && activity.gaming && !showTabs && popup == null) {
                            if (receiver != null && activity.floatingTabs) {
                                DisposableEffect(receiver) {
                                    receiver.setFloatingTabs(true)
                                    onDispose { receiver.setFloatingTabs(false) }
                                }
                            }
                            // A different action needs its own accessibility node and gesture
                            // lifetime. Keep SplitContent and its live WebViews outside the key.
                            key(activity.floatingTabs) {
                                FloatingControl(activity, th, keyboardHeight)
                            }
                        }
                        if (!reviewing && activity.customView == null && !roomPanel) {
                            val step = roomStep
                            if (step != null) {
                                Surface(Modifier.align(Alignment.TopCenter), shape = RoundedCornerShape(bottomStart = 8.dp, bottomEnd = 8.dp),
                                    color = MaterialTheme.colorScheme.inverseSurface) {
                                    Text(t("Checking", "กำลังตรวจ") + " ${step.number}/${step.total}",
                                        Modifier.padding(horizontal = 8.dp, vertical = 2.dp), fontSize = 12.sp)
                                }
                            } else RoomBall(th, keyboardHeight, headers.values) {
                                focusManager.clearFocus()
                                website?.dismissKeys()
                                roomNotice.currentSnackbarData?.dismiss()
                                snackbar.currentSnackbarData?.dismiss()
                                roomPanel = true
                            }
                        }
                        activity.customView?.let { view ->
                            Box(Modifier.fillMaxSize().background(Color.Black)) {
                                AndroidView(factory = { FrameLayout(it) }, modifier = Modifier.fillMaxSize(), onReset = null, update = { frame ->
                                    if (view.parent !== frame) { (view.parent as? ViewGroup)?.removeView(view); frame.removeAllViews(); frame.addView(view, FrameLayout.LayoutParams(-1, -1)) }
                                }, onRelease = { it.removeAllViews() })
                                if (!showTabs) IconButton(onClick = { activity.onHideCustomView() }, Modifier.align(Alignment.TopEnd).safeDrawingPadding().background(Color.Black.copy(alpha = .7f), CircleShape)) {
                                    Icon(Icons.Default.CloseFullscreen, t("Exit full screen", "ออกจากเต็มจอ"), tint = Color.White)
                                }
                            }
                        }
                        // A notice over the phone toolbar can clip its accessibility nodes.
                        // Overlay only the page without changing the WebView's measured size.
                        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
                        SnackbarHost(roomNotice, Modifier.align(Alignment.TopCenter))
                        activeApp?.let { tab ->
                            if (engine.networkReady && engine.settings.network.mode == NetworkMode.SYSTEM) key(tab.host.target.id, tab.host.deviceCode) {
                                SharedAppGrid(engine.cloudDirectory.direct, tab, th, choose = { chooseApps = true },
                                    save = { screen ->
                                        val index = appTabs.indexOfFirst { it.id == screen.id }
                                        if (index == -1) appTabs.add(screen) else appTabs[index] = screen
                                        saveApps()
                                    },
                                    close = { screen, next ->
                                        appTabs.removeAll { it.id == screen.id }
                                        saveApps()
                                        if (activeApp?.id == screen.id) activeApp = next
                                    })
                            } else Surface(Modifier.fillMaxSize()) {
                                TextButton({ activeApp = null }) { Text(t("Host offline · Back","โฮสต์ออฟไลน์ · กลับ")) }
                            }
                        }
                    }
                    if (reviewing) {
                        val ids = review?.ids.orEmpty().filter { engine.tab(it) != null }
                        val current = requireNotNull(selected).id
                        PaneFocusBar(if (current in ids) ids else visible,current,th,::showReview,::leaveReview)
                    } else if (!full && !tablet) {
                        tabs()
                        if (activeApp == null) AddressBar(engine, th) { panel = "settings" }
                    }
                }
                if (engine.savingForExternal) Surface(Modifier.align(Alignment.TopCenter).safeDrawingPadding().padding(8.dp), shape = RoundedCornerShape(10.dp)) {
                    Text(t("Saving tabs before leaving…", "กำลังบันทึกแท็บก่อนเปิดแอปอื่น…"), Modifier.padding(10.dp), fontSize = 12.sp)
                }
                ShareTab(activity, th, activeApp == null && !cloudPlay && panel == null && activity.customView == null &&
                    engine.networkReady && engine.settings.network.mode == NetworkMode.SYSTEM,
                    chooseAgent, { chooseAgent = false }, Modifier.align(Alignment.TopCenter))
                if (activeApp == null && !cloudPlay && panel == null && activity.customView == null && selected != null) {
                    WebsiteKeyboard(website, th, Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                        .onSizeChanged { deckHeight = it.height })
                }
                if (activity.gameShare.active) {
                    ScreenRequestDialog(activity.gameShare,th)
                    TextButton(onClick = activity.gameShare::stop, modifier = Modifier.align(Alignment.TopEnd)
                        .background(MaterialTheme.colorScheme.errorContainer)) {
                        Text(t("Stop sharing games", "หยุดแชร์เกม"))
                    }
                }
                if (roomPanel) {
                    val localPage = engine.selectedWebsite()
                    val receiver = engine.selectedReceiver()
                    val challenge = if (activeApp == null) localPage?.blockChallenge ?: receiver?.blockChallenge else null
                    RoomPanel(th, visible.size, RoomControls.targets(engine.tabs).size,
                        full, dismiss = { roomPanel = false }, command = ::roomCommand,
                        focusPanes = { inspectScreens(true) }, checkScreens = { inspectScreens(false) }, split = { splitPicker = true },
                        fullscreen = { if (full) activity.leaveFullscreen() else activity.requestFullscreen() },
                        menu = { panel = "menu" }, settings = { panel = "settings" },
                        challenge = challenge, changeChallenge = { enabled ->
                            if (localPage != null && localPage === engine.selectedWebsite()) {
                                localPage.blockChallenge = enabled
                                localPage.reload()
                            } else if (receiver != null && receiver === engine.selectedReceiver()) {
                                receiver.evaluateJavascript("window.wutTab?.changeChallenge($enabled)", null)
                            }
                        },
                        screenSize = { changingSize = true }, hostApps = { chooseApps = true },
                        lastResults = if (lastCommand != null) ({ showResults = true }) else null)
                }
            }
        }

        if (changingSize && selected != null) {
            val id = selected.id
            AlertDialog(onDismissRequest = { changingSize = false },
                title = { Text(t("Change screen size", "เปลี่ยนขนาดจอ")) },
                text = { Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text(t("This tab only. The game may need a reload.", "เฉพาะแท็บนี้ เกมอาจต้องโหลดใหม่"))
                    for (size in HostViewport.presets) {
                        OutlinedButton({
                            if (selected.cloud == null) {
                                gameSizes[id] = size
                                prefs.edit().putString("size-$id", "${size.width}x${size.height}").apply()
                            } else {
                                val receiver = engine.selectedReceiver()
                                val failed = t("Wait for the host and try again", "รอเชื่อมต่อโฮสต์แล้วลองอีกครั้ง")
                                if (receiver == null) scope.launch { snackbar.showSnackbar(failed) }
                                else receiver.evaluateJavascript("window.wutTab?.setGameSize?.(${size.width},${size.height})") {
                                    if (it != "true") scope.launch { snackbar.showSnackbar(failed) }
                                }
                            }
                            changingSize = false
                        },Modifier.fillMaxWidth()) {
                            Text("${size.width} × ${size.height}" + if (size == HostViewport.game) t(" · Standard"," · มาตรฐาน") else "")
                        }
                    }
                } }, confirmButton = { TextButton({ changingSize = false }) { Text(t("Cancel","ยกเลิก")) } })
        }
        if (chooseApps) {
            val available = engine.networkReady && engine.settings.network.mode == NetworkMode.SYSTEM
            val hosts by produceState<List<CloudMachine>?>(null, available) {
                value = if (available) runCatching { engine.cloudDirectory.direct.checkSaved() }.getOrDefault(emptyList())
                    .filter { it.issue == null && it.appShare != null } else emptyList()
            }
            val rows = hosts.orEmpty()
            if (rows.size == 1) SharedAppReceiver(engine.cloudDirectory.direct,rows.single(),th,::playApp) { chooseApps = false }
            else AlertDialog(onDismissRequest = { chooseApps = false }, title = { Text(t("Play host apps","เล่นแอปบนโฮสต์")) },
                text = { Column(Modifier.verticalScroll(rememberScrollState())) {
                    if (hosts == null) CircularProgressIndicator()
                    else if (rows.isEmpty()) {
                        Text(t("Pair an Android host and allow selected apps.", "จับคู่โฮสต์ Android แล้วให้เจ้าของเลือกแอปที่แชร์"))
                        Button({ chooseApps = false; newTabUrl = ""; newTabGame = false; newTab = true }) {
                            Text(t("Pair a device", "จับคู่อุปกรณ์"))
                        }
                    } else rows.forEach { host ->
                        key(host.target.id) { SharedAppReceiver(engine.cloudDirectory.direct,host,th,::playApp) }
                    }
                } }, confirmButton = { TextButton({ chooseApps = false }) { Text(t("Close","ปิด")) } })
        }
        if (showResults) lastCommand?.let { (command, result) ->
            RoomResults(engine, th, command, result) { showResults = false }
        }
        if (engine.rendererFailed && !dismissedFailure && activity.engines.report.capabilities.gecko &&
            !nativeCloud && !cloudPlay && panel == null && !full) {
            AlertDialog(onDismissRequest = { dismissedFailure = true },
                title = { Text(t("WebView stopped", "WebView หยุดทำงาน")) },
                text = { Text(t("You can retry the tab or choose GeckoView. Switching closes active games.",
                    "ลองโหลดแท็บใหม่ หรือเลือก GeckoView ในการตั้งค่า การสลับจะปิดเกมที่กำลังเล่น")) },
                confirmButton = { TextButton({ dismissedFailure = true; panel = "settings" }) {
                    Text(t("Engine settings", "ตั้งค่าเอนจิน"))
                } }, dismissButton = { TextButton({ dismissedFailure = true }) { Text(t("Stay", "ใช้ต่อ")) } })
        }
        report?.let { results ->
            HealthDialog(engine,th,results,{ report = null },::beginReview)
        }
        if (nativeCloud) NativeCloudPanel(activity, th, engine.networkReady && engine.settings.network.mode == NetworkMode.SYSTEM) {
            nativeCloud = false
        }
        if (cloudPlay) CloudPlay(activity, th, engine.networkReady && engine.settings.network.mode == NetworkMode.SYSTEM) {
            cloudPlay = false
        }
        if (activity.fullscreenPicker) FullscreenPicker(activity, th)
        if (panel != null) {
            val menuScroll = rememberScrollState()
            val title = when (panel) {
                "hostSetup" -> t("Set up host", "ตั้งค่าโฮสต์")
                "updates" -> t("App update", "อัปเดตแอป")
                "settings" -> t("Settings", "ตั้งค่า")
                "network" -> t("Network", "เครือข่าย")
                "privacy" -> t("Privacy & Profile Isolation", "ความเป็นส่วนตัวและการแยกโปรไฟล์")
                "profiles" -> t("Profiles", "โปรไฟล์")
                "performance" -> t("Performance", "ประสิทธิภาพ")
                "androidGames" -> t("Android Game Manager", "จัดการเกม Android")
                "games" -> t("Your games", "เกมของคุณ")
                "workspace" -> "Workspace"
                else -> "WUT BROWSER"
            }
            BrowserMenuSheet(title, th, panel != "menu", back = { panel = "menu" }, close = { panel = null }) {
                when (panel) {
                    "hostSetup" -> Column(Modifier.verticalScroll(rememberScrollState())) { CloudHostSwitch(activity,th) }
                    "updates" -> Column(Modifier.verticalScroll(rememberScrollState())) {
                        UpdateCenter(activity, engine, th)
                    }
                    "workspace" -> WorkspacePanel(engine, th, onDismiss = { panel = null },
                        onConfirm = { text, action -> confirm = text to action })
                    "settings" -> SettingsPanel(activity, engine, th) { panel = "privacy" }
                    "privacy" -> SettingsScroll { ProfileIsolation(th, browser = engine) }
                    "profiles" -> ProfilesPanel(engine, th, onConfirm = { text, action -> confirm = text to action })
                    "performance" -> PerformancePanel(activity, engine, diagnostics, th)
                    "network" -> NetworkPanel(activity, engine, th)
                    "androidGames" -> AndroidGameManager(activity, engine, th,
                        close = { panel = null }, hosts = { panel = null; chooseApps = true },
                        cloud = { panel = null; cloudPlay = true })
                    "games" -> GamesPanel(engine, th, onDismiss = { panel = null }, onOpen = { game ->
                        libraryGame = game
                        newTabUrl = game.url; newTabGame = true; newTab = true; panel = null
                    })
                    else -> Column(Modifier.fillMaxWidth().verticalScroll(menuScroll).padding(bottom = 20.dp)) {
                        Row(Modifier.fillMaxWidth().padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(t("Game hub", "ศูนย์เกม"), Modifier.weight(1f), fontWeight = FontWeight.SemiBold,
                                color = colors.primary, fontSize = 18.sp)
                            Text("${visible.size} / ${engine.tabs.size} " + t("screens", "จอ"), color = colors.onSurfaceVariant)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            HubAction(Icons.Default.GridView, t("Split view", "แบ่งหน้าจอ"), Modifier.weight(1f)) { panel = null; splitPicker = true }
                            HubAction(Icons.Default.Dashboard, t("Workspaces","ชุดหน้าจอ"), Modifier.weight(1f)) { panel = "workspace" }
                        }
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            HubAction(Icons.Default.Settings, t("Settings & updates","ตั้งค่าและอัปเดต"), Modifier.weight(1f)) { panel = "settings" }
                            HubAction(Icons.Default.Person, t("Browser profiles","โปรไฟล์เบราว์เซอร์"), Modifier.weight(1f)) { panel = "profiles" }
                        }
                        MenuHeading(t("Games", "เกม"))
                        MenuRow(Icons.Default.SportsEsports, t("Android Game Manager", "จัดการเกม Android")) {
                            panel = "androidGames"
                        }
                        MenuRow(Icons.Default.Speed, t("Game performance · Single app and reports", "วัดผลเกม · แชร์แอปและส่งออกผล")) {
                            panel = null
                            activity.openGameLab(th)
                        }
                        MenuRow(Icons.Default.Star, t("Games & favorites", "เกมและรายการโปรด")) { panel = "games" }
                        MenuHeading(t("Cloud & sharing", "คลาวด์และการแชร์"))
                        MenuRow(Icons.Default.SportsEsports, t("Play host apps","เล่นแอปบนโฮสต์")) { panel = null; chooseApps = true }
                        MenuRow(Icons.Default.AspectRatio, t("Change screen size","เปลี่ยนขนาดจอ"), selected != null) { panel = null; changingSize = true }
                        MenuRow(Icons.Default.Cast, "Native Cloud", engine.networkReady && engine.settings.network.mode == NetworkMode.SYSTEM) {
                            panel = null
                            nativeCloud = true
                        }
                        MenuRow(Icons.Default.Cloud, t("Cloud Play", "เล่นบนคลาวด์")) {
                            panel = null
                            cloudPlay = true
                        }
                        if (engine.networkReady && engine.settings.network.mode == NetworkMode.SYSTEM && engine.selectedWebsite() != null) {
                            MenuRow(Icons.Default.ScreenShare, t("Share this tab with Wut Gateway", "แชร์แท็บนี้ผ่าน Wut Gateway")) {
                                panel = null
                                chooseAgent = true
                            }
                        }
                        if (selected?.cloud != null || engine.fpsReport.hasSamples()) {
                            MenuRow(Icons.Default.Share, t("Save & share FPS report", "บันทึกและแชร์รายงาน FPS")) {
                                engine.fpsReport.share(activity, th)
                            }
                            Text(t("Last 5 min on this receiver · no sites, codes or screenshots",
                                "ย้อนหลัง 5 นาทีในเครื่องรับ · ไม่มีชื่อเว็บ รหัส หรือภาพหน้าจอ"),
                                fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        CloudHostSwitch(activity, th)
                        MenuHeading(t("Diagnostics", "การตรวจสอบ"))
                        MenuRow(Icons.Default.Security, t("Privacy & Profile Isolation", "ความเป็นส่วนตัวและการแยกโปรไฟล์")) { panel = "privacy" }
                        MenuRow(Icons.Default.Speed, t("Performance monitor", "ตรวจประสิทธิภาพ")) { panel = "performance" }
                        MenuRow(Icons.Default.Wifi, t("Network & connection checks", "เครือข่ายและตรวจการเชื่อมต่อ")) { panel = "network" }
                        MenuRow(Icons.Default.Science, t("Open local test lab", "เปิดเว็บทดสอบในเครื่อง")) { openIndependent(TEST_URL, isGame = false); panel = null }
                        selected?.let { current ->
                            engine.signInStart(current.id)?.takeIf { current.openerTabId == null }?.let { start ->
                                MenuRow(Icons.Default.OpenInBrowser, t("Open game for Google sign-in", "เปิดเกมเพื่อล็อกอิน Google")) {
                                    panel = null
                                    activity.onBrowserSignIn(current.id, start)
                                }
                            }
                        }
                        Text("v${BuildConfig.VERSION_NAME} · Android WebView", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 16.dp))
                    }
                }
            }
        }

        tabMenu?.let { id -> engine.tab(id)?.let { tab ->
            AlertDialog(onDismissRequest = { tabMenu = null }, title = { Text(tab.displayTitle, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                text = { Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text("${tab.cloud?.name ?: "Local"} · ${engine.profiles.find { it.id == tab.profileId }?.name ?: tab.profileId} · ${tab.state}", fontSize = 12.sp)
                    if (tab.cloud != null) Text(t("Tap ☁ in this tab for live connection and quality details.",
                        "แตะ ☁ ในแท็บเพื่อดูสถานะการเชื่อมต่อและคุณภาพภาพ"), fontSize = 12.sp)
                    if (tab.openerTabId != null) Text(t("This website popup shares the session of the tab that opened it.", "หน้าต่างย่อยของเว็บไซต์นี้ใช้เซสชันร่วมกับแท็บที่เปิดมา"), fontSize = 12.sp)
                    MenuRow(Icons.Default.Edit, t("Rename tab", "ตั้งชื่อแท็บ")) { tabName = tab.userTitle.orEmpty(); renamingTab = id; tabMenu = null }
                    MenuRow(Icons.Default.ContentCopy, t("Duplicate into a new profile", "ทำสำเนาในโปรไฟล์ใหม่"), enabled = engine.multiProfileSupported) { engine.duplicateTab(id); tabMenu = null }
                    MenuRow(Icons.Default.PushPin, if (tab.pinned) t("Unpin", "เลิกปักหมุด") else t("Pin tab", "ปักหมุด")) { engine.togglePin(id); tabMenu = null }
                    MenuRow(Icons.Default.VerifiedUser, if (tab.isGame) t("Game session protected", "ป้องกันเซสชันเกมอยู่") else t("Protect as a game tab", "ตั้งเป็นแท็บเกม")) {
                        tabMenu = null
                        if (tab.isGame) confirm = t("Allow automatic management of this tab? It may be suspended or unloaded when resources are scarce.", "อนุญาตให้จัดการแท็บนี้อัตโนมัติหรือไม่? ระบบอาจพักหรือคืนหน่วยความจำเมื่อทรัพยากรไม่พอ") to { engine.toggleGame(id) }
                        else engine.toggleGame(id)
                    }
                    MenuRow(Icons.Default.Bolt, if (tab.keepAlive) t("Allow resource management", "อนุญาตให้จัดการทรัพยากร") else t("Keep running", "คงการทำงาน")) { engine.toggleKeepAlive(id); tabMenu = null }
                    Row { TextButton(onClick = { engine.moveTab(id, -1) }) { Text(t("Move left", "ย้ายซ้าย")) }; TextButton(onClick = { engine.moveTab(id, 1) }) { Text(t("Move right", "ย้ายขวา")) } }
                    MenuRow(if (tab.muted) Icons.Default.VolumeUp else Icons.Default.VolumeOff, if (tab.muted) t("Unmute tab", "เปิดเสียงแท็บ") else t("Mute tab", "ปิดเสียงแท็บ"), enabled = engine.muteSupported) { engine.toggleMute(id); tabMenu = null }
                    Text(t("Playback status: unavailable to this WebView API", "สถานะกำลังเล่นเสียง: API นี้ตรวจไม่ได้"), fontSize = 11.sp)
                    if (id !in engine.visibleIds && tab.cloud == null) {
                        MenuRow(Icons.Default.Pause, t("Suspend tab", "พักแท็บ")) { engine.suspendTab(id); tabMenu = null }
                        MenuRow(Icons.Default.Memory, t("Unload tab…", "คืนหน่วยความจำแท็บ…")) { tabMenu = null; confirm = t("Unload this tab? Returning will reload the page and may disconnect the game.", "คืนหน่วยความจำแท็บนี้หรือไม่? เมื่อกลับมาจะโหลดหน้าใหม่และเกมอาจหลุด") to { engine.unloadTab(id, true) } }
                    }
                    MenuRow(Icons.Default.Close, t("Close tab", "ปิดแท็บ")) { tabMenu = null; activity.closeRequested = id }
                } }, confirmButton = { TextButton(onClick = { tabMenu = null }) { Text(t("Done", "เสร็จ")) } })
        } }
        activity.closeRequested?.let { id ->
            val keepLocal = engine.tab(id)?.let { it.cloud == null && engine.retiresProfile(it) } == true
            LaunchedEffect(id) { if (!keepLocal && engine.closeTab(id)) activity.closeRequested = null }
            if (engine.tab(id) != null) AlertDialog(onDismissRequest = { activity.closeRequested = null }, title = { Text(t("Close this game tab?", "ปิดแท็บเกมนี้หรือไม่?")) },
                text = { Text(if (keepLocal)
                    t("Keep the local profile to reopen it from Profiles. Deleting it removes its saved sign-in and site data.",
                        "เก็บโปรไฟล์ไว้เพื่อเปิดใหม่จากเมนูโปรไฟล์ ถ้าลบโปรไฟล์ ข้อมูลเข้าสู่ระบบและข้อมูลเว็บไซต์จะถูกลบด้วย")
                    else if (engine.tab(id)?.let(engine::retiresProfile) == true)
                    t("Closing removes this tab’s profile and sign-in data from Wut. Your website account remains active.",
                        "ปิดแล้วจะลบโปรไฟล์และข้อมูลเข้าสู่ระบบของแท็บนี้ออกจาก Wut บัญชีบนเว็บไซต์ยังคงอยู่")
                    else t("Close this tab and keep the shared profile?", "ปิดแท็บนี้และเก็บโปรไฟล์ที่ใช้ร่วมกันไว้หรือไม่")) },
                confirmButton = {
                    Column {
                        if (keepLocal) Button(onClick = { engine.detachTab(id); activity.closeRequested = null }) {
                            Text(t("Close and keep profile", "ปิดและเก็บโปรไฟล์"))
                        }
                        TextButton(onClick = { engine.closeTab(id, true); activity.closeRequested = null }) {
                            Text(if (keepLocal) t("Delete profile and close", "ลบโปรไฟล์แล้วปิด") else t("Close tab", "ปิดแท็บ"))
                        }
                    }
                },
                dismissButton = { TextButton(onClick = { activity.closeRequested = null }) { Text(t("Keep playing", "เล่นต่อ")) } })
        }
        if (newTab) NewTabDialog(engine, th, newTabUrl, newTabGame, libraryGame, ::playApp, forgetApps = { host ->
            appTabs.removeAll { it.host.target.id == host }
            if (activeApp?.host?.target?.id == host) activeApp = null
            saveApps()
        }, onDismiss = {
            libraryGame = null
            newTab = false
            newTabUrl = ""
            newTabGame = false
        })
        renamingTab?.let { id ->
            AlertDialog(onDismissRequest = { renamingTab = null }, title = { Text(t("Rename tab", "ตั้งชื่อแท็บ")) },
                text = { Column {
                    WutTextField(th, tabName, { tabName = it.take(120) }, singleLine = true,
                        label = { Text(t("Tab name", "ชื่อแท็บ")) }, modifier = Modifier.fillMaxWidth())
                    Text(t("Leave blank to use the website title. This name does not change your website account or profile.", "เว้นว่างเพื่อใช้ชื่อจากเว็บไซต์ ชื่อนี้ไม่เปลี่ยนบัญชีเว็บไซต์หรือโปรไฟล์"), fontSize = 12.sp)
                } },
                confirmButton = { TextButton(onClick = { if (engine.renameTab(id, tabName)) renamingTab = null }) { Text(t("Save", "บันทึก")) } },
                dismissButton = { TextButton(onClick = { renamingTab = null }) { Text(t("Cancel", "ยกเลิก")) } })
        }
        if (splitPicker) SplitPicker(engine, th, onDismiss = { splitPicker = false },
            onWorkspace = { splitPicker = false; panel = "workspace" })
        chooserSlot?.let { slot ->
            AlertDialog(onDismissRequest = { chooserSlot = null }, title = { Text(t("Choose a tab", "เลือกแท็บ")) }, text = {
                LazyColumn { items(engine.tabs, key = { it.id }) { tab ->
                    ListItem(headlineContent = { Text(tab.displayTitle) }, supportingContent = { Text(engine.profiles.find { it.id == tab.profileId }?.name ?: tab.profileId) }, modifier = Modifier.clickable {
                        val ids = engine.visibleIds.toMutableList()
                        val other = ids.indexOf(tab.id)
                        if (other >= 0 && other != slot) { val previous = ids.getOrNull(slot); if (previous != null) ids[other] = previous }
                        if (slot < ids.size) ids[slot] = tab.id
                        engine.setVisibleTabs(ids); chooserSlot = null
                    })
                } }
            }, confirmButton = { TextButton(onClick = { chooserSlot = null }) { Text(t("Cancel", "ยกเลิก")) } })
        }
        confirm?.let { (message, action) -> AlertDialog(onDismissRequest = { confirm = null }, title = { Text(t("Please confirm", "ยืนยันการดำเนินการ")) }, text = { Text(message) },
            confirmButton = { TextButton(onClick = { confirm = null; action() }) { Text(t("Continue", "ดำเนินการ")) } }, dismissButton = { TextButton(onClick = { confirm = null }) { Text(t("Cancel", "ยกเลิก")) } }) }
    }
}

@Composable
private fun TabStrip(engine: BrowserEngine, th: Boolean, reducedEffects: Boolean,
                     apps: List<SharedAppTab>, selectedApp: SharedAppTab?, onApp: (SharedAppTab?) -> Unit,
                     menu: () -> Unit, split: () -> Unit, onLongPress: (String) -> Unit,
                     onAdd: () -> Unit, onExit: (() -> Unit)? = null) {
    val list = rememberLazyListState()
    val index = if (selectedApp == null) engine.tabs.indexOfFirst { it.id == engine.selectedId }
        else engine.tabs.size + apps.indexOfFirst { it.id == selectedApp.id }
    LaunchedEffect(index, engine.selectedId, selectedApp?.id) {
        val layout = list.layoutInfo
        if (index >= 0 && layout.visibleItemsInfo.none {
                it.index == index && it.offset >= layout.viewportStartOffset && it.offset + it.size <= layout.viewportEndOffset
            }) list.scrollToItem(index)
    }
    val colors = MaterialTheme.colorScheme
    val wide = LocalConfiguration.current.screenWidthDp >= 600
    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface), verticalAlignment = Alignment.CenterVertically) {
        if (wide && onExit == null) IconButton(menu, Modifier.size(44.dp)) {
            Icon(Icons.Default.Menu, if (th) "เมนู" else "Menu", tint = colors.primary)
        }
        LazyRow(Modifier.weight(1f).height(48.dp), state = list, horizontalArrangement = Arrangement.spacedBy(5.dp), contentPadding = PaddingValues(horizontal = 6.dp, vertical = 2.dp)) {
            itemsIndexed(engine.tabs, key = { _, tab -> tab.id }) { slot, tab ->
                val profile = engine.profiles.find { it.id == tab.profileId }
                val active = selectedApp == null && tab.id == engine.selectedId
                Row(Modifier.widthIn(min = 124.dp, max = if (onExit != null) 156.dp else 212.dp).fillMaxHeight().clip(RoundedCornerShape(10.dp))
                    .background(if (active) colors.primaryContainer else colors.background)
                    .then(if (active) Modifier.border(1.dp, colors.primary, RoundedCornerShape(10.dp)) else Modifier)
                    .combinedClickable(onClick = { onApp(null); engine.selectTab(tab.id) }, onLongClick = { onLongPress(tab.id) }).padding(horizontal = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                    ScreenNumber(slot + 1, active)
                    Spacer(Modifier.width(5.dp))
                    Box(Modifier.size(5.dp).background(Color(profile?.colorArgb ?: 0xFF52F2CA), CircleShape))
                    Spacer(Modifier.width(6.dp))
                    if (tab.pinned) Icon(Icons.Default.PushPin, if (th) "ปักหมุด" else "Pinned", Modifier.size(12.dp))
                    Column(Modifier.weight(1f, fill = false)) {
                        Text(tab.displayTitle.ifEmpty { "Wut" }, fontSize = 13.sp, lineHeight = 17.sp, fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("${tab.cloud?.let { "☁ " + it.name } ?: "Local"} · ${profile?.name ?: tab.profileId}",
                            fontSize = 10.sp, lineHeight = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (tab.progress in 1..99) {
                        if (reducedEffects) Text("${tab.progress}%", fontSize = 9.sp, modifier = Modifier.padding(start = 4.dp))
                        else CircularProgressIndicator(Modifier.padding(start = 5.dp).size(12.dp), strokeWidth = 1.5.dp)
                    }
                    if (tab.isGame) Icon(Icons.Default.VerifiedUser, if (th) "ป้องกันเซสชันเกม" else "Protected game session", Modifier.padding(start = 3.dp).size(12.dp))
                    if (tab.muted && engine.muteSupported) Icon(Icons.Default.VolumeOff, if (th) "ปิดเสียง" else "Muted", Modifier.padding(start = 4.dp).size(13.dp))
                    if (tab.state == TabLifecycle.Disconnected) Icon(Icons.Default.ErrorOutline, if (th) "มีปัญหา" else "Disconnected", Modifier.size(14.dp), tint = MaterialTheme.colorScheme.error)
                    if (tab.keepAlive) Icon(Icons.Default.Bolt, if (th) "คงการทำงาน" else "Keep running", Modifier.size(12.dp), tint = MaterialTheme.colorScheme.secondary)
                }
            }
            items(apps, key = { it.id }) { tab ->
                val active = tab.id == selectedApp?.id
                Column(Modifier.widthIn(min = 110.dp, max = 190.dp).fillMaxHeight().clip(RoundedCornerShape(10.dp))
                    .background(if (active) colors.primaryContainer else colors.background)
                    .then(if (active) Modifier.border(1.dp, colors.primary, RoundedCornerShape(10.dp)) else Modifier)
                    .clickable { onApp(tab) }.padding(horizontal=10.dp), verticalArrangement=Arrangement.Center) {
                    Text(tab.title, fontSize=12.sp, lineHeight=16.sp, maxLines=1, overflow=TextOverflow.Ellipsis)
                    Text("☁ " + tab.host.target.name, fontSize=10.sp, lineHeight=12.sp, maxLines=1, overflow=TextOverflow.Ellipsis)
                }
            }
        }
        if (onExit == null && engine.tabs.size > 1) {
            FilledTonalButton(onClick = { onApp(null); engine.showAllScreens() },
                shape = RoundedCornerShape(10.dp), contentPadding = PaddingValues(horizontal = 9.dp)) {
                Icon(Icons.Default.GridView, if (th) "แสดงทุกจอ" else "Show all screens", Modifier.size(18.dp))
                Spacer(Modifier.width(4.dp))
                Text((if (wide) (if (th) "ทุกจอ " else "All ") else "") + engine.tabs.size)
            }
        }
        if (onExit == null) IconButton({ onApp(null); split() }, Modifier.size(44.dp)) {
            Icon(Icons.Default.VerticalSplit, if (th) "แบ่งหน้าจอ" else "Split view", tint = colors.primary)
        }
        FilledIconButton(onClick = onAdd, modifier = Modifier.size(42.dp).padding(2.dp), shape = RoundedCornerShape(10.dp)) { Icon(Icons.Default.Add, if (th) "แท็บใหม่" else "New tab") }
        if (onExit != null) IconButton(onClick = onExit, Modifier.size(44.dp)) {
            Icon(Icons.Default.CloseFullscreen, if (th) "ออกจากเต็มจอ" else "Exit full screen")
        }
    }
}

// A stable viewport keeps menu navigation and changes in content height from moving
// the sheet. Only the content scrolls. The browser behind the sheet keeps its bounds.
@Composable
internal fun BrowserMenuSheet(
    title: String, th: Boolean, nested: Boolean, back: () -> Unit, close: () -> Unit,
    content: @Composable () -> Unit
) {
    ModalBottomSheet(onDismissRequest = close,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        sheetGesturesEnabled = false, dragHandle = null,
        containerColor = MaterialTheme.colorScheme.surface) {
        BackHandler(enabled = nested, onBack = back)
        Column(Modifier.fillMaxWidth().fillMaxHeight(.92f)) {
            Box(Modifier.fillMaxWidth().height(3.dp).background(MaterialTheme.colorScheme.primary))
            Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 8.dp),
                verticalAlignment = Alignment.CenterVertically) {
                if (nested) IconButton(onClick = back) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, if (th) "กลับไปเมนู" else "Back to menu")
                }
                Text(title, Modifier.weight(1f).padding(start = if (nested) 0.dp else 12.dp),
                    fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleLarge,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                IconButton(onClick = close) { Icon(Icons.Default.Close, if (th) "ปิด" else "Close") }
            }
            HorizontalDivider()
            // Disable Android edge stretch here only, including the scrollable subpanels.
            CompositionLocalProvider(LocalOverscrollFactory provides null) {
                Box(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 16.dp)) { content() }
            }
        }
    }
}

@Composable
private fun MenuHeading(text: String) {
    Text(text, Modifier.padding(start = 4.dp, top = 18.dp, bottom = 6.dp), fontWeight = FontWeight.Bold,
        style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
}

@Composable private fun MenuRow(icon: ImageVector, title: String, enabled: Boolean = true, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp).heightIn(min = 52.dp).clip(RoundedCornerShape(12.dp))
        .background(MaterialTheme.colorScheme.surfaceContainerLow).clickable(enabled = enabled, onClick = onClick).padding(vertical = 10.dp, horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, Modifier.size(36.dp).background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(10.dp)).padding(7.dp),
            tint = if (enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface.copy(alpha = .3f))
        Spacer(Modifier.width(14.dp)); Text(title, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurface.copy(alpha = if (enabled) 1f else .4f))
    }
}

@Composable
private fun SplitContent(engine: BrowserEngine, ids: List<String>, review: String?, th: Boolean, gaming: Boolean,
    gameSizes: Map<String, HostViewport>, onHeader: (String, Rect) -> Unit,
    onReviewTouch: () -> Unit, onChoose: (Int) -> Unit, onExpand: (String) -> Unit) {
    val context = LocalContext.current
    val sizes = ids.associateWith { id ->
        val tab = engine.tab(id)
        if (tab == null || tab.cloud != null) null else gameSizes[id] ?: remember(id, tab.url) {
            val choice = context.getSharedPreferences("host-setup", 0).getString("size-$id", null)
            HostViewport.presets.find { "${it.width}x${it.height}" == choice }
                ?: HostViewport.game.takeIf { isKnownGameUrl(tab.url) }
        }
    }
    val portrait = ids.size > 4 && sizes.values.all { it != null && it.height > it.width }
    val aspect = if (portrait) sizes.values.filterNotNull().minOf { it.width.toFloat() / it.height } else null
    PaneGrid(ids, review, engine.splitRatio, engine.rowRatio, { engine.splitRatio = it }, { engine.rowRatio = it },
        gameAspect = aspect, headers = !gaming) { id ->
        WebPane(engine, id, th, !gaming && ids.size > 1 && review != id, review == id, sizes[id],
            { onHeader(id, it) }, { onChoose(ids.indexOf(id)) }, { onExpand(id) }, onReviewTouch)
    }
}

/** Change placement, not the AndroidView parent. Keep the other panes measured during manual review. */
@Composable
internal fun PaneGrid(ids: List<String>, review: String?, ratio: Float, rowRatio: Float,
    setRatio: (Float) -> Unit, setRows: (Float) -> Unit, gameAspect: Float? = null,
    headers: Boolean = true, pane: @Composable (String) -> Unit) {
    BoxWithConstraints(Modifier.fillMaxSize().clipToBounds()) {
        val w = constraints.maxWidth
        val h = constraints.maxHeight
        val n = ids.size
        val landscape = w > h
        val vertical = n == 4 || n == 2 && landscape
        val horizontal = n == 4 || n == 2 && !landscape
        val density = LocalDensity.current
        val gap = with(density) { 12.dp.roundToPx() }
        val dx = if (vertical) minOf(w, gap) else 0
        val dy = if (horizontal) minOf(h, gap) else 0
        val x = ((w - dx) * ratio).roundToInt()
        val y = ((h - dy) * (if (n == 4) rowRatio else ratio)).roundToInt()
        // Fit the largest complete game, accounting for the header on every row.
        // A 360 × 520 dp grid of seven phones fits 4 + 3 instead of 3 + 3 + 1.
        val adaptive = gameAspect != null && n > 4
        val columns = if (adaptive) {
            val header = if (headers) with(density) { PaneHeaderHeight.roundToPx() } else 0
            val limit = if (headers) with(density) { w / 90.dp.roundToPx() }.coerceIn(1, n) else n
            (1..limit).maxBy { cols ->
                val rows = (n + cols - 1) / cols
                minOf(w.toFloat() / cols, (h.toFloat() / rows - header) * requireNotNull(gameAspect))
            }
        } else if (n == 4) 2 else if (n == 2) (if (landscape) 2 else 1)
            else kotlin.math.ceil(kotlin.math.sqrt(n * if (landscape) 1.5 else 0.7)).toInt().coerceAtLeast(1)
        val rows = (n + columns - 1) / columns
        val reviewing = review in ids
        Layout(modifier = Modifier.fillMaxSize(), content = {
            ids.forEach { id -> key(id) { Box(Modifier.clipToBounds()) { pane(id) } } }
            if (!reviewing && vertical) SplitHandle(true) { setRatio((ratio + it / (w - dx).coerceAtLeast(1)).coerceIn(.2f,.8f)) }
            if (!reviewing && horizontal) SplitHandle(false) {
                val delta = it / (h - dy).coerceAtLeast(1)
                if (n == 4) setRows((rowRatio + delta).coerceIn(.2f,.8f))
                else setRatio((ratio + delta).coerceIn(.2f,.8f))
            }
        }) { children, _ ->
            val positions = ids.mapIndexed { i, id ->
                // Distribute spare slots across game rows, preserving tab order.
                val r = if (adaptive) i * rows / n else i / columns
                fun start(row: Int) = if (adaptive) (row * n + rows - 1) / rows else minOf(row * columns, n)
                val c = i - start(r)
                val count = start(r + 1) - start(r)
                val left = if (vertical && c > 0) x + dx else w * c / count
                val top = if (horizontal && r > 0) y + dy else h * r / rows
                val right = if (vertical && c == 0) x else w * (c + 1) / count
                val bottom = if (horizontal && r == 0) y else h * (r + 1) / rows
                // Only the chosen pane expands. The other pages retain their measured sizes.
                if (id == review) Triple(children[i].measure(Constraints.fixed(w, h)), 0, 0)
                else Triple(children[i].measure(Constraints.fixed(right - left, bottom - top)), if (reviewing) w else left, top)
            }
            val vx = if (vertical && !reviewing) children[n].measure(Constraints.fixed(dx,h)) else null
            val hy = if (horizontal && !reviewing) children.last().measure(Constraints.fixed(w,dy)) else null
            layout(w,h) {
                positions.forEach { (view, l, t) -> view.place(l, t) }
                vx?.place(x,0)
                hy?.place(0,y)
            }
        }
    }
}

@Composable private fun SplitHandle(vertical: Boolean, onDrag: (Float) -> Unit) {
    val latest by rememberUpdatedState(onDrag)
    Box((if (vertical) Modifier.width(12.dp).fillMaxHeight() else Modifier.height(12.dp).fillMaxWidth())
        .background(MaterialTheme.colorScheme.surfaceVariant).pointerInput(vertical) { detectDragGestures { change, delta -> change.consume(); latest(if (vertical) delta.x else delta.y) } }, contentAlignment = Alignment.Center) {
        Box((if (vertical) Modifier.width(3.dp).height(28.dp) else Modifier.height(3.dp).width(28.dp)).background(MaterialTheme.colorScheme.primary, CircleShape))
    }
}

/** Keep loading chrome out of the measured viewport, including on a single screen. */
@Composable
internal fun PaneSurface(split: Boolean, progress: Int, page: (android.content.Context) -> android.view.View?,
    onDown: () -> Unit, gameSize: HostViewport? = null) {
    val down by rememberUpdatedState(onDown)
    Box(Modifier.fillMaxSize()) {
        AndroidView(factory = { PaneFrame(it) }, modifier = Modifier.fillMaxSize(), onReset = null, update = { frame ->
            frame.split = split
            frame.gameSize = gameSize
            val view = page(frame.context)
            if (view != null && view.parent !== frame) {
                (view.parent as? ViewGroup)?.removeView(view)
                frame.removeAllViews()
                frame.addView(view, FrameLayout.LayoutParams(-1, -1))
                view.setOnTouchListener { _, event ->
                    if (event.actionMasked == MotionEvent.ACTION_DOWN) down()
                    false
                }
            } else if (view == null && frame.childCount > 0) frame.removeAllViews()
        }, onRelease = { frame -> frame.removeAllViews() })
        if (progress in 1..99) LinearProgressIndicator(progress = { progress / 100f }, Modifier.fillMaxWidth().height(2.dp))
    }
}

@Composable private fun WebPane(engine: BrowserEngine, id: String, th: Boolean, header: Boolean, enlarged: Boolean,
    gameSize: HostViewport?, onHeader: (Rect) -> Unit, onChoose: () -> Unit, onExpand: () -> Unit, onReviewTouch: () -> Unit) {
    val tab = engine.tab(id) ?: return
    val active = engine.selectedId == id
    val pending = id in engine.pendingTabIds
    val failedSave = id in engine.failedPendingTabIds
    val operation = engine.profileOperationStates[tab.profileId]
    val profileSupported = engine.profiles.any { it.id == tab.profileId } &&
        (tab.profileId == DEFAULT_PROFILE || engine.multiProfileSupported)
    Column(Modifier.fillMaxSize().then(if (header) Modifier.border(if (active) 2.dp else 1.dp, if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant) else Modifier)) {
        if (header) Row(Modifier.fillMaxWidth().height(PaneHeaderHeight)
            .onGloballyPositioned { onHeader(it.boundsInRoot()) }.background(if (active) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface).clickable { engine.selectTab(id) }.padding(start = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            ScreenNumber(engine.tabs.indexOfFirst { it.id == id } + 1, active)
            Text(tab.displayTitle, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 8.dp))
            IconButton(onClick = onChoose, Modifier.size(30.dp)) { Icon(Icons.Default.SwapHoriz, if (th) "เลือกแท็บ" else "Choose tab", Modifier.size(17.dp)) }
            IconButton(onClick = onExpand, Modifier.size(30.dp)) { Icon(Icons.Default.OpenInFull, if (th) "ขยาย" else "Expand", Modifier.size(16.dp)) }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            PaneSurface(engine.visibleIds.size > 1, tab.progress, { engine.webView(id) }, onDown = {
                engine.cancelRoomGesture()
                if (enlarged) onReviewTouch()
                if (engine.selectedId != id) engine.selectTab(id)
            }, gameSize = gameSize)
            if (operation != null) Surface(Modifier.align(Alignment.Center).padding(20.dp), shape = RoundedCornerShape(16.dp)) {
                Column(Modifier.padding(20.dp)) {
                    Text(operation.profileName, fontWeight = FontWeight.SemiBold)
                    ProfileOperationNotice(engine, operation, th)
                }
            } else if (tab.url == BLANK_PAGE && tab.openerTabId == null && tab.error == null && !failedSave) {
                // Blank local tabs need neither a renderer nor a restore prompt.
            } else if (pending || (tab.state == TabLifecycle.Unloaded && tab.error == null)) Surface(Modifier.align(Alignment.Center).padding(20.dp), shape = RoundedCornerShape(16.dp)) {
                Column(Modifier.padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(Icons.Default.Memory, null, Modifier.size(32.dp), tint = MaterialTheme.colorScheme.primary)
                    Text(if (failedSave) { if (th) "ยังบันทึกโปรไฟล์ของแท็บไม่สำเร็จ" else "The tab's profile could not be saved" }
                        else if (pending) { if (th) "กำลังบันทึกโปรไฟล์ของแท็บ…" else "Saving the tab's profile…" }
                        else if (id in engine.restoringTabIds) { if (th) "กำลังกู้คืนแท็บ…" else "Restoring tab…" }
                        else if (th) "แท็บนี้ยังไม่ใช้ WebView" else "This tab has no resident WebView", fontWeight = FontWeight.SemiBold)
                    Text(if (pending) { if (th) "ต้องบันทึกความสัมพันธ์ของแท็บกับโปรไฟล์ให้สำเร็จก่อนเปิดเว็บไซต์" else "The tab and its profile must be saved before the website can open." }
                        else if (!profileSupported) { if (th) "โปรไฟล์นี้ต้องใช้ WebView ที่รองรับ Multi-Profile ข้อมูลเดิมยังเก็บอยู่" else "This profile needs a WebView with Multi-Profile support. Its existing data is retained." }
                        else if (!engine.networkReady) { if (th) "เปิดเมนูเครือข่ายเพื่อตรวจการตั้งค่าก่อนโหลด" else "Review Network settings before loading." }
                        else engine.deferredTabs[id]?.let { resourceReason(it, th) } ?: if (th) "เก็บรายการแท็บไว้แล้ว กดโหลดเมื่อพร้อม" else "The tab is saved. Load it when ready.", fontSize = 12.sp, modifier = Modifier.padding(vertical = 12.dp))
                    Button(onClick = { engine.loadDeferredTab(id) }, enabled = profileSupported &&
                        (failedSave || (!pending && engine.networkReady && id !in engine.restoringTabIds))) {
                        Text(if (failedSave) { if (th) "ลองบันทึกแท็บอีกครั้ง" else "Retry saving tab" } else if (th) "โหลดแท็บนี้" else "Load this tab")
                    }
                }
            }
            if (!pending && operation == null && (tab.state == TabLifecycle.Disconnected || tab.error != null)) Surface(Modifier.align(Alignment.TopCenter).padding(8.dp), shape = RoundedCornerShape(12.dp), tonalElevation = if (engine.resourceGuidance.reduceBrowserEffects) 0.dp else 6.dp) {
                Column(Modifier.padding(12.dp)) {
                    Text(tab.error ?: if (th) "การเชื่อมต่อมีปัญหา" else "Disconnected", fontSize = 12.sp)
                    TextButton(onClick = { engine.recoverTab(id) }, enabled = profileSupported && engine.networkReady) { Text(if (th) "ลองใหม่ / กู้คืน" else "Retry / recover") }
                }
            }
        }
    }
}

@Composable
private fun FullscreenOptions(th: Boolean, selected: FullscreenMode?, choose: (FullscreenMode) -> Unit) {
    FullscreenMode.entries.forEach { mode ->
        if (selected == null && mode == FullscreenMode.ASK) return@forEach
        val label = when (mode) {
            FullscreenMode.ASK -> if (th) "ถามทุกครั้ง" else "Ask every time"
            FullscreenMode.PLAIN -> if (th) "เต็มจอปกติ" else "Full screen"
            FullscreenMode.WITH_TABS -> if (th) "เต็มจอพร้อมแถบแท็บ" else "Full screen with tabs"
            FullscreenMode.FLOATING -> if (th) "เต็มจอพร้อมปุ่มลอยสลับแท็บ" else "Floating full screen"
        }
        if (selected != null) {
            Row(Modifier.fillMaxWidth().clickable { choose(mode) }.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected == mode, onClick = null, modifier = Modifier.padding(horizontal = 12.dp))
                Text(label)
            }
        } else MenuRow(if (mode == FullscreenMode.PLAIN) Icons.Default.Fullscreen else Icons.Default.Tab, label) { choose(mode) }
    }
}

@Composable
private fun FullscreenPicker(activity: MainActivity, th: Boolean) {
    var save by remember { mutableStateOf(false) }
    AlertDialog(onDismissRequest = activity::leaveFullscreen,
        title = { Text(if (th) "เลือกโหมดเต็มจอ" else "Choose full screen mode") },
        text = { Column(Modifier.verticalScroll(rememberScrollState())) {
            FullscreenOptions(th, null) { activity.chooseFullscreen(it, save) }
            HorizontalDivider()
            Toggle(if (th) "จำตัวเลือกนี้" else "Remember my choice", save) { save = it }
        } },
        confirmButton = { TextButton(onClick = activity::leaveFullscreen) { Text(if (th) "ยกเลิก" else "Cancel") } })
}

@Composable private fun FloatingControl(activity: MainActivity, th: Boolean, deckHeight: Int) {
    val floating = activity.floatingTabs
    val prefs = remember { activity.getSharedPreferences("wut-overlay", 0) }
    var x by rememberSaveable(floating) { mutableFloatStateOf(if (floating) prefs.getFloat("x", .04f) else .04f) }
    var y by rememberSaveable(floating) { mutableFloatStateOf(if (floating) prefs.getFloat("y", .04f) else .04f) }
    val density = LocalDensity.current
    BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding()) {
        val maximumX = with(density) { (maxWidth - 44.dp).toPx() }.coerceAtLeast(0f)
        val maximumY = (with(density) { (maxHeight - 44.dp).toPx() } - deckHeight).coerceAtLeast(0f)
        val index = activity.engine.tabs.indexOfFirst { it.id == activity.engine.selectedId } + 1
        val description = if (th) "แท็บถัดไป" else "Next tab"
        Surface(Modifier.offset { IntOffset((x * maximumX).roundToInt(), (y * maximumY).roundToInt()) }.size(44.dp)
            .pointerInput(maximumX, maximumY, floating) {
                detectDragGestures(onDragEnd = {
                    if (floating) prefs.edit().putFloat("x", x).putFloat("y", y).apply()
                }) { change, delta ->
                    change.consume()
                    if (maximumX > 0f) x = (x + delta.x / maximumX).coerceIn(0f, 1f)
                    if (maximumY > 0f) y = (y + delta.y / maximumY).coerceIn(0f, 1f)
                }
            },
            shape = CircleShape, color = Color(0xEE101A29), border = BorderStroke(1.dp, SwitcherAccent)) {
            // Keep the name and the click on one leaf. A merging parent
            // with a separate Text child exposes a non-actionable virtual label.
            Text(if (floating) index.toString() else "W",
                modifier = Modifier.fillMaxSize()
                    .combinedClickable(role = Role.Button, onLongClick = { activity.leaveFullscreen() }) {
                        if (floating) activity.switchTab(1) else activity.leaveFullscreen()
                    }
                    .semantics { if (floating) contentDescription = description }
                    .wrapContentSize(Alignment.Center),
                color = SwitcherAccent, fontWeight = FontWeight.Black, fontSize = 19.sp)
        }
        if (floating) return@BoxWithConstraints
        var drag by remember { mutableFloatStateOf(0f) }
        Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 8.dp).width(100.dp).height(18.dp)
            .pointerInput(Unit) { detectHorizontalDragGestures(onDragStart = { drag=0f }, onDragEnd = { if (kotlin.math.abs(drag)>35) activity.switchTab(if (drag>0) -1 else 1) }) { change, amount -> change.consume(); drag += amount } }, contentAlignment = Alignment.Center) {
            Box(Modifier.width(42.dp).height(3.dp).background(SwitcherAccent.copy(alpha=.65f), CircleShape))
        }
    }
}

@Composable private fun NewTabDialog(engine: BrowserEngine, th: Boolean, initialUrl: String, initialGame: Boolean, libraryGame: Favorite?, playApp: (SharedAppTab) -> Unit, forgetApps: (String) -> Unit, onDismiss: () -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    var url by remember { mutableStateOf(initialUrl) }
    var machine by remember { mutableStateOf<CloudTarget?>(null) }
    var machines by remember { mutableStateOf<List<CloudMachine>?>(null) }
    var fetched by remember { mutableStateOf(false) }
    val available = engine.cloudSupported
    val scope = rememberCoroutineScope()
    var renaming by remember { mutableStateOf<String?>(null) }
    var alias by remember { mutableStateOf("") }
    var storageFailed by remember { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }
    LaunchedEffect(available, refresh) {
        if (!available) { machines = null; return@LaunchedEffect }
        while (true) {
            try {
                machines = engine.cloudDirectory.discover()
                storageFailed = false
            } catch (e: DirectFailure) {
                storageFailed = true
                dev.wut.browser.engine.CloudDiagnostics.record(e.issue)
            }
            fetched = true
            delay(15_000)
        }
    }
    var game by remember { mutableStateOf(initialGame) }
    var background by remember { mutableStateOf(false) }
    var connectNative by remember { mutableStateOf(false) }
    if (connectNative) NativeAddress(engine, th, { connectNative = false }, onDismiss)
    val blank = machine == null && libraryGame == null && url.isBlank()
    val validUrl = blank || UrlPolicy.normalize(url) != null
    val selected = machine
    val profileAvailable = engine.multiProfileSupported && (selected == null ||
        (available && machines?.any { it.available && (selected == CloudTarget.Auto || selected.id == it.target.id) } == true))
    AlertDialog(onDismissRequest = onDismiss, title = { Text(t("New tab", "แท็บใหม่")) }, text = { Column(Modifier.verticalScroll(rememberScrollState())) {
        if (libraryGame == null) Button({
            if (engine.addTab(WOLVESVILLE_URL, isGame = true, select = !background, cloud = selected).isNotBlank()) onDismiss()
        }, Modifier.fillMaxWidth(), enabled = profileAvailable) {
            Text(t("Play Wolvesville", "เล่น Wolvesville") + " · " + (selected?.name ?: "Local"))
        }
        if (libraryGame == null) OutlinedButton(onClick = { connectNative = true },
            modifier = Modifier.fillMaxWidth(), enabled = engine.multiProfileSupported) {
            Text(t("Connect to Android host · Local", "เชื่อมต่อโฮสต์ Android · Local"))
        }
        if (available) machines.orEmpty().filter { it.issue == null && it.appShare != null }.forEach { host ->
            key(host.target.id, host.deviceCode) { SharedAppReceiver(engine.cloudDirectory.direct, host, th, { onDismiss(); playApp(it) }) }
        }
        WutTextField(th, url, { url = it }, enabled = libraryGame == null, label = { Text("HTTPS URL") }, singleLine = true,
            isError = url.isNotBlank() && !validUrl, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
        if (libraryGame == null) Toggle(t("Game tab · protect from automatic suspension", "แท็บเกม · ป้องกันการพักอัตโนมัติ"), game) { game = it }
        Toggle(t("Add to tab list without loading", "เพิ่มรายการไว้ก่อน ยังไม่โหลด"), background) { background = it }
        Spacer(Modifier.height(10.dp))
        Text(t("New independent profile", "โปรไฟล์อิสระใหม่"), fontWeight = FontWeight.SemiBold)
        Text(if (engine.multiProfileSupported)
            t("Each tab starts with separate website data and its own session.", "ทุกแท็บมีข้อมูลเว็บไซต์และเซสชันของตัวเอง")
        else t("Update Android System WebView to create new independent tabs.", "อัปเดต Android System WebView เพื่อสร้างแท็บใหม่ที่มีโปรไฟล์อิสระ"), fontSize = 12.sp)
        @Composable fun source(target: CloudTarget?, label: String, enabled: Boolean, details: String = "") {
            val picked = selected?.id == target?.id
            val palette = MaterialTheme.colorScheme
            Row(Modifier.fillMaxWidth().padding(vertical = 3.dp).clip(RoundedCornerShape(12.dp))
                .background(if (picked) palette.primaryContainer else palette.surfaceVariant)
                .border(1.dp, if (picked) palette.primary else palette.outlineVariant, RoundedCornerShape(12.dp))
                .clickable(enabled = enabled) { machine = target }.padding(end = 8.dp),
                verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected?.id == target?.id, { machine = target }, enabled = enabled)
                Column {
                    Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (details.isNotEmpty()) Text(details, fontSize = 11.sp)
                }
            }
        }
        source(null, t("Local · This device", "Local · เครื่องนี้"), engine.multiProfileSupported)
        source(CloudTarget.Auto, "Auto Cloud", available && machines.orEmpty().any { it.available })
        val explanation = when {
            !available -> t("Cloud requires an updated WebView and system network mode.", "คลาวด์ต้องใช้ WebView รุ่นใหม่และโหมดเครือข่ายระบบ")
            !fetched -> t("Finding hosts…", "กำลังค้นหาเครื่อง…")
            engine.cloudDirectory.origins.isEmpty() && machines.isNullOrEmpty() ->
                t("Paste a connection code from your Cloud Host below.", "วางรหัสเชื่อมต่อจาก Cloud Host ของคุณด้านล่าง")
            machines == null -> t("Gateway unreachable", "ติดต่อเกตเวย์ไม่ได้")
            machines.orEmpty().isNotEmpty() && machines.orEmpty().all { it.issue != null } ->
                t("Saved hosts are unreachable", "ติดต่อเครื่องที่บันทึกไว้ไม่ได้")
            machines.isNullOrEmpty() -> t("No hosts online", "ไม่มีเครื่องออนไลน์")
            machines.orEmpty().none { it.available } -> t("All hosts busy", "เครื่องเต็มทุกเครื่อง")
            else -> null
        }
        if (explanation != null) Text(explanation, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        machines.orEmpty().forEach { host ->
            val status = when {
                !host.direct -> ""
                host.issue != null -> host.issue.message(th)
                host.available -> t("Ready", "พร้อมใช้งาน")
                else -> t("Full", "เต็ม")
            }
            source(host.target, "☁ " + host.target.name, available && host.available,
                listOf(status, host.details).filter { it.isNotBlank() }.joinToString(" · "))
            if (available && host.issue == null && host.appShare != null) {
                key(host.target.id, host.deviceCode) {
                    if (host.gameScreens) GameScreenReceiver(engine.cloudDirectory.direct, host, th)
                }
            }
            if (host.canUpdate) {
                var confirm by remember(host.target.id) { mutableStateOf(false) }
                var requestFailed by remember(host.target.id) { mutableStateOf(false) }
                TextButton(enabled = available, onClick = { confirm = true }) {
                    Text(t("Update Cloud Host", "อัปเดต Cloud Host"))
                }
                if (requestFailed) Text(t("Host busy or unavailable. Refresh to retry.", "เครื่องไม่ว่างหรือออฟไลน์ โปรดรีเฟรชแล้วลองอีกครั้ง"))
                if (confirm) AlertDialog(onDismissRequest = { confirm = false },
                    title = { Text(host.target.name) },
                    text = { Text(t("Check Stable and restart this host if a verified update is available?",
                        "ตรวจรุ่น Stable และรีสตาร์ตเครื่องนี้หากมีอัปเดตที่ตรวจสอบแล้วหรือไม่")) },
                    confirmButton = { TextButton(onClick = {
                        confirm = false
                        scope.launch {
                            requestFailed = runCatching { engine.cloudDirectory.direct.requestUpdate(host.target.id) }.isFailure
                            refresh++
                        }
                    }) { Text(t("Update", "อัปเดต")) } },
                    dismissButton = { TextButton(onClick = { confirm = false }) { Text(t("Cancel", "ยกเลิก")) } })
            }
            if (host.direct && renaming == host.target.id) {
                WutTextField(th, alias, { alias = it.take(48) }, label = { Text(t("Host name", "ชื่อเครื่อง")) })
                Row {
                    TextButton(enabled = alias.isNotBlank() && alias.none { it.isISOControl() || it.category == CharCategory.FORMAT }, onClick = {
                        val name = alias
                        scope.launch {
                            runCatching { engine.cloudDirectory.direct.rename(host.target.id, name) }
                                .onSuccess { target ->
                                    if (machine?.id == target.id) machine = target
                                    machines = machines?.map { if (it.target.id == target.id) it.copy(target = target) else it }
                                    storageFailed = false
                                    renaming = null
                                    refresh++
                                }.onFailure { storageFailed = true }
                        }
                    }) { Text(t("Save", "บันทึก")) }
                    TextButton(onClick = { renaming = null }) { Text(t("Cancel", "ยกเลิก")) }
                }
            } else if (host.direct) Row {
                TextButton(onClick = { alias = host.target.name.take(48); renaming = host.target.id }) {
                    Text(t("Rename", "เปลี่ยนชื่อ"))
                }
                TextButton(onClick = {
                    scope.launch {
                        runCatching { engine.cloudDirectory.direct.forget(host.target.id) }
                            .onSuccess {
                                forgetApps(host.target.id)
                                if (machine?.id == host.target.id) machine = null
                                machines = machines?.filterNot { row -> row.target.id == host.target.id }
                                storageFailed = false
                                refresh++
                            }.onFailure { storageFailed = true }
                    }
                }) { Text(t("Forget", "ลืมเครื่อง")) }
            }
        }
        if (available && machines.orEmpty().any { it.direct }) {
            TextButton(onClick = { fetched = false; refresh++ }) {
                Text(t("Retry saved hosts", "เชื่อมต่อเครื่องที่บันทึกไว้อีกครั้ง"))
            }
        }
        if (storageFailed) Text(DirectIssue.STORAGE.message(th))
        DirectPairing(engine.cloudDirectory.direct, th, available, { refresh++ }) { host ->
            machines = listOf(host) + machines.orEmpty().filterNot { it.target.id == host.target.id }
            machine = host.target
            refresh++
        }
        if (libraryGame == null) engine.favorites.forEach { favorite -> TextButton(onClick = { url = favorite.url; game = true }) { Text(favorite.name) } }
    } }, confirmButton = {
        TextButton(onClick = {
            if (validUrl && profileAvailable && engine.addTab(if (blank) BLANK_PAGE else url, isGame = game || isKnownGameUrl(url), select = !background, cloud = selected, gameId = libraryGame?.id).isNotBlank()) onDismiss()
        }, enabled = validUrl && profileAvailable) { Text(t("Open", "เปิด")) }
    }, dismissButton = { TextButton(onClick = onDismiss) { Text(t("Cancel", "ยกเลิก")) } })
}

@Composable
private fun WorkspacePanel(engine: BrowserEngine, th: Boolean, onDismiss: () -> Unit,
                           onConfirm: (String, () -> Unit) -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    var label by remember { mutableStateOf("") }
    var invalid by remember { mutableStateOf(false) }
    val name = label.trim()
    val replace = engine.workspaces.any { it.name == name }
    val settings = engine.settings
    fun describe(ids: List<String>, focus: Int) = ids.mapIndexed { index, id ->
        val profile = engine.profiles.find { it.id == id }
        val mode = if (profile?.cloud != null) "Cloud" else "Local"
        val mark = if (index == focus) "● " else ""
        "$mark${index + 1}. ${profile?.name ?: "?"} · $mode"
    }.joinToString("\n")
    fun save() {
        invalid = !engine.saveWorkspace(name)
        if (!invalid) label = ""
    }
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (settings.smartResources) {
            Toggle("Smart Multi-Screen", settings.smartMultiScreen) {
                engine.updateSettings(settings.copy(smartMultiScreen = it))
            }
            Text(t("Tap a pane to prioritize it. Other panes can use less detail in Local Auto and Cloud Auto snapshots.",
                "แตะจอที่ต้องการควบคุมเพื่อให้ได้ทรัพยากรก่อน จออื่นจะปรับลดความละเอียดเมื่อใช้ Local Auto หรือภาพนิ่ง Cloud Auto"), fontSize = 13.sp)
        } else Text(t("Turn on Smart resource management in Settings to use Smart Multi-Screen.",
            "เปิดการจัดการทรัพยากรอัตโนมัติในตั้งค่าเพื่อใช้ Smart Multi-Screen"))
        HorizontalDivider()
        Text(t("Current layout", "ชุดจอปัจจุบัน"), fontWeight = FontWeight.SemiBold)
        if (engine.visibleIds.isEmpty()) Text(t("Open a tab to save a layout.", "เปิดแท็บก่อนบันทึกชุดจอ"))
        else Text(describe(engine.visibleIds.mapNotNull { engine.tab(it)?.profileId },
            engine.visibleIds.indexOf(engine.selectedId)), fontSize = 14.sp)
        if (engine.visibleIds.isNotEmpty()) Text(t("● Controlled pane. Reuses open tabs. Closing a session removes it from the workspace.",
            "● จอที่ควบคุมอยู่ ใช้แท็บเดิมถ้ายังเปิดอยู่ การปิดเซสชันจะนำเซสชันนั้นออกจากชุดจอ"), fontSize = 12.sp)
        OutlinedTextField(value = label, onValueChange = {
            label = it.filterNot(Char::isISOControl).take(60)
            invalid = false
        }, singleLine = true, modifier = Modifier.fillMaxWidth(), label = { Text(t("Workspace name", "ชื่อชุดจอ")) })
        Button(enabled = name.isNotEmpty() && engine.visibleIds.isNotEmpty(), onClick = {
            if (replace) onConfirm(t("Replace “$name” with the current layout?", "บันทึกชุดจอปัจจุบันทับ “$name” หรือไม่"), ::save)
            else save()
        }) { Text(if (replace) t("Replace layout", "บันทึกทับ") else t("Save workspace", "บันทึกชุดจอ")) }
        if (invalid) Text(t("Use one saved main tab per profile. Popups cannot be saved.",
            "ใช้แท็บหลักที่บันทึกแล้วหนึ่งแท็บต่อโปรไฟล์ ไม่รวมป๊อปอัป"), color = MaterialTheme.colorScheme.error)
        if (engine.workspaces.isNotEmpty()) Text(t("Saved workspaces", "ชุดจอที่บันทึกไว้"), fontWeight = FontWeight.SemiBold)
        engine.workspaces.forEach { space ->
            ElevatedCard(Modifier.fillMaxWidth()) {
                Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(space.name, fontWeight = FontWeight.SemiBold)
                        Text(describe(space.profiles, space.focus), fontSize = 12.sp)
                    }
                    TextButton(onClick = { onDismiss(); engine.openWorkspace(space) }) { Text(t("Open", "เปิด")) }
                    IconButton(onClick = {
                        onConfirm(t("Remove “${space.name}”? Tabs and profiles will stay.",
                            "ลบชุดจอ “${space.name}” หรือไม่ แท็บและโปรไฟล์จะยังอยู่")) { engine.removeWorkspace(space) }
                    }) { Icon(Icons.Default.DeleteOutline, t("Remove workspace", "ลบชุดจอ")) }
                }
            }
        }
    }
}

@Composable private fun SplitPicker(engine: BrowserEngine, th: Boolean, onDismiss: () -> Unit, onWorkspace: () -> Unit) {
    var chosen by remember { mutableStateOf(engine.visibleIds.toList()) }
    val colors = MaterialTheme.colorScheme
    val ids = engine.tabs.map { it.id }
    fun toggle(id: String) { chosen = if (id in chosen) chosen - id else chosen + id }
    AlertDialog(onDismissRequest = onDismiss, title = { Text(if (th) "แบ่งหน้าจอ" else "Split view") },
        text = {
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 410.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                item {
                    Text(if (th) "เลือกแล้ว ${chosen.size} จาก ${ids.size} จอ" else "${chosen.size} of ${ids.size} screens selected",
                        color = colors.primary, fontWeight = FontWeight.SemiBold)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(1, 2, 4, 6, 8, 9, 12, 16).filter { it <= ids.size }.forEach { n ->
                            val subset = ids.take(n)
                            FilterChip(chosen == subset, { chosen = subset }, label = { Text(n.toString()) })
                        }
                        FilterChip(chosen.size == ids.size && ids.isNotEmpty(), { chosen = ids },
                            enabled = ids.isNotEmpty(), label = { Text(if (th) "ทุกจอ" else "All") })
                        TextButton({ chosen = emptyList() }) { Text(if (th) "ล้าง" else "Clear") }
                    }
                }
                itemsIndexed(engine.tabs, key = { _, tab -> tab.id }) { slot, tab ->
                    val checked = tab.id in chosen
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                        .background(if (checked) colors.primaryContainer else colors.surfaceVariant)
                        .toggleable(checked, role = Role.Checkbox) { toggle(tab.id) }.padding(start = 10.dp, end = 6.dp)
                        .heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
                        ScreenNumber(slot + 1, checked)
                        Column(Modifier.weight(1f).padding(horizontal = 8.dp)) {
                            Text(tab.displayTitle.ifEmpty { "Wut" }, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(tab.cloud?.name ?: "Local", color = colors.onSurfaceVariant, fontSize = 11.sp,
                                maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Checkbox(checked, onCheckedChange = null)
                    }
                }
            }
        }, confirmButton = {
            Button({ engine.setVisibleTabs(chosen); onDismiss() }, enabled = chosen.any { it in ids }) {
                Text(if (th) "แสดง ${chosen.size} จอ" else "Show ${chosen.size}")
            }
        }, dismissButton = {
            Row {
                TextButton(onClick = onWorkspace) { Text(if (th) "ชุดหน้าจอ" else "Workspaces") }
                TextButton(onClick = onDismiss) { Text(if (th) "ยกเลิก" else "Cancel") }
            }
        })
}

@Composable
private fun GamesPanel(engine: BrowserEngine, th: Boolean, onDismiss: () -> Unit, onOpen: (Favorite) -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    var editing by remember { mutableStateOf<Favorite?>(null) }
    var rename by remember { mutableStateOf<BrowserProfile?>(null) }
    var deleting by remember { mutableStateOf<BrowserProfile?>(null) }
    var closing by remember { mutableStateOf<String?>(null) }
    var group by remember { mutableStateOf<String?>(null) }
    val groups = engine.favorites.map { it.group }.filter { it.isNotEmpty() }.distinct()
    val list = engine.favorites.filter { group !in groups || it.group == group }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Text(t("Open a saved instance or create a fresh profile. Closing the tab removes its profile.",
                "เปิดเซสชันเดิมหรือสร้างโปรไฟล์ใหม่ เมื่อปิดแท็บจะลบโปรไฟล์ของเซสชันนั้น"), fontSize = 12.sp)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(group !in groups, { group = null }, label = { Text(t("All", "ทั้งหมด")) })
                groups.forEach { label -> FilterChip(group == label, { group = label }, label = { Text(label) }) }
            }
            OutlinedButton(onClick = { editing = Favorite(id = "", name = "", url = "https://", group = group.orEmpty()) },
                Modifier.fillMaxWidth()) { Icon(Icons.Default.Add, null); Text(t("Add a game website", "เพิ่มเว็บไซต์เกม")) }
        }
        list.forEach { game ->
            item(key = "game-${game.id}") {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(game.icon, fontSize = 26.sp)
                            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                                Text(game.name, fontWeight = FontWeight.Bold)
                                Text(listOf(game.group, game.url).filter { it.isNotBlank() }.joinToString(" · "),
                                    fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            IconButton(onClick = { onOpen(game) }) {
                                Icon(Icons.Default.PlayArrow, t("Open game", "เปิดเกม"))
                            }
                        }
                        Row(Modifier.horizontalScroll(rememberScrollState())) {
                            TextButton(onClick = { onOpen(game) }) { Text(t("+ Clone", "+ โคลน")) }
                            TextButton(onClick = { editing = game }) { Text(t("Edit", "แก้ไข")) }
                            IconButton(onClick = { engine.moveFavorite(game.id, -1) }) { Icon(Icons.Default.ArrowUpward, t("Move up", "เลื่อนขึ้น")) }
                            IconButton(onClick = { engine.moveFavorite(game.id, 1) }) { Icon(Icons.Default.ArrowDownward, t("Move down", "เลื่อนลง")) }
                            IconButton(onClick = { engine.removeFavorite(game.id) }) { Icon(Icons.Default.DeleteOutline, t("Remove game, keep profiles", "ลบเกม เก็บโปรไฟล์")) }
                        }
                    }
                }
            }
            items(engine.profiles.filter { it.gameId == game.id }, key = { it.id }) { profile ->
                val open = engine.tabs.firstOrNull { it.profileId == profile.id && it.openerTabId == null }
                Column(Modifier.fillMaxWidth().padding(start = 14.dp)) {
                    Text(profile.name, fontWeight = FontWeight.SemiBold)
                    Text("${profile.cloud?.name ?: "Local"} · ${profile.instanceId?.take(8)}", fontSize = 11.sp)
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        TextButton(onClick = { if (engine.reopenProfile(profile.id) != null) onDismiss() }) {
                            Text(if (open != null) t("View", "ดู") else t("Open", "เปิด"))
                        }
                        if (open != null) TextButton(onClick = { closing = open.id }) { Text(t("Close", "ปิด")) }
                        TextButton(onClick = { rename = profile }) { Text(t("Rename", "เปลี่ยนชื่อ")) }
                        IconButton(onClick = { engine.moveInstance(profile.id, -1) }) { Icon(Icons.Default.ArrowUpward, t("Move up", "เลื่อนขึ้น")) }
                        IconButton(onClick = { engine.moveInstance(profile.id, 1) }) { Icon(Icons.Default.ArrowDownward, t("Move down", "เลื่อนลง")) }
                        IconButton(onClick = { deleting = profile }) { Icon(Icons.Default.DeleteOutline, t("Delete instance", "ลบอินสแตนซ์")) }
                    }
                }
            }
        }
    }
    editing?.let { old ->
        var draft by remember(old) { mutableStateOf(old) }
        val add = old.id.isEmpty()
        AlertDialog(onDismissRequest = { editing = null }, title = { Text(t("Game details", "ข้อมูลเกม")) },
            text = { Column(Modifier.verticalScroll(rememberScrollState())) {
                WutTextField(th, draft.name, { draft = draft.copy(name = it.take(120)) }, label = { Text(t("Name", "ชื่อเกม")) })
                WutTextField(th, draft.url, { draft = draft.copy(url = it) }, label = { Text("HTTPS URL") }, isError = UrlPolicy.normalize(draft.url) == null)
                WutTextField(th, draft.group, { draft = draft.copy(group = it.take(48)) }, label = { Text(t("Group", "กลุ่ม")) })
                WutTextField(th, draft.icon, { if (it.length <= 12) draft = draft.copy(icon = it) }, label = { Text(t("Icon or emoji", "ไอคอนหรืออีโมจิ")) })
            } }, confirmButton = { TextButton(onClick = {
                if (if (add) engine.addFavorite(draft.name, draft.url, draft.group, draft.icon)
                    else engine.editFavorite(old.id, draft.name, draft.url, draft.group, draft.icon)) {
                    group = draft.group.trim()
                    editing = null
                }
            }, enabled = UrlPolicy.normalize(draft.url) != null) { Text(t("Save", "บันทึก")) } },
            dismissButton = { TextButton(onClick = { editing = null }) { Text(t("Cancel", "ยกเลิก")) } })
    }
    rename?.let { profile ->
        var name by remember(profile) { mutableStateOf(profile.name) }
        AlertDialog(onDismissRequest = { rename = null }, text = { WutTextField(th, name, { name = it.take(120) }) },
            confirmButton = { TextButton(onClick = { engine.renameProfile(profile.id, name); rename = null },
                enabled = name.isNotBlank()) { Text(t("Rename", "เปลี่ยนชื่อ")) } })
    }
    if (deleting != null || closing != null) {
        val title = if (deleting != null) t("Delete ${deleting?.name} and its stored website data?", "ลบ ${deleting?.name} และข้อมูลเว็บไซต์ของอินสแตนซ์นี้หรือไม่")
            else t("Close this session and remove its profile from Wut?", "ปิดเซสชันและลบโปรไฟล์นี้ออกจาก Wut หรือไม่")
        fun cancel() { deleting = null; closing = null }
        AlertDialog(onDismissRequest = ::cancel, title = { Text(title) }, confirmButton = {
            TextButton(onClick = {
                deleting?.let { engine.deleteProfile(it.id) }
                closing?.let { engine.closeTab(it, true) }
                cancel()
            }) { Text(t("Confirm", "ยืนยัน")) }
        }, dismissButton = { TextButton(onClick = ::cancel) { Text(t("Cancel", "ยกเลิก")) } })
    }
}

@Composable private fun ProfilesPanel(engine: BrowserEngine, th: Boolean, onConfirm: (String,()->Unit)->Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    var name by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf<String?>(null) }
    var color by remember { mutableLongStateOf(0xFF8576FF) }
    val operations = engine.profileOperationStates
    LazyColumn {
        item {
            Text(if (engine.multiProfileSupported)
                t("Each new tab has an independent profile. Existing shared tabs and sign-in popups keep their original session.", "ทุกแท็บใหม่มีโปรไฟล์อิสระ แท็บเก่าที่เคยใช้โปรไฟล์ร่วมกันและป๊อปอัปล็อกอินยังใช้เซสชันเดิม")
            else t("Update Android System WebView to create isolated tabs. Saved profiles are retained.", "อัปเดต Android System WebView เพื่อสร้างแท็บแยกโปรไฟล์ ระบบเก็บโปรไฟล์เดิมไว้"),
                fontSize = 12.sp, color = MaterialTheme.colorScheme.secondary)
            Text(t("Closing an independent tab removes its profile from Wut. New tabs reuse free numbers with fresh profiles.", "ปิดแท็บแยกแล้วจะลบโปรไฟล์นั้นออกจาก Wut แท็บใหม่ใช้เลขว่างต่ำสุดพร้อมโปรไฟล์ใหม่"),
                fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
        }
        items(engine.profiles, key = { it.id }) { profile ->
            val operation = operations[profile.id]
            val supported = profile.id == DEFAULT_PROFILE || engine.multiProfileSupported
            val openCount = engine.tabs.count { it.profileId == profile.id }
            Card(Modifier.fillMaxWidth().padding(top = 12.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(12.dp).background(Color(profile.colorArgb), CircleShape))
                        Spacer(Modifier.width(10.dp))
                        Text(profile.name, Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                        IconButton(onClick = { editing = profile.id; name = profile.name }, enabled = operation == null) {
                            Icon(Icons.Default.Edit, t("Rename", "เปลี่ยนชื่อ"), Modifier.size(18.dp))
                        }
                    }
                    Text(t("$openCount open tabs", "เปิดอยู่ $openCount แท็บ"), fontSize = 12.sp)
                    if (profile.id != DEFAULT_PROFILE && profile.cloud == null && profile.gameId == null && openCount > 0) {
                        TextButton(enabled = supported && operation == null, onClick = {
                            onConfirm(t("Share sign-in and site data with ${profile.name} in a new tab?",
                                "เปิดแท็บใหม่โดยใช้บัญชีและข้อมูลเว็บไซต์ร่วมกับ ${profile.name} หรือไม่")) {
                                engine.shareLocalProfile(profile.id)
                            }
                        }) { Text(t("New tab in this profile", "เปิดแท็บในโปรไฟล์นี้")) }
                    }
                    profile.cloud?.let { Text("☁ " + it.name, fontSize = 11.sp, maxLines = 1) }
                    Text(profile.lastUrl, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton(onClick = { engine.reopenProfile(profile.id) }, enabled = supported && operation == null) {
                            Text(if (openCount == 0) t("Open profile", "เปิดโปรไฟล์") else t("Go to tab", "ไปยังแท็บ"))
                        }
                        TextButton(onClick = {
                            onConfirm(t("Clear ${profile.name}? This closes its live pages and erases this profile's cookies, logins, website storage, caches and service workers. All tabs using this profile are affected.",
                                "ล้างข้อมูล ${profile.name} หรือไม่? หน้าเว็บที่กำลังทำงานจะปิด และลบคุกกี้ บัญชีล็อกอิน ข้อมูลเว็บไซต์ แคช และ Service Worker ของโปรไฟล์นี้ ทุกแท็บที่ใช้โปรไฟล์นี้ได้รับผลด้วย")) { engine.clearProfile(profile.id) }
                        }, enabled = supported && engine.clearDataSupported && operation == null) { Text(t("Clear data", "ล้างข้อมูล")) }
                    }
                    if (profile.id != DEFAULT_PROFILE) TextButton(onClick = {
                        onConfirm(t("Permanently delete ${profile.name}, its website data and all of its tabs? If WebView keeps the profile loaded, final removal waits for the next app process start.",
                            "ลบ ${profile.name} ข้อมูลเว็บไซต์ และแท็บทั้งหมดของโปรไฟล์นี้อย่างถาวรหรือไม่? หาก WebView ยังเก็บโปรไฟล์ไว้ การลบขั้นสุดท้ายจะรอเมื่อเริ่มโปรเซสแอปใหม่")) { engine.deleteProfile(profile.id) }
                    }, enabled = supported && operation == null) { Text(t("Delete profile", "ลบโปรไฟล์")) }
                    operation?.let { ProfileOperationNotice(engine, it, th) }
                }
            }
        }
        items(operations.values.filter { operation -> engine.profiles.none { it.id == operation.profileId } }, key = { "operation-${it.token}" }) { operation ->
            Card(Modifier.fillMaxWidth().padding(top = 12.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text(operation.profileName, fontWeight = FontWeight.SemiBold)
                    ProfileOperationNotice(engine, operation, th)
                }
            }
        }
        item {
            if (!engine.clearDataSupported) Text(t("Complete profile clearing is unavailable on this WebView; the Clear data button is disabled.", "WebView รุ่นนี้ยังไม่มี API ล้างข้อมูลโปรไฟล์อย่างครบถ้วน จึงปิดปุ่มล้างข้อมูลไว้"), fontSize = 11.sp, modifier = Modifier.padding(top = 12.dp))
            HorizontalDivider(Modifier.padding(vertical = 12.dp))
            WutTextField(th, name, { name = it.take(120) }, label = { Text(if (editing != null) t("New name", "ชื่อใหม่") else t("New profile name", "ชื่อโปรไฟล์ใหม่")) }, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(vertical = 12.dp)) {
                listOf(0xFF8576FF, 0xFF38BEA7, 0xFFEE9A51, 0xFFE57FA7, 0xFF60A5FA).forEach { c ->
                    Box(Modifier.size(28.dp).border(if (color == c) 3.dp else 0.dp, MaterialTheme.colorScheme.onSurface, CircleShape)
                        .padding(4.dp).background(Color(c), CircleShape).clickable { color = c })
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = {
                    val id = editing
                    if (id != null) { engine.renameProfile(id, name); name = ""; editing = null }
                    else if (engine.createProfile(name, color) != null) name = ""
                }, enabled = name.isNotBlank() && if (editing != null) engine.profiles.any { it.id == editing } && editing !in operations else engine.multiProfileSupported) {
                    Text(if (editing != null) t("Save", "บันทึก") else t("Create profile", "สร้างโปรไฟล์"))
                }
                if (editing != null) TextButton(onClick = { editing = null; name = "" }) { Text(t("Cancel", "ยกเลิก")) }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable private fun ProfileOperationNotice(engine: BrowserEngine, operation: ProfileOperation, th: Boolean) {
    fun t(en: String, thai: String) = if (th) thai else en
    val message = when (operation.status) {
        ProfileOperationStatus.SAVING -> t("Saving the profile change before continuing…", "กำลังบันทึกการเปลี่ยนแปลงโปรไฟล์ก่อนดำเนินการ…")
        ProfileOperationStatus.CLEARING -> t("Clearing this profile's website data…", "กำลังล้างข้อมูลเว็บไซต์ของโปรไฟล์นี้…")
        ProfileOperationStatus.FINALIZING -> t("Saving the completed operation…", "กำลังบันทึกผลการดำเนินการ…")
        ProfileOperationStatus.PENDING_RESTART -> t("Removal is queued until the next app process start. This profile cannot be reopened while removal is pending.", "รอลบเมื่อเริ่มโปรเซสแอปครั้งถัดไป โปรไฟล์นี้เปิดคืนไม่ได้ระหว่างรอการลบ")
        ProfileOperationStatus.UNSUPPORTED -> t("This WebView cannot finish the operation. Update Android System WebView; the profile stays blocked until cleanup finishes.", "WebView รุ่นนี้ดำเนินการต่อไม่ได้ กรุณาอัปเดต Android System WebView โปรไฟล์ยังถูกระงับการเปิดจนกว่าจะจัดการข้อมูลเสร็จ")
        ProfileOperationStatus.FAILED -> t("The operation did not finish. Retry before using this profile again.", "การดำเนินการยังไม่เสร็จ โปรดลองใหม่ก่อนใช้งานโปรไฟล์นี้อีกครั้ง")
    }
    Text(message, fontSize = 12.sp, color = MaterialTheme.colorScheme.secondary, modifier = Modifier.padding(top = 8.dp))
    operation.error?.takeIf { it.isNotBlank() }?.let { detail ->
        Text(if (th && " / " in detail) detail.substringAfter(" / ") else detail.substringBefore(" / "), fontSize = 11.sp)
    }
    if (operation.status == ProfileOperationStatus.FAILED || operation.status == ProfileOperationStatus.UNSUPPORTED) {
        TextButton(onClick = { engine.retryProfileOperation(operation.profileId) },
            enabled = engine.multiProfileSupported && (operation.kind != ProfileOperationKind.CLEAR || engine.clearDataSupported)) {
            Text(t("Retry profile operation", "ลองดำเนินการกับโปรไฟล์อีกครั้ง"))
        }
    }
}

private fun pressureLabel(level: PressureLevel, th: Boolean) = when (level) {
    PressureLevel.NORMAL -> if (th) "ปกติ" else "Normal"
    PressureLevel.ELEVATED -> if (th) "เริ่มมีภาระสูง" else "Elevated load"
    PressureLevel.CONSTRAINED -> if (th) "จำกัดทรัพยากร" else "Constrained"
    PressureLevel.CRITICAL -> if (th) "วิกฤต" else "Critical"
}
private fun thermalLabel(status: Int?, th: Boolean): String = when (status) {
    null -> if (th) "ไม่มีข้อมูลจากอุปกรณ์" else "Unavailable on this device"
    0 -> if (th) "ปกติ" else "None"
    1 -> if (th) "อุ่นเล็กน้อย" else "Light"
    2 -> if (th) "ปานกลาง" else "Moderate"
    3 -> if (th) "ร้อนมาก" else "Severe"
    4 -> if (th) "วิกฤต" else "Critical"
    5 -> if (th) "ฉุกเฉิน" else "Emergency"
    6 -> if (th) "ใกล้ปิดเครื่อง" else "Shutdown"
    else -> status.toString()
}
private fun resourceReason(reason: String, th: Boolean): String {
    if (!th) return reason
    if (" / " in reason) return reason.substringAfter(" / ")
    val lower = reason.lowercase()
    val explanation = when {
        "thermal" in lower || "headroom" in lower || "heat" in lower -> "อุปกรณ์มีภาระความร้อน"
        "critical" in lower -> "ทรัพยากรอยู่ในระดับวิกฤต"
        "memory" in lower || "ram" in lower -> "RAM ที่เหลือไม่เพียงพอตามนโยบาย"
        "battery" in lower || "power" in lower -> "ปรับตามแบตเตอรี่หรือโหมดประหยัดพลังงาน"
        "cpu" in lower -> "กระบวนการแอปใช้ CPU สูงต่อเนื่อง"
        "protect" in lower || "game" in lower -> "รักษาแท็บที่กำลังแสดงและเซสชันเกมไว้"
        "budget" in lower || "cap" in lower || "limit" in lower -> "จำกัดจำนวน WebView ตามสภาพเครื่อง"
        "recover" in lower || "cooldown" in lower -> "รอให้สภาพเครื่องคงที่ก่อนคืนระดับ"
        "normal" in lower || "healthy" in lower -> "สภาพเครื่องอยู่ในเกณฑ์ปกติ"
        else -> "รายละเอียดการจัดการทรัพยากร"
    }
    return "$explanation\n$reason"
}

@Composable private fun PerformancePanel(activity: MainActivity, engine: BrowserEngine, diagnostics: DiagnosticsSampler, th: Boolean) {
    var details by rememberSaveable { mutableStateOf(false) }
    // Only the expanded panel needs the per-frame callback and more frequent memory sampling.
    DisposableEffect(details, activity, diagnostics) {
        activity.monitorVisible = details
        if (details) diagnostics.start()
        onDispose { activity.monitorVisible = false; diagnostics.stop() }
    }
    val s = if (details) diagnostics.sample else null
    val adaptive = engine.adaptiveState
    val metrics = adaptive.metrics
    val guidance = engine.resourceGuidance
    fun value(number: Double?, suffix: String) = number?.let { "%.1f%s".format(it, suffix) } ?: "—"
    fun memory(bytes: Long?) = bytes?.let { "%.0f MiB".format(it / 1048576.0) } ?: "—"
    Column(Modifier.verticalScroll(rememberScrollState())) {
        Text(if (th) "อุปกรณ์นี้ · ${pressureLabel(adaptive.pressure, true)}" else "This device · ${pressureLabel(adaptive.pressure, false)}",
            fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
        Text(if (th) "ค่าที่อุปกรณ์วัดไม่ได้จะแสดง —" else "Unavailable readings show —.", fontSize = 11.sp)
        Metric(if (th) "กำลังใช้ / เบื้องหลัง" else "Active / Background", "${engine.tabs.count { it.state == TabLifecycle.Active }} / ${engine.tabs.count { it.state == TabLifecycle.Background }}")
        Metric(if (th) "แอปหลัก · RAM (PSS)" else "Main process · RAM (PSS)",
            (s?.memoryPssKb ?: metrics.appPssKb)?.let { "%.1f MiB".format(it / 1024.0) } ?: "—")
        Metric(if (th) "แอปหลัก · CPU (1 คอร์ = 100%)" else "Main process · CPU (1 core = 100%)",
            value(s?.cpuPercentOneCore ?: metrics.appCpuPercentOneCore, "%"))
        TextButton(onClick = { details = !details }) {
            Text(if (details) { if (th) "ซ่อนรายละเอียด" else "Hide details" }
                else if (th) "แสดงรายละเอียด" else "Show details")
        }
        HorizontalDivider(Modifier.padding(vertical = 8.dp))
        if (s != null) {
            Metric(if (th) "RAM ว่าง / ทั้งระบบ" else "System available / total RAM", "${memory(metrics.availableMemoryBytes)} / ${memory(metrics.totalMemoryBytes)}")
            Metric(if (th) "ระดับความร้อนจาก Android" else "Android thermal status", thermalLabel(metrics.thermalStatus, th))
            Metric(if (th) "ภาระความร้อน (1.0 = เริ่มลดประสิทธิภาพมาก)" else "Thermal load (1.0 = severe threshold)", metrics.thermalHeadroom?.let { "%.2f".format(it) } ?: "—")
            Metric(if (th) "แบตเตอรี่" else "Battery", metrics.batteryPercent?.let { "$it%" + if (metrics.charging == true) { if (th) " · กำลังชาร์จ" else " · charging" } else "" } ?: "—")
            Metric(if (th) "จำนวน WebView / งบแนะนำ" else "Resident WebViews / guidance", "${engine.webViewCount} / ${guidance.residentCap}")
            Text(if (th) "จำนวนที่แนะนำเป็นงบอ่อน: แท็บเกมและแท็บที่แสดงอยู่ยังได้รับการป้องกัน" else "The resident budget is soft: game sessions and visible tabs remain protected.", fontSize = 11.sp)
            HorizontalDivider(Modifier.padding(vertical = 10.dp))
            Text(if (th) "ค่ากระบวนการแอปหลัก ไม่รวม Renderer แยก จึงไม่ใช่ RAM หรือ CPU ของเกมแต่ละแท็บ" else "Main-app process only. Separate renderers are excluded; these are not per-game RAM or CPU measurements.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Metric(if (th) "หน่วยความจำ Java/Kotlin" else "Managed heap", memory(s.heapUsedBytes))
            Metric(if (th) "จังหวะเฟรม UI (ไม่ใช่ FPS เกม)" else "UI callback cadence (not game FPS)", value(s.uiFrameCallbacksPerSecond, " /s"))
            Metric(if (th) "พัก / คืนหน่วยความจำ" else "Suspended / Unloaded", "${engine.tabs.count { it.state == TabLifecycle.Suspended }} / ${engine.tabs.count { it.state == TabLifecycle.Unloaded }}")
            Metric(if (th) "แท็บเกมที่ป้องกัน" else "Protected game tabs", engine.tabs.count { it.isGame }.toString())
            Text(if (th) "เหตุผลของระดับปัจจุบัน" else "Reasons for current guidance", fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 12.dp))
            adaptive.reasons.forEach { Text(resourceReason(it, th), fontSize = 11.sp, modifier = Modifier.padding(vertical = 4.dp)) }
            engine.lastResourceAction?.let { Text(resourceReason(it, th), fontSize = 11.sp, color = MaterialTheme.colorScheme.secondary) }
            Text("WebView: ${engine.webViewVersion}", fontSize = 11.sp, modifier = Modifier.padding(vertical = 8.dp))
            Text(if (th) "onPause ไม่รับประกันว่าจะหยุด JavaScript เสียง หรือ WebSocket ทั้งหมด Android ยังอาจปิดกระบวนการได้ เว็บเป็นผู้กำหนดการวาดภาพและ FPS" else "Per-view onPause does not guarantee that JavaScript, audio or sockets stop. Android can still terminate the process. The site controls its own graphics and FPS.", fontSize = 11.sp)
            HorizontalDivider(Modifier.padding(vertical = 12.dp))
            Text(if (th) "เหตุการณ์ Renderer" else "Renderer events", fontWeight = FontWeight.SemiBold)
            if (engine.rendererEvents.isEmpty()) Text(if (th) "ยังไม่พบเหตุการณ์ในรอบการเปิดนี้" else "No events observed in this app session.", fontSize = 12.sp)
            engine.rendererEvents.take(8).forEach { event -> Text("${java.text.DateFormat.getTimeInstance().format(java.util.Date(event.timestamp))} · ${event.detail}", fontSize = 11.sp) }
            HorizontalDivider(Modifier.padding(vertical = 8.dp))
        }
        LocalQualityPanel(engine, th)
    }
}
@Composable private fun Metric(name:String,value:String){Row(Modifier.fillMaxWidth().padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically){Text(name,Modifier.weight(1f),fontSize=12.sp);Text(value,fontWeight=FontWeight.SemiBold,color=MaterialTheme.colorScheme.secondary)}}

@Composable
internal fun SettingsScroll(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(top = 12.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
}

@Composable
internal fun SettingsGroup(content: @Composable ColumnScope.() -> Unit) {
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surfaceContainerLow, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp), content = content)
    }
}

@Composable
private fun ChoiceChips(selected: String, choices: List<Pair<String, String>>, choose: (String) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        choices.forEach { (value, label) ->
            FilterChip(selected == value, { choose(value) }, label = { Text(label) })
        }
    }
}

@Composable
private fun SettingsPanel(activity: MainActivity, engine: BrowserEngine, th: Boolean, privacy: () -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    val s = engine.settings
    SettingsScroll {
        SettingsGroup {
            MenuRow(Icons.Default.Security, t("Privacy & Profile Isolation", "ความเป็นส่วนตัวและการแยกโปรไฟล์"), onClick = privacy)
            AdBlocking(th)
        }
        SettingsGroup { UpdateCenter(activity, engine, th) }
        MenuHeading(t("Browser & input", "เบราว์เซอร์และการป้อนข้อมูล"))
        SettingsGroup { KeyboardSettings(th) }
        SettingsGroup {
            Text("Wut Browser ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",fontWeight=FontWeight.SemiBold,color=MaterialTheme.colorScheme.secondary)
            EngineSettings(activity, th)
            TextButton(onClick = activity::requestDefaultBrowser) {
                Text(t("Set default browser", "ตั้งเบราว์เซอร์เริ่มต้น"))
            }
        }
        SettingsGroup {
            Text(t("Appearance","รูปแบบ"), style = MaterialTheme.typography.titleMedium)
            ChoiceChips(s.theme, listOf("dark" to t("Dark", "มืด"), "light" to t("Light", "สว่าง"), "system" to t("System", "ระบบ"))) {
                engine.updateSettings(s.copy(theme = it))
            }
            Text(t("App language","ภาษาเมนู"), style = MaterialTheme.typography.titleMedium)
            ChoiceChips(s.language, listOf("th" to "ไทย", "en" to "English", "system" to t("System", "ระบบ"))) {
                engine.updateSettings(s.copy(language = it))
            }
        }
        MenuHeading(t("Game performance", "ประสิทธิภาพเกม"))
        SettingsGroup {
            Text(t("Resource mode","โหมดทรัพยากร"), style = MaterialTheme.typography.titleMedium)
            Toggle(t("Smart resource management", "จัดการทรัพยากรอัตโนมัติ"), s.smartResources) {
                engine.updateSettings(s.copy(smartResources = it))
            }
            if (s.smartResources) Column(Modifier.selectableGroup()) {
                PerformanceMode.entries.forEach { mode ->
                    val selected = s.performanceMode == mode
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(selected,
                        role = Role.RadioButton, onClick = { engine.updateSettings(s.copy(performanceMode = mode)) }),
                        verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected, onClick = null, modifier = Modifier.padding(horizontal = 12.dp))
                        Text(when (mode) {
                            PerformanceMode.AUTO -> t("Automatic · recommended", "อัตโนมัติ · แนะนำ")
                            PerformanceMode.ECO -> t("Save resources", "ประหยัดทรัพยากร")
                            PerformanceMode.BALANCED -> t("Balanced", "สมดุล")
                            PerformanceMode.PERFORMANCE -> t("High performance", "ประสิทธิภาพสูง")
                            PerformanceMode.CUSTOM -> t("Custom", "กำหนดเอง")
                        })
                    }
                }
            }
            if (s.smartResources) Text(t("Every mode responds to critical heat or low memory. Visible tabs and protected game tabs stay active; pinned or Keep running ordinary tabs can be reclaimed in a crisis.","ทุกโหมดมีการรับมือความร้อนและ RAM วิกฤต แท็บที่แสดงกับแท็บเกมได้รับการป้องกัน ส่วนแท็บทั่วไปที่ปักหมุดหรือคงการทำงานอาจถูกคืนหน่วยความจำในภาวะวิกฤต"),fontSize=11.sp)
            if (s.performanceMode == PerformanceMode.CUSTOM) {
                Metric(t("Resident WebView budget","งบจำนวน WebView"), s.customResidentCap.toString())
                Slider(value = s.customResidentCap.toFloat(), onValueChange = { engine.updateSettings(s.copy(customResidentCap = it.roundToInt().coerceIn(1, 16))) }, valueRange = 1f..16f, steps = 14)
            }
            Text(t("Save resources recommends one live tab, requests 60 Hz and pauses idle ordinary tabs after 15 seconds. Automatic uses these settings on low-RAM phones. Otherwise, while a game is visible, Automatic pauses idle ordinary tabs after 60 seconds or 30 seconds under pressure.",
                "โหมดประหยัดแนะนำให้โหลดทีละแท็บ ขอใช้จอ 60 Hz และพักแท็บทั่วไปที่ไม่ได้ใช้งานหลัง 15 วินาที โหมดอัตโนมัติใช้การตั้งค่านี้บนเครื่อง RAM น้อย ส่วนเครื่องอื่นเมื่อแสดงเกมจะพักแท็บทั่วไปที่ไม่ได้ใช้หลัง 60 วินาที หรือ 30 วินาทีเมื่อเครื่องมีภาระสูง"), fontSize = 11.sp)
        }
        SettingsGroup {
            Text(t("Full screen", "เต็มจอ"), style = MaterialTheme.typography.titleMedium)
            FullscreenOptions(th, s.fullscreenMode) { engine.updateSettings(s.copy(fullscreenMode = it)) }
            Toggle(t("Reduce browser effects","ลดเอฟเฟกต์ของเบราว์เซอร์"),s.reduceBrowserEffects){engine.updateSettings(s.copy(reduceBrowserEffects=it))}
            Toggle(t("Prefer a 60 Hz display mode","ขอใช้หน้าจอ 60 Hz เพื่อประหยัดพลังงาน"),s.prefer60HzDisplay){engine.updateSettings(s.copy(prefer60HzDisplay=it))}
            Text(t("Constrained resource states also request 60 Hz. Display rate is a request to Android and may be ignored. It does not set game FPS or graphics quality. Use the game's own graphics settings when available.","เมื่อจำกัดทรัพยากร แอปจะขอ 60 Hz เช่นกัน อัตราจอเป็นคำขอไปยัง Android ซึ่งอาจไม่ทำตาม ไม่ได้ตั้ง FPS หรือคุณภาพภาพภายในเกม ให้ปรับคุณภาพผ่านเมนูของเกมเมื่อรองรับ"),fontSize=11.sp)
            Toggle(t("Keep screen awake in Gaming mode","ไม่ให้จอดับในโหมดเกม"),s.keepScreenOn){engine.updateSettings(s.copy(keepScreenOn=it))}
            Text(t("Orientation","ทิศทางหน้าจอ"),fontWeight=FontWeight.SemiBold)
            ChoiceChips(s.orientation, listOf("auto" to t("Auto", "อัตโนมัติ"), "portrait" to t("Portrait", "แนวตั้ง"), "landscape" to t("Landscape", "แนวนอน"))) {
                engine.updateSettings(s.copy(orientation = it))
            }
            Text(t("Large-screen Android versions may ignore orientation locks.","Android บางรุ่นบนจอใหญ่อาจไม่ใช้การล็อกทิศทาง"),fontSize=11.sp)
        }
        SettingsGroup {
            Text(t("Tabs & privacy","แท็บและความเป็นส่วนตัว"), style = MaterialTheme.typography.titleMedium)
            Toggle(t("Confirm before closing tabs","ยืนยันก่อนปิดแท็บ"),s.protectTabs){engine.updateSettings(s.copy(protectTabs=it))}
            Toggle(t("Allow third-party cookies","อนุญาตคุกกี้ของบุคคลที่สาม"),s.thirdPartyCookies){engine.updateSettings(s.copy(thirdPartyCookies=it))}
        }
        SettingsGroup {
            GamePerformanceEntry(activity, th)
            MenuRow(Icons.Default.OpenInNew,t("Open release page","เปิดหน้า Release")){activity.openExternal("https://github.com/thanawutmalirum29-creator/Wut-Browser/releases")}
            Text(t("Keyboard: Ctrl+Tab / Ctrl+Shift+Tab switch · Ctrl+T new · Ctrl+W close · F11 Gaming mode. Swipe the bottom handle in plain mode. In floating mode, tap the number for the next tab, drag to move or hold to exit.","คีย์บอร์ด: Ctrl+Tab / Ctrl+Shift+Tab สลับแท็บ · Ctrl+T เพิ่ม · Ctrl+W ปิด · F11 โหมดเกม ปัดแถบล่างในโหมดปกติ ในโหมดลอยแตะเลขเพื่อสลับแท็บ ลากเพื่อย้าย หรือกดค้างเพื่อออก"),fontSize=11.sp)
        }
    }
}

@Composable
internal fun Toggle(title: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp)
        .toggleable(value = checked, role = Role.Switch, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f).padding(end = 10.dp), style = MaterialTheme.typography.bodyMedium)
        Switch(checked, onCheckedChange = null)
    }
}

@Composable
internal fun NativeAddress(engine: BrowserEngine, th: Boolean, dismiss: () -> Unit, onDismiss: () -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    var nativeHost by remember { mutableStateOf<String?>("") }
    nativeHost?.let { address ->
        val receiver = UrlPolicy.nativeReceiver(address)
        AlertDialog(onDismissRequest = { dismiss() },
            title = { Text(t("Android host · Local", "โฮสต์ Android · Local")) },
            text = { Column {
                Text(t("Enter your host’s HTTPS address. Check the address in the new tab before entering the invitation code.",
                    "กรอกที่อยู่ HTTPS ของโฮสต์คุณ ตรวจที่อยู่ในแท็บใหม่ก่อนใส่รหัสเครื่องรับ"))
                WutTextField(th, address, { nativeHost = it }, label = { Text("https://192.168.1.20:8341") },
                    singleLine = true, isError = address.isNotBlank() && receiver == null,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
            } },
            confirmButton = {
                TextButton(onClick = {
                    if (receiver != null && engine.addTab(receiver, isGame = false, cloud = null).isNotBlank()) onDismiss()
                }, enabled = receiver != null && engine.multiProfileSupported) { Text(t("Open", "เปิด")) }
            },
            dismissButton = { TextButton(onClick = { dismiss() }) { Text(t("Cancel", "ยกเลิก")) } })
    }
}
