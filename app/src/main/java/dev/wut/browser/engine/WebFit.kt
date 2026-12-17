package dev.wut.browser.engine

import android.webkit.WebSettings
import android.webkit.WebView
import dev.wut.browser.core.RoomControls

internal fun WebSettings.lockPageZoom() {
    setSupportZoom(false)
    builtInZoomControls = false
    displayZoomControls = false
}

/** Repair a restored or focus-induced visual zoom without reloading a game.
 * The visual viewport ratio excludes density and the parent pane's scale.
 * Let wide, non-game documents retain their normal overview below 1x.
 */
internal fun WebView.restorePageFit() {
    val page = url ?: return
    if (!isAttachedToWindow) return
    val game = RoomControls.allowed(page)
    val script = if (game) """
        (() => {
          if (!['https://www.wolvesville.com','https://wolvesville.com'].includes(location.origin)) return 1;
          const head = document.head;
          if (head) {
            let el = head.querySelector('meta[name="viewport" i]');
            if (!el) { el = document.createElement('meta'); el.name = 'viewport'; head.append(el); }
            const fit = 'width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover';
            if (el.content !== fit) { el.content = fit; return 1; }
          }
          return window.visualViewport?.scale || 1;
        })()
    """ else "window.visualViewport?.scale || 1"
    evaluateJavascript(script) { raw ->
        val zoom = raw?.toFloatOrNull() ?: return@evaluateJavascript
        if (isAttachedToWindow && url == page && zoom.isFinite() &&
            (zoom > 1.01f || game && zoom in 0.01f..0.989f)) {
            zoomBy((1f / zoom).coerceIn(0.02f, 50f))
        }
    }
}

internal fun WebView.fitOnResize() {
    settings.lockPageZoom()
    val reset = Runnable { restorePageFit() }
    addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob ->
        if (r-l != or-ol || b-t != ob-ot) {
            removeCallbacks(reset)
            postDelayed(reset, 100L)
        }
    }
}
