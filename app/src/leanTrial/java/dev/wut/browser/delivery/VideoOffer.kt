package dev.wut.browser.delivery

import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import dev.wut.browser.MainActivity
import dev.wut.browser.data.SessionStore
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

private val transfer = Mutex()

@Composable
internal fun VideoOffer(activity: MainActivity, th: Boolean, onDismiss: () -> Unit, onSnapshots: () -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    val scope = rememberCoroutineScope()
    val app = activity.applicationContext
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf(false) }
    val status by InstallResult.result.collectAsState()
    LaunchedEffect(status, pending) {
        if (pending && status != null) {
            pending = false
            message = when (status) {
                PackageInstaller.STATUS_SUCCESS -> t("Restart to use video", "เปิดแอปใหม่เพื่อใช้วิดีโอ")
                PackageInstaller.STATUS_FAILURE_ABORTED -> t("Cancelled · retry offline", "ยกเลิกแล้ว · ลองใหม่แบบออฟไลน์ได้")
                else -> t("Installation stopped · retry or use full app", "ติดตั้งไม่สำเร็จ · ลองใหม่หรือใช้แอปเต็ม")
            }
        }
    }
    val error = t("Transfer stopped · retry", "ดาวน์โหลดหยุด · ลองอีกครั้ง")
    fun begin(full: Boolean) {
        if (busy || pending) return
        if (!activity.packageManager.canRequestPackageInstalls()) {
            message = t("Allow this source, then retry", "อนุญาตแหล่งนี้แล้วลองใหม่")
            runCatching { activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${activity.packageName}"))) }
            return
        }
        busy = true
        message = t("Checking package…", "กำลังตรวจแพ็กเกจ…")
        scope.launch {
            try {
                val item = withContext(Dispatchers.IO) {
                    transfer.withLock {
                        LabStore(app).download(full) { percent -> scope.launch { message = "$percent%" } }
                    }
                }
                message = t("Saving tabs…", "กำลังบันทึกแท็บ…")
                activity.engine.prepareForExternalNavigation(onSaved = {
                    scope.launch {
                        try {
                            check(!activity.isFinishing && !activity.isDestroyed && activity.lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED))
                            InstallResult.result.value = null
                            withContext(Dispatchers.IO) {
                                SessionStore(activity).checkpointForUpdate()
                                InstallResult.submit(app, item)
                            }
                            message = t("Confirm in Android", "ยืนยันใน Android")
                            pending = true
                        } catch (e: CancellationException) { throw e }
                        catch (e: Exception) { android.util.Log.w("LeanTrial", "Session", e); message = error }
                        finally { busy = false }
                    }
                }, onFailure = { busy = false; message = t("Could not save tabs", "บันทึกแท็บไม่สำเร็จ") })
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { android.util.Log.w("LeanTrial", "Transfer", e); busy = false; message = error }
        }
    }
    AlertDialog(onDismissRequest = onDismiss, title = { Text(t("Host video", "วิดีโอ Host")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(t("Optional sender for this device. Finish your game before Android restarts the app. Lab server only.",
                    "ส่วนส่งวิดีโอสำหรับเครื่องนี้ กรุณาจบเกมก่อนที่ Android จะเริ่มแอปใหม่ ใช้เซิร์ฟเวอร์ทดลองเท่านั้น"))
                if (message.isNotEmpty()) Text(message)
                val ready = !busy && !pending
                Button(onClick = { begin(false) }, enabled = ready) { Text(t("Download video", "ดาวน์โหลดวิดีโอ")) }
                TextButton(onClick = { begin(true) }, enabled = ready) { Text(t("Install full app", "ติดตั้งแอปเต็ม")) }
                TextButton(onClick = onSnapshots, enabled = ready) { Text(t("Use snapshots only", "ใช้ภาพนิ่งเท่านั้น")) }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(t("Cancel", "ยกเลิก")) } })
}
