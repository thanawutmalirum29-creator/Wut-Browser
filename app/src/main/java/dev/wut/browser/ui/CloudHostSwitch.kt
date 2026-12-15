package dev.wut.browser.ui

import android.Manifest
import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.ui.graphics.asImageBitmap
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.json.JSONObject
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.SystemClock
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import dev.wut.browser.MainActivity
import dev.wut.browser.engine.DirectHosts
import dev.wut.browser.host.CloudHostService
import dev.wut.browser.host.HostedWebView
import kotlinx.coroutines.delay

@Composable
internal fun CloudHostSwitch(activity: MainActivity, th: Boolean) {
    fun t(en: String, thai: String) = if (th) thai else en
    var state by remember { mutableStateOf("off") }
    var sessions by remember { mutableIntStateOf(0) }
    var lastReport by remember { mutableLongStateOf(0) }
    var details by remember { mutableStateOf(JSONObject()) }
    var show by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<Pair<String,String>?>(null) }
    val running = state in setOf("ready", "connecting")
    fun manage(op: String, value: String = "") {
        activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
            .putExtra("op", op).putExtra("value", value))
    }
    val supported = remember { Build.VERSION.SDK_INT >= 33 &&
        runCatching { HostedWebView.supported() }.getOrDefault(false) }

    DisposableEffect(activity) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                state = intent.getStringExtra("state") ?: "off"
                details = JSONObject(intent.getStringExtra("details") ?: "{}")
                sessions = intent.getIntExtra("sessions", 0)
                lastReport = SystemClock.elapsedRealtime()
            }
        }
        ContextCompat.registerReceiver(activity, receiver, IntentFilter(CloudHostService.STATUS),
            ContextCompat.RECEIVER_NOT_EXPORTED)
        onDispose { activity.unregisterReceiver(receiver) }
    }
    LaunchedEffect(activity) {
        while (true) {
            if ((state == "ready" || state == "connecting") && SystemClock.elapsedRealtime() - lastReport > 6_000)
                state = "off"
            activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName))
            delay(2_000)
        }
    }
    val service = Intent(activity, CloudHostService::class.java)
    fun start() {
        lastReport = SystemClock.elapsedRealtime()
        state = "connecting"
        runCatching { ContextCompat.startForegroundService(activity, service.setAction(CloudHostService.START)) }.onFailure { state = "failed" }
    }
    val notifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) start() else state = "permission"
    }
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 10.dp)) {
            Text("Cloud Host")
            Text(when {
                state == "ready" -> t("Listening · $sessions tabs", "รอการเชื่อมต่อ · $sessions แท็บ")
                state == "connecting" -> t("Preparing private host…", "กำลังเตรียมโฮสต์ส่วนตัว…")
                state == "failed" -> t("Cannot start. Check WebView and the network.", "เปิดไม่ได้ ตรวจ WebView และเครือข่าย")
                state == "permission" -> t("Allow notifications to show Stop.", "อนุญาตการแจ้งเตือนเพื่อแสดงปุ่มหยุด")
                !supported -> t("Requires Android 13+ and a compatible WebView.", "ต้องใช้ Android 13 ขึ้นไปและ WebView ที่รองรับ")
                else -> t("Only paired devices can use your IP, data and battery. Silent snapshots. Stop revokes access.",
                    "เฉพาะเครื่องที่จับคู่จะใช้ IP อินเทอร์เน็ตและแบตเตอรี่ของคุณ ภาพไม่มีเสียง กดหยุดเพื่อเพิกถอนสิทธิ์")
            }, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = running, enabled = running || supported, onCheckedChange = { enabled ->
            if (!enabled) {
                // Explicit owner stop invalidates the activation and stored grants.
                runCatching { activity.startService(service.setAction(CloudHostService.STOP)) }
                    .onFailure { state = "failed"; return@Switch }
                state = "off"
                show = false
            } else if (Build.VERSION.SDK_INT >= 33) {
                show = true
                notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        })
    }
    if (state != "ready") return
    OutlinedButton({ show = !show }, Modifier.fillMaxWidth()) {
        Text(t("Manage host · code and devices", "จัดการโฮสต์ · รหัสและอุปกรณ์"))
    }
    if (!show) return
    confirm?.let { (op,value) ->
        AlertDialog(onDismissRequest = { confirm = null },
            title = { Text(t("Confirm Host action","ยืนยันการจัดการ Host")) },
            text = { Text(when(op) {
                "relay" -> if (value.isBlank()) t("Disable this Host’s relay?", "ปิด Relay ของ Host นี้ใช่ไหม")
                    else t("Allow $value to route encrypted sessions and see network metadata? Only allow a trusted operator.",
                        "อนุญาตให้ $value ส่งต่อข้อมูลที่เข้ารหัสและเห็นข้อมูลเครือข่ายใช่ไหม เลือกผู้ดูแลที่ไว้ใจเท่านั้น")
                "stopTab" -> t("Close this remote tab and remove its profile?", "ปิดแท็บนี้และลบโปรไฟล์ของแท็บใช่ไหม")
                "pauseTab" -> t("Pause new images for this tab?", "พักการส่งภาพใหม่ของแท็บนี้ใช่ไหม")
                "revoke" -> t("Remove this device and its tabs?", "เพิกถอนเครื่องนี้และปิดแท็บทั้งหมดของเครื่องนี้ใช่ไหม")
                else -> t("Disconnect this device and close its tabs?", "ตัดการเชื่อมต่อและปิดแท็บทั้งหมดของเครื่องนี้ใช่ไหม")
            }) },
            confirmButton = { TextButton({ manage(op,value); confirm = null }) { Text(t("Confirm","ยืนยัน")) } },
            dismissButton = { TextButton({ confirm = null }) { Text(t("Cancel","ยกเลิก")) } })
    }
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        Text(t("Start after reboot and unlock","เริ่มหลังเปิดเครื่องและปลดล็อก"),Modifier.weight(1f))
        Switch(checked=details.optBoolean("boot"),onCheckedChange={ manage("boot",it.toString()) })
    }
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        Text(t("Keep CPU awake for active tabs while locked","ให้ CPU ทำงานขณะล็อกจอและมีแท็บใช้งาน"),Modifier.weight(1f))
        Switch(checked=details.optBoolean("wake"),onCheckedChange={ manage("wake",it.toString()) })
    }
    Text(t("Android may restrict background operation. Power saving or severe heat releases the wake lock. Stop clears pairing and recovery.",
        "Android อาจจำกัดงานเบื้องหลัง โหมดประหยัดพลังงานหรือความร้อนสูงจะปล่อย Wake Lock กดหยุดเพื่อล้างสิทธิ์และการกู้คืน"),
        fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
    if (details.optBoolean("saving")) Text(t("Battery saver is on","กำลังประหยัดแบตเตอรี่"))
    val displays=details.optInt("displays")
    val dormant=details.optInt("dormant")
    val battery=details.optInt("battery",-1)
    if (details.optBoolean("batteryRestricted"))
        Text(t("Battery optimization may limit background network access.", "การเพิ่มประสิทธิภาพแบตเตอรี่อาจจำกัดเครือข่ายขณะอยู่เบื้องหลัง"), fontSize=12.sp)
    if (details.optBoolean("locked")) Text(t("CPU wake lock active", "กำลังให้ CPU ทำงานขณะล็อกจอ"))
    val connected = details.optInt("connected")
    Text(t("$displays displays · $dormant waiting to reconnect","$displays จอเสมือน · $dormant รอเชื่อมต่อ"))
    Text(t("$connected devices active in the last 35 s", "อุปกรณ์ที่เชื่อมต่อใน 35 วินาทีล่าสุด $connected เครื่อง"))
    fun measured(key: String) = details.optDouble(key).takeIf { it.isFinite() }?.let { "%.2f".format(it) } ?: "—"
    val fps = measured("fps")
    Text(t("Client image replies $fps FPS · battery ","ภาพตอบกลับ Client $fps FPS · แบตเตอรี่ ")+if(battery>=0) "$battery%" else "—")
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    var name by remember(details.optString("name")) { mutableStateOf(details.optString("name")) }
    WutTextField(th, name, { name = it.take(48) }, label = { Text(t("Device name", "ชื่อเครื่อง")) })
    TextButton({ manage("name", name) }, enabled = name.isNotBlank()) { Text(t("Save name", "บันทึกชื่อ")) }
    val route = details.optString("relayOrigin")
    var relay by remember(route) { mutableStateOf(route) }
    var editRoute by remember { mutableStateOf(false) }
    TextButton({ editRoute = !editRoute }) { Text(t("Web connection · Relay","เชื่อมต่อเว็บ · Relay")) }
    if (editRoute) {
        Text(t("Ask the relay operator to allow this Host ID and your Web origin. Enter the same HTTPS origin in Wut Web, then create a new code.",
            "ให้ผู้ดูแล Relay อนุญาต Host ID นี้กับเว็บไซต์ Wut ที่ใช้ กรอกที่อยู่ HTTPS เดียวกันใน Wut Web แล้วสร้างรหัสใหม่"),fontSize=12.sp)
        SelectionContainer { Text(details.optString("peerId"),fontSize=12.sp) }
        WutTextField(th,relay,{ relay = it.trim().take(262) },label={ Text("https://relay.example.org") })
        val valid = relay.isBlank() || DirectHosts.publicOrigin(relay)
        if (!valid) Text(t("Use a public HTTPS origin without a port or path","ใช้ HTTPS สาธารณะโดยไม่ระบุพอร์ตหรือเส้นทาง"))
        Row {
            TextButton({ confirm = "relay" to relay },enabled=valid && relay!=route && relay.isNotEmpty()) {
                Text(t("Allow relay","อนุญาต Relay"))
            }
            if (route.isNotEmpty()) TextButton({ confirm = "relay" to "" }) { Text(t("Disable","ปิด Relay")) }
        }
    }
    Text(when {
        details.optBoolean("relay") -> t("Relay connected. Direct is tried first.", "เชื่อมต่อ Relay แล้ว ระบบจะลองทางตรงก่อน")
        route.isNotEmpty() -> t("Relay offline. Check TLS, the approved Host ID and the network. Retrying.",
            "ยังไม่เชื่อม Relay ตรวจ TLS การอนุญาต Host ID และอินเทอร์เน็ต ระบบกำลังลองใหม่")
        details.optBoolean("public") -> t("Internet address found. Incoming access is unverified.", "พบที่อยู่อินเทอร์เน็ต ยังไม่ยืนยันว่าเชื่อมเข้าจากภายนอกได้")
        details.optBoolean("lan") -> t("Private address only. NAT or CGNAT may block incoming connections. No relay.",
            "พบเฉพาะที่อยู่ภายใน NAT หรือ CGNAT อาจปิดกั้นการเชื่อมจากภายนอก ยังไม่มี Relay")
        else -> t("No reachable address. Check the network and regenerate.", "ไม่พบที่อยู่ ตรวจเครือข่ายแล้วสร้างรหัสใหม่")
    }, fontSize = 12.sp)
    val code = details.optString("code")
    if (code.isNotEmpty()) {
        val qr = remember(code) {
            val matrix = QRCodeWriter().encode(code, BarcodeFormat.QR_CODE, 640, 640)
            val pixels = IntArray(matrix.width * matrix.height) {
                if (matrix[it % matrix.width, it / matrix.width]) android.graphics.Color.BLACK else android.graphics.Color.WHITE
            }
            Bitmap.createBitmap(pixels, matrix.width, matrix.height, Bitmap.Config.ARGB_8888).asImageBitmap()
        }
        Image(qr, "QR", Modifier.fillMaxWidth().height(260.dp))
        Text(t("One use · 5 min. Share privately. Stopping revokes all access.",
            "ใช้ได้ครั้งเดียวภายใน 5 นาที ส่งให้คนที่ไว้ใจเท่านั้น เมื่อหยุดจะเพิกถอนทุกสิทธิ์"), fontSize = 12.sp)
        SelectionContainer { Text(code, fontSize = 11.sp, lineHeight = 14.sp) }
    }
    Button({ manage("invite") }, Modifier.fillMaxWidth()) { Text(t("New code and QR", "สร้างรหัสและ QR ใหม่")) }
    Text(t("Encrypted peer data · current rate and session total", "ข้อมูลเข้ารหัสระหว่างเครื่อง · อัตราปัจจุบันและยอดรวมรอบนี้"), fontSize=12.sp)
    Text("↓ " + measured("downloadKbps") + " kbps · " + details.optLong("received") + " B")
    Text("↑ " + measured("uploadKbps") + " kbps · " + details.optLong("sent") + " B")
    val cpu = if (details.has("cpu")) details.optString("cpu") + "%" else "—"
    Text("RAM " + details.optLong("free") + "/" + details.optLong("total") + " MiB " + t("free", "ว่าง") +
        "   Host CPU " + cpu + "   " + t("Thermal level ", "ระดับความร้อน ") + details.optInt("thermal"), fontSize = 12.sp)
    if (details.optBoolean("warning")) Text(t("High resource use", "เครื่องใช้ทรัพยากรสูง"), color = MaterialTheme.colorScheme.error)
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    Text(t("Paired devices", "อุปกรณ์ที่จับคู่"))
    details.optJSONArray("devices")?.let { rows ->
        repeat(rows.length()) { i ->
            val row = rows.getJSONObject(i)
            val handle = row.getString("id")
            val paused = row.getBoolean("paused")
            Text(row.getString("name") + " · " + handle.take(10) + " · " +
                if (row.getBoolean("active")) t("Active", "เชื่อมต่ออยู่") else t("Idle", "ไม่ได้เชื่อมต่อ"), fontSize = 12.sp)
            Row {
                TextButton({ if (paused) manage("resume",handle) else confirm = "disconnect" to handle }) {
                    Text(if (paused) t("Allow again", "อนุญาตอีกครั้ง") else t("Disconnect", "ตัดการเชื่อมต่อ"))
                }
                TextButton({ confirm = "revoke" to handle }) { Text(t("Revoke", "เพิกถอนสิทธิ์")) }
            }
        }
    }
    HostMonitor(activity, th, details.optJSONArray("dashboard")) { op, key ->
        if (op == "resumeTab") manage(op, key) else confirm = op to key
    }
}
