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
            if (running && SystemClock.elapsedRealtime() - lastReport > 6_000) state = "off"
            activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName))
            delay(2_000)
        }
    }
    val service = Intent(activity, CloudHostService::class.java)
    fun start() {
        lastReport = SystemClock.elapsedRealtime()
        state = "connecting"
        runCatching { ContextCompat.startForegroundService(activity, service) }.onFailure { state = "failed" }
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
                else -> t("Only paired devices can use your IP, data and battery. Silent snapshots at 1 FPS.",
                    "เฉพาะเครื่องที่จับคู่จะใช้ IP อินเทอร์เน็ตและแบตเตอรี่ของคุณ ภาพ 1 FPS ไม่มีเสียง")
            }, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = running, enabled = running || supported, onCheckedChange = { enabled ->
            if (!enabled) {
                activity.stopService(service)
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
    var name by remember(details.optString("name")) { mutableStateOf(details.optString("name")) }
    WutTextField(th, name, { name = it.take(48) }, label = { Text(t("Device name", "ชื่อเครื่อง")) })
    TextButton({ manage("name", name) }, enabled = name.isNotBlank()) { Text(t("Save name", "บันทึกชื่อ")) }
    Text(when {
        details.optBoolean("relay") -> t("Relay connected. Direct is tried first.", "เชื่อมต่อ Relay แล้ว ระบบจะลองทางตรงก่อน")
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
    Text("↓ " + details.optLong("received") + " B   ↑ " + details.optLong("sent") + " B")
    Text("RAM " + details.optLong("free") + "/" + details.optLong("total") + " MiB " + t("free", "ว่าง") +
        "   CPU " + details.optString("cpu", "—") + "%   " + t("Thermal level ", "ระดับความร้อน ") + details.optInt("thermal"), fontSize = 12.sp)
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
                TextButton({ manage(if (paused) "resume" else "disconnect", handle) }) {
                    Text(if (paused) t("Allow again", "อนุญาตอีกครั้ง") else t("Disconnect", "ตัดการเชื่อมต่อ"))
                }
                TextButton({ manage("revoke", handle) }) { Text(t("Revoke", "เพิกถอนสิทธิ์")) }
            }
        }
    }
    Text(t("Running tabs", "แท็บที่กำลังทำงาน"))
    details.optJSONArray("tabs")?.let { rows -> repeat(rows.length()) { Text(rows.getString(it), fontSize = 12.sp) } }
}
