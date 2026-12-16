package dev.wut.browser.lab

import android.os.Build
import android.view.SurfaceView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import dev.wut.browser.ui.clockView
import java.text.DateFormat
import java.util.Date

@Composable
internal fun LabScreen(host: GameLabActivity) = with(host) {
    BackHandler(enabled = step != Step.HOME) { finishRun(End.USER) }
    Surface(Modifier.fillMaxSize()) {
        Column(Modifier.safeDrawingPadding().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text(t("ทดสอบเกม", "Game performance"), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                if (step == Step.HOME) TextButton(onClick = { finish() }) { Text(t("ปิด", "Close")) }
                else Button(onClick = { finishRun(End.USER) }) {
                    Text(if (step == Step.RUN || step == Step.SWITCH) t("หยุด", "Stop") else t("ยกเลิก", "Cancel"))
                }
            }
            when (step) {
                Step.HOME -> Home(host)
                Step.PICK -> LauncherList(host)
                Step.CHOOSE -> Text(t("รอการเลือกจาก Android", "Waiting for the Android picker"))
                Step.CONFIRM -> if (Build.VERSION.SDK_INT >= 35) {
                    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(t("ยืนยันขอบเขตที่เลือก", "Confirm what you selected"), style = MaterialTheme.typography.titleMedium)
                        Text(t("กดต่อเฉพาะเมื่อเลือกแอปเดียวในหน้าของ Android เท่านั้น ถ้าเลือกทั้งจอ หรือไม่แน่ใจ ให้ยกเลิก ขณะตรวจให้เปิด Wut Browser เต็มหน้าต่างและปลดล็อกไว้",
                            "Continue only if you selected a single app in Android. Cancel if you chose the entire display or are unsure. Keep Wut Browser full-screen and unlocked for the check."))
                        Text(t("เมื่อเห็นข้อความให้สลับกลับไปเกม ให้เปิดแอปเดิมจากหน้าล่าสุด", "When prompted, switch back to the same app via Recents."))
                        val reference = baseline?.summary
                        if (reference != null) {
                            Text(t("ตรวจว่าเป็นเกมและการตั้งค่าเดียวกับรอบเปิดตรง", "Check the game and settings match the direct run") +
                                " · ${runTime(reference)} · ${reference.target} " + t("นาที", "min"))
                        }
                        Button(onClick = { confirm() }) {
                            Text(if (reference == null) t("เลือกแอปเดียวแล้ว · ตรวจและเริ่ม", "I chose one app · Check and start")
                                else t("เลือกแอปเดียวและตั้งค่าเดิมแล้ว · เริ่มเทียบ", "Same single app and settings · Compare"))
                        }
                    }
                }
                Step.VERIFY -> Text(t("กำลังตรวจขอบเขต กรุณาอยู่หน้านี้", "Checking the selected scope. Stay here."))
                Step.SWITCH -> Text(t("กลับไปเกมที่เลือกภายใน 60 วินาที ใช้หน้าล่าสุดหรือแบ่งหน้าจอเพื่อเห็นทั้งสองแอป กดหยุดจากการแจ้งเตือนได้",
                    "Return to the selected game within 60 seconds. Use Recents or split screen to see both apps. Stop from the notification."))
                Step.RUN -> Running(host)
            }
        }
    }
}

