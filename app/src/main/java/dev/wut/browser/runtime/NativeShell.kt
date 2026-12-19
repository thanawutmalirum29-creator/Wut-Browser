package dev.wut.browser.runtime

import android.content.Intent
import android.provider.Settings
import android.view.MotionEvent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import dev.wut.browser.MainActivity
import dev.wut.browser.core.EngineChoice
import dev.wut.browser.core.EngineRoute
import dev.wut.browser.core.NetworkMode
import dev.wut.browser.data.SessionStore
import dev.wut.browser.ui.browserColors
import dev.wut.browser.ui.BrowserMenuSheet
import dev.wut.browser.ui.KeyboardSettings
import dev.wut.browser.ui.SettingsGroup
import dev.wut.browser.ui.SettingsScroll
import dev.wut.browser.ui.CloudHostSwitch
import dev.wut.browser.ui.PaneGrid
import dev.wut.browser.ui.WutTextField
import dev.wut.browser.ui.UpdateCenter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.mozilla.geckoview.GeckoView

@Composable
internal fun NativeStartup() {
    MaterialTheme(colorScheme = browserColors(true)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding(), horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center) {
                Text("WUT BROWSER", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary)
                LinearProgressIndicator(Modifier.padding(20.dp))
            }
        }
    }
}

@Composable
internal fun EngineSettings(activity: MainActivity, th: Boolean) {
    val manager = activity.engines
    val report = manager.report
    val caps = report.capabilities
    var pending by remember { mutableStateOf<EngineChoice?>(null) }
    fun name(c: EngineChoice) = when (c) {
        EngineChoice.AUTO -> if (th) "อัตโนมัติ" else "Automatic"
        EngineChoice.SYSTEM -> "System WebView"
        EngineChoice.GECKO -> "GeckoView"
    }
    Text(if (th) "เอนจินเบราว์เซอร์" else "Browser engine", style = MaterialTheme.typography.titleMedium)
    EngineChoice.entries.forEach { c ->
        val available = c == EngineChoice.AUTO || caps.route(c) != EngineRoute.NATIVE
        if (!available && manager.choice != c) return@forEach
        Row(Modifier.fillMaxWidth().clickable(enabled = available && c != manager.choice) { pending = c },
            verticalAlignment = Alignment.CenterVertically) {
            RadioButton(selected = manager.choice == c, onClick = null, enabled = available,
                modifier = Modifier.padding(12.dp))
            Text(name(c) + if (available) "" else if (th) " · ไม่พร้อม" else " · unavailable")
        }
    }
    Text("Android API ${caps.sdk} · ${report.abi}\n${report.provider} · ${caps.provider}\n" +
        "Profiles ${caps.profiles} · Messages ${caps.messages} · Mute ${report.audioMute}\n" +
        "GeckoView ${caps.gecko} · GLES ${caps.glEs shr 16}.${caps.glEs and 65535}\n" +
        "RAM ${report.freeMiB} MiB · Low ${report.lowRam} · Thermal ${report.thermal}\n" +
        report.decoders.joinToString(), style = MaterialTheme.typography.bodySmall)
    if (!caps.system) OutlinedButton(onClick = {
        runCatching { activity.startActivity(Intent(Settings.ACTION_APPLICATION_SETTINGS)) }
    }) { Text(if (th) "เปิดการตั้งค่า Android" else "Open Android settings") }
    pending?.let { choice ->
        AlertDialog(onDismissRequest = { pending = null }, title = { Text(name(choice)) },
            text = { Text(if (th) "การสลับจะปิดหน้าเกมที่กำลังเล่นและเปิดหน้าต่างใหม่ แต่ละเอนจินเก็บแท็บและข้อมูลเข้าสู่ระบบแยกกัน"
                else "Switching stops running games and reopens the window. Each engine keeps its own tabs and sign-ins.") },
            confirmButton = { TextButton({ pending = null; activity.selectEngine(choice) }) {
                Text(if (th) "สลับเอนจิน" else "Switch engine")
            } }, dismissButton = { TextButton({ pending = null }) { Text(if (th) "ยกเลิก" else "Cancel") } })
    }
}

