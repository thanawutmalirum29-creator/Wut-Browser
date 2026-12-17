package dev.wut.browser.engine

import android.app.Activity
import android.app.Presentation
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.webkit.WebView
import android.widget.FrameLayout

/**
 * A detached WebView has no compositor and a Cloud receiver no longer polls for frames.
 * Temporarily render that same view on a private, non-interactive display. Its pixels
 * must never be sampled from the selected tab's window, even during a layout change.
 */
internal suspend fun <T> withRoomDisplay(activity: Activity, view: WebView, use: suspend (Window) -> T): T {
    check(view.parent == null && !view.isAttachedToWindow)
    val width = view.width.takeIf { it > 0 } ?: activity.window.decorView.width
    val height = view.height.takeIf { it > 0 } ?: activity.window.decorView.height
    val sink = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
    try {
        sink.setOnImageAvailableListener({ it.acquireLatestImage()?.close() }, Handler(Looper.getMainLooper()))
        val display = checkNotNull(activity.getSystemService(DisplayManager::class.java).createVirtualDisplay(
            "Wut room", width, height, activity.resources.displayMetrics.densityDpi, sink.surface,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION))
        try {
            val presentation = Presentation(activity, display.display, android.R.style.Theme_Material_NoActionBar_Fullscreen)
            val window = requireNotNull(presentation.window)
            window.addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
            window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN)
            presentation.setCancelable(false)
            val frame = FrameLayout(presentation.context)
            presentation.setContentView(frame)
            val sx = view.scaleX
            val sy = view.scaleY
            val tx = view.translationX
            val ty = view.translationY
            try {
                view.scaleX = 1f
                view.scaleY = 1f
                view.translationX = 0f
                view.translationY = 0f
                frame.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
                frame.addView(view, FrameLayout.LayoutParams(-1, -1))
                presentation.show()
                return use(window)
            } finally {
                if (view.parent === frame) {
                    frame.removeView(view)
                    view.scaleX = sx
                    view.scaleY = sy
                    view.translationX = tx
                    view.translationY = ty
                }
                presentation.dismiss()
            }
        } finally { display.release() }
    } finally {
        sink.setOnImageAvailableListener(null, null)
        sink.close()
    }
}
