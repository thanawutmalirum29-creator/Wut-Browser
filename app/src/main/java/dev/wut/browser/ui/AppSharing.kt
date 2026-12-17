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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

@Composable
internal fun AppSharing(activity: MainActivity, th: Boolean, handle: String, details: JSONObject) {
    fun t(en: String, thai: String) = if (th) thai else en
    var choosing by remember(handle) { mutableStateOf(false) }
    fun command(op: String, apps: JSONObject? = null, control: Boolean = false) {
        activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
            .putExtra("op",op).putExtra("value",handle)
            .putExtra("apps",apps?.toString()).putExtra("control",control))
    }
    val sharing = details.optString("appOwner")
    if (sharing == handle) {
        Text(if (details.optString("appMode") == "control") t("App control is on","กำลังให้ควบคุมแอป")
            else t("View only","กำลังให้ดูภาพเท่านั้น"))
        Button({ command("stopApps") }) { Text(t("Stop sharing apps","หยุดแชร์แอป")) }
        return
    }
    if (sharing.isNotEmpty()) return
    OutlinedButton({ choosing = true; command("status") }) {
        Text(t("Share apps with this device","แชร์แอปให้เครื่องนี้"))
    }
    if (!choosing) return
    val enabled = details.optBoolean("appService")
    var selected by remember { mutableStateOf(emptySet<String>()) }
    var control by remember { mutableStateOf(false) }
    val apps by produceState(emptyMap<String, dev.wut.browser.host.Launchable>(), enabled) {
        if (enabled) value = withContext(Dispatchers.IO) { launchableApps(activity) }
    }
    AlertDialog(onDismissRequest = { choosing = false },
        title = { Text(t("Share with ","แชร์ให้ ") + handle.take(10)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(t("Match the device code. It can see the selected app windows, including your data. Control allows it to open apps and act as you. Choose only trusted apps and devices.",
                    "ตรวจรหัสให้ตรงกับเครื่องรับ ผู้รับเห็นข้อมูลในหน้าต่างแอปที่เลือก ถ้าเปิดสิทธิ์ควบคุม ผู้รับจะเปิดแอปและทำรายการแทนคุณได้ เลือกเฉพาะแอปและเครื่องที่ไว้ใจ"))
                Text(t("Ends in 30 minutes or on screen lock. Stop from the notification.",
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
                    if (!control) Text(t("View only. Open the app on the host.","ดูอย่างเดียว ต้องเปิดแอปจากโฮสต์"))
                    for ((pkg,app) in apps.entries.sortedBy { it.value.label }) {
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
                val approved = JSONObject()
                for (pkg in selected) approved.put(pkg,apps.getValue(pkg).installed)
                command("shareApps",approved,control)
                choosing = false
            },enabled = enabled && selected.isNotEmpty() && selected.all { it in apps }) {
                Text(if (control) t("Allow control","ให้ควบคุม") else t("Share view","ให้ดูภาพ"))
            }
        },
        dismissButton = { TextButton({ choosing = false }) { Text(t("Cancel","ยกเลิก")) } })
}
