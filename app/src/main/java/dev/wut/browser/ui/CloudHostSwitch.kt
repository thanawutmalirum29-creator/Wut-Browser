package dev.wut.browser.ui

import android.Manifest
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
internal fun CloudHostSwitch(activity: MainActivity, th: Boolean, configured: Boolean) {
    fun t(en: String, thai: String) = if (th) thai else en
    var state by remember { mutableStateOf("off") }
    var sessions by remember { mutableIntStateOf(0) }
    var lastReport by remember { mutableLongStateOf(0) }
    val running = state in setOf("online", "connecting")
    val supported = remember { Build.VERSION.SDK_INT >= 33 &&
        runCatching { HostedWebView.supported() }.getOrDefault(false) }

    DisposableEffect(activity) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                state = intent.getStringExtra("state") ?: "off"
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
                state == "online" -> t("Online · $sessions/2 sessions", "ออนไลน์ · $sessions/2 เซสชัน")
                state == "connecting" -> t("Connecting to gateway…", "กำลังเชื่อมต่อเกตเวย์…")
                state == "failed" -> t("Host unavailable. Check WebView and device key support.",
                    "เปิดโฮสต์ไม่ได้ โปรดตรวจ WebView และการรองรับกุญแจของเครื่อง")
                state == "permission" -> t("Allow notifications to show the Stop action.", "อนุญาตการแจ้งเตือนเพื่อแสดงปุ่มหยุด")
                !configured -> t("No public gateway in this build.", "รุ่นนี้ยังไม่ได้ตั้งค่าเกตเวย์สาธารณะ")
                !supported -> t("Requires Android 13+ and a compatible WebView.", "ต้องใช้ Android 13 ขึ้นไปและ WebView ที่รองรับ")
                else -> t("Allow public players to open isolated sites using your internet, IP and battery. 2 tabs · silent 1 FPS.",
                    "อนุญาตผู้เล่นสาธารณะเปิดเว็บในแท็บแยกโดยใช้อินเทอร์เน็ต IP และแบตเตอรี่ของคุณ สูงสุด 2 แท็บ · 1 FPS ไม่มีเสียง")
            }, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = running, enabled = running || (configured && supported), onCheckedChange = { enabled ->
            if (!enabled) {
                activity.stopService(service)
                state = "off"
            } else if (Build.VERSION.SDK_INT >= 33) notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        })
    }
}
