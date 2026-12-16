package dev.wut.browser.ui

import androidx.activity.compose.rememberLauncherForActivityResult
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

@Composable
internal fun ExportCloudLog(th: Boolean) {
    val resolver = LocalContext.current.contentResolver
    val scope = rememberCoroutineScope()
    var failed by remember { mutableStateOf(false) }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null) scope.launch {
            failed = withContext(Dispatchers.IO) {
                runCatching {
                    checkNotNull(resolver.openOutputStream(uri, "wt")).bufferedWriter().use {
                        it.write(CloudDiagnostics.report())
                    }
                }.isFailure
            }
        }
    }
    TextButton({ runCatching { save.launch("wut-cloud.txt") }.onFailure { failed = true } }) {
        Text(if (th) "ส่งออกบันทึกข้อผิดพลาด" else "Export connection log")
    }
    if (failed) Text(if (th) "บันทึกไฟล์ไม่ได้" else "Could not save log")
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
        Text(t("Receiver relay", "Relay ฝั่งรับ") + " · " + approved.ifBlank { t("Off", "ปิด") })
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
