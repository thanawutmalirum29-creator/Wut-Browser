package dev.wut.browser.ui

import android.content.Intent
import android.app.Activity
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.horizontalScroll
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
import dev.wut.browser.host.WUT_FLOW_PACKAGE
import dev.wut.browser.host.POOL_PACKAGE
import dev.wut.browser.host.selectSharedApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

@Composable
internal fun AppSharing(activity: MainActivity, th: Boolean, handle: String, details: JSONObject) {
    fun t(en: String, thai: String) = if (th) thai else en
    val first = handle.isEmpty()
    val access = details.optJSONObject("appAccess")?.optJSONObject(handle)
    val sharing = access != null
    if(!first&&Build.VERSION.SDK_INT>=34) {
        FullDisplaySharing(activity,th,handle,details)
        if(access?.optBoolean("fullDisplay")==true)return
    }
    val selection = access?.optString("ownerSelection").orEmpty()
    val approved = remember(selection) {
        val versions = runCatching { JSONObject(selection) }.getOrNull() ?: JSONObject()
        versions.keys().asSequence().associateWith { versions.optLong(it, -1L) }
    }
    val currentControl = access?.optString("appMode") == "control"
    val enabled = details.optBoolean("appService")
    var choosing by remember(handle, sharing, selection, currentControl) { mutableStateOf(false) }
    var rememberDevice by remember(handle, sharing, selection, access?.optBoolean("rememberApps")) {
        mutableStateOf(first || !sharing || access.optBoolean("rememberApps"))
    }
    fun command(op: String, apps: JSONObject? = null, control: Boolean = false, typing: Boolean = false, wpLab:Boolean=false) {
        activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
            .putExtra("op",op).putExtra("value",handle)
            .putExtra("typing",control && typing).putExtra("wpLab",control && wpLab).putExtra("remember",rememberDevice).putExtra("apps",apps?.toString()).putExtra("control",control))
    }
    val apps by produceState(emptyMap<String, dev.wut.browser.host.Launchable>(), enabled, sharing, choosing, selection) {
        value = if (enabled && (sharing || choosing)) withContext(Dispatchers.IO) { launchableApps(activity) }
            else emptyMap()
    }
    val available = approved.filter { (pkg, version) -> apps[pkg]?.installed == version }
    val videoTarget = access?.optString("videoTarget").orEmpty()
    var videoDialog by remember(handle) { mutableStateOf(false) }
    var videoEdge by remember(handle) { mutableIntStateOf(1920) }
    var videoFps by remember(handle) { mutableIntStateOf(60) }
    var videoPending by remember(handle) { mutableStateOf<Triple<String,Int,Int>?>(null) }
    var videoError by remember(handle) { mutableStateOf(false) }
    val projectionPicker=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()){result->
        val chosen=videoPending
        videoPending=null
        if(chosen!=null&&result.resultCode==Activity.RESULT_OK&&result.data!=null&&
            chosen.first==videoTarget&&chosen.first in available){
            activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
                .putExtra("op","startAppVideo").putExtra("value",handle)
                .putExtra("videoPackage",chosen.first).putExtra("videoEdge",chosen.second)
                .putExtra("videoFps",chosen.third).putExtra("projectionGrant",result.data))
            // Consent belongs to this game and paired device. Return to the
            // already-approved game so the receiver gets a fresh keyframe.
            videoError=runCatching{activity.startActivity(approvedLaunch(activity,chosen.first,available.getValue(chosen.first)))}.isFailure
        }
    }
    if(sharing && !first && Build.VERSION.SDK_INT>=34 && videoTarget.isNotBlank()){
        HorizontalDivider(Modifier.padding(vertical=4.dp))
        if(access?.optBoolean("videoActive")==true){
            Text(t("Continuous full-display video is active","กำลังสตรีมวิดีโอทั้งหน้าจอ"),color=MaterialTheme.colorScheme.primary)
            OutlinedButton({command("stopAppVideo")}){Text(t("Stop video (keep app sharing)","หยุดวิดีโอ (คงแชร์แอป)"))}
        }else{
            OutlinedButton({videoDialog=true;videoError=false},enabled=videoTarget in available){
                Text(t("Continuous video · performance","สตรีมวิดีโอต่อเนื่อง · ประสิทธิภาพสูง"))
            }
        }
        val videoStatus=access?.optString("videoStatus").orEmpty()
        val statusText=when(videoStatus){
            "starting"->t("Waiting for the approved game and encoder","กำลังรอเกมที่อนุญาตและตัวเข้ารหัส")
            "encoder-start","encoder-error","encoder-reconfigure"->t("Video encoder could not start. Try 960 / 30 FPS.","ตัวเข้ารหัสวิดีโอเริ่มไม่สำเร็จ ลอง 960 / 30 FPS")
            "display-size"->t("Display size changed and could not be encoded","ขนาดหน้าจอเปลี่ยนและเข้ารหัสไม่ได้")
            "projection-ended","projection-hidden"->t("Android ended screen capture; approve again","Android หยุดแชร์หน้าจอ ให้กดอนุญาตอีกครั้ง")
            "receiver-reopened","receiver-stopped","viewer-idle","game-hidden","session-limit"->t("Video ended; start a new share while the receiver stays on the game","วิดีโอหยุด ให้เปิดใหม่โดยฝั่งรับค้างที่เกม")
            else->""
        }
        if(statusText.isNotBlank())Text(statusText,style=MaterialTheme.typography.bodySmall)
        if(videoError)Text(t("Could not open the approved game. Try opening it here.","เปิดเกมที่อนุญาตไม่สำเร็จ ลองเปิดบนโฮสต์"))
        if(videoDialog)AlertDialog(onDismissRequest={videoDialog=false},
            title={Text(t("Share the full Android display?","อนุญาตแชร์วิดีโอทั้งหน้าจอ?"))},
            text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(7.dp)){
                Text(t("This is a separate, temporary full-display consent for this paired receiver only. Other windows and notifications may be visible, including floating windows. No audio or recording. Control is limited to the selected app and approved overlays. Lock, switch away, stop or wait for expiry to end it.",
                    "นี่เป็นสิทธิ์ชั่วคราวแยกจากแชร์เฉพาะแอป ให้เครื่องรับที่เลือกเครื่องเดียว ภาพอาจเห็นหน้าต่างอื่นและการแจ้งเตือน รวมถึงหน้าต่างลอย ไม่มีเสียงหรือบันทึกไฟล์ ควบคุมได้เฉพาะแอปและหน้าต่างลอยที่อนุญาต ล็อกจอ สลับออกจากเกม หรือกดหยุดเพื่อสิ้นสุด"))
                Text(t("Longest side (actual size is bounded by the display)","ความละเอียดด้านยาว (ไม่เกินจอจริง)"))
                Row(Modifier.horizontalScroll(rememberScrollState())){for(edge in listOf(640,960,1280,1920))FilterChip(edge==videoEdge,{videoEdge=edge},{Text("$edge")})}
                Text(t("Requested maximum FPS (actual hardware capability is reported)","FPS สูงสุดที่ขอ (แสดงค่าที่ฮาร์ดแวร์รองรับจริง)"))
                Row(Modifier.horizontalScroll(rememberScrollState())){for(rate in listOf(15,30,60))FilterChip(rate==videoFps,{videoFps=rate},{Text("$rate FPS")})}
                Text(t("Android will ask again before video starts.","Android จะขออนุญาตอีกครั้งก่อนเริ่มสตรีม"))
            }},confirmButton={Button({
                videoDialog=false
                if(Build.VERSION.SDK_INT>=34&&videoTarget in available){
                    videoPending=Triple(videoTarget,videoEdge,videoFps)
                    videoError=runCatching{
                        val manager=activity.getSystemService(MediaProjectionManager::class.java)
                        projectionPicker.launch(manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay()))
                    }.isFailure
                    if(videoError)videoPending=null
                }
            }){Text(t("Allow full-display video","อนุญาตวิดีโอทั้งจอ"))}},
            dismissButton={TextButton({videoDialog=false}){Text(t("Cancel","ยกเลิก"))}})
    }
    if (sharing) {
        if (first) Text(t("Waiting for the first new device to scan", "กำลังรอเครื่องใหม่เครื่องแรกสแกน"))
        if (access.optBoolean("rememberApps")) Text(t("Approved until you stop sharing", "จำสิทธิ์ไว้จนกว่าจะหยุดแชร์"))
        Text(if (currentControl) t("App control is on","กำลังให้ควบคุมแอป")
            else t("View only · open the selected app here and keep it visible.",
                "ดูอย่างเดียว · เปิดแอปที่นี่และค้างไว้หน้าเกม เครื่องรับจะเห็นภาพแต่แตะไม่ได้"))
        if(access?.optBoolean("wpLab")==true) Text(t("WP Live Lab approved with this device","อนุญาต WP Live Lab พร้อมเครื่องนี้แล้ว"))
        if (currentControl) Text(if (access.optBoolean("typing")) t("Receiver keyboard allowed", "อนุญาตแป้นพิมพ์ฝั่งรับแล้ว")
            else t("Touch only. Change access to enable typing.", "แตะได้อย่างเดียว แก้สิทธิ์เพื่อให้พิมพ์จากเครื่องรับได้"))
        if (!first) {
            var failed by remember(selection) { mutableStateOf(false) }
            val requested = access.optString("requestedApp")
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
            Text(if (first) t("Choose apps for the next new device", "เลือกแอปให้เครื่องใหม่ที่จะสแกน")
                else t("Share apps with this device","แชร์แอปให้เครื่องนี้"))
        }
    }
    if (!choosing) return
    var selected by remember(available, apps.keys) { mutableStateOf(available.keys.toSet()) }
    // An explicit opt-out survives selecting another game in this dialog.
    var suggestFlow by remember(available, apps.keys) { mutableStateOf(available.isEmpty()) }
    var search by remember { mutableStateOf("") }
    var control by remember { mutableStateOf(currentControl) }
    var typing by remember { mutableStateOf(!sharing || access?.optBoolean("typing") == true) }
    var wpLab by remember { mutableStateOf(access?.optBoolean("wpLab")==true) }
    val wpEligible=control && POOL_PACKAGE in selected && WUT_FLOW_PACKAGE in selected
    AlertDialog(onDismissRequest = { choosing = false },
        title = { Text(if (first) t("First new device", "เครื่องใหม่เครื่องแรก") else t("Share with ","แชร์ให้ ") + handle.take(10)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                if (first) Text(t("Only the first new device to scan gets these permissions until revoked. Keep your QR private. It can see the selected apps and act as you if control is enabled.",
                    "เฉพาะเครื่องใหม่เครื่องแรกที่สแกนจะได้สิทธิ์จนกว่าจะยกเลิก เก็บ QR เป็นความลับ เครื่องนั้นจะเห็นข้อมูลในแอปที่เลือกและทำรายการแทนคุณได้ถ้าเปิดการควบคุม"))
                else Text(t("Match the device code. It can see the selected app windows, including your data. Control allows it to open apps and act as you. Choose only trusted apps and devices.",
                    "ตรวจรหัสให้ตรงกับเครื่องรับ ผู้รับเห็นข้อมูลในหน้าต่างแอปที่เลือก ถ้าเปิดสิทธิ์ควบคุม ผู้รับจะเปิดแอปและทำรายการแทนคุณได้ เลือกเฉพาะแอปและเครื่องที่ไว้ใจ"))
                Text(t("Optional typing replaces text in focused, non-sensitive fields. The receiver keyboard temporarily hides the host keyboard. Keep the game in front. Locking the screen pauses sharing.",
                    "หากอนุญาตให้พิมพ์ ผู้รับจะแทนที่ข้อความในช่องปกติที่เลือกได้ แป้นพิมพ์จะอยู่ที่เครื่องรับและซ่อนบนโฮสต์ชั่วคราว ล็อกจอเพื่อพักการแชร์"),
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
                    if(POOL_PACKAGE in apps && WUT_FLOW_PACKAGE in apps){
                        OutlinedButton(onClick={selected=setOf(POOL_PACKAGE,WUT_FLOW_PACKAGE);control=true;wpLab=true}){
                            Text(t("WP setup · both apps + tuning", "ตั้งค่า WP ครบชุด · เกม + WutFlow + จูน"))
                        }
                    }
                    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                        Text(t("Allow opening and control","อนุญาตให้เปิดและควบคุม"), Modifier.weight(1f))
                        Switch(control,{ control = it })
                    }
                    if (control) Toggle(t("Allow receiver keyboard", "อนุญาตแป้นพิมพ์ฝั่งรับ"), typing) { typing = it }
                    if (wpEligible) {
                        Toggle(t("WP Live Lab · allow physics experiments", "WP Live Lab · อนุญาตจูนฟิสิกส์ทันที"),wpLab){wpLab=it}
                        Text(t("One approval with this QR or paired device. The receiver can change experimental WP values only; revoke by stopping this app share.", "อนุญาตพร้อม QR หรือเครื่องที่จับคู่ครั้งเดียว ผู้รับแก้ได้เฉพาะค่าทดลอง WP ยกเลิกได้เมื่อหยุดแชร์แอป"),style=MaterialTheme.typography.bodySmall)
                    }
                    if (!control) Text(t("View only. After sharing, tap Open on this host.","ดูอย่างเดียว หลังให้สิทธิ์แล้วให้กดเปิดแอปบนโฮสต์"))
                    if (sharing) Text(t("The paired device gets your changes without scanning again.","เครื่องที่จับคู่จะเห็นรายการที่บันทึกโดยไม่ต้องสแกนใหม่"))
                    Text(t("Floating windows from selected apps appear over any shared game or app. Select their owners too. Turn off control to share view only.",
                        "หน้าต่างลอยใช้ได้กับทุกเกมและแอปที่แชร์ ให้เลือกแอปเจ้าของหน้าต่างลอยด้วย หากต้องการให้ดูอย่างเดียวให้ปิดสิทธิ์ควบคุม"),
                        style = MaterialTheme.typography.bodySmall)
                    if (WUT_FLOW_PACKAGE in apps) {
                        Text(t("For WP, select both WutFlow and 8 Ball Pool. You can uncheck WutFlow before confirming.",
                            "สำหรับ WP ให้เลือกทั้ง WutFlow และ 8 Ball Pool หากไม่ต้องการแชร์ WutFlow ให้เอาเครื่องหมายออกก่อนยืนยัน"),
                            style = MaterialTheme.typography.bodySmall)
                    }
                    WutTextField(th, search, { search = it }, label = { Text(t("Find game or app","ค้นหาเกมหรือแอป")) }, singleLine = true)
                    for ((pkg,app) in apps.entries.sortedWith(compareBy({ it.key != WUT_FLOW_PACKAGE }, { !it.value.game }, { it.value.label }))) {
                        if (pkg != WUT_FLOW_PACKAGE && !app.label.contains(search,true) && !pkg.contains(search,true)) continue
                        val checked = pkg in selected
                        Row(Modifier.fillMaxWidth().toggleable(checked, enabled = checked || selected.size < 24,
                            role = Role.Checkbox, onValueChange = {
                                if (pkg == WUT_FLOW_PACKAGE) suggestFlow = false
                                selected = selectSharedApp(selected, pkg, it, apps.keys, suggestFlow && app.game)
                            })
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
                command("shareApps",versions,control,typing,wpEligible && wpLab)
                choosing = false
            },enabled = enabled && selected.isNotEmpty() && selected.all { it in apps }) {
                Text(if (control) t("Allow control","ให้ควบคุม") else t("Share view","ให้ดูภาพ"))
            }
        },
        dismissButton = { TextButton({ choosing = false }) { Text(t("Cancel","ยกเลิก")) } })
}


