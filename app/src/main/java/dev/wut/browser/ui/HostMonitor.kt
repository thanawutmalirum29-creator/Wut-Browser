package dev.wut.browser.ui

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import dev.wut.browser.MainActivity
import dev.wut.browser.host.CloudHostService
import java.util.UUID
import kotlinx.coroutines.delay
import org.json.JSONArray

private val periods = listOf(200L, 500L, 1000L, 2000L, 5000L, 10000L, 30000L, 60000L)

@Composable
internal fun HostMonitor(activity: MainActivity, th: Boolean, dashboard: JSONArray?, action: (String, String) -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    var mode by remember { mutableStateOf("manage") }
    var selected by remember { mutableStateOf("") }
    val settings = remember(activity) { activity.getSharedPreferences("host-monitor", Context.MODE_PRIVATE) }
    var period by remember { mutableLongStateOf(settings.getLong("periodMs", 1000L).takeIf { it in periods } ?: 1000L) }
    val tabs = List(dashboard?.length() ?: 0) { dashboard!!.getJSONObject(it) }
    val active = tabs.filterNot { it.optBoolean("dormant") }
    val current = active.firstOrNull { it.getString("key") == selected } ?: active.firstOrNull()
    fun select(id: String) {
        selected = id
        mode = "preview"
    }

    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    Text(t("Host tabs", "แท็บของ Host"), style = MaterialTheme.typography.titleMedium)
    Row(Modifier.horizontalScroll(rememberScrollState())) {
        TextButton({ mode = "manage" }, enabled = mode != "manage") { Text(t("Manage","จัดการ")) }
        TextButton({ mode = "preview" }, enabled = mode != "preview" && current != null) { Text(t("Preview","ดูภาพ")) }
        TextButton({ mode = "grid" }, enabled = mode != "grid" && current != null) { Text(t("Grid monitor","ภาพรวม")) }
    }
    if (mode != "manage" && current != null) {
        Text(t("Host previews per visible tab · independent of client quality",
            "ภาพตัวอย่างฝั่ง Host ต่อแท็บที่มองเห็น · แยกจากคุณภาพฝั่ง Client"), fontSize = 12.sp)
        Row(Modifier.horizontalScroll(rememberScrollState())) {
            periods.forEach { ms ->
                TextButton({
                    period = ms
                    settings.edit().putLong("periodMs", ms).apply()
                }, enabled = period != ms) {
                    Text(if (ms <= 1000L) "${1000 / ms} FPS" else "${ms / 1000}" + t(" s"," วิ"))
                }
            }
        }
        val visible = remember { mutableStateMapOf<String, Boolean>() }
        val entries = if (mode == "grid") active else listOf(current)
        val targets = entries.map { it.getString("key") }.filter { visible[it] == true }
        val images = monitorImages(activity, mode, targets, period)
        entries.chunked(if (mode == "grid") 2 else 1).forEach { pair ->
            Row(Modifier.fillMaxWidth()) {
                pair.forEach { tab ->
                    val id = tab.getString("key")
                    key(id) {
                        DisposableEffect(id) { onDispose { visible.remove(id) } }
                        Column(Modifier.weight(1f).padding(4.dp).clickable { select(id) }) {
                            Box(Modifier.fillMaxWidth().height(if (mode == "grid") 104.dp else 180.dp)
                                .onGloballyPositioned { visible[id] = !it.boundsInWindow().isEmpty },
                                contentAlignment = Alignment.Center) {
                                val image = images[id]
                                if (image == null) Text(t("Waiting for image", "รอภาพ"))
                                else Image(image.asImageBitmap(),t("Host tab image","ภาพแท็บ Host"), Modifier.fillMaxSize())
                            }
                            Text(tab.optString("id") + " · " + tab.optString("title"), fontSize = 12.sp, maxLines = 1)
                        }
                    }
                }
            }
        }
    }
    tabs.forEach { tab ->
        val id = tab.getString("key")
        val paused = tab.optBoolean("paused")
        val saved = tab.optBoolean("dormant")
        HorizontalDivider(Modifier.padding(vertical = 4.dp))
        Text(tab.optString("device") + " · " + tab.optString("id") + " · " +
            if (saved) t("Waiting to reconnect","รอเชื่อมต่ออีกครั้ง") else tab.optString("title"), maxLines = 2)
        val viewport = if (saved) "" else "${tab.optInt("viewportWidth")} × ${tab.optInt("viewportHeight")} · "
        Text(viewport + t("Image setting ", "ค่าภาพที่ตั้งไว้ ") + tab.optInt("height") + "p", fontSize = 12.sp)
        Row(Modifier.horizontalScroll(rememberScrollState())) {
            if (!saved) TextButton({ select(id) }) { Text(t("Preview","ดูภาพ")) }
            TextButton({ action(if (paused) "resumeTab" else "pauseTab", id) }) {
                Text(if (paused) t("Resume","ส่งต่อ") else t("Pause","พักภาพ"))
            }
            TextButton({ action("stopTab", id) }) { Text(t("Close","ปิดแท็บ")) }
        }
    }
}

/** The bottom sheet has its own window. Activity.hasWindowFocus() can be false
 * while this dialog is visible and focused. Discard replies from older views. */
@Composable
private fun monitorImages(activity: MainActivity, mode: String, keys: List<String>, period: Long): Map<String, Bitmap> {
    val focused = LocalWindowInfo.current.isWindowFocused
    val generation = remember(activity, mode, focused, keys, period) { UUID.randomUUID().toString() }
    val images = remember(generation) { mutableStateMapOf<String, Bitmap>() }
    if (!focused || keys.isEmpty()) return images
    fun resumed() = activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
    DisposableEffect(generation) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (!resumed() || intent.getStringExtra("generation") != generation) return
                val id = intent.getStringExtra("key")?.takeIf { it in keys } ?: return
                val jpeg = intent.getStringExtra("jpeg")?.takeIf { it.length in 4..80000 } ?: return
                val image = runCatching {
                    val bytes = Base64.decode(jpeg, Base64.NO_WRAP)
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                }.getOrNull()
                if (image != null) images[id] = image
            }
        }
        ContextCompat.registerReceiver(activity, receiver, IntentFilter(CloudHostService.PREVIEW),
            ContextCompat.RECEIVER_NOT_EXPORTED)
        onDispose { activity.unregisterReceiver(receiver) }
    }
    LaunchedEffect(generation) {
        // Spread work across the requested period. Never catch up missed ticks
        // or speed up remote captures when monitoring a grid.
        while (true) {
            keys.forEachIndexed { index, id ->
                if (resumed()) activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
                    .putExtra("op", "preview").putExtra("value", id).putExtra("generation", generation))
                delay(((index + 1) * period / keys.size - index * period / keys.size).coerceAtLeast(1L))
            }
        }
    }
    return images
}
