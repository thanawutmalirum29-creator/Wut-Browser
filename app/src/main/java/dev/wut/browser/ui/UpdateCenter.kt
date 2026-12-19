package dev.wut.browser.ui

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.wut.browser.BuildConfig
import dev.wut.browser.MainActivity
import dev.wut.browser.core.NetworkSettings
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.update.*
import kotlinx.coroutines.*
import java.util.Locale

/** An optional idle check may announce a version, but must never open an installer or interrupt a game. */
@Composable
internal fun UpdateNotice(
    activity: MainActivity, th: Boolean, snackbar: SnackbarHostState, visible: Boolean, onReview: () -> Unit,
) {
    val prefs = remember(activity) { UpdateJobs.preferences(activity) }
    fun pending(): String? {
        if (!prefs.getBoolean("automatic", false)) return null
        val tag = prefs.getString("available", null) ?: return null
        if (tag == prefs.getString("announced", null)) return null
        return tag.takeIf { ReleaseUpdater.isNewerStable(it, BuildConfig.VERSION_NAME) }
    }
    var version by remember(prefs) { mutableStateOf(pending()) }
    DisposableEffect(prefs) {
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> version = pending() }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    LaunchedEffect(visible, version) {
        val tag = version ?: return@LaunchedEffect
        if (!visible) return@LaunchedEffect
        val result = snackbar.showSnackbar(
            message = if (th) "Wut Browser $tag พร้อมให้อัปเดต" else "Wut Browser $tag is available",
            actionLabel = if (th) "ดูอัปเดต" else "Review", duration = SnackbarDuration.Long)
        prefs.edit().putString("announced", tag).apply()
        if (result == SnackbarResult.ActionPerformed) onReview()
    }
}

