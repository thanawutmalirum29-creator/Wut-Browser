package dev.wut.browser.ui

import android.content.Context
import android.view.MotionEvent
import android.widget.FrameLayout
import dev.wut.browser.host.HostViewport
import kotlin.math.roundToInt

/**
 * Local games use the same logical phone size as Cloud. Android maps touches
 * through the inverse scale. Ordinary pages can still follow their own slot.
 */
internal class PaneFrame(context: Context) : FrameLayout(context) {
    var enlarged = false
    var gameSize: HostViewport? = null
        set(value) {
            if (field == value) return
            field = value
            requestLayout()
        }
    // Command scans last only a few frames. Keep the last laid-out page dimensions
    // so an automatic enlargement never makes a game rebuild its canvas twice.
    var scanning = false
        set(value) {
            if (field == value) return
            field = value
            requestLayout()
        }
    var split = false
        set(value) {
            if (field == value) return
            field = value
            requestLayout()
        }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        val height = MeasureSpec.getSize(heightMeasureSpec)
        val game = gameSize
        if (game != null && childCount > 0) {
            fun dp(size: Int) = MeasureSpec.makeMeasureSpec((size * resources.displayMetrics.density).roundToInt(), MeasureSpec.EXACTLY)
            getChildAt(0).measure(dp(game.width), dp(game.height))
            setMeasuredDimension(width, height)
            return
        }
        if (!split || childCount == 0 || width == 0 || height == 0) {
            super.onMeasure(widthMeasureSpec, heightMeasureSpec)
            return
        }
        val page = getChildAt(0)
        if (scanning && page.width > 0 && page.height > 0) {
            page.measure(MeasureSpec.makeMeasureSpec(page.width, MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(page.height, MeasureSpec.EXACTLY))
            setMeasuredDimension(width, height)
            return
        }
        val density = resources.displayMetrics.density
        // Bound the long edge on very thin splits so the compositor stays small.
        val factor = minOf(360f * density / minOf(width, height),
            1120f * density / maxOf(width, height)).coerceAtLeast(1f)
        fun exact(size: Int) = MeasureSpec.makeMeasureSpec((size * factor).roundToInt(), MeasureSpec.EXACTLY)
        getChildAt(0).measure(exact(width), exact(height))
        setMeasuredDimension(width, height)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        val page = getChildAt(0) ?: return
        val w = page.measuredWidth
        val h = page.measuredHeight
        page.pivotX = 0f
        page.pivotY = 0f
        val sx = if (w > 0) width.toFloat() / w else 1f
        val sy = if (h > 0) height.toFloat() / h else 1f
        val fit = gameSize != null || (scanning && split)
        page.scaleX = if (fit) minOf(sx, sy) else sx
        page.scaleY = if (fit) minOf(sx, sy) else sy
        page.translationX = if (fit) (width - w * page.scaleX) / 2f else 0f
        page.translationY = if (fit) (height - h * page.scaleY) / 2f else 0f
        page.layout(0, 0, w, h)
        if (changed && split) repaintSplit()
    }

    // Invalidate the whole transformed child after a move or popup animation.
    // Coalesce repeated input and never keep a timer running on an idle grid.
    private val repaint = Runnable {
        if (split && isAttachedToWindow) {
            getChildAt(0)?.invalidate()
            invalidate()
        }
    }

    private fun repaintSplit() {
        removeCallbacks(repaint)
        getChildAt(0)?.postInvalidateOnAnimation()
        postDelayed(repaint, 320L)
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        val handled = super.dispatchTouchEvent(event)
        if (split && handled && event.actionMasked == MotionEvent.ACTION_UP) repaintSplit()
        return handled
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(repaint)
        super.onDetachedFromWindow()
    }
}
