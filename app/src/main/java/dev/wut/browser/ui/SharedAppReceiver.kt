package dev.wut.browser.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.SystemClock
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.lifecycleScope
import dev.wut.browser.core.CloudTarget
import org.json.JSONArray
import dev.wut.browser.engine.CloudMachine
import dev.wut.browser.engine.DirectHosts
import dev.wut.browser.host.PeerWire
import kotlinx.coroutines.*
import org.json.JSONObject
import kotlin.math.abs
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.background

internal data class SharedAppTab(val host: CloudMachine, val key: String, val title: String) {
    val id get() = host.target.id + ":" + host.deviceCode + ":" + key
}

// Restore tab chips without opening a host window or retaining a stream capability.
internal fun savedAppTabs(data: String): List<SharedAppTab> = runCatching {
    val rows = JSONArray(data)
    (0 until rows.length()).mapNotNull { i -> runCatching {
        val row = rows.getJSONObject(i)
        val target = CloudTarget(row.getString("host"),row.getString("label"))
        val device = row.getString("device")
        val key = row.getString("key")
        require(device.matches(Regex("[a-f0-9]{10}")) && PeerWire.hex.matches(key) && PeerWire.hex.matches(target.id))
        SharedAppTab(CloudMachine(target,"",true,direct=true,appShare="off",deviceCode=device),key,
            row.getString("title").take(64))
    }.getOrNull() }.distinctBy { it.id }
}.getOrDefault(emptyList())

internal fun tabBookmarks(tabs: List<SharedAppTab>) = JSONArray().apply {
    for (tab in tabs) put(JSONObject().put("host",tab.host.target.id).put("label",tab.host.target.name)
        .put("device",tab.host.deviceCode).put("key",tab.key).put("title",tab.title))
}.toString()

private data class SharedChoice(
    val tab: SharedAppTab, val app: String, val lease: String, val control: Boolean,
    val independent: Boolean, val group: String?, val pending: Boolean, val canRequest: Boolean, val wpLab:Boolean=false,
)

private suspend fun DirectHosts.choices(host: CloudMachine): List<SharedChoice> {
    val data = sharedApp(host,"list",JSONObject())
    val lease = data.getString("lease").also { require(PeerWire.hex.matches(it)) }
    val control = data.getString("mode") == "control"
    val rows = data.getJSONArray("apps")
    require(rows.length() in 1..24)
    return List(rows.length()) { i ->
        val row = rows.getJSONObject(i)
        val id = row.getString("id").also { require(PeerWire.hex.matches(it)) }
        val key = row.optString("tab",id).also { require(PeerWire.hex.matches(it)) }
        SharedChoice(SharedAppTab(host,key,row.getString("name").take(64)),id,lease,control,
            data.optBoolean("independent"), row.optString("group").takeIf { PeerWire.hex.matches(it) },
            row.optBoolean("pending"), row.optBoolean("canRequest"), row.optBoolean("wpLab"))
    }
}

