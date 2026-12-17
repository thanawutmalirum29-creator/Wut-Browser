package dev.wut.browser.engine

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.PixelCopy
import android.webkit.WebView
import dev.wut.browser.core.RoomCommand
import dev.wut.browser.core.RoomControls
import dev.wut.browser.core.RoomPoint
import dev.wut.browser.core.RoomTarget
import dev.wut.browser.core.RoomVision
import dev.wut.browser.ui.ReceiverView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import kotlin.coroutines.resume
import kotlin.math.roundToInt

internal data class RoomDispatch(val sent: Int, val awaitingJoin: Int)

// Track the last confirmed tap even if the renderer disappears after opening mail.
internal class RoomGesture {
    var touched: RoomTarget? = null
        private set

    suspend fun send(current: () -> Boolean, wait: suspend (Long) -> Unit = { delay(it) },
                     tap: suspend (joinOnly: Boolean) -> RoomTarget?) {
        if (!current()) return
        touched = tap(false)
        if (touched != RoomTarget.ENVELOPE) return
        // A slow animation or Cloud frame can outlast the first few observations.
        for (ms in listOf(210L, 260L, 350L, 450L, 550L, 650L, 750L)) {
            wait(ms)
            if (!current()) return
            if (tap(true) == RoomTarget.JOIN) {
                touched = RoomTarget.JOIN
                return
            }
        }
    }
}

/** Called by the foreground toolbar only. No service, timer, page callback or stored gesture. */
internal class RoomActions(private val activity: Activity, private val engine: BrowserEngine) {
    private val probeScript by lazy { activity.assets.open("room-probe.js").bufferedReader().use { it.readText() } }
    // Bound transient memory even with eight panes. No frames leave RAM or cross between sessions.
    private val capture = Mutex()

    suspend fun send(command: RoomCommand): RoomDispatch = coroutineScope {
        val epoch = engine.roomEpoch
        val layout = engine.visibleIds.toList()
        val focus = engine.selectedId
        val results = RoomControls.targets(layout) { engine.roomView(it) != null }.map { id ->
            async(start = CoroutineStart.UNDISPATCHED) {
                val view = engine.roomView(id) ?: return@async null
                val url = engine.tab(id)?.url
                val document = engine.roomDocument(id)
                val page = view.url
                val width = view.width
                val height = view.height
                fun current() = epoch == engine.roomEpoch && focus == engine.selectedId &&
                    layout == engine.visibleIds.toList() && !activity.isFinishing && !activity.isDestroyed &&
                    engine.roomView(id) === view && document == engine.roomDocument(id) &&
                    url == engine.tab(id)?.url && view.url == page &&
                    view.width == width && view.height == height
                val gesture = RoomGesture()
                try {
                    withTimeoutOrNull(4500L) {
                        // Let Compose remove the overlay before reading any pixels.
                        awaitFrame()
                        awaitFrame()
                        gesture.send(::current) { joinOnly -> action(view, command, joinOnly, ::current) }
                    }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    // Preserve the last confirmed touch if a renderer disappears.
                }
                gesture.touched
            }
        }.awaitAll()
        RoomDispatch(results.count { it != null && it != RoomTarget.ENVELOPE },
            results.count { it == RoomTarget.ENVELOPE })
    }

