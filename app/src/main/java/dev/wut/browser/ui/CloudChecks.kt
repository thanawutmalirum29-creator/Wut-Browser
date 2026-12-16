package dev.wut.browser.ui

import android.content.ContentResolver
import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import dev.wut.browser.engine.*
import kotlinx.coroutines.*

// ACTION_CREATE_DOCUMENT returns a fresh URI. Some document providers only accept
// the basic write mode. Never append to an old report or include a provider error.
internal fun writeCloudLog(resolver: ContentResolver, uri: Uri) {
    checkNotNull(resolver.openOutputStream(uri, "w")).bufferedWriter().use {
        it.write(CloudDiagnostics.report())
    }
}

@RequiresApi(29)
private fun saveLogInDownloads(resolver: ContentResolver) {
    val entry = checkNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, "wut-cloud-${System.currentTimeMillis()}.txt")
        put(MediaStore.MediaColumns.MIME_TYPE, "text/plain")
        put(MediaStore.MediaColumns.IS_PENDING, 1)
    }))
    try {
        writeCloudLog(resolver, entry)
        check(resolver.update(entry, ContentValues().apply {
            put(MediaStore.MediaColumns.IS_PENDING, 0)
        }, null, null) == 1)
    } catch (error: Exception) {
        resolver.delete(entry, null, null)
        throw error
    }
}

private enum class ExportStatus { IDLE, SAVING, SAVED, FAILED }

@Composable
internal fun ExportCloudLog(th: Boolean) {
    val resolver = LocalContext.current.contentResolver
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf(ExportStatus.IDLE) }
    fun write(action: () -> Unit) {
        if (status == ExportStatus.SAVING) return
        status = ExportStatus.SAVING
        scope.launch {
            status = withContext(Dispatchers.IO) {
                runCatching { action() }.fold({ ExportStatus.SAVED }, { ExportStatus.FAILED })
            }
        }
    }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null) write { writeCloudLog(resolver, uri) }
    }
    TextButton({
        runCatching { save.launch("wut-cloud.txt") }.onFailure { status = ExportStatus.FAILED }
    }, enabled = status != ExportStatus.SAVING) {
        Text(if (th) "ส่งออกบันทึกข้อผิดพลาด" else "Export connection log")
    }
    when (status) {
        ExportStatus.FAILED -> {
            Text(if (th) "เขียนไฟล์ที่เลือกไม่ได้ ลองเลือกตำแหน่งอื่นหรือคัดลอกบันทึกด้านล่าง"
                else "Cannot write to that location. Try another folder or select the log below to copy it.")
            if (Build.VERSION.SDK_INT >= 29) OutlinedButton({ write { saveLogInDownloads(resolver) } }) {
                Text(if (th) "บันทึกในดาวน์โหลด" else "Save in Downloads")
            }
            val report = remember { CloudDiagnostics.report() }
            SelectionContainer { Text(report, style = MaterialTheme.typography.bodySmall) }
        }
        ExportStatus.SAVED -> Text(if (th) "บันทึกไฟล์แล้ว" else "Log saved")
        ExportStatus.SAVING -> LinearProgressIndicator()
        ExportStatus.IDLE -> Unit
    }
}

@Composable
internal fun DirectPairing(direct: DirectHosts, th: Boolean, available: Boolean,
                           refreshed: () -> Unit, paired: (CloudMachine) -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    var edit by remember { mutableStateOf(false) }
    var approved by remember { mutableStateOf(direct.settings.relay.orEmpty()) }
    var relay by remember { mutableStateOf(approved) }
    val enabled = available && !busy
    fun report(issue: DirectIssue) { status = CloudDiagnostics.record(issue).message(th) }
    fun run(action: suspend () -> Unit) {
        if (!enabled || busy) return
        busy = true
        status = ""
        scope.launch {
            try { action() } catch (e: CancellationException) { throw e }
            catch (e: Exception) { report(e.directIssue()) }
            finally { busy = false }
        }
    }
    fun pair(value: String, image: android.net.Uri? = null) = run {
        code = ""
        val invitation = if (image == null) value.trim() else try {
            DirectInvitation.scan(context.contentResolver, image)
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { throw DirectFailure(DirectIssue.INVALID) }
        val host = direct.pair(invitation)
        paired(host)
        report(host.issue ?: DirectIssue.READY)
        if (host.issue == null) status = host.target.name + " · " + host.route + " · " + status
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) pair("", uri)
    }
    TextButton({ edit = !edit }, enabled = enabled) {
        Text(t("Advanced network settings", "เครือข่ายขั้นสูงสำหรับผู้ดูแล"))
    }
    if (edit) {
        Text(t("Use the same trusted public HTTPS origin as the host. The operator sees routing metadata. This applies to relay-enabled WUT2 hosts.",
            "กรอก HTTPS สาธารณะเดียวกับโฮสต์ ตรวจแยกกับผู้ดูแลที่ไว้ใจ ผู้ดูแลเห็นข้อมูลเส้นทาง ใช้กับโฮสต์ WUT2 ที่เปิด Relay"))
        WutTextField(th, relay, { relay = it.trim().take(262) }, label = { Text("https://relay.example.org") })
        if (relay.isNotEmpty() && !DirectHosts.publicOrigin(relay))
            Text(t("Use HTTPS without a path or port.", "ใช้ HTTPS โดยไม่ระบุเส้นทางหรือพอร์ต"))
        TextButton({
            val choice = relay
            run {
                withContext(Dispatchers.IO) { direct.settings.approve(choice) }
                approved = choice
                edit = false
                refreshed()
            }
        }, enabled = enabled && relay != approved && (relay.isEmpty() || DirectHosts.publicOrigin(relay))) {
            Text(if (relay.isEmpty()) t("Disable relay", "ปิด Relay") else t("Allow relay", "อนุญาต Relay"))
        }
    }
    WutTextField(th, code, { code = it.take(1206) }, enabled = enabled, modifier = Modifier.fillMaxWidth(),
        label = { Text(t("Invitation", "รหัสเชิญ") + " WUT1 / WUT2") },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
    Row {
        TextButton(enabled = enabled && code.isNotBlank(), onClick = { pair(code) }) {
            Text(t("Pair host", "จับคู่โฮสต์"))
        }
        TextButton(enabled = enabled, onClick = {
            runCatching {
                com.google.mlkit.vision.codescanner.GmsBarcodeScanning.getClient(context).startScan()
                    .addOnSuccessListener { result -> pair(result.rawValue.orEmpty()) }
                    .addOnFailureListener { report(DirectIssue.CAMERA) }
            }.onFailure { report(DirectIssue.CAMERA) }
        }) { Text(t("Camera", "กล้อง")) }
        TextButton(enabled = enabled, onClick = {
            runCatching { picker.launch("image/*") }.onFailure { report(DirectIssue.INVALID) }
        }) { Text(t("QR image", "สแกนรูป QR")) }
    }
    if (busy) LinearProgressIndicator()
    if (status.isNotEmpty()) Text(status)
    TextButton(enabled = enabled, onClick = {
        run {
            val hosts = direct.checkSaved()
            if (hosts.isEmpty()) report(DirectIssue.EMPTY)
            else status = hosts.joinToString("\n") {
                listOf(it.target.name, it.route, CloudDiagnostics.record(it.issue ?: DirectIssue.READY).message(th))
                    .filter { part -> part.isNotBlank() }.joinToString(" · ")
            }
            refreshed()
        }
    }) { Text(t("Check connection", "ตรวจสอบการเชื่อมต่อ")) }
    ExportCloudLog(th)
}