private data class FullDisplayChoice(val mode:String,val edge:Int,val fps:Int,val control:Boolean)

@android.annotation.TargetApi(34)
@Composable
private fun FullDisplaySharing(activity:MainActivity,th:Boolean,handle:String,details:JSONObject){
    fun t(en:String,thai:String)=if(th)thai else en
    val access=details.optJSONObject("appAccess")?.optJSONObject(handle)
    val active=access?.optBoolean("fullDisplay")==true
    val enabled=details.optBoolean("appService")
    var open by remember(handle){mutableStateOf(false)}
    var mode by remember(handle){mutableStateOf("video")}
    var edge by remember(handle){mutableIntStateOf(960)}
    var fps by remember(handle){mutableIntStateOf(30)}
    var control by remember(handle){mutableStateOf(false)}
    var pending by remember(handle){mutableStateOf<FullDisplayChoice?>(null)}
    var error by remember(handle){mutableStateOf(false)}
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()){r->
        val p=pending;pending=null
        if(p!=null&&r.resultCode==Activity.RESULT_OK&&r.data!=null){
            activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
                .putExtra("op","startFullDisplay").putExtra("value",handle)
                .putExtra("fullMode",p.mode).putExtra("videoEdge",p.edge).putExtra("videoFps",p.fps)
                .putExtra("control",p.control).putExtra("projectionGrant",r.data))
        }else error=true
    }
    HorizontalDivider(Modifier.padding(vertical=4.dp))
    Text(t("Share phone display","แชร์ทั้งหน้าจอโทรศัพท์"),style=MaterialTheme.typography.titleSmall)
    if(active){
        val transport=if(access?.optString("fullMode")=="video")"H.264" else "JPEG"
        val permission=if(access?.optString("appMode")=="control")t("Control allowed","อนุญาตควบคุม") else t("View only","ดูอย่างเดียว")
        Text(t("Entire phone display","แชร์ทั้งโทรศัพท์")+" · "+transport+" · "+permission,color=MaterialTheme.colorScheme.primary)
        Text(t("Temporary display session · open a normal app or launcher. Stop anytime.","กำลังแชร์ทั้งจอชั่วคราว · เปิดแอปทั่วไปหรือหน้าจอหลัก หยุดได้ทุกเวลา"))
        Button({activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
            .putExtra("op","stopFullDisplay").putExtra("value",handle))}){
            Text(t("Stop full-display sharing","หยุดแชร์ทั้งโทรศัพท์"))
        }
    }else{
        Text(t("Full display not active. Sharing individual apps below does not grant phone-wide access.","ยังไม่ได้แชร์ทั้งโทรศัพท์ การแชร์เฉพาะแอปด้านล่างไม่ให้สิทธิ์คุมทั้งจอ"))
        OutlinedButton({open=true;error=false},enabled=enabled){Text(t("Choose full-display sharing","แชร์ทั้งโทรศัพท์ · ภาพหรือวิดีโอ"))}
        if(!enabled)Text(t("Enable the existing Wut accessibility service locally first.","ให้เจ้าของเปิดบริการช่วยการเข้าถึง Wut ก่อน"))
    }
    if(error)Text(t("Screen capture not approved. Try again locally.","ไม่ได้รับอนุญาตแชร์หน้าจอ ให้เจ้าของลองใหม่"))
    if(open)AlertDialog(onDismissRequest={open=false},title={Text(t("Share the entire phone display?","อนุญาตแชร์ทั้งโทรศัพท์?"))},
        text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(t("This temporary session is for this paired receiver only. It can see ordinary apps, launcher and visible notifications. No audio, recording, or automatic permission. Sensitive screens, lock screen and system permission controls remain local. Stop using the Android capture notification or Wut. The session ends on lock, disconnect, inactivity or 30 minutes.",
                "สิทธิ์ชั่วคราวเฉพาะเครื่องรับที่จับคู่นี้ อาจเห็นแอป หน้าหลัก และการแจ้งเตือน ไม่มีเสียง ไม่บันทึก ไม่จำสิทธิ์ จอล็อก หน้าจออ่อนไหว และสิทธิ์ระบบสำคัญให้เจ้าของจัดการเอง หยุดได้จากการแจ้งเตือน Android หรือ Wut และสิ้นสุดเมื่อล็อก หลุด พักนาน หรือครบ 30 นาที"))
            Row(horizontalArrangement=Arrangement.spacedBy(7.dp)){
                FilterChip(mode=="snapshot",{mode="snapshot";edge=960},{Text(t("JPEG snapshots","ภาพนิ่ง JPEG"))})
                FilterChip(mode=="video",{mode="video";edge=960},{Text(t("H.264 video","วิดีโอ H.264"))})
            }
            Row(Modifier.horizontalScroll(rememberScrollState())){for(n in if(mode=="snapshot")listOf(720,960) else listOf(640,960,1280,1920))FilterChip(edge==n,{edge=n},{Text("$n px")})}
            if(mode=="video")Row(Modifier.horizontalScroll(rememberScrollState())){for(n in listOf(15,30,60))FilterChip(fps==n,{fps=n},{Text("$n FPS")})}
            Row(verticalAlignment=Alignment.CenterVertically){
                Checkbox(control,{control=it})
                Text(t("Allow touch and drag on apps and floating controls, plus Home and Back","อนุญาตแตะและลากบนแอปและหน้าต่างลอย รวมถึงปุ่ม Home/Back"))
            }
            Text(t("After Android approves, leave Wut and go to the home screen or the app you want to share.","หลัง Android อนุญาต ให้กลับหน้าจอหลักหรือเปิดแอปที่ต้องการแชร์"))
        }},confirmButton={Button({
            open=false
            pending=FullDisplayChoice(mode,edge,fps,control)
            error=runCatching {
                val manager=activity.getSystemService(MediaProjectionManager::class.java)
                picker.launch(manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay()))
            }.isFailure
            if(error)pending=null
        }){Text(t("Ask Android for consent","ขออนุญาตจาก Android"))}},dismissButton={TextButton({open=false}){Text(t("Cancel","ยกเลิก"))}})
}
