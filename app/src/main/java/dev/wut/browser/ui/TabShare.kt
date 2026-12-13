package dev.wut.browser.ui

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.os.SystemClock
import android.util.Base64
import android.view.MotionEvent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.core.graphics.createBitmap
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import dev.wut.browser.MainActivity
import dev.wut.browser.core.UrlPolicy
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayOutputStream
import java.net.URL
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection
import kotlin.coroutines.resume
import kotlin.math.roundToInt

// Temporary, visible, single-tab sharing. Only the chosen Wut WebView is
// rendered. No screen recorder, Accessibility service, background service or ADB.
private class TabAgent(data: JSONObject, val site: String, val view: WebsiteView, private val activity: MainActivity) {
    val gateway = data.getString("gateway").also { require(UrlPolicy.origin(it) == it) }
    private val id = data.getString("id").also { require(it.matches(Regex("[A-Za-z0-9_-]{1,80}"))) }
    private val key = data.getString("key").also { require(it.matches(Regex("[A-Za-z0-9_-]{32,128}"))) }
    private val hello = JSONObject().put("platform", "Android").put("arch", Build.SUPPORTED_ABIS.first())
        .put("release", "0.1.6").put("cores", Runtime.getRuntime().availableProcessors())
        .put("capture", true).put("input", true)
        .put("apps", JSONArray().put(JSONObject().put("id", "wut-tab").put("runtime", "android").put("title", "Wut Browser")))
    private var session: String? = null
    private var height = 360
    private var quality = 65
    private var format = "jpeg"
    private var downAt = 0L
    private var last = 0L

    private fun post(body: JSONObject): JSONObject {
        body.put("id", id).put("version", 1)
        val connection = URL("$gateway/internal/agent").openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 8000
            connection.readTimeout = 20000
            connection.useCaches = false
            connection.requestMethod = "POST"
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setRequestProperty("Authorization", "Bearer $key")
            connection.doOutput = true
            connection.outputStream.use { it.write(body.toString().toByteArray()) }
            check(connection.responseCode == 200)
            val bytes = ByteArray(262145)
            val size = connection.inputStream.use { stream ->
                var count = 0
                while (count < bytes.size) {
                    val n = stream.read(bytes, count, bytes.size - count)
                    if (n < 0) break
                    count += n
                }
                count
            }
            check(size < bytes.size)
            return JSONObject(String(bytes, 0, size, Charsets.UTF_8))
        } finally { connection.disconnect() }
    }

    private fun current() = view.sharing && activity.engine.selectedWebsite() === view &&
        activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) && view.isShown && view.isAttachedToWindow && view.hasWindowFocus() &&
        view.width > 0 && view.height > 0 && UrlPolicy.origin(view.url.orEmpty()) == site

    private suspend fun evaluate(script: String) = suspendCancellableCoroutine { continuation ->
        view.evaluateJavascript(script) { result ->
            if (continuation.isActive) continuation.resume(result)
        }
    }

    private suspend fun input(c: JSONObject): JSONObject {
        val result = JSONObject().put("ok", true)
        when (val op = c.getString("op")) {
            "game" -> {
                val type = c.getString("type")
                if (type == "key") {
                    if (c.optBoolean("down")) return input(JSONObject().put("op", "key").put("key", c.getString("key")))
                    return result
                }
                val x = (c.getDouble("x").coerceIn(0.0, 1.0) * (view.width - 1)).toFloat()
                val y = (c.getDouble("y").coerceIn(0.0, 1.0) * (view.height - 1)).toFloat()
                fun touch(action: Int) {
                    val time = SystemClock.uptimeMillis()
                    if (action == MotionEvent.ACTION_DOWN) downAt = time
                    val event = MotionEvent.obtain(downAt, time, action, x, y, 0)
                    try { view.dispatchTouchEvent(event) } finally { event.recycle() }
                }
                if (type == "down" || type == "tap") touch(MotionEvent.ACTION_DOWN)
                if (type == "move") touch(MotionEvent.ACTION_MOVE)
                if (type == "up" || type == "tap") {
                    touch(MotionEvent.ACTION_UP)
                    delay(65)
                    check(current())
                    result.put("focus", evaluate("window.WutEditor?.kind()").trim('"'))
                }
            }
            "key", "insert", "all", "copy", "cut" -> {
                val safe = JSONObject().put("op", op).put("key", c.optString("key"))
                    .put("text", c.optString("text")).put("shift", c.optBoolean("shift"))
                val reply = evaluate("window.WutEditor?.edit($safe)")
                if (op == "copy") {
                    val text = JSONTokener(reply).nextValue() as? String
                    if (text.isNullOrEmpty() || text.length > 32768) return result.put("ok", false)
                    result.put("text", text)
                } else result.put("ok", reply == "true")
            }
            else -> result.put("ok", false)
        }
        return result
    }

    private suspend fun frame(known: String): Any {
        val scale = minOf(1f, height.toFloat() / view.height, 1920f / view.width)
        val image = createBitmap((view.width * scale).roundToInt().coerceAtLeast(1),
            (view.height * scale).roundToInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
        val mime = format
        val q = quality
        try {
            val canvas = Canvas(image)
            canvas.scale(scale, scale)
            canvas.translate(-view.scrollX.toFloat(), -view.scrollY.toFloat())
            view.draw(canvas)
            return withContext(Dispatchers.Default) {
                val out = ByteArrayOutputStream()
                @Suppress("DEPRECATION")
                val codec = if (mime == "webp") Bitmap.CompressFormat.WEBP else Bitmap.CompressFormat.JPEG
                check(image.compress(codec, q, out))
                val bytes = out.toByteArray()
                val hash = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes),
                    Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
                if (known == hash) JSONObject.NULL else JSONObject().put("hash", hash).put("format", mime)
                    .put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
            }
        } finally { image.recycle() }
    }

    private suspend fun execute(task: JSONObject): JSONObject = withContext(Dispatchers.Main.immediate) {
        check(current())
        val sid = task.getString("session")
        val op = task.getString("op")
        val now = SystemClock.elapsedRealtime()
        if (session != null && now - last > 150000) session = null
        if (op != "open") check(sid == session)
        last = now
        val value: Any = when (op) {
            "open" -> {
                check(session == null && task.getString("app") == "wut-tab")
                val options = task.getJSONObject("snapshot")
                height = options.getInt("height").coerceIn(144, 1080)
                quality = options.getInt("quality").coerceIn(20, 95)
                format = if (options.getString("format") == "webp") "webp" else "jpeg"
                session = sid
                true
            }
            "close" -> { session = null; true }
            "input" -> input(task.getJSONObject("command"))
            "frame" -> frame(task.optString("known"))
            else -> error("Unsupported")
        }
        check(current() && (op == "close" || sid == session))
        JSONObject().put("ok", true).put("value", value)
    }

    suspend fun serve(): Unit = coroutineScope {
        for (lane in listOf("session", "capture", "input")) launch(Dispatchers.IO) {
            var previous: JSONObject? = null
            while (isActive) {
                try {
                    val task = post(JSONObject().put("hello", hello).put("lane", lane))
                    if (!isActive || !task.has("id")) continue
                    val request = task.getString("id")
                    val response = previous?.takeIf { it.optString("id") == request } ?: try {
                        execute(task)
                    } catch (e: CancellationException) { throw e }
                    catch (_: Exception) { JSONObject().put("ok", false) }
                    response.put("id", request)
                    previous = response
                    ensureActive()
                    if (post(JSONObject().put("result", response)).optBoolean("received")) previous = null
                } catch (e: CancellationException) { throw e }
                catch (_: Exception) { delay(2000) }
            }
        }
    }
}

