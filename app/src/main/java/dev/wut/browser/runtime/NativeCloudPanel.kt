package dev.wut.browser.runtime

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import dev.wut.browser.MainActivity
import dev.wut.browser.core.UrlPolicy
import dev.wut.browser.engine.*
import dev.wut.browser.ui.DirectPairing
import dev.wut.browser.ui.WutTextField
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.json.JSONObject
import livekit.org.webrtc.SurfaceViewRenderer
import java.io.IOException

@Composable
internal fun NativeCloudPanel(activity: MainActivity, th: Boolean, allowed: Boolean, close: () -> Unit) {
    val direct = remember { CloudDirectory(activity.applicationContext).direct }
    var saved by remember { mutableStateOf(listOf<Pair<String,String>>()) }
    var selected by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<DirectIssue?>(null) }
    var session by remember { mutableStateOf<NativeSession?>(null) }
    val scope = rememberCoroutineScope()
    fun t(en: String, thai: String) = if (th) thai else en
    suspend fun refresh() {
        saved = withContext(Dispatchers.IO) {
            direct.saved().map { row ->
                val id = row.getString("id")
                id to (row.optString("alias").take(48) + " · " + id.take(10))
            }
        }
        if (selected.isEmpty()) selected = saved.firstOrNull()?.first.orEmpty()
    }
    fun runAction(action: suspend () -> Unit) {
        if (busy || !allowed) return
        busy = true
        failure = null
        scope.launch {
            try { action() } catch (e: CancellationException) { throw e }
            catch (e: Exception) { failure = CloudDiagnostics.record(e.directIssue()) } finally { busy = false }
        }
    }
    LaunchedEffect(allowed) { if (allowed) runAction { refresh() } else close() }
    Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding().imePadding()) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Native Cloud", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    TextButton(close) { Text(t("Disconnect", "ตัดการเชื่อมต่อ")) }
                }
                val active = session
                if (active != null && allowed) NativePlayer(activity, active, th)
                else Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    DirectPairing(direct, th, allowed && !busy, { runAction { refresh() } }) { host ->
                        if (host.issue == null) selected = host.target.id
                        runAction { refresh() }
                    }
                    saved.forEach { (id, label) ->
                        FilterChip(selected == id, { selected = id }, label = { Text(label) }, enabled = !busy)
                    }
                    WutTextField(th, url, { url = it.take(8192) }, Modifier.fillMaxWidth(), enabled = !busy,
                        label = { Text("HTTPS") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
                    val address = UrlPolicy.normalize(url)?.let(UrlPolicy::externalLink)
                    Text(t("Only connect to a trusted host. It can see the page and your input.",
                        "เลือกโฮสต์ที่ไว้วางใจเท่านั้น โฮสต์เห็นหน้าเว็บและสิ่งที่คุณพิมพ์"))
                    Button({
                        runAction {
                            val binding = withContext(Dispatchers.IO) { direct.bindNative(selected) }
                            session = NativeSession(binding, checkNotNull(address))
                        }
                    }, enabled = !busy && selected.isNotBlank() && address != null) { Text(t("Connect", "เชื่อมต่อ")) }
                    if (busy) LinearProgressIndicator()
                    failure?.let { Text(it.message(th)) }
                }
            }
        }
    }
}

internal fun decodeSnapshot(data: String): Bitmap {
    require(data.length in 1..4_194_304)
    val bytes = Base64.decode(data, Base64.DEFAULT)
    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
    require(opts.outMimeType == "image/jpeg" && opts.outHeight in 1..1080 && opts.outWidth in 1..8192 &&
        opts.outHeight * opts.outWidth <= 2_400_000)
    return checkNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
}

