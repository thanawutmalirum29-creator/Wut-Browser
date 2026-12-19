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
import android.view.Window
import android.webkit.WebView
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.RoomCommand
import dev.wut.browser.core.RoomControls
import dev.wut.browser.core.RoomPoint
import dev.wut.browser.core.RoomTarget
import dev.wut.browser.core.RoomVision
import dev.wut.browser.core.TabLifecycle
import dev.wut.browser.ui.PaneFrame
import dev.wut.browser.ui.ReceiverView
import dev.wut.browser.ui.WebsiteView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.android.awaitFrame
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

internal data class RoomDispatch(val sent: Int, val awaitingJoin: Int, val total: Int, val unavailable: Int,
                                 val details: Map<String, RoomInspection> = emptyMap())
internal data class RoomStep(val number: Int, val total: Int)
internal data class RoomInspection(val tapped: RoomTarget?, val inspected: Boolean,
                                   val manual: Boolean = false, val next: RoomTarget? = null)

// Retry observations only. Once a press starts, no missing acknowledgement
// or slow transition can re-enter the dispatch path for that button.
internal suspend fun stableRoomPoint(command: RoomCommand, joinOnly: Boolean, current: () -> Boolean,
                                     wait: suspend (Long) -> Unit = { delay(it) },
                                     find: suspend (RoomPoint?) -> RoomPoint?): RoomPoint? {
    // After opening mail the outer gesture already polls for Join.
    val intervals = if (joinOnly) listOf(0L) else listOf(0L, 150L, 300L, 500L)
    for (ms in intervals) {
        if (!current()) return null
        if (ms > 0L) wait(ms)
        if (!current()) return null
        val first = find(null) ?: continue
        if (!RoomControls.accepts(command, first.target, joinOnly)) continue
        wait(90)
        if (!current()) return null
        val second = find(first)
        if (first.agrees(second) && current()) return second
    }
    return null
}

// Finish the entire gesture (including Join) and release the display before advancing.
internal suspend fun <T> inspectInOrder(targets: List<T>, active: () -> Boolean,
                                       inspect: suspend (T, Int) -> RoomInspection): RoomDispatch {
    var sent = 0
    var awaitingJoin = 0
    var checked = 0
    for ((index, target) in targets.withIndex()) {
        currentCoroutineContext().ensureActive()
        if (!active()) break
        val result = inspect(target, index + 1)
        if (result.inspected) checked++
        when (result.tapped) {
            null -> Unit
            RoomTarget.ENVELOPE -> awaitingJoin++
            else -> sent++
        }
    }
    return RoomDispatch(sent, awaitingJoin, targets.size, targets.size - checked)
}

// Track the last confirmed tap even if the renderer disappears after opening mail.
internal class RoomGesture {
    var touched: RoomTarget? = null
        private set
    private var joinAttempted = false

    fun beginTouch(target: RoomTarget) {
        if (target == RoomTarget.JOIN) joinAttempted = true
    }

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
            // A failed DOWN/UP acknowledgement is not a missing dialog.
            if (joinAttempted) return
        }
    }
}

/** Called by the foreground toolbar only. No service, timer, page callback or stored gesture. */
internal class RoomActions(private val activity: Activity, private val engine: BrowserEngine) {
    private val probeScript by lazy { activity.assets.open("room-probe.js").bufferedReader().use { it.readText() } }
    // Serialize bitmap allocation across all tabs. No frames leave RAM or cross between sessions.
    private val capture = Mutex()

    private data class Target(val tab: BrowserTab, val resident: WebView?, val document: Long)

    suspend fun send(command: RoomCommand, onStep: (RoomStep) -> Unit = {}): RoomDispatch =
        walk(command, onStep, null)

    suspend fun checkScreens(onStep: (RoomStep) -> Unit): Map<String, GameHealth> {
        val report = linkedMapOf<String, GameHealth>()
        walk(null, onStep, report)
        return report
    }

