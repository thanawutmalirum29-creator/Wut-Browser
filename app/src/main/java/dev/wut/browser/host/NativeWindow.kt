package dev.wut.browser.host

import android.app.KeyguardManager
import android.content.Context
import android.graphics.Bitmap
import android.os.*
import android.util.Base64
import dev.wut.browser.games.NativePane
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.*

private const val FRAME = 1
private const val END = 2
private const val TOUCH = 3
private const val MAX_BYTES = 192 * 1024

/** Per-device, per-display endpoints. No remote lifecycle, file or shell
 * operations. Control is opt-in and requires UID-targeted input. */
internal fun offerWindow(pane: NativePane, control: Boolean): Messenger {
    val scope = pane.scope
    val expires = SystemClock.elapsedRealtime() + 30 * 60_000
    var ended = false
    var pressing = false
    fun live() = !ended && scope.isActive && !pane.paused && pane.fresh() &&
        SystemClock.elapsedRealtime() < expires
    return Messenger(Handler(Looper.getMainLooper()) { msg ->
        if (msg.sendingUid != Process.myUid()) return@Handler true
        if (msg.what == END) {
            ended = true
            if (pressing) pane.release()
        }
        val reply = msg.replyTo ?: return@Handler true
        val generation = pane.generation
        if (msg.what == TOUCH && control && pane.interactive && live() && !pressing &&
            msg.data.getLong("generation") == generation && SystemClock.elapsedRealtime() <= msg.data.getLong("until")) {
            val x = msg.data.getFloat("x")
            val y = msg.data.getFloat("y")
            val endX = msg.data.getFloat("endX")
            val endY = msg.data.getFloat("endY")
            val kind = msg.data.getString("kind")
            pressing = true
            scope.launch {
                try {
                    pane.touch("down", 9, x, y)
                    when (kind) {
                        "tap" -> delay(70)
                        "hold" -> delay(android.view.ViewConfiguration.getLongPressTimeout() + 100L)
                        else -> for (step in 1..10) {
                            delay(25)
                            if (!live() || generation != pane.generation) return@launch
                            pane.touch("move", 9, x + (endX-x)*step/10, y + (endY-y)*step/10)
                        }
                    }
                    if (live() && generation == pane.generation) {
                        pane.touch("up", 9, endX, endY)
                        runCatching { reply.send(Message.obtain(null, TOUCH)) }
                    }
                } finally {
                    if (!live() || generation != pane.generation) pane.release()
                    pressing = false
                }
            }
        }
        if (msg.what != FRAME) return@Handler true
        val edge = msg.arg1.coerceIn(144, 720)
        val frame = pane.bitmap
        scope.launch {
            val jpeg = if (frame != null && live()) withContext(Dispatchers.Default) {
                val scale = minOf(1.0, edge.toDouble() / maxOf(frame.width, frame.height))
                val small = Bitmap.createScaledBitmap(frame, (frame.width * scale).toInt(),
                    (frame.height * scale).toInt(), true)
                try {
                    val bytes = ByteArrayOutputStream()
                    if (small.compress(Bitmap.CompressFormat.JPEG, 70, bytes) && bytes.size() <= MAX_BYTES)
                        bytes.toByteArray() else null
                } finally { if (small !== frame) small.recycle() }
            } else null
            runCatching {
                reply.send(Message.obtain().apply {
                    if (live() && generation == pane.generation) data = Bundle().apply {
                        putByteArray("image", jpeg)
                        putLong("generation", generation)
                    }
                })
            }
        }
        true
    })
}

internal class NativeWindow(private val context: Context, private val sources: Map<String, Messenger>) : AppWindows {
    private var ended = false
    override val independent = true
    override val ready get() = !ended && sources.values.any { it.binder.isBinderAlive } && HostOwner.canShowStop(context) &&
        context.getSystemService(PowerManager::class.java).isInteractive &&
        !context.getSystemService(KeyguardManager::class.java).isKeyguardLocked &&
        !context.getSystemService(KeyguardManager::class.java).isDeviceLocked

    override fun end() {
        ended = true
        sources.values.forEach { runCatching { it.send(Message.obtain(null, END)) } }
    }
    override fun open(pkg: String) { require(pkg in sources) }
    private suspend fun request(pkg: String, msg: Message): Bundle? {
        if (!ready) return null
        val response = CompletableDeferred<Bundle>()
        msg.replyTo = Messenger(Handler(Looper.getMainLooper()) {
            if (it.sendingUid == Process.myUid()) response.complete(it.data)
            true
        })
        sources.getValue(pkg).send(msg)
        return withTimeoutOrNull(1700) { response.await() }?.takeIf { ready }
    }
    override suspend fun act(pkg: String, frame: AppImage, touch: AppTouch): Boolean {
        val msg = Message.obtain(null, TOUCH).apply {
            data = Bundle().apply {
                putLong("generation", frame.generation)
                putLong("until", frame.time + 4500)
                putString("kind", touch.kind)
                putFloat("x", touch.x.toFloat())
                putFloat("y", touch.y.toFloat())
                putFloat("endX", touch.endX.toFloat())
                putFloat("endY", touch.endY.toFloat())
            }
        }
        return request(pkg, msg) != null
    }
    override suspend fun capture(pkg: String, maxEdge: Int): AppImage? {
        val time = SystemClock.elapsedRealtime()
        val data = request(pkg, Message.obtain(null, FRAME, maxEdge, 0)) ?: return null
        val bytes = data.getByteArray("image") ?: return null
        if (bytes.size !in 1..MAX_BYTES) return null
        return AppImage(0, 0, 0, time, Base64.encodeToString(bytes, Base64.NO_WRAP),
            generation = data.getLong("generation"))
    }
}