private class CloudInputView(context: Context) : View(context) {
    var frame = 0 to 0
    var send: (JSONObject) -> Unit = {}
    private var pointer = -1
    init { isFocusableInTouchMode = true }
    private fun point(event: MotionEvent, type: String) =
        RemoteInput.pointer(type, event.x, event.y, width, height, frame.first, frame.second)

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val mouse = event.getToolType(0) == MotionEvent.TOOL_TYPE_MOUSE
        val type = when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                requestFocus()
                pointer = event.getPointerId(0)
                if (mouse) "down" else "touchStart"
            }
            MotionEvent.ACTION_MOVE -> if (mouse) "move" else "touchMove"
            MotionEvent.ACTION_UP -> if (mouse) "up" else "touchEnd"
            MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_POINTER_DOWN -> {
                if (pointer >= 0) send(RemoteInput.game("release"))
                pointer = -1
                return true
            }
            else -> return true
        }
        if (event.getPointerId(0) != pointer) return true
        val target = point(event, type)
        if (target != null) send(target) else {
            if (event.actionMasked != MotionEvent.ACTION_DOWN) send(RemoteInput.game("release"))
            pointer = -1
        }
        if (event.actionMasked == MotionEvent.ACTION_UP) pointer = -1
        return true
    }
    override fun onGenericMotionEvent(event: MotionEvent): Boolean {
        if (event.actionMasked != MotionEvent.ACTION_SCROLL) return super.onGenericMotionEvent(event)
        val wheel = point(event, "wheel") ?: return false
        fun axis(key: Int) = (-event.getAxisValue(key) * 90).toInt().coerceIn(-4096,4096)
        send(wheel.put("dx",axis(MotionEvent.AXIS_HSCROLL)).put("dy",axis(MotionEvent.AXIS_VSCROLL)))
        return true
    }
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val key = when (val k = event.keyCode) {
            in KeyEvent.KEYCODE_A..KeyEvent.KEYCODE_Z -> "Key" + ('A' + (k-KeyEvent.KEYCODE_A))
            in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> "Digit" + (k-KeyEvent.KEYCODE_0)
            KeyEvent.KEYCODE_DPAD_LEFT -> "ArrowLeft"
            KeyEvent.KEYCODE_DPAD_RIGHT -> "ArrowRight"
            KeyEvent.KEYCODE_DPAD_UP -> "ArrowUp"
            KeyEvent.KEYCODE_DPAD_DOWN -> "ArrowDown"
            KeyEvent.KEYCODE_SPACE -> "Space"
            KeyEvent.KEYCODE_ENTER -> "Enter"
            KeyEvent.KEYCODE_DEL -> "Backspace"
            KeyEvent.KEYCODE_ESCAPE -> "Escape"
            KeyEvent.KEYCODE_SHIFT_LEFT -> "ShiftLeft"
            else -> return super.dispatchKeyEvent(event)
        }
        if (event.repeatCount == 0) send(RemoteInput.game("key").put("key",key).put("down",event.action == KeyEvent.ACTION_DOWN))
        return true
    }
    override fun onFocusChanged(gainFocus: Boolean, direction: Int, rect: android.graphics.Rect?) {
        super.onFocusChanged(gainFocus, direction, rect)
        if (!gainFocus) { pointer = -1; send(RemoteInput.game("release")) }
    }
}

/** Bounded, ordered, foreground-only input. After a failed acknowledgement discard the whole queue. */
private class CloudControls(private val session: NativeSession) {
    private val pending = Channel<JSONObject>(64)
    var held = false
        private set
    fun send(command: JSONObject) {
        if (pending.trySend(command).isFailure) {
            while (pending.tryReceive().isSuccess) { /* discard interrupted gesture */ }
            pending.trySend(RemoteInput.game("release"))
        }
    }
    suspend fun pump() {
        for (first in pending) {
            val batch = mutableListOf(first)
            while (batch.size < 16) {
                val next = pending.tryReceive().getOrNull() ?: break
                val type = next.optString("type")
                if (type in listOf("touchMove", "move") && batch.last().optString("type") == type)
                    batch[batch.lastIndex] = next else batch.add(next)
            }
            held = true
            try { withContext(Dispatchers.IO) { session.input(batch) } }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { throw DirectFailure(e.directIssue(DirectIssue.CONTROL)) }
            if (batch.last().optString("type") == "release") held = false
        }
    }
}

