package dev.wut.browser.fixtures

import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.Configurator
import org.json.JSONObject

private const val STEPS = 24
private const val STEP_MS = 21L
private const val HOLD_MS = 120L

/** Scroll the observed panel by touch. Callers still have to prove the target is visible. */
internal fun swipePanel(screenX: Int, fromY: Int, toY: Int, gesture: JSONObject): Boolean {
    // UiDevice.swipe uses synchronous injection and sleeps 5 ms after every step.
    // On software rendering, 100 round trips took ~30 s per swipe. Keep at least
    // the same 500 ms motion on fast devices and stop at the endpoint before UP.
    val config = Configurator.getInstance()
    val automation = requireNotNull(InstrumentationRegistry.getInstrumentation().getUiAutomation(config.uiAutomationFlags))
    val pointer = MotionEvent.PointerProperties().apply {
        id = 0
        toolType = config.toolType
    }
    val position = MotionEvent.PointerCoords().apply {
        x = screenX.toFloat()
        y = fromY.toFloat()
        pressure = 1f
        size = 1f
    }
    gesture.put("x", screenX).put("fromY", fromY).put("toY", toY)
        .put("swipeSteps", STEPS).put("stepDelayMs", STEP_MS).put("endHoldMs", HOLD_MS)
    val started = SystemClock.uptimeMillis()
    fun send(action: Int): Boolean {
        val event = MotionEvent.obtain(started, SystemClock.uptimeMillis(), action, 1,
            arrayOf(pointer), arrayOf(position), 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
        return try { automation.injectInputEvent(event, true) } finally { event.recycle() }
    }
    var released = false
    try {
        if (!send(MotionEvent.ACTION_DOWN)) return false
        for (step in 1..STEPS) {
            SystemClock.sleep(STEP_MS)
            position.y = (fromY + (toY - fromY) * step / STEPS).toFloat()
            if (!send(MotionEvent.ACTION_MOVE)) return false
        }
        // A stationary sample after the velocity tracking window avoids a fling
        // past the next label. Never replay a rejected gesture.
        SystemClock.sleep(HOLD_MS)
        if (!send(MotionEvent.ACTION_MOVE)) return false
        released = send(MotionEvent.ACTION_UP)
        return released
    } finally {
        if (!released) gesture.put("cancelDelivered", runCatching { send(MotionEvent.ACTION_CANCEL) }.getOrDefault(false))
        gesture.put("swipeDelivered", released).put("injectionElapsedMs", SystemClock.uptimeMillis() - started)
    }
}
