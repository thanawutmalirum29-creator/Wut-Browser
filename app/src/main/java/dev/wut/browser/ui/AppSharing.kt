package dev.wut.browser.ui

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import dev.wut.browser.MainActivity
import dev.wut.browser.host.CloudHostService
import dev.wut.browser.host.launchableApps
import dev.wut.browser.host.approvedLaunch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

@Composable
internal fun AppSharing(activity: MainActivity, th: Boolean, handle: String, details: JSONObject) {
    fun t(en: String, thai: String) = if (th) thai else en
    val first = handle.isEmpty()
    val sharing = details.has("appOwner") && details.optString("appOwner") == handle
    if (details.has("appOwner") && !sharing) return
    val selection = if (sharing) details.optString("ownerSelection") else ""
    val approved = remember(selection) {
        val versions = runCatching { JSONObject(selection) }.getOrNull() ?: JSONObject()
        versions.keys().asSequence().associateWith { versions.optLong(it, -1L) }
    }
    val currentControl = sharing && details.optString("appMode") == "control"
    val enabled = details.optBoolean("appService")
    var choosing by remember(handle, sharing, selection, currentControl) { mutableStateOf(false) }
    var rememberDevice by remember(handle, sharing, selection) {
        mutableStateOf(first || (sharing && details.optBoolean("rememberApps")))
    }
    fun command(op: String, apps: JSONObject? = null, control: Boolean = false) {
        activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
            .putExtra("op",op).putExtra("value",handle)
            .putExtra("remember",rememberDevice).putExtra("apps",apps?.toString()).putExtra("control",control))
    }
    val apps by produceState(emptyMap<String, dev.wut.browser.host.Launchable>(), enabled, sharing, choosing, selection) {
        value = if (enabled && (sharing || choosing)) withContext(Dispatchers.IO) { launchableApps(activity) }
            else emptyMap()
    }
    val available = approved.filter { (pkg, version) -> apps[pkg]?.installed == version }
    if (sharing) {
        if (first) Text(t("Waiting for the first new device to scan", "กำลังรอเครื่องใหม่เครื่องแรกสแกน"))
        if (details.optBoolean("rememberApps")) Text(t("Approved until you stop sharing", "จำสิทธิ์ไว้จนกว่าจะหยุดแชร์"))
        Text(if (currentControl) t("App control is on","กำลังให้ควบคุมแอป")
            else t("View only · open the selected app here and keep it visible.",
                "ดูอย่างเดียว · เปิดแอปที่นี่และค้างไว้หน้าเกม เครื่องรับจะเห็นภาพแต่แตะไม่ได้"))
        if (!first) {
            var failed by remember(selection) { mutableStateOf(false) }
            val requested = details.optString("requestedApp")
            for ((pkg,version) in available.entries.sortedByDescending { it.key == requested }) {
                val name = apps.getValue(pkg).label
                if (pkg == requested) Text(t("Receiver is waiting for $name","เครื่องรับกำลังรอ $name"),
                    style = MaterialTheme.typography.bodySmall)
                Button({
                    failed = runCatching { activity.startActivity(approvedLaunch(activity,pkg,version)) }.isFailure
                }, Modifier.fillMaxWidth()) { Text(t("Open $name here", "เปิด $name บนโฮสต์")) }
            }
            if (failed || (apps.isNotEmpty() && available.size != approved.size)) {
                Text(t("An app changed or could not open. Choose it again.","แอปเปลี่ยนรุ่นหรือเปิดไม่ได้ กรุณาเลือกแอปใหม่"))
            }
        }
        OutlinedButton({ choosing = true; command("status") }) {
            Text(t("Change apps and control access","เปลี่ยนแอปและสิทธิ์ควบคุม"))
        }
        TextButton({ command("stopApps") }) { Text(t("Stop sharing apps","หยุดแชร์แอป")) }
    } else {
        OutlinedButton({ choosing = true; command("status") }) {
            Text(if (first) t("Choose apps for the first scanner", "เลือกแอปให้เครื่องแรกที่สแกน")
                else t("Share apps with this device","แชร์แอปให้เครื่องนี้"))
        }
    }
    if (!choosing) return
    var selected by remember(available) { mutableStateOf(available.keys.toSet()) }
    var search by remember { mutableStateOf("") }
    var control by remember { mutableStateOf(currentControl) }
    AlertDialog(onDismissRequest = { choosing = false },
        title = { Text(if (first) t("First new device", "เครื่องใหม่เครื่องแรก") else t("Share with ","แชร์ให้ ") + handle.take(10)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                if (first) Text(t("Only the first new device to scan gets these permissions until revoked. Keep your QR private. It can see the selected apps and act as you if control is enabled.",
                    "เฉพาะเครื่องใหม่เครื่องแรกที่สแกนจะได้สิทธิ์จนกว่าจะยกเลิก เก็บ QR เป็นความลับ เครื่องนั้นจะเห็นข้อมูลในแอปที่เลือกและทำรายการแทนคุณได้ถ้าเปิดการควบคุม"))
                else Text(t("Match the device code. It can see the selected app windows, including your data. Control allows it to open apps and act as you. Choose only trusted apps and devices.",
                    "ตรวจรหัสให้ตรงกับเครื่องรับ ผู้รับเห็นข้อมูลในหน้าต่างแอปที่เลือก ถ้าเปิดสิทธิ์ควบคุม ผู้รับจะเปิดแอปและทำรายการแทนคุณได้ เลือกเฉพาะแอปและเครื่องที่ไว้ใจ"))
                Text(t("Only visible Android controls are supported. Games drawn on Canvas or SurfaceView may ignore actions. Locking or hiding the app stops the picture. An idle stream ends after 90 seconds.",
                    "กดได้เฉพาะปุ่มที่ Android ตรวจพบ เกมที่วาดบน Canvas หรือ SurfaceView อาจควบคุมไม่ได้ เมื่อล็อกจอหรือซ่อนแอป ภาพจะหยุดส่ง สตรีมสิ้นสุดเมื่อไม่มีการใช้งาน 90 วินาที"),
                    style = MaterialTheme.typography.bodySmall)
                if (!first) Toggle(t("Remember until revoked", "จำสิทธิ์จนกว่าจะหยุดแชร์"),rememberDevice) { rememberDevice = it }
                if (rememberDevice) Text(t("Locking pauses access. Stop from the notification.",
                    "เมื่อล็อกจอจะเข้าถึงไม่ได้ หยุดแชร์ได้จากการแจ้งเตือน"))
                else Text(t("Ends in 30 minutes or on screen lock. Stop from the notification.",
                    "สิ้นสุดใน 30 นาทีหรือเมื่อปิดจอ หยุดได้จากการแจ้งเตือน"),style = MaterialTheme.typography.bodySmall)
                if (!enabled) {
                    Text(t("Android requires you to enable Wut · Share selected apps in Accessibility. Return here after enabling.",
                        "Android ต้องให้คุณเปิด Wut · แชร์แอปที่เลือก ในการช่วยเหลือพิเศษ แล้วกลับมาหน้านี้"))
                    OutlinedButton({ activity.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }) {
                        Text(t("Open Accessibility","เปิดการช่วยเหลือพิเศษ"))
                    }
                    TextButton({ command("status") }) { Text(t("Check again","ตรวจอีกครั้ง")) }
                } else {
                    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                        Text(t("Allow opening and control","อนุญาตให้เปิดและควบคุม"), Modifier.weight(1f))
                        Switch(control,{ control = it })
                    }
                    if (!control) Text(t("View only. After sharing, tap Open on this host.","ดูอย่างเดียว หลังให้สิทธิ์แล้วให้กดเปิดแอปบนโฮสต์"))
                    if (sharing) Text(t("After saving, select the app again on the receiver.","หลังบันทึก ให้เลือกแอปที่เครื่องรับอีกครั้ง"))
                    WutTextField(th, search, { search = it }, label = { Text(t("Find game or app","ค้นหาเกมหรือแอป")) }, singleLine = true)
                    for ((pkg,app) in apps.entries.sortedWith(compareBy({ !it.value.game }, { it.value.label }))) {
                        if (!app.label.contains(search,true) && !pkg.contains(search,true)) continue
                        val checked = pkg in selected
                        Row(Modifier.fillMaxWidth().toggleable(checked, enabled = checked || selected.size < 24,
                            role = Role.Checkbox, onValueChange = { selected = if (it) selected + pkg else selected - pkg })
                            .padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically) {
                            Checkbox(checked,null)
                            Column(Modifier.padding(start=12.dp)) {
                                Text(app.label)
                                Text(pkg,style=MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button({
                val versions = JSONObject()
                for (pkg in selected) versions.put(pkg,apps.getValue(pkg).installed)
                command("shareApps",versions,control)
                choosing = false
            },enabled = enabled && selected.isNotEmpty() && selected.all { it in apps }) {
                Text(if (control) t("Allow control","ให้ควบคุม") else t("Share view","ให้ดูภาพ"))
            }
        },
        dismissButton = { TextButton({ choosing = false }) { Text(t("Cancel","ยกเลิก")) } })
}