    private suspend fun walk(command: RoomCommand?, onStep: (RoomStep) -> Unit,
                             report: MutableMap<String, GameHealth>?): RoomDispatch {
        val epoch = engine.roomEpoch
        val layout = engine.visibleIds.toList()
        val focus = engine.selectedId
        val targets = RoomControls.targets(engine.tabs).map {
            Target(it, engine.roomResident(it.id), engine.roomDocument(it.id))
        }
        fun active() = epoch == engine.roomEpoch && focus == engine.selectedId &&
            layout == engine.visibleIds.toList() && !activity.isFinishing && !activity.isDestroyed &&
            activity.hasWindowFocus()

        val details = linkedMapOf<String, RoomInspection>()
        val dispatch = inspectInOrder(targets, ::active) { target, number ->
            onStep(RoomStep(number, targets.size))
            val tab = target.tab
            report?.put(tab.id, if (tab.state == TabLifecycle.Disconnected || tab.error != null)
                GameHealth.OFFLINE else GameHealth.UNKNOWN)
            inspect(target, command, tab.id !in layout, ::active, report).also { details[tab.id] = it }
        }
        return dispatch.copy(details = details)
    }

    private suspend fun inspect(target: Target, command: RoomCommand?, background: Boolean,
                                active: () -> Boolean, report: MutableMap<String, GameHealth>?): RoomInspection {
        val id = target.tab.id
        val gesture = RoomGesture()
        var inspected = false
        var manual = false
        var next: RoomTarget? = null
        fun valid() = active() && engine.sameRoomTab(target.tab) &&
            (target.resident == null || engine.roomResident(id) === target.resident) &&
            (target.resident == null || target.tab.progress != 100 || engine.roomDocument(id) == target.document)
        try {
            if (!valid()) return RoomInspection(null, false)
            // Give an in-flight profile checkpoint time to finish before loading a cold tab.
            val view = withTimeoutOrNull(5000L) {
                while (valid() && id in engine.pendingTabIds) delay(50)
                if (valid()) engine.prepareRoomView(target.tab) else null
            } ?: return RoomInspection(null, false)

            suspend fun scan(window: Window) {
                // Inspect a visible WebView in its existing slot. Only detached tabs use
                // a private display. Never move a sibling offscreen to obtain a frame.
                fun attached() = valid() && engine.roomResident(id) === view &&
                    view.rootView === window.decorView && engine.roomReady(id, view) &&
                    (background || (view.parent as? PaneFrame)?.let {
                        it.width > 0 && it.height > 0 && !it.isLayoutRequested
                    } == true)
                val ready = withTimeoutOrNull(if (target.resident == null) 15000L else 6000L) {
                    // Remove the overlay, finish layout and wait for the receiver's
                    // own current picture instead of tapping the image from before sleep.
                    awaitFrame()
                    awaitFrame()
                    while (valid() && engine.roomResident(id) === view) {
                        if (attached() && pageReady(view)) return@withTimeoutOrNull true
                        delay(65)
                    }
                    false
                }
                if (ready != true || !attached()) {
                    if (ready == null && attached()) report?.put(id,GameHealth.UNRESPONSIVE)
                    return
                }
                val document = engine.roomDocument(id)
                val page = view.url
                val width = view.width
                val height = view.height
                val scaleX = view.scaleX
                val scaleY = view.scaleY
                fun current() = attached() && !view.isLayoutRequested &&
                    view.scaleX == scaleX && view.scaleY == scaleY && document == engine.roomDocument(id) && page == view.url &&
                    view.width == width && view.height == height
                // document.readyState does not imply that the newly laid-out
                // WebView has submitted its next frame. Wait for the compositor.
                if (withTimeoutOrNull(1800L) {
                    view.invalidate()
                    suspendCancellableCoroutine { pending ->
                        view.postVisualStateCallback(0L, object : WebView.VisualStateCallback() {
                            override fun onComplete(requestId: Long) {
                                if (pending.isActive) pending.resume(true)
                            }
                        })
                    }
                } != true) return
                awaitFrame()
                awaitFrame()
                if (!current()) return
                if (command == null) {
                    // A health request has no path to touch dispatch or recovery.
                    val state = withTimeoutOrNull(2800L) {
                        val first = screenState(window,view)
                        delay(240)
                        if (!current()) GameHealth.UNKNOWN else GameHealth.confirm(first,screenState(window,view))
                    } ?: GameHealth.UNRESPONSIVE
                    if (current()) {
                        report?.put(id,state)
                        inspected = true
                    }
                    return
                }
                // Allow the fit handler and the game animation to settle.
                delay(260)
                if (!current()) return
                withTimeoutOrNull(6500L) {
                    gesture.send(::current) { joinOnly ->
                        action(window, view, command, joinOnly, ::current, gesture)
                    }
                    inspected = current()
                }
                if (current()) {
                    // Observe a positive next state only. A disappearing button
                    // or blank frame alone never proves that a game accepted input.
                    val follow = when (gesture.touched) {
                        RoomTarget.CONTINUE -> RoomCommand.REPLAY
                        RoomTarget.REPLAY, RoomTarget.JOIN -> RoomCommand.START
                        else -> null
                    }
                    withTimeoutOrNull(1350L) {
                        if (gesture.touched != null) delay(220)
                        if (current() && follow != null) {
                            next = locate(window, view, follow, ::current)?.target
                            if (next == null && current()) {
                                delay(320)
                                next = locate(window, view, follow, ::current)?.target
                            }
                        }
                        if (current() && next == null)
                            manual = screenState(window, view) == GameHealth.VERIFY
                    }
                }
                if (background && gesture.touched != null) {
                    // Allow the site's event loop to handle ACTION_UP before detaching.
                    delay(120)
                    if (view is ReceiverView) withTimeoutOrNull(2000L) {
                        while (current() && !pageReady(view)) delay(50)
                    }
                }
            }

            if (background) {
                // An outgoing Compose pane can still own the view for one frame.
                withTimeoutOrNull(1000L) {
                    while (valid() && (view.parent != null || view.isAttachedToWindow)) delay(32)
                }
                if (!valid() || view.parent != null || view.isAttachedToWindow) return RoomInspection(null, false)
                try {
                    withRoomDisplay(activity, view) { window ->
                        if (target.tab.state == TabLifecycle.Suspended) view.onResume()
                        if (view is ReceiverView) view.setPaneVisible(true)
                        scan(window)
                    }
                } finally { engine.finishRoomRender(id, view) }
            } else scan(activity.window)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // One lost renderer or unavailable display must not abort the remaining tabs.
        }
        return RoomInspection(gesture.touched, inspected || gesture.touched != null, manual, next)
    }