@Composable
internal fun NativeAppShell(activity: MainActivity, engine: GeckoViewEngine?, systemFailed: Boolean) {
    var th by remember { mutableStateOf(activity.resources.configuration.locales[0].language == "th") }
    var allowed by remember { mutableStateOf<Boolean?>(null) }
    var games by remember { mutableStateOf(false) }
    LaunchedEffect(activity.reviewGameRequests) {
        if (activity.reviewGameRequests) {
            activity.reviewGameRequests = false
            games = true
        }
    }
    var settings by remember { mutableStateOf(false) }
    var cloud by remember { mutableStateOf(false) }
    var updates by remember { mutableStateOf(false) }
    @Composable fun updateButton() {
        if (allowed == true) OutlinedButton({ updates = true }) { Text("Wut Update Center") }
    }
    val full = engine?.full != null
    fun t(en: String, thai: String) = if (th) thai else en
    LaunchedEffect(engine) {
        val saved = withContext(Dispatchers.IO) {
            runCatching {
                val store = SessionStore(activity.applicationContext)
                store.load().settings.takeIf { store.snapshotReadable }
            }.getOrNull()
        }
        if (saved?.language == "th" || saved?.language == "en") th = saved.language == "th"
        // The proxy override in WebView cannot protect unrelated sockets. Never silently bypass it.
        allowed = saved?.network?.mode == NetworkMode.SYSTEM
        if (allowed == true && engine != null) {
            engine.restore()
            while (true) { delay(15_000); engine.trim() }
        }
    }
    DisposableEffect(full) {
        val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
        if (full) {
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        }
        onDispose { if (full) controller.show(WindowInsetsCompat.Type.systemBars()) }
    }
    BackHandler {
        when {
            games -> games = false
            settings -> settings = false
            engine?.back() == true -> Unit
            else -> activity.moveTaskToBack(true)
        }
    }
    MaterialTheme(colorScheme = browserColors(true)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding()) {
                if (!full) Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(if (engine == null) "WUT" else "WUT · GeckoView", Modifier.weight(1f), maxLines = 1,
                        color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium)
                    FilledTonalButton({ cloud = true }, enabled = allowed == true) { Text("Native Cloud") }
                    TextButton({ settings = true }) {
                        Text(t("Settings","ตั้งค่า"))
                    }
                }
                if (!full) TextButton({ games = true }, Modifier.padding(horizontal = 8.dp)) {
                    Text(t("Android Game Manager", "จัดการเกม Android"))
                }
                if (!full && allowed == false) Text(t("Network settings unavailable or using a WebView proxy. Direct connections are locked.",
                    "อ่านค่าเครือข่ายไม่ได้หรือเปิดพร็อกซี WebView อยู่ จึงปิดการเชื่อมต่อตรง"), Modifier.padding(12.dp))
                if (engine == null || allowed != true) {
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState(), overscrollEffect = null).padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (engine == null) Text(if (systemFailed) t("WebView could not start.", "เปิด WebView ไม่สำเร็จ")
                            else t("No active browser engine. Native Cloud is available independently.", "ไม่มีเอนจินที่พร้อมใช้ เปิด Native Cloud แยกได้"))
                        updateButton()
                        EngineSettings(activity, th)
                        HorizontalDivider()
                        CloudHostSwitch(activity, th, textOnly = systemFailed || allowed != true ||
                            !activity.engines.report.capabilities.system)
                    }
                } else GeckoBrowser(activity, engine, th)
            }
            // Opening settings must not detach a live Gecko display or reset a draft URL.
            if (settings) BrowserMenuSheet(t("Settings", "ตั้งค่า"), th, nested = false,
                back = { settings = false }, close = { settings = false }) {
                SettingsScroll {
                    SettingsGroup {
                        dev.wut.browser.ui.AdBlocking(th, gecko = true) { engine?.blockAds(it) }
                    }
                    SettingsGroup {
                        KeyboardSettings(th)
                        if (engine != null) Text(t("Web pages in GeckoView use the Android keyboard.",
                            "หน้าเว็บใน GeckoView ใช้แป้นพิมพ์ของ Android"), style = MaterialTheme.typography.bodySmall)
                    }
                    if (allowed == true) SettingsGroup { updateButton() }
                    SettingsGroup { EngineSettings(activity, th) }
                    var showPrivacy by remember { mutableStateOf(false) }
                    TextButton(onClick = { showPrivacy = !showPrivacy }) {
                        Text(t("Privacy & Profile Isolation", "ความเป็นส่วนตัวและการแยกโปรไฟล์"))
                    }
                    if (showPrivacy) dev.wut.browser.ui.ProfileIsolation(th, gecko = engine)
                    if (engine != null && allowed == true) SettingsGroup {
                        CloudHostSwitch(activity, th, textOnly = systemFailed ||
                            !activity.engines.report.capabilities.system)
                    }
                }
            }
            if (updates && allowed == true) Dialog(onDismissRequest = { updates = false }) {
                Surface(shape = MaterialTheme.shapes.large) {
                    Column(Modifier.verticalScroll(rememberScrollState(), overscrollEffect = null).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton({ updates = false }) { Text(t("Close", "ปิด")) }
                        UpdateCenter(activity, null, th, nativeSystemRoute = true)
                    }
                }
            }
            if (games) BrowserMenuSheet(t("Android Game Manager", "จัดการเกม Android"), th, nested = false,
                back = { games = false }, close = { games = false }) {
                dev.wut.browser.ui.AndroidGameManager(activity, null, th, close = { games = false }, hosts = null,
                    cloud = { games = false; cloud = true },
                    textOnly = systemFailed || allowed != true || !activity.engines.report.capabilities.system)
            }
            if (cloud) NativeCloudPanel(activity, th, allowed == true) { cloud = false }
        }
    }
}

