package dev.wut.browser.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import dev.wut.browser.engine.AdFilter

@Composable
internal fun AdBlocking(th: Boolean, gecko: Boolean = false, changed: (Boolean) -> Unit = {}) {
    val context = LocalContext.current
    var enabled by remember { mutableStateOf(AdFilter.enabled(context)) }
    Toggle(if (th) "บล็อกโฆษณาภายนอก" else "Block external ads", enabled) {
        AdFilter.setEnabled(context, it)
        enabled = it
        changed(it)
    }
    val engine = if (gecko) {
        if (th) "GeckoView กรองตัวติดตามโฆษณาที่รู้จัก" else "GeckoView filters known ad trackers."
    } else {
        if (th) "กรองโดเมนโฆษณาด้วย EasyList ในเครื่อง" else "Filters known ad domains with a local copy of EasyList."
    }
    Text(engine + if (th) " รีโหลดหน้าเพื่อใช้กับทั้งหน้า แท็บ Cloud ใหม่ต้องใช้โฮสต์ที่รองรับ โฆษณาที่ฝังในเนื้อหาอาจยังแสดงอยู่"
        else " Reload for the whole page. New Cloud tabs require a compatible host. Embedded ads may remain.",
        style = MaterialTheme.typography.bodySmall)
}
