package dev.wut.browser.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.wut.browser.core.RoomControls
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.engine.GameHealth

internal data class ScreenReview(val layout: List<String>, val focus: String, val ids: List<String>, val automatic: Boolean)

@Composable
internal fun HealthDialog(engine: BrowserEngine, th: Boolean, results: Map<String,GameHealth>,
                         close: () -> Unit, review: (List<String>,Boolean) -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    val verify = results.filterValues { it == GameHealth.VERIFY }.keys.toList()
    val ids = results.keys.toList()
    var confirm by remember { mutableStateOf<String?>(null) }
    fun label(id: String): String {
        val tab = engine.tab(id)
        return engine.profiles.firstOrNull { it.id == tab?.profileId }?.name ?: tab?.displayTitle.orEmpty()
    }
    AlertDialog(onDismissRequest = close,
        title = { Text(t("Game screens","สุขภาพจอเกม") + " · " + results.size) },
        text = {
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 420.dp)) {
                items(ids, key = { it }) { id ->
                    val state = results.getValue(id)
                    val text = when (state) {
                        GameHealth.NORMAL -> t("No warning signs","ไม่พบอาการผิดปกติ")
                        GameHealth.VERIFY -> t("Check manually","อาจรอยืนยันด้วยตัวเอง")
                        GameHealth.STRIPES -> t("Possible banding","พบเส้นพาดจอซ้ำ")
                        GameHealth.BLANK -> t("Black or white screen","จอดำหรือขาว")
                        GameHealth.UNRESPONSIVE -> t("Slow or stalled","ตอบสนองช้าหรืออาจค้าง")
                        GameHealth.OFFLINE -> t("Disconnected","ขาดการเชื่อมต่อ")
                        GameHealth.UNKNOWN -> t("Check manually","ยังตรวจไม่ได้")
                    }
                    Text(label(id), style = MaterialTheme.typography.titleSmall)
                    Text(text)
                    Row {
                        TextButton({ review(listOf(id),false) }) { Text(t("Enlarge","ขยายจอ")) }
                        if (state != GameHealth.NORMAL && state != GameHealth.VERIFY) {
                            TextButton({ confirm = id }) { Text(t("Recover","กู้คืนจอนี้")) }
                        }
                    }
                    HorizontalDivider(Modifier.padding(bottom = 6.dp))
                }
            }
        },
        confirmButton = {
            if (verify.isNotEmpty()) TextButton({ review(verify,true) }) {
                Text(t("Verify manually","ยืนยันด้วยตัวเอง") + " (${verify.size})")
            }
            TextButton({ review(ids,false) }) { Text(t("Review all","ดูทุกจอ")) }
        },
        dismissButton = { TextButton(close) { Text(t("Close","ปิด")) } })
    confirm?.let { id ->
        AlertDialog(onDismissRequest = { confirm = null },
            title = { Text(label(id)) },
            text = { Text(t("Reload this game once? Unsaved progress may be lost.",
                "โหลดเกมจอนี้ใหม่ครั้งเดียวใช่ไหม อาจสูญเสียความคืบหน้าที่ยังไม่ได้บันทึก")) },
            confirmButton = { TextButton({
                confirm = null
                close()
                if (RoomControls.allowed(engine.tab(id)?.url)) {
                    engine.recoverTab(id)
                }
            }) { Text(t("Reload","โหลดใหม่")) } },
            dismissButton = { TextButton({ confirm = null }) { Text(t("Cancel","ยกเลิก")) } })
    }
}