@Composable
private fun ColumnScope.NativePlayer(activity: MainActivity, session: NativeSession, th: Boolean) {
    fun t(en: String, thai: String) = if (th) thai else en
    var frame by remember { mutableStateOf<Bitmap?>(null) }
    var quality by remember { mutableIntStateOf(360) }
    var wantVideo by remember { mutableStateOf(false) }
    var canStream by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    var active by remember { mutableStateOf<NativeVideo?>(null) }
    var surface by remember { mutableStateOf<SurfaceViewRenderer?>(null) }
    var controls by remember { mutableStateOf<CloudControls?>(null) }
    var status by remember { mutableStateOf("") }
    var text by remember { mutableStateOf("") }
    var sound by remember { mutableStateOf(false) }
    var audioAvailable by remember { mutableStateOf(false) }
    LaunchedEffect(session) {
        var release = false
        try {
            activity.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
                var failures = 0
                while (isActive) {
                    val attempt = retry
                    val input = CloudControls(session)
                    var video: NativeVideo? = null
                    var opened = false
                    var pendingFrames = 0
                    try {
                        status = t("Connecting…","กำลังเชื่อมต่อ…")
                        withContext(Dispatchers.IO) {
                            session.open()
                            if (release) session.input(listOf(RemoteInput.game("release")))
                        }
                        release = false
                        opened = true
                        canStream = session.rate > 0
                        if (!canStream) wantVideo = false
                        coroutineScope {
                            val reader = launch { input.pump() }
                            try {
                                var known: String? = null
                                while (isActive && attempt == retry) {
                                    if (quality != session.height || wantVideo != (video != null) || video?.playing == false) {
                                        controls = null
                                        val startVideo = wantVideo && video?.playing != false
                                        active = null
                                        video?.close()
                                        video = null
                                        sound = false
                                        audioAvailable = false
                                        known = null
                                        val target = quality
                                        if (startVideo && surface != null) {
                                            try {
                                                val player = NativeVideo(checkNotNull(surface))
                                                video = player
                                                withContext(Dispatchers.IO) { session.quality(target, true) }
                                                player.start(session)
                                                active = player
                                            } catch (e: CancellationException) {
                                                if (!isActive) throw e
                                            } catch (_: Exception) { /* snapshot fallback below */ }
                                              catch (_: LinkageError) { /* no native decoder */ }
                                        }
                                        if (active == null) {
                                            if (wantVideo) CloudDiagnostics.record(DirectIssue.VIDEO)
                                            video?.close()
                                            video = null
                                            wantVideo = false
                                            withContext(Dispatchers.IO) { session.quality(target, false) }
                                        }
                                    }
                                    val stream = video != null
                                    val (result, decoded) = withContext(Dispatchers.IO) {
                                        val reply = session.frame(known, stream)
                                        val image = if (stream || reply.isNull("data")) null else try {
                                            decodeSnapshot(reply.getString("data"))
                                        } catch (_: Exception) { throw DirectFailure(DirectIssue.RECEIVER) }
                                        reply to image
                                    }
                                    if (decoded != null) {
                                        frame = decoded
                                        known = result.optString("hash")
                                    }
                                    if (stream && session.peer && !result.optBoolean("videoActive")) wantVideo = false
                                    audioAvailable = video?.hasAudio == true
                                    if (result.optBoolean("paused")) {
                                        controls = null
                                        status = t("Paused by host", "โฮสต์พักการส่งภาพ")
                                    } else if (!stream && decoded == null && (known == null || result.optBoolean("framePending"))) {
                                        if (++pendingFrames >= 10) {
                                            controls = null
                                            status = CloudDiagnostics.record(DirectIssue.SENDER).message(th)
                                        }
                                    } else {
                                        pendingFrames = 0
                                        controls = input
                                        status = if (stream) "WebRTC" else "JPEG"
                                        failures = 0
                                    }
                                    delay(if (stream) 750L else 200L)
                                }
                            } finally { reader.cancel() }
                        }
                    } catch (e: CancellationException) { throw e }
                    catch (e: Exception) {
                        failures++
                        val issue = e.directIssue(if (opened) DirectIssue.OFFLINE else DirectIssue.OPEN)
                        status = CloudDiagnostics.record(issue).message(th)
                        if (e !is IOException || failures >= 3) failures = 3
                    } finally {
                        controls = null
                        release = release || input.held
                        active = null
                        video?.close()
                        sound = false
                        audioAvailable = false
                        withContext(NonCancellable + Dispatchers.IO) {
                            if (release && runCatching { session.input(listOf(RemoteInput.game("release"))) }.isSuccess)
                                release = false
                        }
                    }
                    if (failures >= 3) {
                        while (isActive && retry == attempt) delay(250)
                        failures = 0
                    } else delay(failures * 1000L)
                }
            }
        } finally { withContext(NonCancellable + Dispatchers.IO) { runCatching { session.close() } } }
    }
    Row(Modifier.horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically) {
        Text(status, Modifier.padding(6.dp))
        TextButton({ retry++ }) { Text(t("Retry","เชื่อมต่อใหม่")) }
        if (canStream) TextButton({ wantVideo = !wantVideo }, enabled = controls != null) { Text(if (wantVideo) "JPEG" else "WebRTC") }
        if (audioAvailable) TextButton({ sound = !sound; active?.unmute(sound) }) {
            Text(if (sound) t("Mute","ปิดเสียง") else t("Unmute","เปิดเสียง"))
        }
        listOf(240,360,480,720).forEach { h ->
            FilterChip(h == quality, { quality = h }, label = { Text("${h}p") })
        }
    }
    Box(Modifier.fillMaxWidth().weight(1f).background(Color.Black)) {
        AndroidView({ SurfaceViewRenderer(it).also { renderer -> surface = renderer } },
            Modifier.fillMaxSize(), onReset = null, onRelease = { surface = null })
        if (active == null) frame?.let {
            Image(it.asImageBitmap(), null, Modifier.fillMaxSize().background(Color.Black), contentScale = ContentScale.Fit)
        }
        val resolution = active?.size ?: frame?.let { it.width to it.height } ?: (0 to 0)
        val current = controls
        if (current != null) key(current) {
            AndroidView({ CloudInputView(it) }, Modifier.fillMaxSize(), update = {
                it.frame = resolution
                it.send = current::send
            })
        }
    }
    Row(Modifier.fillMaxWidth().padding(6.dp), verticalAlignment = Alignment.CenterVertically) {
        WutTextField(th, text, { text = it.take(1024) }, Modifier.weight(1f),
            label = { Text(t("Send text to host","ส่งข้อความไปโฮสต์")) })
        TextButton({
            controls?.send(JSONObject().put("op","insert").put("typed",true).put("text",text))
            text = ""
        }, enabled = text.isNotEmpty() && controls != null) { Text(t("Send","ส่ง")) }
    }
}