@Composable
private fun Home(a: GameLabActivity) = with(a) {
    var remove by remember { mutableStateOf<String?>(null) }
    var section by remember { mutableIntStateOf(0) }
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf(t("เกม", "Games"), t("นาฬิกา", "Clock"), t("ผล", "History") + " (${history.size})")
            .forEachIndexed { i, name -> FilterChip(section == i, { section = i }, { Text(name) }) }
    }
    if (message.isNotEmpty()) Text(message, color = MaterialTheme.colorScheme.primary)
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (section != 2) {
            Text(t("ระยะทดสอบ · นาที", "Test length · minutes"), fontWeight = FontWeight.Bold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                minutes.forEach { n -> FilterChip(target == n, { target = n }, { Text("$n") }) }
            }
        }
        Text(t("ชุดเปรียบเทียบ", "Comparison group"), fontWeight = FontWeight.Bold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Batch.entries.forEach { b -> FilterChip(batch == b, { batch = b }, { Text(b.name) }) }
        }
        if (section != 2) Text(t("ใช้เกมและการตั้งค่าเดิมในชุดเดียวกัน เก็บตัวเลข 20 รอบล่าสุดในเครื่อง ไม่เก็บชื่อเกมหรือส่งรายงานอัตโนมัติ",
            "Use the same game and settings within a group. The last 20 reports stay on this device. No game names or automatic uploads."), style = MaterialTheme.typography.bodySmall)
        when (section) {
            0 -> {
                Button(onClick = { openGames() }, modifier = Modifier.fillMaxWidth()) { Text(t("เลือกเกม · เปิดโดยตรง", "Choose game · Direct launch")) }
                Text(t("จับเวลาและวัดแบตเตอรี่ ความร้อน และทรัพยากรของ Wut เปิดเกมได้เมื่อระบบอนุญาต Android ไม่ให้ Wut อ่าน FPS ภายในเกม",
                    "Measure time, battery, temperature and Wut resources. Android does not expose another game's internal FPS."))
                HorizontalDivider()
                Text(t("แชร์เฉพาะแอปในเครื่อง", "View one app locally"), style = MaterialTheme.typography.titleMedium)
                if (Build.VERSION.SDK_INT >= 35) {
                    Text(t("เปิดเกมก่อน แล้วกลับมาที่นี่ เลือกแอปเดียวในหน้าต่าง Android และแตะเกม หากระบบพาไปเกม ให้กลับมาที่ Wut Browser เพื่อยืนยัน ใช้การแบ่งหน้าจอเพื่อดูภาพขณะเกมกำลังวาด",
                        "Open the game first. Return here, choose a single app in Android and tap the game. Come back to Wut Browser to confirm. Use split screen for a live preview."))
                    OutlinedButton(onClick = { chooseApp(Mode.APP_VIEW) }, modifier = Modifier.fillMaxWidth()) {
                        Text(t("เลือกแอปเดียว · ดูและวัดผล", "Choose one app · View and test"))
                    }
                    Text(t("บันทึกแยกเมื่อเลือกไฟล์เองเท่านั้น ไม่มีเสียง รูปหรือวิดีโออาจมีข้อมูลส่วนตัวในเกม โปรดตรวจสิทธิ์ก่อนบันทึก",
                        "Saving requires a separate file choice. No sound. Game images may contain private details. Check your rights before saving."), style = MaterialTheme.typography.bodySmall)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { chooseApp(Mode.APP_PNG) }) { Text(t("ภาพ PNG", "Save PNG")) }
                        OutlinedButton(onClick = { chooseApp(Mode.APP_MP4) }) { Text(t("วิดีโอ MP4", "Save MP4")) }
                    }
                    Text(t("วิดีโอหยุดเมื่อซ่อนเกมหรือเปลี่ยนขนาด หากยกเลิกอาจมีไฟล์ว่างที่ปลายทาง",
                        "Video stops on hide or resize. A cancelled file choice may leave an empty file."), style = MaterialTheme.typography.bodySmall)
                } else Text(t("การรับภาพต้องใช้ Android 15 ขึ้นไปที่รองรับการเลือกแอปเดียว", "App viewing requires Android 15+ with single-app capture."))
            }
            1 -> {
                Button(onClick = { openClock(false) }, modifier = Modifier.fillMaxWidth()) { Text(t("นาฬิกา · เปิดโดยตรง", "Clock · Direct")) }
                OutlinedButton(onClick = { openClock(true) }, modifier = Modifier.fillMaxWidth()) { Text(t("นาฬิกา · แชร์", "Clock · Share")) }
                Text(t("ใช้ภาพทดสอบเดียวกันขนาด 960 × 540 เมื่อแชร์ ให้กดเปิดนาฬิกาแล้วอนุญาตในหน้าต้นทาง เวลาเริ่มเมื่อภาพทำงาน",
                    "The chart is 960 × 540 in both modes. For sharing, open the clock and approve at the source. Timing begins once the image is live."))
            }
            else -> {
                val rows = history.filter { it.summary.batch == batch }
                if (rows.isEmpty()) Text(t("ยังไม่มีผลในชุดนี้", "No reports in this group."))
                Text(t("CPU และ RAM เป็นของ Wut อุณหภูมิเป็นของแบตเตอรี่ เครื่องหมาย — คือไม่มีข้อมูล", "CPU and RAM refer to Wut. Temperature refers to the battery. A dash means unavailable."), style = MaterialTheme.typography.bodySmall)
                Comparison(a, rows, Mode.CLOCK_SHARE)
                Comparison(a, rows, Mode.APP_VIEW)
                rows.forEach { entry ->
                    val s = entry.summary
                    OutlinedCard(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp)) {
                            Text(s.mode.label(a) + " · " + s.end.name, fontWeight = FontWeight.Bold)
                            Text(runTime(s) +
                                " · ${s.duration/1000}s / ${s.target}m · ${s.count} " + t("ตัวอย่าง", "samples"))
                            Text("Wut CPU ${s.cpu ?: "—"}% · RAM ${s.memory ?: "—"} MiB")
                            Text(t("แบตลด", "Battery used") + " ${s.batteryUsed ?: "—"}% · ${s.temperature ?: "—"} °C")
                            if (s.source != null) Text(t("ต้นทาง / วาด", "Source / drawn") + " ${s.source} / ${s.drawn ?: "—"} FPS")
                            if (s.received != null) Text(t("ภาพรับเข้า", "Received") + " ${s.received} FPS")
                            if (Build.VERSION.SDK_INT >= 35 && s.mode == Mode.GAME && s.complete) {
                                OutlinedButton(onClick = { chooseApp(Mode.APP_VIEW, entry) }) {
                                    Text(t("แชร์เกมเดิมเพื่อเทียบกับรอบนี้", "Share the same game to compare with this run"))
                                }
                            }
                            Row {
                                TextButton(onClick = { export(entry, false) }) { Text("JSON") }
                                TextButton(onClick = { export(entry, true) }) { Text("CSV") }
                                TextButton(onClick = { remove = entry.id }) { Text(t("ลบ", "Delete")) }
                            }
                        }
                    }
                }
                if (history.isNotEmpty()) TextButton(onClick = { remove = "*" }) { Text(t("ลบผลทุกชุด", "Clear all groups")) }
            }
        }
    }
    if (remove != null) AlertDialog(onDismissRequest = { remove = null },
        title = { Text(if (remove == "*") t("ลบผลทุกชุดหรือไม่", "Delete all reports?") else t("ลบผลนี้หรือไม่", "Delete this report?")) },
        confirmButton = { TextButton(onClick = { delete(remove.takeUnless { it == "*" }); remove = null }) { Text(t("ลบ", "Delete")) } },
        dismissButton = { TextButton(onClick = { remove = null }) { Text(t("ยกเลิก", "Cancel")) } })
}