@Composable
internal fun ShareTab(activity: MainActivity, th: Boolean, enabled: Boolean, choose: Boolean, consumed: () -> Unit, modifier: Modifier) {
    val view = activity.engine.selectedWebsite()
    var pending by remember(view) { mutableStateOf<TabAgent?>(null) }
    var running by remember(view) { mutableStateOf<TabAgent?>(null) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null && view != null) scope.launch {
            try {
                val site = UrlPolicy.origin(view.url.orEmpty()) ?: error("No site")
                val config = withContext(Dispatchers.IO) {
                    val bytes = ByteArray(4097)
                    val size = activity.contentResolver.openInputStream(uri)!!.use { stream ->
                        var used = 0
                        while (used < bytes.size) {
                            val n = stream.read(bytes, used, bytes.size - used)
                            if (n <= 0) break
                            used += n
                        }
                        used
                    }
                    require(size in 1..4096)
                    JSONObject(String(bytes, 0, size, Charsets.UTF_8))
                }
                if (activity.engine.selectedWebsite() === view) pending = TabAgent(config, site, view, activity)
            } catch (_: Exception) { failed = true }
        }
    }
    LaunchedEffect(choose) {
        if (choose) { consumed(); picker.launch("application/json") }
    }
    pending?.let { agent ->
        AlertDialog(onDismissRequest = { pending = null },
            title = { Text(if (th) "แชร์และให้ควบคุมแท็บนี้" else "Share and allow control of this tab") },
            text = { Text((if (th) "ผู้ที่ได้รับอนุญาตผ่านเกตเวย์จะเห็นภาพและควบคุมเว็บไซต์ในโปรไฟล์นี้ ปิดการแชร์ก่อนเปิดข้อมูลส่วนตัว"
                else "Authorized gateway users can see and control this site in your current profile. Stop before entering private information.") +
                "\n\n" + agent.site + "\n→ " + agent.gateway) },
            confirmButton = { TextButton(onClick = { pending = null; running = agent }) { Text(if (th) "เริ่มแชร์" else "Start sharing") } },
            dismissButton = { TextButton(onClick = { pending = null }) { Text(if (th) "ยกเลิก" else "Cancel") } })
    }
    if (failed) AlertDialog(onDismissRequest = { failed = false }, title = { Text(if (th) "ตรวจไฟล์ลงทะเบียนและเว็บไซต์" else "Check the enrollment file and website") },
        confirmButton = { TextButton(onClick = { failed = false }) { Text("OK") } })
    running?.let { agent ->
        val site = activity.engine.tab(activity.engine.selectedId)?.url
        LaunchedEffect(enabled, site) {
            if (!enabled || UrlPolicy.origin(site.orEmpty()) != agent.site) running = null
        }
        DisposableEffect(agent) {
            agent.view.dismissKeys()
            agent.view.sharing = true
            val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_PAUSE) running = null }
            activity.lifecycle.addObserver(observer)
            onDispose { agent.view.sharing = false; agent.view.dismissKeys(); activity.lifecycle.removeObserver(observer) }
        }
        LaunchedEffect(agent) { agent.serve() }
        Button(onClick = { running = null }, modifier = modifier,
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) {
            Text(if (th) "กำลังแชร์ · หยุด" else "Sharing · Stop")
        }
    }
}