    private suspend fun screenState(window: Window, view: WebView): GameHealth {
        if (view !is ReceiverView) {
            val prompt = suspendCancellableCoroutine<Boolean?> { pending ->
                view.evaluateJavascript("""
                    (() => {
                      if (document.hidden || document.readyState !== 'complete') return null;
                      return Array.from(document.querySelectorAll(
                        'iframe[src^="https://challenges.cloudflare.com/"],.cf-turnstile,#challenge-form,#cf-challenge-running'
                      )).some(node => {
                        const r = node.getBoundingClientRect(), s = getComputedStyle(node);
                        return r.width > 10 && r.height > 10 && r.bottom > 0 && r.right > 0 &&
                          r.top < innerHeight && r.left < innerWidth && s.visibility === 'visible' && +s.opacity > 0;
                      });
                    })()
                """.trimIndent()) { result ->
                    if (pending.isActive) pending.resume(result?.toBooleanStrictOrNull())
                }
            }
            if (prompt == true) return GameHealth.VERIFY
            if (prompt == null) return GameHealth.UNKNOWN
        } else if (!pageReady(view)) return GameHealth.UNKNOWN
        return capture.withLock {
            val w = 144
            val h = 192
            val frame = windowFrame(window,view,Rect(0,0,view.width,view.height),w,h) ?: return@withLock GameHealth.UNKNOWN
            val pixels = IntArray(w*h)
            try { frame.getPixels(pixels,0,w,0,0,w,h) } finally { frame.recycle() }
            withContext(Dispatchers.Default) { GameHealth.sample(pixels,w,h) }
        }
    }

