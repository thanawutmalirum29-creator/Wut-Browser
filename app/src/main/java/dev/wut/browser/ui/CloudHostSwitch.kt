package dev.wut.browser.ui

import android.Manifest
import dev.wut.browser.engine.CloudDiagnostics
import dev.wut.browser.engine.DirectIssue
import android.app.NotificationManager
import android.provider.Settings
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import dev.wut.browser.host.HostMode
import dev.wut.browser.host.HostOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

@Composable
internal fun CloudHostSwitch(activity: MainActivity, th: Boolean, textOnly: Boolean = false,
    native: List<dev.wut.browser.games.NativePane> = emptyList(), requestedDevice: String? = null,
    onOfferShown: () -> Unit = {}) {
    fun t(en: String, thai: String) = if (th) thai else en
    var shareWith by remember { mutableStateOf<String?>(null) }
    var state by remember { mutableStateOf("off") }
    var checking by remember { mutableStateOf(false) }
    var checked by remember { mutableStateOf(false) }
    var listenFailed by remember { mutableStateOf(false) }
    var sessions by remember { mutableIntStateOf(0) }
    var paths by remember { mutableIntStateOf(0) }
    var busyPaths by remember { mutableIntStateOf(0) }
    var dnsFailures by remember { mutableIntStateOf(0) }
    var rejectedPaths by remember { mutableIntStateOf(0) }
    var abandonedPaths by remember { mutableIntStateOf(0) }
    var failedPaths by remember { mutableIntStateOf(0) }
    var lastReport by remember { mutableLongStateOf(0) }
    var details by remember { mutableStateOf(JSONObject()) }
    var show by remember { mutableStateOf(native.isNotEmpty()) }
    val previews = remember { mutableStateMapOf<String,Bitmap>() }
    var monitor by remember { mutableStateOf("manage") }
    var selected by remember { mutableStateOf("") }
    var previewPeriod by remember { mutableLongStateOf(1000L) }
    var stopping by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<Pair<String,String>?>(null) }
    val running = state in setOf("ready", "connecting")
    fun manage(op: String, value: String = "") {
        activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
            .putExtra("op", op).putExtra("value", value))
    }
    val offered = remember(activity, textOnly) { if (textOnly) HostMode.TEXT else HostMode.detect(activity) }
    var activeMode by remember { mutableStateOf(offered) }
    val mode = if (running) activeMode else offered
    val recoverable = Build.VERSION.SDK_INT >= 33 && mode == HostMode.FULL

    var canMonitor by remember(activity) { mutableStateOf(true) }
    DisposableEffect(activity) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (intent.action == CloudHostService.PREVIEW) {
                    if (!activity.hasWindowFocus() || !show || monitor == "manage") return
                    val key = intent.getStringExtra("key") ?: return
                    val jpeg = intent.getStringExtra("jpeg")?.takeIf { it.length in 4..80000 } ?: return
                    val image = runCatching {
                        val bytes = Base64.decode(jpeg,Base64.NO_WRAP)
                        BitmapFactory.decodeByteArray(bytes,0,bytes.size)
                    }.getOrNull()
                    if (image != null) previews[key] = image
                    return
                }
                activeMode = HostMode.entries.firstOrNull { it.name == intent.getStringExtra(CloudHostService.MODE) } ?: offered
                state = intent.getStringExtra("state") ?: "off"
                val previous = details.optInt("checks")
                details = JSONObject(intent.getStringExtra("details") ?: "{}")
                listenFailed = intent.getBooleanExtra("listenFailed", false)
                if (state == "failed") CloudDiagnostics.record(DirectIssue.HOST)
                if (listenFailed) CloudDiagnostics.record(DirectIssue.LISTEN)
                DirectIssue.entries.find { it.name == details.optString("problem") }?.let(CloudDiagnostics::record)
                if (details.optInt("checks") > previous) {
                    checking = false
                    checked = true
                }
                sessions = intent.getIntExtra("sessions", 0)
                paths = intent.getIntExtra("paths", 0)
                busyPaths = intent.getIntExtra("busyPaths", 0)
                failedPaths = intent.getIntExtra("failedPaths", 0)
                dnsFailures = intent.getIntExtra("dnsFailures", 0)
                rejectedPaths = intent.getIntExtra("rejectedPaths", 0)
                abandonedPaths = intent.getIntExtra("abandonedPaths", 0)
                lastReport = SystemClock.elapsedRealtime()
            }
        }
        // Android 8–12 require the app-private signature permission. Fail closed if a
        // vendor or an incomplete installation cannot provide it. Never export this receiver.
        val registered = try {
            ContextCompat.registerReceiver(activity, receiver, IntentFilter(CloudHostService.STATUS).apply {
                addAction(CloudHostService.PREVIEW)
            }, ContextCompat.RECEIVER_NOT_EXPORTED)
            true
        } catch (_: RuntimeException) { false }
        canMonitor = registered
        onDispose { if (registered) activity.unregisterReceiver(receiver) }
    }
    if (!canMonitor) {
        Text(t("Cloud Host status unavailable. Use its notification to stop a running host.",
            "อ่านสถานะ Cloud Host ไม่ได้ หากเปิดอยู่ให้หยุดผ่านการแจ้งเตือน"))
        return
    }
    LaunchedEffect(requestedDevice, details) {
        val handle = requestedDevice ?: return@LaunchedEffect
        if (state != "ready") return@LaunchedEffect
        val pkg = details.optJSONObject("appAccess")?.optJSONObject(handle)?.optString("screenRequest")
        if (native.any { it.app.pkg == pkg }) { show = true; shareWith = handle }
        onOfferShown()
    }
    val dashboard = details.optJSONArray("dashboard")
    val keys = List(dashboard?.length() ?: 0) { dashboard!!.getJSONObject(it).getString("key") }
    LaunchedEffect(activity, show, monitor, selected, previewPeriod, keys, state) {
        previews.keys.toList().filter { it !in keys || !show || monitor == "manage" ||
            (monitor == "preview" && it != selected) }.forEach { previews.remove(it) }
        if (!show || state != "ready" || monitor == "manage" || keys.isEmpty()) return@LaunchedEffect
        var index = 0
        while (true) {
            if (activity.hasWindowFocus()) {
                val key = if (monitor == "grid") keys[index++ % keys.size] else selected
                if (key in keys) manage("preview",key)
            }
            delay(previewPeriod)
        }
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
        if (!HostOwner.canShowStop(activity)) { state = "permission"; return }
        show = true
        lastReport = SystemClock.elapsedRealtime()
        state = "connecting"
        runCatching { ContextCompat.startForegroundService(activity, service.setAction(CloudHostService.START).putExtra(CloudHostService.MODE, offered.name).putExtra("reusable",true)) }.onFailure { state = "failed" }
    }
    val notifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) start() else state = "permission"
    }
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 10.dp)) {
            Text("Cloud Host")
            if (!running) Text(t("Allow notifications for Stop. Anyone with your reusable QR can open remote browser tabs. Keep it private.",
                "อนุญาตแจ้งเตือนเพื่อแสดงปุ่มหยุด ทุกคนที่มี QR ใช้ซ้ำจะเปิดแท็บบนโฮสต์ได้ เก็บ QR เป็นความลับ"),fontSize=12.sp)
            if (mode == HostMode.TEXT) Text(t("Text only", "โหมดข้อความ"),
                color = MaterialTheme.colorScheme.primary, fontSize = 12.sp)
            Text(when {
                state == "ready" -> t("Listening · $sessions tabs", "รอการเชื่อมต่อ · $sessions แท็บ")
                state == "connecting" && listenFailed -> DirectIssue.LISTEN.message(th)
                state == "connecting" -> t("Preparing private host…", "กำลังเตรียมโฮสต์ส่วนตัว…")
                state == "failed" -> t("Cannot start this host. Check the network and restart Wut.", "เปิดโฮสต์ไม่ได้ ตรวจเครือข่ายแล้วเปิด Wut ใหม่")
                state == "permission" -> t("Allow notifications to show Stop.", "อนุญาตการแจ้งเตือนเพื่อแสดงปุ่มหยุด")
                mode == HostMode.TEXT -> t("Open public HTTPS pages in text mode.", "เปิดเว็บ HTTPS สาธารณะแบบข้อความ")
                mode == HostMode.COMPAT -> t("Tabs share site data on one paired device.",
                    "แท็บของเครื่องรับเดียวกันใช้ข้อมูลเว็บไซต์ร่วมกัน")
                else -> t("Each tab has its own profile.", "แยกโปรไฟล์แต่ละแท็บ")
            }, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = running, onCheckedChange = { enabled ->
            if (!enabled) {
                stopping = true
            } else if (Build.VERSION.SDK_INT >= 33) {
                notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else start()
        })
    }
    if (stopping && running) AlertDialog(onDismissRequest = { stopping = false },
        title = { Text(t("Stop Cloud Host?", "หยุด Cloud Host ใช่ไหม")) },
        text = { Text(t("This closes remote tabs, revokes all paired devices and ends app sharing. To reconnect, scan a new QR.",
            "แท็บระยะไกลจะปิด สิทธิ์ทุกเครื่องและการแชร์แอปจะสิ้นสุด หากต้องการเชื่อมต่ออีกครั้งต้องสแกน QR ใหม่")) },
        confirmButton = { TextButton({
            stopping = false
            runCatching { activity.startService(service.setAction(CloudHostService.STOP)) }
                .onSuccess { state = "off"; show = false }.onFailure { state = "failed" }
        }) { Text(t("Stop and revoke all","หยุดและตัดสิทธิ์ทั้งหมด")) } },
        dismissButton = { TextButton({ stopping = false }) { Text(t("Cancel","ยกเลิก")) } })
    if (state == "permission") {
        TextButton(onClick = {
            val manager = activity.getSystemService(NotificationManager::class.java)
            val channelBlocked = manager.areNotificationsEnabled() &&
                manager.getNotificationChannel(HostOwner.CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE
            val intent = Intent(if (channelBlocked) Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS
                else Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
            if (channelBlocked) intent.putExtra(Settings.EXTRA_CHANNEL_ID, HostOwner.CHANNEL)
            runCatching { activity.startActivity(intent) }
        }) { Text(t("Open notification settings", "เปิดตั้งค่าการแจ้งเตือน")) }
    }
    if (state != "ready") {
        if (state == "failed" || listenFailed) ExportCloudLog(th)
        return
    }
    OutlinedButton({ show = !show }, Modifier.fillMaxWidth()) {
        Text(t("Manage host · code and devices", "จัดการโฮสต์ · รหัสและอุปกรณ์"))
    }
    if (!show) return
    val nativeProfiles = keys.indices.count { dashboard?.optJSONObject(it)?.optBoolean("profileBound") == true }
    val isolation = when {
        mode == HostMode.COMPAT -> "Shared"
        mode == HostMode.TEXT -> "Unsupported"
        nativeProfiles == keys.size && nativeProfiles > 0 -> "Isolated"
        else -> "Not Verified"
    }
    Text(t("Native Cloud Host • Profile bindings", "Native Cloud Host • การผูกโปรไฟล์") + " · $isolation",
        color = MaterialTheme.colorScheme.primary)
    if (mode == HostMode.FULL || mode == HostMode.GUEST) {
        Text(t("$nativeProfiles verified WebView profiles • one tab per profile • network shared",
            "ยืนยันได้ $nativeProfiles โปรไฟล์ WebView • หนึ่งแท็บต่อโปรไฟล์ • ใช้เครือข่ายร่วมกัน"))
    } else if (mode == HostMode.COMPAT) {
        Text(t("This device shares website storage between guest tabs.", "อุปกรณ์นี้ใช้ข้อมูลเว็บไซต์ร่วมกันระหว่างแท็บผู้รับ"))
    }
    if (mode != HostMode.TEXT) {
        val limit = dev.wut.browser.host.TunnelPool.LIMIT
        Text(t("Web connections · $paths/$limit active · $busyPaths refused at capacity · $failedPaths setup failures since start",
            "การเชื่อมต่อเว็บ · ใช้อยู่ $paths/$limit · เต็ม $busyPaths ครั้ง · เชื่อมต่อไม่สำเร็จ $failedPaths ครั้งตั้งแต่เปิดโฮสต์"), fontSize = 12.sp)
        if (dnsFailures + rejectedPaths + abandonedPaths > 0) Text(t(
            "DNS errors $dnsFailures · disallowed requests $rejectedPaths · closed before request $abandonedPaths",
            "หาโดเมนไม่สำเร็จ $dnsFailures · คำขอที่ไม่อนุญาต $rejectedPaths · ปิดก่อนส่งคำขอ $abandonedPaths"), fontSize = 12.sp)
    }
    confirm?.let { (op,value) ->
        AlertDialog(onDismissRequest = { confirm = null },
            title = { Text(t("Confirm Host action","ยืนยันการจัดการ Host")) },
            text = { Text(when(op) {
                "relay" -> if (value.isBlank()) t("Disable this Host’s relay?", "ปิด Relay ของ Host นี้ใช่ไหม")
                    else t("Allow $value to route encrypted sessions and see network metadata? Only allow a trusted operator.",
                        "อนุญาตให้ $value ส่งต่อข้อมูลที่เข้ารหัสและเห็นข้อมูลเครือข่ายใช่ไหม เลือกผู้ดูแลที่ไว้ใจเท่านั้น")
                "stopTab" -> t("Close this remote tab and remove its profile?", "ปิดแท็บนี้และลบโปรไฟล์ของแท็บใช่ไหม")
                "pauseTab" -> t("Pause new images for this tab?", "พักการส่งภาพใหม่ของแท็บนี้ใช่ไหม")
                "invite" -> t("Replace QR, revoke all devices and close their tabs?", "เปลี่ยน QR ตัดสิทธิ์ทุกเครื่อง และปิดแท็บของทุกเครื่องใช่ไหม")
                "revoke" -> t("Remove this device and its tabs? A reusable QR will also change. Other paired devices stay connected.", "ลบเครื่องนี้พร้อมแท็บและเปลี่ยน QR ใช้ซ้ำใช่ไหม เครื่องอื่นยังเชื่อมต่อได้")
                else -> t("Disconnect this device and close its tabs?", "ตัดการเชื่อมต่อและปิดแท็บทั้งหมดของเครื่องนี้ใช่ไหม")
            }) },
            confirmButton = { TextButton({ manage(op,value); confirm = null }) { Text(t("Confirm","ยืนยัน")) } },
            dismissButton = { TextButton({ confirm = null }) { Text(t("Cancel","ยกเลิก")) } })
    }
    Text(t("Paired devices", "อุปกรณ์ที่จับคู่"))
    details.optJSONArray("devices")?.let { rows ->
        repeat(rows.length()) { i ->
            val row = rows.getJSONObject(i)
            val handle = row.getString("id")
            val paused = row.getBoolean("paused")
            Text(row.getString("name") + " · " + handle.take(10) + " · " +
                if (row.getBoolean("active")) t("Active", "เชื่อมต่ออยู่") else t("Idle", "ไม่ได้เชื่อมต่อ"), fontSize = 12.sp)
            if (!paused && activity.systemBrowser != null) GameShareButton(activity, th, handle)
            val access = details.optJSONObject("appAccess")?.optJSONObject(handle)
            if (access?.optBoolean("native") == true) {
                TextButton({ manage("stopApps", handle) }) {
                    Text(t("Stop Native view", "หยุดแชร์ภาพ Native"))
                }
            }
            if (!paused && native.isNotEmpty()) key(handle, access != null) {
                OutlinedButton({ shareWith = handle }) {
                    Text(if (access == null) t("Share Native screens", "แชร์จอ Native")
                        else t("Change shared screens", "เลือกจอเกมที่จะแชร์"))
                }
                if (shareWith == handle) {
                    val requested = access?.optString("screenRequest")
                    var chosen by remember { mutableStateOf(native.filter { it.app.pkg == requested }
                        .toSet().ifEmpty { setOf(native.first()) }) }
                    var control by remember { mutableStateOf(false) }
                    val selectedPanes = native.filter { it in chosen }
                    val allowed = selectedPanes.isNotEmpty() && selectedPanes.all { it.interactive }
                    AlertDialog(onDismissRequest = { shareWith = null },
                        title = { Text(t("Share with ", "แชร์ให้ ") + handle.take(10)) },
                        text = { Column(Modifier.verticalScroll(rememberScrollState())) {
                            Text(t("Share only the selected screens for up to 30 min. Control lets this device act as you. Closing the manager or locking stops sharing.",
                                "แชร์จอที่เลือกสูงสุด 30 นาที สิทธิ์ควบคุมทำให้เครื่องนี้ทำรายการแทนคุณได้ ปิดตัวจัดการหรือล็อกจอเพื่อหยุด"))
                            if (access != null) Text(t(
                                "Confirming replaces this device’s previous share and clears its remembered app permissions. Other devices are unaffected.",
                                "เมื่อยืนยัน จอที่เลือกจะแทนการแชร์เดิม และยกเลิกสิทธิ์แชร์แอปที่จำไว้เฉพาะเครื่องนี้"))
                            for (pane in native) key(pane) {
                                Toggle(pane.app.label + " · #" + pane.app.serial, pane in chosen) {
                                    chosen = if (it) chosen + pane else chosen - pane
                                    control = false
                                }
                            }
                            if (selectedPanes.any { !it.fresh() || it.paused }) Text(t(
                                "Resume the selected screens and wait for a live picture.",
                                "เปิดภาพจอที่เลือกไว้แล้วรอให้มีภาพสดก่อนแชร์"))
                            if (allowed) Toggle(t("Allow touch", "ให้แตะได้"), control) { control = it }
                            else Text(t("Select screens with targeted input to allow touch.", "เลือกจอที่ระบุ UID ปลายทางได้หากต้องการให้แตะ"))
                        } },
                        confirmButton = { Button({
                            shareWith = null
                            val touch = control && allowed
                            activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
                                .putExtra("op", "nativeView").putExtra("value", handle).putExtra("control", touch)
                                .putExtra("replace", access != null)
                                .putStringArrayListExtra("packages", ArrayList(selectedPanes.map { it.app.pkg }))
                                .putStringArrayListExtra("profiles", ArrayList(selectedPanes.map {
                                    val app = it.app
                                    if (app.uid < 100000) app.updated.toString()
                                    else "profile:${app.serial}:${app.uid}:${app.installed}"
                                }))
                                .putStringArrayListExtra("labels", ArrayList(selectedPanes.map { it.app.label + " · #" + it.app.serial }))
                                .putParcelableArrayListExtra("views", ArrayList(selectedPanes.map { dev.wut.browser.host.offerWindow(it, touch) })))
                        }, enabled = selectedPanes.size in 1..24 && selectedPanes.all { it.fresh() && !it.paused }) {
                            Text(if (control && allowed) t("Allow touch", "ให้แตะได้") else t("Share view", "ให้ดูภาพ"))
                        } },
                        dismissButton = { TextButton({ shareWith = null }) { Text(t("Cancel", "ยกเลิก")) } })
                }
            }
            if (!paused && access?.optBoolean("native") != true && Build.VERSION.SDK_INT >= 34)
                key(handle) { AppSharing(activity, th, handle, details) }
            Row {
                TextButton({ if (paused) manage("resume",handle) else confirm = "disconnect" to handle }) {
                    Text(if (paused) t("Allow again", "อนุญาตอีกครั้ง") else t("Disconnect", "ตัดการเชื่อมต่อ"))
                }
                TextButton({ confirm = "revoke" to handle }) { Text(t("Revoke", "เพิกถอนสิทธิ์")) }
            }
        }
    }
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    Text(t("Pair a device", "จับคู่อุปกรณ์"), style = MaterialTheme.typography.titleMedium)
    val reusable = details.optBoolean("reusable")
    if (reusable) {
        Text(t("Paired devices can use the apps you approve above.",
            "เครื่องที่จับคู่แล้วใช้เกมที่อนุญาตได้เลย เลือกเกมแยกตามเครื่องได้ด้านบน"),fontSize=12.sp)
        if (Build.VERSION.SDK_INT >= 34) AppSharing(activity,th,"",details)
        else Text(t("Single-window capture is unavailable. Open a Native screen in Android Game Manager, then share its view with a paired device.",
            "ระบบจับภาพแยกหน้าต่างไม่ได้ ให้เปิดจอ Native ในเมนูจัดการเกม Android แล้วแชร์ภาพให้อุปกรณ์ที่จับคู่"))
    }
    HostInvitation(th, details.optString("code"), details.optBoolean("relay"), reusable)
    if (reusable) OutlinedButton({ confirm = "invite" to "" }, Modifier.fillMaxWidth()) {
        Text(t("Replace QR and revoke all", "เปลี่ยน QR และตัดทุกเครื่อง"))
    } else Button({ manage("invite") }, Modifier.fillMaxWidth()) {
        Text(t("Allow repeated pairing with one QR", "เปิดใช้ QR เดียวจับคู่ได้ไม่หมดอายุ"))
    }
    val power = activity.getSystemService(android.os.PowerManager::class.java)
    if (!power.isIgnoringBatteryOptimizations(activity.packageName)) {
        TextButton({ runCatching { activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } }) {
            Text(t("Allow background activity in battery settings", "ตั้งค่าแบตเตอรี่ให้ทำงานเบื้องหลัง"))
        }
    }
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    if (recoverable) Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        Text(t("Start after reboot and unlock","เริ่มหลังเปิดเครื่องและปลดล็อก"),Modifier.weight(1f))
        Switch(checked=details.optBoolean("boot"),onCheckedChange={ manage("boot",it.toString()) })
    }
    else Text(t("If Android stops the host or restarts, turn it on and pair again.",
        "หาก Android หยุดโฮสต์หรือรีสตาร์ต ให้เปิดโฮสต์และจับคู่ใหม่"), fontSize = 12.sp)
    if (Build.VERSION.SDK_INT >= 29) Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        Text(t("Keep CPU awake for active tabs while locked","ให้ CPU ทำงานขณะล็อกจอและมีแท็บใช้งาน"),Modifier.weight(1f))
        Switch(checked=details.optBoolean("wake"),onCheckedChange={ manage("wake",it.toString()) })
    }
    if (mode == HostMode.TEXT) Text(t("Text mode uses no WebView or video encoder. Stop clears pairing.",
        "โหมดข้อความไม่ใช้ WebView หรือตัวเข้ารหัสวิดีโอ กดหยุดเพื่อล้างการจับคู่"), fontSize = 12.sp)
    else if (Build.VERSION.SDK_INT < 29) Text(t("Snapshot mode only on Android 8 and 9. Stop clears pairing.",
        "Android 8 และ 9 ส่งภาพนิ่งเท่านั้น กดหยุดเพื่อล้างการจับคู่"), fontSize = 12.sp)
    else Text(t("Android may restrict background operation. Power saving or severe heat releases the wake lock. Stop clears pairing and recovery.",
        "Android อาจจำกัดงานเบื้องหลัง โหมดประหยัดพลังงานหรือความร้อนสูงจะปล่อย Wake Lock กดหยุดเพื่อล้างสิทธิ์และการกู้คืน"),
        fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
    if (details.optBoolean("saving")) Text(t("Battery saver is on","กำลังประหยัดแบตเตอรี่"))
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    var name by remember(details.optString("name")) { mutableStateOf(details.optString("name")) }
    WutTextField(th, name, { name = it.take(48) }, label = { Text(t("Device name", "ชื่อเครื่อง")) })
    TextButton({ manage("name", name) }, enabled = name.isNotBlank()) { Text(t("Save name", "บันทึกชื่อ")) }
    TextButton({
        checking = true
        manage("check")
    }) { Text(t("Check connection", "ตรวจสอบการเชื่อมต่อ")) }
    if (checking) LinearProgressIndicator()
    if (checked) {
        Text(if (details.optBoolean("listening")) t("Listening on TCP 49637 · inbound access unverified",
            "เปิดรับ TCP 49637 แล้ว ยังไม่ยืนยันว่าเครื่องอื่นติดต่อได้") else DirectIssue.LISTEN.message(th))
        Text("IPv4 · " + details.optInt("ipv4") + "   IPv6 · " + details.optInt("ipv6"))
        DirectIssue.entries.find { it.name == details.optString("problem") }?.let {
            Text(t("Last error · ", "ข้อผิดพลาดล่าสุด · ") + it.message(th))
        }
    }
    ExportCloudLog(th)
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    val route = details.optString("relayOrigin")
    var relay by remember(route) { mutableStateOf(route) }
    var editRoute by remember { mutableStateOf(false) }
    OutlinedButton({ editRoute = !editRoute }, Modifier.fillMaxWidth()) {
        Text(if (editRoute) t("Close relay settings", "ปิดการตั้งค่า Relay")
            else t("Advanced network settings", "เครือข่ายขั้นสูงสำหรับผู้ดูแล"))
    }
    if (editRoute) {
        Text(t("The app selects the approved relay automatically. For a custom relay, authorize this Host ID and the web origin on the service.",
            "ระบบเลือก Relay ที่อนุญาตให้อัตโนมัติ หากใช้บริการของคุณเอง ให้เปิดสิทธิ์สำหรับ Host ID นี้และเว็บไซต์ Wut ที่บริการนั้น"),fontSize=12.sp)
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
    var stats by remember { mutableStateOf(false) }
    TextButton({ stats = !stats }) {
        Text(if (stats) t("Hide host statistics", "ซ่อนสถิติโฮสต์") else t("Show host statistics", "ดูสถิติโฮสต์"))
    }
    if (stats) {
        val displays=details.optInt("displays")
        val dormant=details.optInt("dormant")
        val battery=details.optInt("battery",-1)
        Text(t("$displays displays · $dormant waiting to reconnect","$displays จอเสมือน · $dormant รอเชื่อมต่อ"))
        val fps = if (details.has("fps")) "%.2f".format(details.getDouble("fps")) else "—"
        Text(t("Sent · all tabs $fps FPS · battery ","ส่งภาพรวม $fps FPS · แบตเตอรี่ ")+if(battery>=0) "$battery%" else "—")
        Text("↓ " + details.optLong("received") + " B   ↑ " + details.optLong("sent") + " B")
        Text("RAM " + details.optLong("free") + "/" + details.optLong("total") + " MiB " + t("free", "ว่าง") +
            "   CPU " + details.optString("cpu", "—") + "%   " + t("Thermal level ", "ระดับความร้อน ") + details.optInt("thermal"), fontSize = 12.sp)
    }
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    Text(t("Running tabs", "แท็บที่กำลังทำงาน"))
    Row {
        TextButton({ monitor="manage" }) { Text(t("Manage","จัดการ")) }
        TextButton({ monitor="grid" }) { Text(t("Grid","ภาพรวม")) }
    }
    if (monitor!="manage") {
        Text(t("Last received images · refresh interval","ภาพล่าสุดที่ได้รับ · ช่วงเวลารีเฟรช"))
        Row { listOf(500L,1000L,5000L).forEach { period ->
            TextButton({previewPeriod=period},enabled=previewPeriod!=period) {
                Text((period / 1000.0).toString().removeSuffix(".0") + t(" s"," วิ"))
            }
        } }
    }
    if (monitor=="grid") keys.chunked(2).forEach { pair ->
        Row(Modifier.fillMaxWidth()) {
            pair.forEach { key ->
                TextButton({ selected=key;monitor="preview" },Modifier.weight(1f)) {
                    val bmp=previews[key]
                    if (bmp!=null) Image(bmp.asImageBitmap(), t("Last received Host tab image","ภาพแท็บ Host ล่าสุดที่ได้รับ"), Modifier.fillMaxWidth().height(108.dp))
                    else Text(key.take(6))
                }
            }
        }
    }
    dashboard?.let { rows -> repeat(rows.length()) { i ->
        val tab=rows.getJSONObject(i)
        val key=tab.getString("key")
        val paused=tab.optBoolean("paused")
        Text(tab.optString("device")+" · "+tab.optString("title")+" · "+
            t("Quality setting: ","ค่าคุณภาพที่ตั้งไว้: ")+tab.optInt("height")+"p",fontSize=12.sp)
        val status = tab.optInt("serverError")
        if (tab.has("siteRequests")) Text(t("WebView requests · last 60 s", "คำขอที่ WebView พบ · 60 วิล่าสุด") +
            " · " + tab.optInt("siteRequests"), fontSize = 12.sp)
        if (status == 429 || status in 500..599) Text(t("Site returned HTTP $status on this page. Wait before retrying this tab.",
            "เว็บตอบ HTTP $status ในหน้านี้ รอสักครู่แล้วลองใหม่เฉพาะแท็บนี้"), fontSize = 12.sp)
        val sentRate = if (tab.has("sentFps")) "%.2f".format(tab.getDouble("sentFps")) else "—"
        Text(if (tab.optBoolean("video")) t("WebRTC · tab video", "WebRTC · วิดีโอจากแท็บ")
            else t("Sent · last 5 s", "ส่งภาพ · 5 วิล่าสุด") + " · $sentRate FPS", fontSize = 12.sp)
        if (tab.has("encoderSize")) {
            val size = tab.getString("encoderSize")
            val format = tab.optString("encoderFormat")
            Text(if (format.isEmpty()) t("Hardware unconfirmed at $size · using Snapshot",
                "ยังยืนยันฮาร์ดแวร์ที่ $size ไม่ได้ · ใช้ Snapshot")
            else t("Hardware capability", "ความสามารถฮาร์ดแวร์") +
                " · $format $size · " + tab.optInt("encoderMaxTarget") + " FPS", fontSize = 12.sp)
        }
        if (monitor=="preview" && selected==key) previews[key]?.let {
            Image(it.asImageBitmap(),t("Last received image for selected tab","ภาพล่าสุดที่ได้รับของแท็บที่เลือก"), Modifier.fillMaxWidth().height(176.dp))
        }
        Row {
            TextButton({ selected=key;monitor="preview" }) { Text(t("Preview","ดูภาพ")) }
            TextButton({ if (paused) manage("resumeTab",key) else confirm="pauseTab" to key }) {
                Text(if (paused) t("Resume","ส่งต่อ") else t("Pause","พักภาพ"))
            }
            TextButton({ confirm="stopTab" to key }) { Text(t("Close","ปิดแท็บ")) }
        }
    } }

}


// Keep the viewport fixed while encoding. Never render the preceding ticket after replacement.
@Composable
internal fun HostInvitation(th: Boolean, code: String, relayReady: Boolean, reusable: Boolean) {
    if (code.isBlank()) return
    Text(when {
        relayReady && th -> "สแกน QR ใน Wut บนเครื่องรับเพื่อจับคู่ได้เลย"
        relayReady -> "Scan in Wut on the receiving device to pair."
        th -> "สแกนด้วยแอป Android หรือ Desktop เพื่อเชื่อมตรงได้ ขณะนี้ iPad และเว็บยังไม่พร้อม"
        else -> "Scan in the Android or Desktop app for a direct connection. iPad and web access are not ready."
    }, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
    key(code) {
        var failed by remember { mutableStateOf(false) }
        val qr by produceState<Bitmap?>(null) {
            try {
                value = withContext(Dispatchers.Default) {
                    val matrix = QRCodeWriter().encode(code, BarcodeFormat.QR_CODE, 640, 640)
                    val pixels = IntArray(matrix.width * matrix.height) {
                        if (matrix[it % matrix.width, it / matrix.width]) android.graphics.Color.BLACK else android.graphics.Color.WHITE
                    }
                    Bitmap.createBitmap(pixels, matrix.width, matrix.height, Bitmap.Config.ARGB_8888)
                }
            } catch (_: IllegalArgumentException) {
                failed = true
            } catch (_: com.google.zxing.WriterException) {
                failed = true
            }
        }
        Box(Modifier.fillMaxWidth().height(260.dp), contentAlignment = Alignment.Center) {
            val bitmap = qr
            if (bitmap != null) Image(bitmap.asImageBitmap(), "QR", Modifier.fillMaxSize())
            else if (failed) Text(if (th) "สร้าง QR ไม่ได้ ใช้รหัสเชิญแทน" else "QR unavailable. Use the invitation code.")
            else CircularProgressIndicator()
        }
        Text(invitationNotice(th, reusable),
            style = MaterialTheme.typography.bodySmall)
        var reveal by remember { mutableStateOf(false) }
        TextButton({ reveal = !reveal }) {
            Text(if (reveal) { if (th) "ซ่อนรหัสเชิญ" else "Hide invitation code" }
                else if (th) "แสดงรหัสเชิญ" else "Show invitation code")
        }
        if (reveal) SelectionContainer { Text(code, fontSize = 11.sp, lineHeight = 14.sp) }
    }
}

internal fun invitationNotice(th: Boolean, reusable: Boolean) = when {
    reusable && th -> "QR ใช้ซ้ำได้ ไม่มีวันหมดอายุ เก็บไว้เป็นความลับ ใช้ได้จนกว่าจะเปลี่ยน QR หรือหยุดโฮสต์"
    reusable -> "Reusable QR with no expiry. Keep it private. Replacing the QR or stopping the host invalidates it."
    th -> "QR ใช้ครั้งเดียวภายใน 5 นาที ส่งให้คนที่ไว้ใจเท่านั้น"
    else -> "Single-use QR valid for 5 minutes. Share privately."
}
