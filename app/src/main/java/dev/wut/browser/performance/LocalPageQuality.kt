package dev.wut.browser.performance

import android.net.Uri
import android.webkit.WebMessage
import android.webkit.WebView
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.wut.browser.core.DrawingRequest
import dev.wut.browser.core.UrlPolicy
import org.json.JSONObject

/** A website opts in via a document meta tag. There is no JS interface to Android,
 * no reading of game data, and no modification of third-party timers or graphics APIs. */
internal class LocalPageQuality {
    var optedIn by mutableStateOf<Boolean?>(null)
        private set
    private var generation = 0
    private var sent: DrawingRequest? = null
    private var pending: DrawingRequest? = null
    private var checking = false

    fun reset() {
        generation++
        optedIn = null
        sent = null
        pending = null
        checking = false
    }

    fun request(view: WebView, request: DrawingRequest) {
        pending = request
        if (checking || optedIn == false || sent == request) return
        // Original is silent unless it needs to reverse an earlier request.
        if (sent == null && request == DrawingRequest(0, 0, false, false)) return
        val origin = UrlPolicy.origin(view.url ?: return) ?: return
        if (optedIn == true) return send(view, origin, request)
        val current = generation
        checking = true
        view.evaluateJavascript("""Boolean(document.querySelector('meta[name="wut-local-performance"][content="1"]'))""") { result ->
            if (current != generation) return@evaluateJavascript
            checking = false
            if (view.url?.let(UrlPolicy::origin) != origin) return@evaluateJavascript
            optedIn = result == "true"
            if (optedIn == true) pending?.let { send(view, origin, it) }
        }
    }

    private fun send(view: WebView, origin: String, request: DrawingRequest) {
        val data = JSONObject().put("type", "wut-local-performance").put("schema", 1)
            .put("height", request.height).put("fps", request.fps)
            .put("reduceEffects", request.reduceEffects).put("saveData", request.saveData)
        view.postWebMessage(WebMessage(data.toString()), Uri.parse(origin))
        sent = request
    }
}
