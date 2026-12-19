package dev.wut.browser.games

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.system.Os
import android.system.OsConstants
import androidx.compose.runtime.*
import java.io.DataInputStream
import java.io.IOException
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.json.JSONObject

internal fun DataInputStream.packet(): Pair<JSONObject, ByteArray> {
    fun block(limit: Int) = ByteArray(readInt().also { require(it in 0..limit) }).also { readFully(it) }
    return JSONObject(block(8192).toString(Charsets.UTF_8)) to block(4 * 1024 * 1024)
}

private fun IGameShell.open(app: GameApp, height: Int, stop: Boolean) =
    screen(app.pkg, app.serial, app.uid, app.installed, app.updated, height, stop, app.slot).also {
        if (android.os.Build.VERSION.SDK_INT >= 29) Os.setsockoptTimeval(it.fileDescriptor, OsConstants.SOL_SOCKET, OsConstants.SO_RCVTIMEO,
            android.system.StructTimeval.fromMillis(50000))
    }

internal suspend fun stopGame(shell: IGameShell, app: GameApp) = withContext(Dispatchers.IO) {
    // A display releases the per-installation lock on process exit. Allow
    // the preceding close to drain, never stop a concurrent broker session.
    delay(500)
    val socket = shell.open(app, 360, true)
    DataInputStream(ParcelFileDescriptor.AutoCloseInputStream(socket)).use {
        check(it.packet().first.optBoolean("stopped"))
    }
}

internal enum class PaneState { STARTING, HIDDEN, PLAYING, CRASH, ANR, LOST }

/** Local, owner-selected display. No remote lifecycle or shell operations.
 * All presentation state and command enqueueing happen on the main thread. */
internal class NativePane(val app: GameApp, val quality: ScreenQuality) {
    var state by mutableStateOf(PaneState.STARTING)
        private set
    var bitmap by mutableStateOf<Bitmap?>(null)
        private set
    var fps by mutableIntStateOf(0)
        private set
    var interactive by mutableStateOf(false)
        private set
    var paused by mutableStateOf(false)
    lateinit var scope: CoroutineScope
        private set
    var generation by mutableLongStateOf(0)
        private set
    private var lastPacket = 0L
    private var frameTime = 0L
    private var frameCount = 0
    private var sampleTime = 0L
    private var target: Pair<Int, Int>? = null
    private var active = false
    private val commands = Channel<JSONObject>(64)
    @Volatile private var socket: ParcelFileDescriptor? = null
    private var job: Job? = null
    private fun send(message: JSONObject) {
        if (!commands.trySend(message).isSuccess) close()
    }
    fun release() { if (job?.isActive == true) send(JSONObject().put("op", "release")) }
    fun touch(kind: String, id: Int, x: Float, y: Float) {
        if (!interactive || !active || paused || !fresh() || id !in 0..9) return
        if (kind !in setOf("down", "move", "up") || x !in 0f..1f || y !in 0f..1f) return
        send(JSONObject().put("op", "event").put("kind", kind).put("pointer", id).put("x", x).put("y", y))
    }
    fun fresh() = bitmap != null && state == PaneState.PLAYING &&
        SystemClock.elapsedRealtime() - frameTime in 0..3000

    private fun clear() {
        bitmap = null
        frameCount = 0
        fps = 0
        target = null
        generation++
    }
    fun adjust(visible: Boolean, focus: Boolean, pressure: Boolean) {
        active = visible && !paused
        if (!active && target != null) {
            clear()
            send(JSONObject().put("op", "pause"))
        }
        if (!active || state != PaneState.PLAYING) return
        val next = quality.target(focus, pressure)
        if (target == next) return
        release()
        generation++
        target = next
        send(JSONObject().put("op", "video").put("generation", generation)
            .put("height", next.first).put("fps", next.second).put("hardware", false))
    }

    private fun health(data: JSONObject) {
        lastPacket = SystemClock.elapsedRealtime()
        if (data.has("display")) {
            check(data.getInt("display") > 0)
            interactive = data.optBoolean("targetedInput")
            state = PaneState.HIDDEN
        }
        if (data.has("visible")) {
            state = when (data.optString("observedError")) {
                "anr" -> PaneState.ANR
                "crash" -> PaneState.CRASH
                else -> if (data.optBoolean("visible")) PaneState.PLAYING else PaneState.HIDDEN
            }
            if (state != PaneState.PLAYING || data.optBoolean("idle")) clear()
        }
    }

    fun start(scope: CoroutineScope, shell: IGameShell) {
        check(job == null)
        job = scope.launch {
            this@NativePane.scope = this
            try {
                supervisorScope {
                    val pipe = withContext(Dispatchers.IO) {
                        shell.open(app, quality.height, false).also { socket = it }
                    }
                    val writer = launch(Dispatchers.IO) {
                        try {
                            ParcelFileDescriptor.AutoCloseOutputStream(pipe.dup()).bufferedWriter().use { out ->
                                for (msg in commands) {
                                    out.write(msg.toString())
                                    out.newLine()
                                    out.flush()
                                }
                            }
                        } catch (_: IOException) { disconnect() }
                    }
                    lastPacket = SystemClock.elapsedRealtime()
                    val ticker = launch {
                        while (isActive) {
                            send(JSONObject().put("op", "ping"))
                            val now = SystemClock.elapsedRealtime()
                            if (now - lastPacket > 50000) { disconnect(); break }
                            if (now - sampleTime >= 1500) {
                                fps = (frameCount * 1000L / (now - sampleTime)).toInt()
                                frameCount = 0
                                sampleTime = now
                            }
                            if (bitmap != null && !fresh()) {
                                release()
                                bitmap = null
                            }
                            delay(1000)
                        }
                    }
                    try {
                        withContext(Dispatchers.IO) {
                            DataInputStream(ParcelFileDescriptor.AutoCloseInputStream(pipe).buffered()).use { input ->
                                while (isActive) {
                                    val (data, bytes) = input.packet()
                                    val image = if (bytes.isEmpty()) null else BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                                    withContext(Dispatchers.Main.immediate) {
                                        health(data)
                                        if (active && image != null && data.optLong("generation") == generation &&
                                            target != null && state == PaneState.PLAYING) {
                                            frameTime = SystemClock.elapsedRealtime()
                                            frameCount++
                                            bitmap = image
                                        }
                                    }
                                }
                            }
                        }
                    } finally {
                        ticker.cancel()
                        writer.cancel()
                        disconnect()
                    }
                }
            } catch (_: Exception) {
                // Only this pane failed. Other display jobs have independent lifetimes.
            } finally {
                disconnect()
                commands.close()
                state = PaneState.LOST
                clear()
            }
        }
    }

    private fun disconnect() {
        socket?.let { pipe ->
            runCatching { Os.shutdown(pipe.fileDescriptor, OsConstants.SHUT_RDWR) }
            runCatching { pipe.close() }
        }
    }

    fun close() {
        job?.cancel()
        disconnect()
        clear()
    }
}