@Composable
private fun ColumnScope.GeckoBrowser(activity: MainActivity, engine: GeckoViewEngine, th: Boolean) {
    fun t(en: String, thai: String) = if (th) thai else en
    val selected = engine.tab(engine.selected)
    var address by remember(selected?.id, selected?.url) { mutableStateOf(selected?.url.orEmpty()) }
    var ratio by remember { mutableFloatStateOf(.5f) }
    var rows by remember { mutableFloatStateOf(.5f) }
    LaunchedEffect(activity.incomingUrl, engine.ready) {
        val url = activity.incomingUrl ?: return@LaunchedEffect
        if (engine.ready) { address = url; activity.consumeIncomingUrl() }
    }
    if (engine.full == null) {
        Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).horizontalScroll(rememberScrollState()).padding(horizontal = 6.dp)) {
            engine.tabs.forEach { tab ->
                key(tab.id) {
                    FilterChip(selected = tab.id == engine.selected, onClick = { engine.show(tab.id) }, label = {
                        Text("${tab.number} · " + tab.title.ifBlank { tab.url }, Modifier.widthIn(max = 130.dp),
                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                    })
                    if (tab.id !in engine.visible && selected != null) TextButton({ engine.show(tab.id, true) }) {
                        Text(t("+ Split", "+ แบ่งจอ"))
                    }
                    Spacer(Modifier.width(6.dp))
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            WutTextField(th, address, { address = it.take(8192) }, Modifier.weight(1f), enabled = engine.ready,
                label = { Text("HTTPS") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                onGo = { engine.navigate(address) })
            Button({ engine.navigate(address) }, enabled = engine.ready) { Text(t("Go","ไป")) }
        }
        Row(Modifier.horizontalScroll(rememberScrollState())) {
            TextButton({ engine.navigate(address, new = true) }, enabled = engine.ready) { Text(t("+ Independent tab","+ แท็บแยก")) }
            if (selected != null) {
                TextButton({ engine.back() }) { Text(t("Back","ย้อนกลับ")) }
                TextButton(engine::forward) { Text(t("Forward","ถัดไป")) }
                TextButton(engine::reload) { Text(t("Reload","โหลดใหม่")) }
                TextButton(engine::mute) { Text(if (selected.muted) t("Unmute","เปิดเสียง") else t("Mute","ปิดเสียง")) }
                TextButton({ engine.fullscreen(true) }) { Text(t("Full screen","เต็มจอ")) }
                TextButton({ engine.share(selected.id) }) { Text(t("+ Same profile", "+ โปรไฟล์เดียวกัน")) }
                TextButton({ engine.park(selected.id) }) { Text(t("Park and keep profile", "พักและเก็บโปรไฟล์")) }
                var deleting by remember(selected.id) { mutableStateOf(false) }
                TextButton({ deleting = true }) { Text(t("Close tab","ปิดแท็บ")) }
                if (deleting) AlertDialog(onDismissRequest = { deleting = false },
                    title = { Text(t("Close tab?", "ปิดแท็บหรือไม่")) },
                    text = { Text(t("Closing the final tab deletes its local profile. Park the tab to keep your login.",
                        "เมื่อปิดแท็บสุดท้ายในโปรไฟล์ ข้อมูลในเครื่องจะถูกลบ หากต้องการเก็บบัญชีไว้ ให้เลือกพักแท็บ")) },
                    confirmButton = { TextButton({ deleting = false; engine.remove(selected.id) }) { Text(t("Close", "ปิด")) } },
                    dismissButton = { TextButton({ deleting = false }) { Text(t("Cancel", "ยกเลิก")) } })
            }
        }
    }
    engine.error?.let { Text(it, Modifier.padding(12.dp), color = MaterialTheme.colorScheme.error) }
    Box(Modifier.fillMaxWidth().weight(1f)) {
        if (engine.visible.isEmpty()) {
            val reason = if (activity.engines.choice == EngineChoice.AUTO)
                t("WebView is missing or lacks a required feature. ", "WebView ไม่พร้อมหรือรองรับฟีเจอร์ไม่ครบ ") else ""
            Text(reason + t("Enter an HTTPS address or select a tab to start GeckoView.",
                "พิมพ์ที่อยู่ HTTPS หรือแตะแท็บเพื่อเริ่มใช้ GeckoView"), Modifier.align(Alignment.Center).padding(24.dp))
        }
        PaneGrid(engine.visible, engine.full, ratio, rows, { ratio = it }, { rows = it }) { id ->
            val session = engine.session(id)
            if (session != null) AndroidView(factory = { context ->
                GeckoView(context).apply {
                    setViewBackend(GeckoView.BACKEND_TEXTURE_VIEW)
                    // End the current single-finger stream when a pinch begins.
                    var multi = false
                    setOnTouchListener { view, event ->
                        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
                            multi = false
                            if (engine.selected != id) engine.focus(id)
                        }
                        if (!multi && event.pointerCount > 1) {
                            multi = true
                            val cancel = MotionEvent.obtain(event)
                            cancel.action = MotionEvent.ACTION_CANCEL
                            try { view.onTouchEvent(cancel) } finally { cancel.recycle() }
                        }
                        multi
                    }
                }
            }, modifier = Modifier.fillMaxSize().then(if (engine.visible.size > 1 && engine.selected == id)
                    Modifier.border(1.dp, MaterialTheme.colorScheme.primary) else Modifier), onReset = null,
                update = { if (it.session !== session) { it.releaseSession(); it.setSession(session) } },
                onRelease = { it.releaseSession() })
            else TextButton({ engine.show(id, true) }) { Text(t("Retry", "ลองอีกครั้ง")) }
        }
        if (engine.full != null) FilledTonalButton({ engine.fullscreen(false) }, Modifier.align(Alignment.TopEnd)) {
            Text(t("Exit", "ออกเต็มจอ"))
        }
    }
}
