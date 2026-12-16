package dev.wut.browser.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.wut.browser.MainActivity
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.update.*
import kotlinx.coroutines.*

@Composable
internal fun UpdateCenter(activity: MainActivity, engine: BrowserEngine, th: Boolean) {
    fun t(en: String, thai: String) = if (th) thai else en
    if (dev.wut.browser.BuildConfig.WUT_LEAN_TRIAL) {
        Text(t("Separate lab package · stable updates disabled", "แอปทดลองแยกต่างหาก · ปิดอัปเดตรุ่นจริง"))
        return
    }
    val scope = rememberCoroutineScope()
    val prefs = remember { UpdateJobs.preferences(activity) }
    val updater = remember(engine.settings.network, engine.networkReady) { ReleaseUpdater(activity, engine.settings.network) }
    DisposableEffect(updater) { onDispose { updater.close() } }
    var automatic by remember { mutableStateOf(prefs.getBoolean("automatic", false)) }
    var download by remember { mutableStateOf(prefs.getBoolean("download", false)) }
    var wifi by remember { mutableStateOf(prefs.getBoolean("wifi", true)) }
    var preview by remember { mutableStateOf(prefs.getBoolean("preview", false)) }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    var progress by remember { mutableIntStateOf(0) }
    var release by remember(updater, preview) { mutableStateOf<ReleaseInfo?>(null) }
    var apk by remember { mutableStateOf<VerifiedApk?>(null) }
    var profile by remember { mutableStateOf(StreamProfile.active(activity)) }
    LaunchedEffect(updater) { apk = updater.staged() }
    fun configure() {
        prefs.edit().putBoolean("automatic", automatic).putBoolean("download", download)
            .putBoolean("wifi", wifi).putBoolean("preview", preview).apply()
        if (!runCatching { UpdateJobs.schedule(activity) }.getOrDefault(false)) {
            automatic = false
            prefs.edit().putBoolean("automatic", false).apply()
            status = t("Android could not schedule checks.", "Android ตั้งเวลาตรวจไม่สำเร็จ")
        }
    }
    fun runUpdate(action: suspend () -> String) {
        busy = true
        progress = 0
        status = t("Checking…", "กำลังตรวจ…")
        scope.launch {
            try { status = action() }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                status = t("Update unavailable. Check the connection and retry. Verification is required.",
                    "อัปเดตไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่ ไฟล์ต้องผ่านการตรวจสอบก่อนใช้")
            } finally { busy = false }
        }
    }
    Text("Wut Update Center", fontWeight = FontWeight.Bold, fontSize = 18.sp)
    Text(t("GitHub Releases · Uses your network and proxy settings. You decide when to install.",
        "GitHub Releases · ใช้เครือข่ายและพร็อกซีที่ตั้งไว้ คุณเลือกเวลาติดตั้งเอง"), fontSize = 12.sp)
    Toggle(t("Include Preview builds", "รวมรุ่นทดลอง Preview"), preview) { preview = it; configure() }
    Toggle(t("Check twice daily when idle", "ตรวจวันละ 2 ครั้งเมื่อไม่ได้ใช้งาน"), automatic) { automatic = it; configure() }
    if (automatic) {
        Toggle(t("Download in the background", "ดาวน์โหลดเบื้องหลัง"), download) { download = it; configure() }
        Toggle(t("Unmetered Wi-Fi only in background", "ใช้เฉพาะ Wi-Fi ไม่จำกัดข้อมูลในเบื้องหลัง"), wifi) { wifi = it; configure() }
        if (prefs.getBoolean("failed", false)) Text(t("Last check failed. Retry below.", "ตรวจครั้งล่าสุดไม่สำเร็จ ลองใหม่ด้านล่าง"))
        else prefs.getString("available", null)?.let { Text(t("Last check found $it", "ตรวจล่าสุดพบ $it")) }
    }
    Button(enabled = !busy && engine.networkReady, onClick = {
        runUpdate {
            val result = updater.checkForUpdate(preview)
            release = result.latest.takeIf { result.updateAvailable }
            prefs.edit().putString("available", release?.tag).putBoolean("failed", false).apply()
            if (release == null) t("No newer release is available.", "ยังไม่มีรุ่นที่ใหม่กว่า")
            else t("New version available", "มีรุ่นใหม่ให้ดาวน์โหลด")
        }
    }) { Text(t("Check for updates", "ตรวจสอบอัปเดต")) }
    if (status.isNotBlank()) Text(status, fontSize = 12.sp, modifier = Modifier.padding(vertical = 6.dp))
    release?.let { r ->
        Text(r.apkName + " · " + (r.sizeBytes / 1048576) + " MB", fontSize = 13.sp)
        if (r.notes.isNotBlank()) Text(r.notes.take(500), fontSize = 12.sp)
        if (busy && progress > 0) LinearProgressIndicator(progress = { progress / 100f }, modifier = Modifier.fillMaxWidth())
        OutlinedButton(enabled = !busy && engine.networkReady, onClick = {
            runUpdate {
                status = t("Downloading and verifying…", "กำลังดาวน์โหลดและตรวจสอบ…")
                apk = updater.downloadAndVerify(r) { bytes, size -> progress = (bytes * 100 / size).toInt() }
                t("Verified. Install whenever ready.", "ตรวจสอบผ่าน เลือกติดตั้งได้เมื่อพร้อม")
            }
        }) { Text(t("Download or resume", "ดาวน์โหลดหรือทำต่อ") + if (busy && progress > 0) " $progress%" else "") }
    }
    apk?.let { verified ->
        Text(verified.versionName + " · " + t("Saves tabs before opening Android installer. Finish your game first.",
            "บันทึกแท็บก่อนเปิดตัวติดตั้ง Android กรุณาจบเกมก่อน"), fontSize = 12.sp)
        Button(enabled = !busy && !engine.savingForExternal, onClick = {
            engine.prepareForExternalNavigation(onSaved = {
                runUpdate {
                    withContext(Dispatchers.IO) { SessionStore(activity).checkpointForUpdate() }
                    val intent = updater.installIntent(verified)
                    if (!activity.isFinishing && !activity.isDestroyed) activity.startActivity(intent)
                    t("Waiting for Android confirmation", "รอการยืนยันจาก Android")
                }
            }, onFailure = { status = t("Could not save tabs. Installation stopped.", "บันทึกแท็บไม่สำเร็จ หยุดติดตั้งแล้ว") })
        }) { Text(t("Install verified update", "ติดตั้งอัปเดตที่ตรวจสอบแล้ว")) }
    }
    HorizontalDivider(Modifier.padding(vertical = 10.dp))
    Text(t("Cloud diagnostics", "การวิเคราะห์ Cloud") + " · " + if (profile.revision == 0) t("Built-in", "ค่าเริ่มต้น") else "r" + profile.revision,
        fontWeight = FontWeight.SemiBold)
    Text(t("Signed data for new streams. No restart required. Manage eligible hosts in the Cloud machine list.",
        "อัปเดตค่าที่ลงลายเซ็นสำหรับสตรีมใหม่ได้ทันที อัปเดตเครื่องที่ได้รับสิทธิ์ในรายชื่อเครื่อง Cloud"), fontSize = 12.sp)
    OutlinedButton(enabled = !busy && engine.networkReady, onClick = {
        runUpdate {
            profile = updater.updateProfile()
            t("Signed settings ready for new streams.", "ค่าที่ตรวจสอบแล้วพร้อมใช้กับสตรีมใหม่")
        }
    }) { Text(t("Update diagnostics", "อัปเดตค่าการวิเคราะห์")) }
    if (profile.revision != 0) TextButton(enabled = !busy, onClick = {
        runUpdate {
            profile = withContext(Dispatchers.IO) { StreamProfile.restore(activity) }
            t("Previous settings restored.", "คืนค่าเดิมแล้ว")
        }
    }) { Text(t("Restore previous settings", "คืนค่าก่อนหน้า")) }
}