@Composable
internal fun UpdateCenter(activity: MainActivity, engine: BrowserEngine?, th: Boolean, nativeSystemRoute: Boolean = false) {
    // Only the native shell can opt into a direct connection, after reading the saved route.
    val networkReady = engine?.networkReady ?: nativeSystemRoute
    val network = engine?.settings?.network ?: NetworkSettings()
    fun saveBeforeInstall(onSaved: () -> Unit, onFailure: () -> Unit) {
        if (engine != null) engine.prepareForExternalNavigation(onSaved, onFailure)
        else if (nativeSystemRoute) {
            activity.gecko?.checkpoint()
            onSaved()
        } else onFailure()
    }
    fun t(en: String, thai: String) = if (th) thai else en
    val scope = rememberCoroutineScope()
    val prefs = remember { UpdateJobs.preferences(activity) }
    val updater = remember(network, networkReady) { ReleaseUpdater(activity, network) }
    DisposableEffect(updater) { onDispose { updater.close() } }
    var automatic by remember { mutableStateOf(prefs.getBoolean("automatic", false)) }
    var download by remember { mutableStateOf(prefs.getBoolean("download", false)) }
    var wifi by remember { mutableStateOf(prefs.getBoolean("wifi", true)) }
    var confirmFull by remember(updater) { mutableStateOf<ReleaseInfo?>(null) }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    var progress by remember { mutableIntStateOf(0) }
    var release by remember(updater) { mutableStateOf<ReleaseInfo?>(null) }
    var apk by remember { mutableStateOf<VerifiedApk?>(null) }
    var profile by remember { mutableStateOf(StreamProfile.active(activity)) }
    LaunchedEffect(updater) {
        apk = updater.staged()
        prefs.edit().remove("preview").apply()
    }
    fun configure() {
        prefs.edit().putBoolean("automatic", automatic).putBoolean("download", download)
            .putBoolean("wifi", wifi).remove("preview").apply()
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
            catch (_: InsufficientStorage) {
                status = t("Free space for the update and rebuilt APK, then retry.",
                    "พื้นที่ไม่พอสำหรับไฟล์อัปเดตและ APK กรุณาเพิ่มพื้นที่แล้วลองอีกครั้ง")
            }
            catch (_: Exception) {
                status = t("Update unavailable. Check the connection and retry. Verification is required.",
                    "อัปเดตไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่ ไฟล์ต้องผ่านการตรวจสอบก่อนใช้")
            } finally { busy = false }
        }
    }
    fun size(bytes: Long) = if (bytes < 1_000_000) "${(bytes + 999) / 1000} KB"
        else String.format(Locale.US, "%.2f MB", bytes / 1_000_000.0)
    fun downloadRelease(r: ReleaseInfo, full: Boolean) {
        runUpdate {
            status = t("Downloading and verifying…", "กำลังดาวน์โหลดและตรวจสอบ…")
            apk = updater.downloadAndVerify(r, fullConfirmed = full) { bytes, total ->
                progress = (bytes * 100 / total).toInt()
                if (!full && bytes == total) {
                    status = t("Rebuilding and verifying on this device…", "กำลังประกอบและตรวจสอบ APK ในเครื่อง…")
                }
            }
            release = null
            t("Verified. Install whenever ready.", "ตรวจสอบผ่าน เลือกติดตั้งได้เมื่อพร้อม")
        }
    }
    Text("Wut Update Center", fontWeight = FontWeight.Bold, fontSize = 18.sp)
    Text(t("GitHub Releases · Uses your network and proxy settings. You decide when to install.",
        "GitHub Releases · ใช้เครือข่ายและพร็อกซีที่ตั้งไว้ คุณเลือกเวลาติดตั้งเอง"), fontSize = 12.sp)
    Text("Stable · ${BuildConfig.VERSION_NAME}")
    Toggle(t("Check twice daily when idle", "ตรวจวันละ 2 ครั้งเมื่อไม่ได้ใช้งาน"), automatic) { automatic = it; configure() }
    if (automatic) {
        Toggle(t("Download smaller patches in background", "โหลดเฉพาะแพตช์ที่เล็กกว่าในเบื้องหลัง"), download) { download = it; configure() }
        Toggle(t("Unmetered Wi-Fi only in background", "ใช้เฉพาะ Wi-Fi ไม่จำกัดข้อมูลในเบื้องหลัง"), wifi) { wifi = it; configure() }
        if (prefs.getBoolean("failed", false)) Text(t("Last check failed. Retry below.", "ตรวจครั้งล่าสุดไม่สำเร็จ ลองใหม่ด้านล่าง"))
        else prefs.getString("available", null)?.let { Text(t("Last check found $it", "ตรวจล่าสุดพบ $it")) }
    }
    Button(enabled = !busy && networkReady, onClick = {
        runUpdate {
            val result = updater.checkForUpdate()
            apk = updater.staged()
            release = result.latest?.takeIf { result.updateAvailable && it.tag.drop(1) != apk?.versionName }
            prefs.edit().putString("available", release?.tag).putString("announced", release?.tag)
                .putBoolean("failed", false).apply()
            if (apk != null && release == null) t("Ready to install.", "พร้อมติดตั้งแล้ว")
            else if (release == null) t("No newer release is available.", "ยังไม่มีรุ่นที่ใหม่กว่า")
            else t("New version available", "มีรุ่นใหม่ให้ดาวน์โหลด")
        }
    }) { Text(t("Check for updates", "ตรวจสอบอัปเดต")) }
    if (status.isNotBlank()) Text(status, fontSize = 12.sp, modifier = Modifier.padding(vertical = 6.dp))
    release?.let { r ->
        val patch = r.delta?.asset
        val asset = patch ?: r.full
        val saved = updater.cachedBytes(asset)
        Text("Stable " + r.tag, fontWeight = FontWeight.Bold)
        if (patch != null) {
            Text(t("Changes only · ", "เฉพาะส่วนที่เปลี่ยน · ") + size(patch.size) +
                t(" · Save ", " · ประหยัด ") + size(r.full.size - patch.size))
        } else {
            Text(t("No smaller matching patch. Full download needs confirmation.",
                "ไม่มีแพตช์ขนาดเล็กที่ตรงกับไฟล์ในเครื่อง ต้องยืนยันก่อนโหลดไฟล์เต็ม"))
        }
        if (saved > 0 && !busy) Text(t("Saved ", "โหลดไว้แล้ว ") + size(saved) +
            t(" · Remaining if resumable ", " · ถ้าโหลดต่อได้จะเหลือ ") + size(asset.size - saved))
        if (r.notes.isNotBlank()) Text(r.notes.take(500), fontSize = 12.sp)
        if (busy && progress > 0) LinearProgressIndicator(progress = { progress / 100f }, modifier = Modifier.fillMaxWidth())
        if (patch != null) Button(enabled = !busy && networkReady, onClick = { downloadRelease(r, false) }) {
            Text(t("Download or resume patch", "โหลดแพตช์หรือทำต่อ") + if (busy && progress > 0) " $progress%" else "")
        }
        OutlinedButton(enabled = !busy && networkReady, onClick = { confirmFull = r }) {
            Text(t("Full download · ", "โหลดไฟล์เต็ม · ") + size(r.full.size))
        }
    }
    confirmFull?.let { r ->
        AlertDialog(onDismissRequest = { confirmFull = null },
            title = { Text(t("Download the full update?", "ดาวน์โหลดไฟล์เต็มหรือไม่")) },
            text = { Text(r.full.name + " · " + size(r.full.size) + "\n" +
                t("Uses the current network. You can keep using this version and update later.",
                    "ใช้เครือข่ายปัจจุบัน ใช้รุ่นเดิมต่อแล้วค่อยอัปเดตภายหลังได้")) },
            dismissButton = { TextButton(onClick = { confirmFull = null }) { Text(t("Later", "ไว้ภายหลัง")) } },
            confirmButton = { Button(enabled = !busy && networkReady, onClick = {
                confirmFull = null
                downloadRelease(r, true)
            }) { Text(t("Download", "ดาวน์โหลด")) } })
    }
    apk?.let { verified ->
        Text(verified.versionName + " · " + t("Saves tabs before opening Android installer. Finish your game first.",
            "บันทึกแท็บก่อนเปิดตัวติดตั้ง Android กรุณาจบเกมก่อน"), fontSize = 12.sp)
        Button(enabled = !busy && engine?.savingForExternal != true && (engine != null || nativeSystemRoute), onClick = {
            saveBeforeInstall(onSaved = {
                runUpdate {
                    withContext(Dispatchers.IO) {
                        SessionStore(activity).checkpointForUpdate(nativeShell = engine == null)
                        // commit waits for outstanding apply() writes in each store.
                        // The host process owns its own preferences.
                        for (name in listOf("web-privacy", "host-setup", "wut-overlay", "wut_keyboard",
                            "cloud-receiver", "android-game-settings", "wut-browser-engine", "wut-updates")) {
                            check(activity.getSharedPreferences(name, Context.MODE_PRIVATE).edit().commit())
                        }
                    }
                    if (!dev.wut.browser.host.CloudHostService.saveBeforeInstall(activity))
                        return@runUpdate t("Could not save the running host. Retry before installing.",
                            "ยังบันทึกข้อมูลโฮสต์ไม่ได้ กรุณาลองติดตั้งอีกครั้ง")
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
    OutlinedButton(enabled = !busy && networkReady, onClick = {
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