    private suspend fun action(view: WebView, command: RoomCommand, opened: Boolean,
                               current: () -> Boolean): RoomTarget? {
        if (!current()) return null
        val first = locate(view, command, current) ?: return null
        if (!RoomControls.accepts(command, first.target, opened)) return null
        delay(65)
        if (!current()) return null
        val stable = locate(view, command, current, first) ?: return null
        if (!first.agrees(stable) || !current()) return null
        currentCoroutineContext().ensureActive()
        val down = SystemClock.uptimeMillis()
        // Coordinates are relative to the original WebView, before the pane's scale/translation.
        // Send to that child only, without switching focus or forwarding into Android chrome.
        fun touch(type: Int): Boolean {
            val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), type,
                stable.x * view.width, stable.y * view.height, 0)
            event.source = InputDevice.SOURCE_TOUCHSCREEN
            return try { view.onTouchEvent(event) } finally { event.recycle() }
        }
        if (!touch(MotionEvent.ACTION_DOWN)) return null
        if (!current()) {
            touch(MotionEvent.ACTION_CANCEL)
            return null
        }
        return stable.target.takeIf { touch(MotionEvent.ACTION_UP) }
    }

    private suspend fun probe(view: WebView, command: RoomCommand, point: RoomPoint?): JSONArray? {
        val script = "$probeScript('${command.name}',${view is ReceiverView},${point?.x},${point?.y})"
        val result = suspendCancellableCoroutine<String?> { pending ->
            view.evaluateJavascript(script) { if (pending.isActive) pending.resume(it) }
        }
        return if (result == null || result.length > 200 || !result.startsWith("[")) null else JSONArray(result)
    }

    private suspend fun locate(view: WebView, command: RoomCommand, current: () -> Boolean,
                               previous: RoomPoint? = null): RoomPoint? {
        val data = probe(view, command, previous) ?: return null
        if (!current()) return null
        val x = data.getDouble(1).toFloat()
        val y = data.getDouble(2).toFloat()
        if (x !in 0f..1f || y !in 0f..1f) return null
        if (data.getString(0) != "FRAME") return RoomPoint(RoomTarget.valueOf(data.getString(0)),x,y)
        val w = data.getDouble(3).toFloat()
        val h = data.getDouble(4).toFloat()
        if (w !in .1f..1.001f || h !in .1f..1.001f || x+w > 1.002f || y+h > 1.002f) return null
        val hit = capture.withLock {
            if (!current()) return@withLock null
            val crop = Rect((x*view.width).roundToInt(), (y*view.height).roundToInt(),
                ((x+w)*view.width).roundToInt().coerceAtMost(view.width),
                ((y+h)*view.height).roundToInt().coerceAtMost(view.height))
            val scale = minOf(1f, 640f/crop.width(), 1350f/crop.height())
            val width = (crop.width()*scale).roundToInt()
            val height = (crop.height()*scale).roundToInt()
            if (width < 160 || height < 160) return@withLock null
            // A software draw retains full game resolution for a small split. Hardware-only
            // video or WebGL may be missing, in which case read just the displayed game rect.
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            val software = try {
                val canvas = Canvas(bitmap)
                canvas.scale(scale, scale)
                canvas.translate(-crop.left.toFloat()-view.scrollX, -crop.top.toFloat()-view.scrollY)
                view.draw(canvas)
                recognize(bitmap, command)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: RuntimeException) {
                null
            } finally {
                bitmap.recycle()
            }
            if (software != null || !current()) return@withLock software
            val hardware = windowFrame(view, crop, width, height) ?: return@withLock null
            try { recognize(hardware, command) } finally { hardware.recycle() }
        } ?: return null
        val result = hit.copy(x=x+hit.x*w, y=y+hit.y*h)
        if (!current() || result.x !in 0f..1f || result.y !in 0f..1f) return null
        val top = probe(view, command, result) ?: return null
        return result.takeIf { top.toString() == data.toString() }
    }

    private suspend fun recognize(frame: Bitmap, command: RoomCommand) = withContext(Dispatchers.Default) {
        val w = frame.width
        val h = frame.height
        val pixels = IntArray(w*h)
        frame.getPixels(pixels,0,w,0,0,w,h)
        RoomVision.find(pixels,w,h,command)
    }

    private suspend fun windowFrame(view: WebView, crop: Rect, width: Int, height: Int): Bitmap? {
        val pos = IntArray(2)
        view.getLocationInWindow(pos)
        val src = Rect(pos[0]+(crop.left*view.scaleX).roundToInt(), pos[1]+(crop.top*view.scaleY).roundToInt(),
            pos[0]+(crop.right*view.scaleX).roundToInt(), pos[1]+(crop.bottom*view.scaleY).roundToInt())
        val decor = activity.window.decorView
        if (!Rect(0,0,decor.width,decor.height).contains(src) || src.width()<140 || src.height()<140) return null
        return suspendCancellableCoroutine { pending ->
            val frame = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            PixelCopy.request(activity.window,src,frame,{ status ->
                if (pending.isActive && status == PixelCopy.SUCCESS) pending.resume(frame)
                else {
                    frame.recycle()
                    if (pending.isActive) pending.resume(null)
                }
            }, Handler(Looper.getMainLooper()))
        }
    }
}
