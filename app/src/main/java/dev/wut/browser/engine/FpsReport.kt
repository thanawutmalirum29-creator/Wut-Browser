package dev.wut.browser.engine

import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.SystemClock
import android.provider.MediaStore
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import dev.wut.browser.BuildConfig
import dev.wut.browser.MainActivity
import java.io.File
import java.lang.ref.WeakReference
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** Main-thread rolling history. Never retain the original messages, tab IDs, or views. */
internal class FpsReport(private val clock: () -> Long = { SystemClock.elapsedRealtime() }) {
    private val rows = ArrayDeque<Pair<Long, JSONObject>>()
    private var view = WeakReference<Any>(null)
    private var segment = 0
    private var saving = false

    private fun trim(now: Long) {
        while (rows.isNotEmpty() && (now - rows.first().first >= 300_000 || rows.size > 360)) rows.removeFirst()
    }

    fun hasSamples(): Boolean {
        trim(clock())
        return rows.any { it.second.has("state") }
    }

    fun lifecycle(active: Boolean) {
        if (hasSamples()) append(JSONObject().put("event", if (active) "foreground" else "background"))
    }

    private fun append(row: JSONObject) {
        val now = clock()
        rows.addLast(now to row)
        trim(now)
    }

    fun record(data: JSONObject, source: Any, context: Context) {
        val network = runCatching {
            val cm = context.getSystemService(ConnectivityManager::class.java)
            val caps = cm.getNetworkCapabilities(cm.activeNetwork)
            when {
                caps == null -> "offline"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) -> "vpn"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile"
                else -> "other"
            }
        }.getOrDefault("unknown")
        addSample(data, source, network)
    }

    internal fun addSample(data: JSONObject, source: Any, network: String) {
        if (source !== view.get()) {
            view = WeakReference(source)
            segment++
        }
        val state = data.optString("state").takeIf { it in setOf("Online", "Offline", "Recovering", "Unreachable", "Connecting") } ?: "unknown"
        val row = JSONObject().put("segment", segment).put("state", state)
            .put("network", network.takeIf { it in setOf("wifi", "mobile", "vpn", "offline", "other") } ?: "unknown")
        val snapshot = data.optString("mode") == "snapshot"
        row.put("mode", if (snapshot) "snapshot" else if (data.optString("mode") == "rtc") "rtc" else "unknown")
        fun number(name: String, max: Double) {
            val value = (data.opt(name) as? Number)?.toDouble() ?: return
            if (value.isFinite() && value in 0.0..max) row.put(name, value)
        }
        number("reconnects", 1_000_000.0)
        if (state == "Online") {
            number("rtt", 120_000.0)
            number("height", 8192.0)
            if (snapshot) {
                number("sent", 120.0)
                number("painted", 240.0)
                number("load", 2.0)
                number("captureMs", 120_000.0)
                number("encodeMs", 120_000.0)
                number("replyBytes", 4_194_304.0)
                val requested = data.opt("requestedFps")
                if (requested is Int && requested in listOf(1, 2, 5, 10)) row.put("requestedFps", requested)
                val frame = data.optString("frame")
                if (frame in setOf("image", "unchanged", "pending", "empty")) row.put("frame", frame)
            } else if (row.getString("mode") == "rtc") {
                number("presented", 240.0)
            }
        }
        append(row)
    }

    fun snapshot(): List<Pair<Long, JSONObject>> {
        trim(clock())
        return rows.toList()
    }

    fun share(activity: MainActivity, th: Boolean) {
        fun notice(en: String, thai: String) = Toast.makeText(activity, if (th) thai else en, Toast.LENGTH_LONG).show()
        if (saving) return
        if (!hasSamples()) {
            notice("Open a Cloud tab and wait a few seconds.", "เปิดแท็บคลาวด์บนเครื่องที่ใช้เล่นแล้วรอสักครู่")
            return
        }
        val selected = snapshot()
        saving = true
        activity.lifecycleScope.launch {
            try {
                val uri = withContext(Dispatchers.IO) {
                    val text = encode(selected, BuildConfig.VERSION_NAME, Build.VERSION.SDK_INT)
                    val name = "Wut-FPS-" + System.currentTimeMillis() + ".json"
                    if (Build.VERSION.SDK_INT >= 29) {
                        val resolver = activity.contentResolver
                        val entry = requireNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                            ContentValues().apply {
                                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                                put(MediaStore.MediaColumns.MIME_TYPE, "application/json")
                                put(MediaStore.MediaColumns.IS_PENDING, 1)
                            }))
                        try {
                            requireNotNull(resolver.openOutputStream(entry)).bufferedWriter().use { it.write(text) }
                            check(resolver.update(entry, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null) == 1)
                            entry
                        } catch (error: Exception) {
                            resolver.delete(entry, null, null)
                            throw error
                        }
                    } else {
                        val folder = File(activity.cacheDir, "fps").apply { mkdirs() }
                        folder.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 86_400_000 }?.forEach { it.delete() }
                        val file = File(folder, name).apply { writeText(text) }
                        FileProvider.getUriForFile(activity, activity.packageName + ".files", file)
                    }
                }
                if (Build.VERSION.SDK_INT >= 29) notice("Saved in Downloads", "บันทึกรายงานในดาวน์โหลดแล้ว")
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = "application/json"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    clipData = ClipData.newRawUri("Wut FPS", uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                activity.startActivity(Intent.createChooser(send, if (th) "แชร์รายงาน FPS" else "Share FPS report"))
            } catch (error: kotlinx.coroutines.CancellationException) {
                throw error
            } catch (_: Exception) {
                notice("Could not export the report", "ส่งออกรายงานไม่สำเร็จ")
            } finally {
                saving = false
            }
        }
    }

    companion object {
        fun encode(input: List<Pair<Long, JSONObject>>, version: String, api: Int): String {
            val first = input.first().first
            val samples = JSONArray()
            val summary = JSONObject()
            for (key in listOf("sent", "painted", "presented", "rtt")) {
                val values = input.mapNotNull { (_, row) -> (row.opt(key) as? Number)?.toDouble() }.sorted()
                if (values.isNotEmpty()) summary.put(key, JSONObject().put("samples", values.size)
                    .put("min", values.first()).put("mean", values.average()).put("max", values.last()))
            }
            for ((at, row) in input) samples.put(JSONObject(row.toString()).put("elapsedMs", at - first))
            return JSONObject().put("format", "wut-fps-1").put("appVersion", version).put("receiverApi", api)
                .put("description", "Selected receiver tab. Rolling 5s FPS for JPEG sent/painted or video presented to the compositor. Last sampled snapshot reply includes frame state, requestedFps (capture hint), replyBytes and timings in ms. rtt is session request time in ms. Missing fields are unavailable. Each tab change starts a new segment.")
                .put("durationMs", input.last().first - first).put("summary", summary).put("timeline", samples).toString(2)
        }
    }
}