private fun runTime(s: Summary) =
    DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.MEDIUM).format(Date(s.time))

@Composable
private fun Comparison(a: GameLabActivity, entries: List<HistoryEntry>, shared: Mode) {
    val (before, after) = latestComparison(entries, shared) ?: return
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp)) {
            Text(a.t("เปิดตรง → แชร์", "Direct → Shared") + " · " + shared.label(a) + " · ${after.target}m",
                fontWeight = FontWeight.Bold)
            Text("Wut CPU ${before.cpu ?: "—"} → ${after.cpu ?: "—"} %")
            Text("RAM ${before.memory ?: "—"} → ${after.memory ?: "—"} MiB")
            Text(a.t("แบตลด", "Battery used") + " ${before.batteryUsed ?: "—"} → ${after.batteryUsed ?: "—"} %")
            Text(a.t("อุณหภูมิแบตสูงสุด", "Peak battery temperature") +
                " ${before.temperature ?: "—"} → ${after.temperature ?: "—"} °C")
            if (before.mode == Mode.CLOCK) Text("FPS ${before.source ?: "—"} → ${after.drawn ?: "—"}")
            Text("${runTime(before)} → ${runTime(after)}", style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
private fun LauncherList(a: GameLabActivity) = with(a) {
    val entries = apps
    if (entries == null) Text(t("กำลังอ่านรายการจาก Android", "Reading the Android launcher list"))
    else {
        Text(t("เกมขึ้นก่อน ตามด้วยแอปอื่นที่เปิดได้ เลือกแอปเพื่อเริ่มจับเวลา", "Games appear first, then other launchable apps. Tap to start."))
        if (entries.isEmpty()) Text(t("ไม่พบแอปที่ Android อนุญาตให้เปิด", "No launchable apps available."))
        LazyColumn {
            items(entries) { item ->
                TextButton(onClick = { launch(item) }, modifier = Modifier.fillMaxWidth()) {
                    Text((if (item.game) t("เกม · ", "Game · ") else "") + item.label, Modifier.fillMaxWidth())
                }
            }
        }
    }
}

private fun Mode.label(a: GameLabActivity) = with(a) {
    when (this@label) {
        Mode.CLOCK -> t("นาฬิกาโดยตรง", "Direct clock")
        Mode.CLOCK_SHARE -> t("แชร์นาฬิกา", "Shared clock")
        Mode.GAME -> t("เปิดเกมโดยตรง", "Direct game")
        Mode.APP_VIEW -> t("ดูแอปเดียว", "Single app")
        Mode.APP_PNG -> "PNG"
        Mode.APP_MP4 -> "MP4"
    }
}

@Composable
private fun ColumnScope.Running(a: GameLabActivity) = with(a) {
    Text(mode.label(a) + " · " + batch.name + " · " + if (seconds > 0) "${seconds/60}m ${seconds%60}s" else t("กำลังรอ", "Waiting"))
    current?.let { r ->
        Text("Wut CPU ${r.cpu ?: "—"}% · ${r.pss?.div(1024) ?: "—"} MiB · ${r.temp ?: "—"} °C · ${r.battery ?: "—"}%")
        if (r.received != null) Text(t("เฟรมรับเข้า", "Received") + " ${r.received} FPS · ${r.width} × ${r.height}")
    }
    if (mode == Mode.CLOCK || mode == Mode.CLOCK_SHARE) {
        AndroidView(factory = { ctx -> clockView(ctx, thai, direct = mode == Mode.CLOCK) { finishRun(End.FAILED) }
            .also { clock = it } }, modifier = Modifier.fillMaxWidth().weight(1f), onRelease = { it.destroy() })
    } else if (mode == Mode.APP_VIEW && Build.VERSION.SDK_INT >= 35) {
        Text((if (preview) t("เฟรมล่าสุด ", "Last frame ") else t("ภาพหยุด · เฟรมล่าสุด ", "Paused · Last frame ")) + lastDraw.ifEmpty { "—" })
        if (preview) AndroidView(factory = { ctx -> SurfaceView(ctx).also { capture?.view = it } },
            modifier = Modifier.fillMaxWidth().weight(1f), onRelease = { if (capture?.view === it) capture?.view = null })
    } else if (mode == Mode.GAME) Text(t("เล่นเกมตามปกติ แล้วกลับมาหยุดหรือรอจบเวลา หากระบบพัก Wut ช่วงนั้นอาจไม่มีข้อมูล",
        "Play normally, then stop or wait for the timer. Samples can be missing while Android suspends Wut."))
}
