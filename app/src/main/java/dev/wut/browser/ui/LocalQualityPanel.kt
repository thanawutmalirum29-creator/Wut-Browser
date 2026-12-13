package dev.wut.browser.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.wut.browser.core.LocalPreset
import dev.wut.browser.core.LocalQuality
import dev.wut.browser.core.QualityScope
import dev.wut.browser.core.UrlPolicy
import dev.wut.browser.engine.BrowserEngine

@Composable
internal fun LocalQualityPanel(engine: BrowserEngine, th: Boolean) {
    val tab = engine.tab(engine.selectedId) ?: return
    val active = engine.qualityFor(tab) ?: return // Cloud settings live in the stream controls.
    val origin = UrlPolicy.origin(tab.url) ?: return
    val site = engine.profiles.first { it.id == tab.profileId }.siteQuality[origin]
    var scope by remember(tab.id, origin) { mutableStateOf(QualityScope.TAB) }
    val value = when (scope) {
        QualityScope.DEFAULT -> engine.settings.localDefault
        QualityScope.SITE -> site ?: engine.settings.localDefault
        QualityScope.TAB -> active
    }
    fun set(next: LocalQuality?) = engine.updateLocalQuality(tab.id, scope, next)
    fun t(en: String, thai: String) = if (th) thai else en
    fun preset(mode: LocalPreset) = when (mode) {
        LocalPreset.ORIGINAL -> t("Original", "ดั้งเดิม")
        LocalPreset.HIGH -> t("High Quality", "คุณภาพสูง")
        LocalPreset.BALANCED -> t("Balanced", "สมดุล")
        LocalPreset.PERFORMANCE -> t("Performance", "ประสิทธิภาพ")
        LocalPreset.BATTERY -> t("Battery Saver", "ประหยัดแบตเตอรี่")
        LocalPreset.ULTRA -> t("Ultra Low", "ต่ำสุด")
        LocalPreset.CUSTOM -> t("Custom", "กำหนดเอง")
        LocalPreset.AUTO -> t("Auto", "อัตโนมัติ")
    }
    fun limit(n: Int, native: String, unit: String) = when (n) {
        -1 -> t("Auto", "อัตโนมัติ")
        0 -> native
        else -> "$n$unit"
    }
    fun size(n: Int) = limit(n, t("Native", "ดั้งเดิม"), "p")
    fun rate(n: Int) = limit(n, t("Unlimited", "ไม่จำกัด"), " FPS")

    Text(t("Local performance", "ประสิทธิภาพในเครื่อง"), style = MaterialTheme.typography.titleMedium)
    Text(origin, fontSize = 12.sp)
    val request = active.resolve(engine.adaptiveState.pressure, false, tab.keepAlive)
    Text(t("Selected tab requests", "ค่าที่ขอในแท็บนี้") +
        " · ${preset(active.preset)} · ${size(request.height)} · ${rate(request.fps)}", fontSize = 12.sp)
    Text(when (engine.supportsQuality(tab.id)) {
        true -> t("This page accepts hints. Actual drawing and data savings depend on the page.",
            "เว็บไซต์นี้รับค่าที่ขอ ผลการวาดและการประหยัดข้อมูลจริงขึ้นกับเว็บไซต์")
        false -> t("This page has no support for drawing or data hints. Its rendering stays unchanged.",
            "เว็บนี้ไม่รองรับคำขอด้านภาพและข้อมูล ยังคงการเรนเดอร์เดิม")
        null -> t("Graphics, FPS and data limits are requests for supporting sites only. WebView cannot enforce them.",
            "ภาพ เฟรม และการประหยัดข้อมูลเป็นคำขอสำหรับเว็บที่รองรับเท่านั้น WebView บังคับใช้ไม่ได้")
    }, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    QualityMenu(t("Apply to", "ใช้กับ"), QualityScope.entries, scope, {
        when (it) {
            QualityScope.DEFAULT -> t("App default", "ค่าเริ่มต้นทั้งแอป")
            QualityScope.SITE -> t("Site in this profile", "เว็บไซต์ในโปรไฟล์นี้")
            QualityScope.TAB -> t("This tab", "แท็บนี้")
        }
    }) { scope = it }
    QualityMenu(t("Preset", "โหมด"), LocalPreset.entries, value.preset, ::preset) { set(value.choose(it)) }
    QualityMenu(t("Render resolution", "ความละเอียดต้นทาง"), LocalQuality.heights, value.height, ::size) {
        set(value.copy(preset = LocalPreset.CUSTOM, height = it))
    }
    QualityMenu(t("Frame rate limit", "จำกัดเฟรม"), LocalQuality.frameLimits, value.fps, ::rate) {
        set(value.copy(preset = LocalPreset.CUSTOM, fps = it))
    }
    Toggle(t("Reduce decorative effects", "ลดเอฟเฟกต์ตกแต่ง"), value.reduceEffects) {
        set(value.copy(preset = LocalPreset.CUSTOM, reduceEffects = it))
    }
    Toggle(t("Ask for lighter media", "ขอสื่อขนาดเล็กลง"), value.saveData) { set(value.copy(saveData = it)) }
    Toggle(t("Request 1 FPS when hidden unless kept running", "ขอ 1 FPS เมื่อซ่อน ยกเว้นแท็บที่คงการทำงาน"),
        value.reduceBackground) { set(value.copy(reduceBackground = it)) }
    if (engine.muteSupported) Toggle(t("Mute in background", "ปิดเสียงเมื่ออยู่เบื้องหลัง"),
        value.muteBackground) { set(value.copy(muteBackground = it)) }
    TextButton(onClick = { set(LocalQuality()) }) { Text(t("Restore Original", "คืนค่าดั้งเดิม")) }
    if (scope != QualityScope.DEFAULT) TextButton(onClick = { set(null) }) {
        Text(t("Remove override", "ยกเลิกการตั้งค่าเฉพาะ"))
    }
    HorizontalDivider(Modifier.padding(vertical = 10.dp))
}

@Composable
private fun <T> QualityMenu(title: String, values: List<T>, current: T, label: (T) -> String, change: (T) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton({ expanded = true }, Modifier.fillMaxWidth()) { Text("$title · ${label(current)}") }
        DropdownMenu(expanded, { expanded = false }) {
            values.forEach { value ->
                DropdownMenuItem(text = { Text(label(value)) }, onClick = { expanded = false; change(value) })
            }
        }
    }
}
