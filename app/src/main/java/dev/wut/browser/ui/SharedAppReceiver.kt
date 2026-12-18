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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.lifecycleScope
import dev.wut.browser.engine.CloudMachine
import dev.wut.browser.engine.DirectHosts
import dev.wut.browser.host.PeerWire
import kotlinx.coroutines.*
import org.json.JSONObject
import kotlin.math.abs

@Composable
internal fun SharedAppReceiver(direct: DirectHosts, host: CloudMachine, th: Boolean, onExit: (() -> Unit)? = null) {
    fun t(en: String, thai: String) = if (th) thai else en
    var show by remember { mutableStateOf(onExit != null) }
    if (onExit == null) Button({ show = true },Modifier.fillMaxWidth()) {
        Text(t("Play host apps","เล่นแอปบนโฮสต์") + " · " + host.target.name)
    }
    if (!show) return
    var list by remember { mutableStateOf(emptyList<Pair<String,String>>()) }
    var search by remember { mutableStateOf("") }
    var control by remember { mutableStateOf(false) }
    var lease by remember { mutableStateOf("") }
    var reload by remember { mutableIntStateOf(0) }
    var selected by remember { mutableStateOf("") }
    var image by remember { mutableStateOf<Bitmap?>(null) }
    var frame by remember { mutableStateOf("") }
    var imageUntil by remember { mutableLongStateOf(0L) }
    var stream by remember { mutableStateOf("") }
    var pressing by remember { mutableStateOf(false) }
    var touching by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    // Closing this dialog cancels its composition scope before a leave can reach the host.
    val lifecycleScope = LocalLifecycleOwner.current.lifecycleScope
    val unavailable = t("Stream ended. Check the host is unlocked, connected and still sharing.",
        "สตรีมสิ้นสุด ตรวจว่าโฮสต์ปลดล็อกแล้ว เชื่อมต่ออยู่ และยังอนุญาตให้แชร์")
    val enable = t("On the host, match the device code under Cloud Host → Paired devices. Choose Share apps with this device, then view only or control.",
        "ที่โฮสต์ เปิด Cloud Host → อุปกรณ์ที่จับคู่ ตรวจรหัสเครื่องให้ตรงกัน กดแชร์แอปให้เครื่องนี้ แล้วเลือกให้ดูอย่างเดียวหรือให้ควบคุม")
    fun args() = JSONObject().put("lease",lease).put("app",selected).put("stream",stream)
    fun clear() { image = null; frame = ""; imageUntil = 0L }
    // Polling pauses during holds and input acknowledgements. Neither can
    // extend the lifetime of the last image or its one-use input token.
    LaunchedEffect(imageUntil) {
        val until = imageUntil
        if (until == 0L) return@LaunchedEffect
        delay(until - SystemClock.elapsedRealtime())
        if (imageUntil == until) {
            clear()
            message = unavailable
        }
    }
    fun leave() {
        val old = args()
        if (stream.isNotBlank()) lifecycleScope.launch { runCatching { direct.sharedApp(host,"leave",old) } }
        clear()
        stream = ""
        selected = ""
        pressing = false
        touching = false
        search = ""
        reload++
    }
    fun dismiss() { leave(); show = false; onExit?.invoke() }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { dismiss() }
    LaunchedEffect(reload,selected) {
        if (selected.isEmpty()) {
            list = emptyList()
            if (host.appShare == "legacy" || host.appShare == "unsupported") {
                message = t("Requires Wut 0.4.7 on an Android 14+ host.","ต้องใช้ Wut 0.4.7 บนโฮสต์ Android 14 ขึ้นไป")
                return@LaunchedEffect
            }
            message = t("Checking…","กำลังตรวจสอบ…")
            try {
                val result = direct.sharedApp(host,"list",JSONObject())
                lease = result.getString("lease").also { require(PeerWire.hex.matches(it)) }
                control = result.getString("mode") == "control"
                val rows = result.getJSONArray("apps")
                require(rows.length() in 1..24)
                list = List(rows.length()) { i ->
                    val row = rows.getJSONObject(i)
                    row.getString("id").also { require(PeerWire.hex.matches(it)) } to row.getString("name").take(64)
                }
                message = if (control) t("Choose an app to open","เลือกแอปเพื่อเปิด") else t("View only. The owner must open the app first.","ดูอย่างเดียว เจ้าของต้องเปิดแอปก่อน")
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { message = enable }
            return@LaunchedEffect
        }
        try {
            message = t("Opening…","กำลังเปิด…")
            stream = direct.sharedApp(host,"open",args()).getString("stream")
            require(PeerWire.hex.matches(stream))
            while (isActive) {
                if (!pressing && !touching) {
                    val until = SystemClock.elapsedRealtime() + 4500
                    val result = withTimeoutOrNull(4500) { direct.sharedApp(host,"frame",args()) } ?: error("Timeout")
                    if (!pressing && !touching && result.optString("state") == "ready") {
                        val bytes = Base64.decode(result.getString("jpeg").also { require(it.length < 1500000) },Base64.NO_WRAP)
                        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                        BitmapFactory.decodeByteArray(bytes,0,bytes.size,options)
                        require(options.outWidth in 1..960 && options.outHeight in 1..960)
                        val decoded = requireNotNull(BitmapFactory.decodeByteArray(bytes,0,bytes.size))
                        require(SystemClock.elapsedRealtime() < until)
                        frame = result.getString("frame").also { require(PeerWire.hex.matches(it)) }
                        image = decoded
                        imageUntil = until
                        message = if (control) t("Tap, hold or swipe to scroll","แตะ กดค้าง หรือปัดเพื่อเลื่อน") else t("View only","ดูอย่างเดียว")
                    } else if (result.optString("state") == "hidden") {
                        clear()
                        val name = list.firstOrNull { it.first == selected }?.second.orEmpty()
                        message = when {
                            result.optString("reason") == "protected" -> t("Android protects this window. Choose another app.",
                                "Android ป้องกันภาพหน้าต่างนี้ โปรดเปลี่ยนแอป")
                            !control -> t("View only. On the host open $name and leave it in front. For control, change access on the host and choose the app again.",
                                "ดูอย่างเดียว กดเปิด $name บนโฮสต์แล้วค้างไว้หน้าเกม หากต้องการเล่น ให้เจ้าของเปลี่ยนสิทธิ์ควบคุมแล้วเลือกแอปอีกครั้ง")
                            else -> t("Open $name on the host and leave it in front. Protected windows cannot be shared.",
                                "เปิด $name บนโฮสต์แล้วค้างไว้หน้าเกม หน้าต่างที่ป้องกันภาพจะแชร์ไม่ได้")
                        }
                    }
                }
                delay(650)
            }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { clear(); message = unavailable }
    }
    AlertDialog(onDismissRequest = ::dismiss,
        title = { Text(host.target.name + " · " + host.deviceCode) },
        text = {
            Column {
                Text(message)
                if (selected.isEmpty()) {
                    Column(Modifier.verticalScroll(rememberScrollState())) {
                        if (list.size > 4) WutTextField(th, search, { search = it },
                            label = { Text(t("Find game or app","ค้นหาเกมหรือแอป")) })
                        val matches = list.filter { it.second.contains(search.trim(), ignoreCase = true) }
                        if (list.isNotEmpty() && matches.isEmpty()) Text(t("No matching apps","ไม่พบแอปที่ตรงกัน"))
                        for ((id,name) in matches) Button({ selected = id },Modifier.fillMaxWidth()) { Text(name) }
                    }
                }
                image?.let { picture ->
                    Image(picture.asImageBitmap(),list.firstOrNull { it.first == selected }?.second,
                        Modifier.fillMaxWidth().aspectRatio(picture.width.toFloat()/picture.height)
                            .pointerInput(stream) {
                                if (!control) return@pointerInput
                                awaitEachGesture {
                                    val down = awaitFirstDown()
                                    if (pressing || frame.isBlank()) return@awaitEachGesture
                                    val command = args().put("frame",frame).put("x",down.position.x / size.width)
                                        .put("y",down.position.y / size.height)
                                    // Polling during a hold replaces the frame token at the host.
                                    touching = true
                                    val up = try { waitForUpOrCancellation() } finally { touching = false }
                                    if (up == null || frame != command.getString("frame") ||
                                        SystemClock.elapsedRealtime() >= imageUntil) return@awaitEachGesture
                                    val dy = up.position.y - down.position.y
                                    val kind = when {
                                        abs(dy) > 22.dp.toPx() -> if (dy < 0) "forward" else "backward"
                                        abs(up.position.x-down.position.x) > 22.dp.toPx() -> return@awaitEachGesture
                                        up.uptimeMillis-down.uptimeMillis > 520 -> "hold"
                                        else -> "tap"
                                    }
                                    pressing = true
                                    frame = ""
                                    val current = stream
                                    scope.launch {
                                        val ok = runCatching { direct.sharedApp(host,"input",command.put("kind",kind))
                                            .getBoolean("accepted") }.getOrDefault(false)
                                        if (stream == current) {
                                            if (!ok) message = t("Action unavailable. Canvas games may lack Android controls.",
                                                "สั่งงานไม่ได้ เกมที่วาดบน Canvas อาจไม่มีปุ่มที่ Android ควบคุมได้")
                                            pressing = false
                                        }
                                    }
                                }
                            })
                }
            }
        },
        confirmButton = { TextButton(::dismiss) { Text(t("Close","ปิด")) } },
        dismissButton = { TextButton(::leave) {
            Text(if (selected.isEmpty()) t("Refresh apps","โหลดรายการอีกครั้ง") else t("Choose another app","เปลี่ยนแอป"))
        } })
}
