package dev.wut.browser.ui

import android.os.SystemClock
import android.view.MotionEvent
import android.webkit.WebView
import kotlin.coroutines.resume
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import org.json.JSONTokener

/** An explicit input target. No system clipboard, native shortcuts or global screen events. */
internal class RemoteViewInput(private val view: WebView, private val current: () -> Boolean) {
    private var downAt = 0L

    private suspend fun evaluate(script: String) = suspendCancellableCoroutine { continuation ->
        view.evaluateJavascript(script) { result ->
            if (continuation.isActive) continuation.resume(result)
        }
    }

    suspend fun input(c: JSONObject): JSONObject {
        check(current())
        val result = JSONObject().put("ok", true)
        when (val op = c.getString("op")) {
            "game" -> {
                val type = c.getString("type")
                if (type == "key") {
                    if (c.optBoolean("down")) return input(JSONObject().put("op", "key").put("key", c.getString("key")))
                    return result
                }
                require(type in setOf("tap", "up", "down", "move"))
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
                require(c.optString("text").length <= 32768 && c.optString("key").length <= 32)
                if (c.optBoolean("ctrl") || c.optBoolean("alt")) return result.put("ok", false)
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
        if (result.optBoolean("ok") && (c.optString("op") != "game" || result.has("focus"))) {
            val caret = runCatching { JSONObject(evaluate("window.WutEditor?.preview(undefined,true)")) }.getOrNull()
            if (caret?.optBoolean("masked") == true) result.put("caret", JSONObject().put("masked", true))
            else if (caret != null) {
                val length = caret.optInt("length", -1)
                val start = caret.optInt("start", -1)
                val end = caret.optInt("end", -1)
                if (start in 0..end && end in 0..length && length <= 4096) {
                    result.put("caret", JSONObject().put("length", length).put("start", start).put("end", end))
                }
            }
        }
        return result
    }
}