@Composable
internal fun SharedAppReceiver(direct: DirectHosts, host: CloudMachine, th: Boolean,
                              play: (SharedAppTab) -> Unit, onExit: (() -> Unit)? = null) {
    fun t(en: String, thai: String) = if (th) thai else en
    var show by remember { mutableStateOf(onExit != null) }
    var list by remember { mutableStateOf(emptyList<SharedChoice>()) }
    var search by remember { mutableStateOf("") }
    var reload by remember { mutableIntStateOf(0) }
    var checking by remember { mutableStateOf(true) }
    var foreground by remember { mutableStateOf(true) }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { foreground = false; list = emptyList() }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { foreground = true }
    val supported = host.appShare !in setOf("legacy","unsupported")
    LaunchedEffect(host.target.id,host.deviceCode,foreground,reload,supported) {
        if (!foreground || !supported) return@LaunchedEffect
        while (isActive) {
            try { list = direct.choices(host) }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) { list = emptyList() }
            checking = false
            delay(4000)
        }
    }
    fun dismiss() { show = false; onExit?.invoke() }
    fun select(choice: SharedChoice) { dismiss(); play(choice.tab) }
    if (onExit == null) {
        if (list.size in 1..4) {
            for (item in list) Button({ select(item) }, Modifier.fillMaxWidth()) {
                Text(item.tab.title + " · " + host.target.name + if (item.control) "" else t(" · View only"," · ดูอย่างเดียว"))
            }
        } else Button({ show = true },Modifier.fillMaxWidth()) {
            Text(t("Play host apps","เล่นแอปบนโฮสต์") + " · " + host.target.name)
        }
    }
    if (!show) return
    AlertDialog(onDismissRequest = ::dismiss, title = { Text(host.target.name + " · " + host.deviceCode) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                when {
                    !supported -> Text(t("Update the host and share a Native screen from Android Game Manager.","อัปเดตโฮสต์แล้วแชร์จอ Native จากเมนูจัดการเกม Android"))
                    checking -> CircularProgressIndicator()
                    list.isEmpty() -> Text(t("Ask the host to share games with this device under Paired devices. This list updates automatically.",
                        "ให้โฮสต์เลือกเกมให้เครื่องนี้ใน “อุปกรณ์ที่จับคู่” รายการจะอัปเดตเอง ไม่ต้องสแกนใหม่"))
                    !list.first().control -> Text(t("View only. Open the game on the host.","ดูอย่างเดียว ให้เจ้าของเปิดเกมบนโฮสต์"))
                }
                if (list.size > 4) WutTextField(th, search, { search = it },
                    label = { Text(t("Find game or app","ค้นหาเกมหรือแอป")) })
                val matches = list.filter { list.size <= 4 || it.tab.title.contains(search.trim(),true) }
                if (list.isNotEmpty() && matches.isEmpty()) Text(t("No matching apps","ไม่พบแอปที่ตรงกัน"))
                for (item in matches) Button({ select(item) },Modifier.fillMaxWidth()) { Text(item.tab.title) }
            }
        },
        confirmButton = { TextButton(::dismiss) { Text(t("Close","ปิด")) } },
        dismissButton = { TextButton({ reload++ }) { Text(t("Refresh apps","โหลดรายการอีกครั้ง")) } })
}

@Composable
internal fun SharedAppGrid(direct: DirectHosts, tab: SharedAppTab, th: Boolean,
                           choose: () -> Unit, save: (SharedAppTab) -> Unit, close: (SharedAppTab, SharedAppTab?) -> Unit) {
    val screens = remember { mutableStateListOf(tab) }
    LaunchedEffect(tab.id) {
        if (screens.none { it.id == tab.id }) { screens.clear(); screens.add(tab) }
    }
    var focusedId by remember { mutableStateOf(tab.id) }
    LaunchedEffect(screens.map { it.id }) {
        if (screens.none { it.id == focusedId }) focusedId = screens.firstOrNull()?.id.orEmpty()
    }
    var adding by remember { mutableStateOf<SharedAppTab?>(null) }
    var revision by remember { mutableIntStateOf(0) }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val columns = if (screens.size > 1 && maxWidth >= 600.dp) 2 else 1
        val rows = maxOf(1, (screens.size + columns - 1) / columns)
        val height = if (rows == 1) maxHeight else (maxHeight / rows).coerceAtLeast(218.dp)
        LazyVerticalGrid(GridCells.Fixed(columns), Modifier.fillMaxSize()) {
            items(screens, key = { it.id }) { screen ->
                Box(Modifier.height(height)) {
                    SharedAppPlayer(direct, screen, th, revision, screens.size > 1, focusedId == screen.id,
                        focus = { focusedId = screen.id }, choose = choose,
                        add = { adding = screen },
                        close = {
                            screens.remove(screen)
                            close(screen, screens.firstOrNull())
                        })
                }
            }
        }
    }
    adding?.let { source ->
        AddSharedScreen(direct, source, screens.map { it.key }, th, { adding = null }) { first, next ->
            adding = null
            val index = screens.indexOfFirst { it.key == first.key }
            if (index >= 0 && screens.none { it.key == next.key }) {
                screens[index] = first
                screens.add(next)
                save(first)
                save(next)
                revision++
            }
        }
    }
}