    // Only used after a human touch. A lost frame, blank, or broken page is
    // never interpreted as a completed check.
    suspend fun reviewState(id: String): GameHealth {
        val view = engine.roomResident(id) ?: return GameHealth.UNKNOWN
        val tab = engine.tab(id) ?: return GameHealth.UNKNOWN
        if (!engine.sameRoomTab(tab) || engine.selectedId != id || !engine.roomReady(id,view) ||
            !activity.hasWindowFocus()) return GameHealth.UNKNOWN
        return try {
            withTimeoutOrNull(1200L) { screenState(activity.window,view) } ?: GameHealth.UNKNOWN
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { GameHealth.UNKNOWN }
    }

    private suspend fun pageReady(view: WebView): Boolean = suspendCancellableCoroutine { pending ->
        val check = if (view is ReceiverView) "window.wutTab?.roomReady?.() === true"
            else "!document.hidden && document.readyState === 'complete'"
        view.evaluateJavascript(check) {
            if (pending.isActive) pending.resume(it == "true")
        }
    }

    private suspend fun action(window: Window, view: WebView, command: RoomCommand, opened: Boolean,
                               current: () -> Boolean, gesture: RoomGesture): RoomTarget? {
        val stable = stableRoomPoint(command, opened, current) { previous ->
            locate(window, view, command, current, previous)
        } ?: return null
        currentCoroutineContext().ensureActive()
        val down = SystemClock.uptimeMillis()
        // Coordinates are relative to the original WebView, before the pane's scale/translation.
        // Send to that child only, without switching focus or forwarding into Android chrome.
        fun touch(type: Int): Boolean {
            val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), type,
                stable.x * view.width, stable.y * view.height, 0)
            event.source = InputDevice.SOURCE_TOUCHSCREEN
            return try {
                if (view is WebsiteView) view.roomTouch(event) else view.onTouchEvent(event)
            } finally { event.recycle() }
        }
        gesture.beginTouch(stable.target)
        if (!touch(MotionEvent.ACTION_DOWN)) return null
        // Give the renderer a distinct press and release. A zero-duration
        // touch on a scaled WebView can be lost even when both calls succeed.
        var released = false
        try {
            delay(40)
            if (!current()) return null
            released = true
            if (!touch(MotionEvent.ACTION_UP)) return null
        } finally {
            if (!released) touch(MotionEvent.ACTION_CANCEL)
        }
        // Direct WebView input bypasses PaneFrame.dispatchTouchEvent. Repaint the
        // complete scaled page after the transition, just as for a finger tap.
        (view.parent as? PaneFrame)?.repaintSplit()
        return stable.target
    }

    private suspend fun probe(view: WebView, command: RoomCommand, point: RoomPoint?): JSONArray? {
        val script = "$probeScript('${command.name}',${view is ReceiverView},${point?.x},${point?.y})"
        val result = suspendCancellableCoroutine<String?> { pending ->
            view.evaluateJavascript(script) { if (pending.isActive) pending.resume(it) }
        }
        return if (result == null || result.length > 200 || !result.startsWith("[")) null else JSONArray(result)
    }

    private suspend fun locate(window: Window, view: WebView, command: RoomCommand, current: () -> Boolean,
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
            val hardware = windowFrame(window, view, crop, width, height) ?: return@withLock null
            try { recognize(hardware, command) } finally { hardware.recycle() }
        } ?: return null
        // An unnamed HTML icon only permits the visual envelope check, never a dialog tap.
        if (data.length() > 5 && data.getString(5) != hit.target.name) return null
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

    private suspend fun windowFrame(window: Window, view: WebView, crop: Rect, width: Int, height: Int): Bitmap? {
        val pos = IntArray(2)
        view.getLocationInWindow(pos)
        val src = Rect(pos[0]+(crop.left*view.scaleX).roundToInt(), pos[1]+(crop.top*view.scaleY).roundToInt(),
            pos[0]+(crop.right*view.scaleX).roundToInt(), pos[1]+(crop.bottom*view.scaleY).roundToInt())
        val decor = window.decorView
        if (view.rootView !== decor) return null
        if (!Rect(0,0,decor.width,decor.height).contains(src) || src.width()<140 || src.height()<140) return null
        return suspendCancellableCoroutine { pending ->
            val frame = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            PixelCopy.request(window,src,frame,{ status ->
                if (pending.isActive && status == PixelCopy.SUCCESS) pending.resume(frame)
                else {
                    frame.recycle()
                    if (pending.isActive) pending.resume(null)
                }
            }, Handler(Looper.getMainLooper()))
        }
    }
}