@Composable
private fun AddSharedScreen(direct: DirectHosts, source: SharedAppTab, shown: List<String>, th: Boolean,
                            dismiss: () -> Unit, join: (SharedAppTab, SharedAppTab) -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    var rows by remember { mutableStateOf<List<SharedChoice>?>(null) }
    var foreground by remember { mutableStateOf(true) }
    var sending by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { foreground = false; rows = null }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { foreground = true }
    LaunchedEffect(foreground, refresh) {
        if (!foreground) return@LaunchedEffect
        while (isActive) {
            try {
                val list = direct.choices(source.host)
                rows = list
                val current = list.singleOrNull { it.tab.key == source.key }
                if (current != null && current.independent && current.group != null) {
                    val next = list.firstOrNull { it.group == current.group && it.tab.key !in shown }
                    if (next != null) { join(current.tab, next.tab); return@LaunchedEffect }
                }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { rows = emptyList() }
            delay(2500)
        }
    }
    val current = rows?.singleOrNull { it.tab.key == source.key }
    AlertDialog(onDismissRequest = dismiss, title = { Text(t("Add game screen", "เพิ่มจอเกม") + " · " + source.title) },
        text = { Column(Modifier.verticalScroll(rememberScrollState())) {
            Text(source.host.target.name + " · " + source.host.deviceCode)
            Text(when {
                rows == null -> t("Checking…", "กำลังตรวจสิทธิ์…")
                current == null -> t("Share both screens on the same host, including the original.", "รอให้โฮสต์เดิมแชร์ทั้งสองจอรวมจอต้นฉบับ")
                current.pending -> t("Tap the Wut notification on Android to approve the screens.", "ส่งคำขอแล้ว แตะการแจ้งเตือน Wut บน Android แล้วอนุญาตจอที่ต้องการ")
                failed -> t("Request failed. Check host access.", "ส่งคำขอไม่ได้ ตรวจสิทธิ์ที่โฮสต์")
                current.canRequest -> t("Ask the owner for a separate copy.", "ขอให้เจ้าของเปิดชุดแยกสำหรับเกมนี้")
                else -> t("In Android Game Manager, open both copies and share both under Devices.", "ที่จัดการเกม Android เปิดทั้งสองชุดแล้วเลือกแชร์ทั้งสองจอในอุปกรณ์")
            })
            if (current?.independent == true) for (row in rows.orEmpty()) {
                if (row.tab.key !in shown) TextButton({ join(current.tab, row.tab) }) { Text(row.tab.title) }
            }
        } },
        confirmButton = {
            if (current != null && current.control && current.canRequest && !current.pending) Button({
                sending = true
                scope.launch {
                    try {
                        val reply = direct.sharedApp(source.host, "requestScreen",
                            JSONObject().put("app", current.app).put("lease", current.lease))
                        failed = !reply.optBoolean("pending")
                    } catch (e: CancellationException) { throw e }
                    catch (_: Exception) { failed = true }
                    finally { sending = false; refresh++ }
                }
            }, enabled = !sending) { Text(t("Request screen", "ขอเพิ่มจอจากโฮสต์")) }
        },
        dismissButton = { TextButton(dismiss) { Text(t("Close", "ปิด")) } })
}

@Composable
private fun SharedAppPlayer(direct: DirectHosts, tab: SharedAppTab, th: Boolean, revision: Int, grid: Boolean, focused: Boolean, focus: () -> Unit,
                            choose: () -> Unit, add: () -> Unit, close: () -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    val host = tab.host
    var reload by remember { mutableIntStateOf(0) }
    var cap by remember { mutableIntStateOf(0) }
    var maxEdgeLimit by remember { mutableIntStateOf(960) }
    var targetFps by remember(tab.id) { mutableIntStateOf(0) }
    var targetEdge by remember(tab.id) { mutableIntStateOf(0) }
    var showQuality by remember { mutableStateOf(false) }
    var measured by remember { mutableStateOf("—") }
    val isFocused by rememberUpdatedState(focused || !grid)
    val onFocus by rememberUpdatedState(focus)
    LaunchedEffect(focused, grid) { if (!isFocused) showQuality = false }
    var foreground by remember { mutableStateOf(true) }
    var control by remember { mutableStateOf(false) }
    var image by remember { mutableStateOf<Bitmap?>(null) }
    var frame by remember { mutableStateOf("") }
    var editor by remember { mutableStateOf("") }
    var writing by remember { mutableStateOf(false) }
    var imageUntil by remember { mutableLongStateOf(0L) }
    var stream by remember { mutableStateOf("") }
    var pressing by remember { mutableStateOf(false) }
    var touching by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    val lifecycleScope = LocalLifecycleOwner.current.lifecycleScope
    val unavailable = t("Check the host and game access.","ตรวจการเชื่อมต่อและสิทธิ์เกมที่โฮสต์")
    var selected by remember { mutableStateOf<SharedChoice?>(null) }
    var showWpLab by remember(tab.id){mutableStateOf(false)}
    fun args() = JSONObject().put("lease",selected?.lease).put("app",selected?.app).put("stream",stream)
    fun clear() { editor = ""; writing = false; image = null; frame = ""; imageUntil = 0L; measured = "—" }
    LaunchedEffect(imageUntil) {
        val until = imageUntil
        if (until == 0L) return@LaunchedEffect
        delay(until - SystemClock.elapsedRealtime())
        if (imageUntil == until) { clear(); message = unavailable }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { foreground = false; clear() }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { foreground = true }
    LaunchedEffect(reload,foreground,revision) {
        if (!foreground) return@LaunchedEffect
        var retry = true
        while (isActive) {
            try {
                message = t("Connecting…","กำลังเชื่อมต่อ…")
                val match = direct.choices(host).singleOrNull { it.tab.key == tab.key } ?: error("Unavailable")
                if (grid && !match.independent) error("Single window")
                selected = match
                control = match.control
                val opened = direct.sharedApp(host,"open",args().put("performanceV2", true))
                stream = opened.getString("stream").also { require(PeerWire.hex.matches(it)) }
                cap = opened.optInt("maxFps").takeIf { it == 3 || it == 10 || it == 15 } ?: 0
                maxEdgeLimit = if (opened.optInt("maxEdge") == 720) 720 else 960
                if (targetFps > (if (cap == 0) 2 else cap)) targetFps = 0
                val paints = ArrayDeque<Long>()
                while (isActive) {
                    val began = SystemClock.elapsedRealtime()
                    val rate = if (isFocused) targetFps.takeIf { it > 0 } ?: cap.takeIf { it > 0 } ?: 2 else 1
                    var retryMs = 0L
                    if (!pressing && !touching) {
                        val until = SystemClock.elapsedRealtime() + 4500
                        val frameArgs = args().put("keyboard", control && !grid)
                        if (cap > 0) frameArgs.put("fps",rate)
                        val edge = if (!isFocused) 240 else if (targetEdge > 0) minOf(targetEdge,maxEdgeLimit) else if (grid) 480 else maxEdgeLimit
                        frameArgs.put("maxEdge",edge)
                        val result = withTimeoutOrNull(4500) { direct.sharedApp(host,"frame",frameArgs) } ?: error("Timeout")
                        if (!pressing && !touching && result.optString("state") == "ready") {
                            val decoded = withContext(Dispatchers.Default) {
                                val bytes = Base64.decode(result.getString("jpeg").also { require(it.length < 1500000) },Base64.NO_WRAP)
                                val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                                BitmapFactory.decodeByteArray(bytes,0,bytes.size,options)
                                require(options.outWidth in 1..960 && options.outHeight in 1..960)
                                requireNotNull(BitmapFactory.decodeByteArray(bytes,0,bytes.size))
                            }
                            // A gesture can begin while decoding off the UI thread.
                            if (pressing || touching) { decoded.recycle(); continue }
                            require(SystemClock.elapsedRealtime() < until)
                            frame = result.getString("frame").also { require(PeerWire.hex.matches(it)) }
                            val key = result.optString("editor").takeIf { control && PeerWire.hex.matches(it) }.orEmpty()
                            if (key != editor) { editor = key; writing = key.isNotEmpty() }
                            image = decoded
                            val at = SystemClock.elapsedRealtime()
                            paints.addLast(at)
                            while (paints.isNotEmpty() && paints.first() < at - 4000) paints.removeFirst()
                            measured = if (paints.size > 1) "%.1f".format((paints.size-1)*1000.0/(at-paints.first()).coerceAtLeast(1)) else "—"
                            imageUntil = until
                            retry = true
                            message = if (control) t("Tap, hold or drag","แตะ กดค้าง หรือลาก") else t("View only","ดูอย่างเดียว")
                        } else if (result.optString("state") == "wait") {
                            if (result.optString("reason") == "capture-busy") {
                                frame = ""
                                editor = ""
                                writing = false
                                message = t("Waiting for next frame…","กำลังรอเฟรมถัดไป…")
                            }
                            retryMs = result.optLong("retryMs",150).coerceIn(50L,1000L)
                        } else if (result.optString("state") == "hidden") {
                            retryMs = 1000
                            paints.clear()
                            clear()
                            message = if (result.optString("reason") == "protected")
                                t("Android protects this window.","Android ป้องกันภาพหน้าต่างนี้")
                            else t("Open the game on the host and keep it visible.","เปิดเกมบนโฮสต์แล้วค้างไว้ด้านหน้า")
                        }
                    }
                    delay(maxOf(0L,retryMs,(1000L + rate - 1) / rate - (SystemClock.elapsedRealtime()-began)))
                }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                message = unavailable
                if (!retry || stream.isEmpty()) break
                retry = false
            } finally {
                val old = args()
                if (stream.isNotEmpty()) lifecycleScope.launch { runCatching { direct.sharedApp(host,"leave",old) } }
                clear()
                stream = ""
                touching = false
                pressing = false
            }
        }
    }
    if(showWpLab && selected?.wpLab==true && stream.isNotBlank() && foreground) {
        WpLiveLabReceiver(image,th,{ data->
            check(foreground && stream.isNotBlank() && selected?.wpLab==true)
            val body=args()
            data.keys().forEach{body.put(it,data.get(it))}
            direct.sharedApp(host,"wpLab",body)
        },{showWpLab=false})
    }
    Surface(Modifier.fillMaxSize()) {
        Column {
            Text((if (grid) tab.title + " · " else "") + message, Modifier.padding(horizontal = 8.dp),
                style = MaterialTheme.typography.bodySmall, maxLines = 2)
            Row(Modifier.horizontalScroll(rememberScrollState()), verticalAlignment=Alignment.CenterVertically) {
                if(selected?.wpLab==true && stream.isNotBlank()) FilledTonalButton({showWpLab=true}){Text("WP Lab")}
                FilledTonalButton(add) { Text(t("+ Add game screen", "+ เพิ่มจอเกม")) }
                if (image == null) TextButton({ reload++ }) { Text(t("Retry","ลองอีกครั้ง")) }
                if (editor.isNotEmpty()) TextButton({ writing = true }) { Text(t("Keyboard","แป้นพิมพ์")) }
                TextButton(choose) { Text(t("Games","เปลี่ยนเกม")) }
                TextButton(close) { Text(t("Close tab","ปิดแท็บ")) }
            }
            if (writing && control && editor.isNotEmpty()) key(stream, editor) {
                var draft by remember { mutableStateOf("") }
                val focus = remember { FocusRequester() }
                LaunchedEffect(focus) { focus.requestFocus() }
                fun sendText() {
                    if (pressing || !foreground || frame.isBlank() || SystemClock.elapsedRealtime() >= imageUntil) return
                    val session = stream
                    val command = args().put("kind","text").put("editor",editor).put("frame",frame).put("text",draft)
                    draft = ""
                    writing = false
                    pressing = true
                    frame = ""
                    scope.launch {
                        val ok = runCatching { direct.sharedApp(host,"input",command).getBoolean("accepted") }.getOrDefault(false)
                        if (session == stream) {
                            pressing = false
                            if (!ok) message = t("Select the text field again.","เลือกช่องข้อความอีกครั้ง")
                        }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    WutTextField(th, draft, { draft = it.take(512) }, Modifier.weight(1f).focusRequester(focus),
                        label = { Text(t("Replace focused text","แทนที่ข้อความในช่องที่เลือก")) }, onGo = ::sendText)
                    TextButton(::sendText) { Text(t("Send","ส่ง")) }
                    TextButton({ writing = false }) { Text(t("Cancel","ยกเลิก")) }
                }
            }
            Box(Modifier.weight(1f).fillMaxWidth().background(Color.Black),contentAlignment=Alignment.Center) {
                image?.let { picture ->
                    Image(picture.asImageBitmap(),tab.title,
                        Modifier.aspectRatio(picture.width.toFloat()/picture.height)
                            .pointerInput(stream, control) {
                                awaitEachGesture {
                                    val down = awaitFirstDown()
                                    if (!isFocused) { onFocus(); return@awaitEachGesture }
                                    if (!control) return@awaitEachGesture
                                    if (pressing || frame.isBlank()) return@awaitEachGesture
                                    val command = args().put("frame",frame).put("x",down.position.x / size.width)
                                        .put("y",down.position.y / size.height)
                                    touching = true
                                    val up = try { waitForUpOrCancellation() } finally { touching = false }
                                    if (up == null || frame != command.getString("frame") ||
                                        SystemClock.elapsedRealtime() >= imageUntil) return@awaitEachGesture
                                    val move = up.position - down.position
                                    val kind = when {
                                        move.getDistance() > 12.dp.toPx() -> if (abs(move.x)>abs(move.y)) "drag"
                                            else if (move.y < 0) "forward" else "backward"
                                        up.uptimeMillis-down.uptimeMillis > 520 -> "hold"
                                        else -> "tap"
                                    }
                                    command.put("endX",up.position.x / size.width).put("endY",up.position.y / size.height)
                                    pressing = true
                                    frame = ""
                                    val current = stream
                                    scope.launch {
                                        val ok = runCatching { direct.sharedApp(host,"input",command.put("kind",kind))
                                            .getBoolean("accepted") }.getOrDefault(false)
                                        if (stream == current) {
                                            if (!ok) message = t("Touch declined. Check the game on the host.",
                                                "แตะไม่ได้ ตรวจว่าเกมอยู่ด้านหน้าและไม่มีหน้าต่างบัง")
                                            pressing = false
                                        }
                                    }
                                }
                            })
                }
                if (isFocused && image != null) {
                    SmallFloatingActionButton(
                        onClick = { showQuality = true },
                        modifier = Modifier.align(Alignment.TopEnd).padding(8.dp)
                    ) { Text("⚡ " + measured + " FPS", Modifier.padding(horizontal=8.dp)) }
                }
            }
        }
    }
    if (showQuality && isFocused) {
        AlertDialog(onDismissRequest={showQuality=false}, title={Text(t("Picture quality · this screen","คุณภาพภาพ · จอนี้"))},
            text={
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text(t("Target FPS","เป้าหมาย FPS") + " · " + measured + " FPS " + t("received","รับจริง"))
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        for (rate in listOf(0,1,2,3,5,10,15).filter { it <= (if (cap == 0) 2 else cap) })
                            FilterChip(targetFps==rate,{targetFps=rate},{Text(if(rate==0)t("Auto","อัตโนมัติ") else "$rate FPS")})
                    }
                    TextButton({targetFps=if(cap==0)2 else cap}) {Text(t("⚡ Boost FPS","⚡ บูสต์ FPS"))}
                    Text(t("Longest side","ความละเอียดด้านยาว"))
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        for (edge in listOf(0,144,240,360,480,720,960).filter { it<=maxEdgeLimit })
                            FilterChip(targetEdge==edge,{targetEdge=edge},{Text(if(edge==0)t("Auto","อัตโนมัติ") else "$edge px")})
                    }
                    Text(t("Actual speed depends on host and network.","ความเร็วจริงขึ้นกับโฮสต์และเครือข่าย"))
                }
            },confirmButton={TextButton({showQuality=false}){Text(t("Done","เสร็จ"))}})
    }
}
