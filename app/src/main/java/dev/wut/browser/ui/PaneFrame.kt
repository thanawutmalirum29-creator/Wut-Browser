package dev.wut.browser.ui

import android.content.Context
import android.widget.FrameLayout
import kotlin.math.roundToInt

/**
 * Keep the virtual page at the aspect ratio of its own slot. The shorter edge
 * of a small tile gets a phone-sized viewport. Android maps all pointers back
 * through the same transform. No clipping, stretch or fixed phone-shaped bars.
 */
internal class PaneFrame(context: Context) : FrameLayout(context) {
    var enlarged = false
    var split = false
        set(value) {
            if (field == value) return
            field = value
            requestLayout()
        }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        val height = MeasureSpec.getSize(heightMeasureSpec)
        if (!split || childCount == 0 || width == 0 || height == 0) {
            super.onMeasure(widthMeasureSpec, heightMeasureSpec)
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
        page.scaleX = if (w > 0) width.toFloat() / w else 1f
        page.scaleY = if (h > 0) height.toFloat() / h else 1f
        page.translationX = 0f
        page.translationY = 0f
        page.layout(0, 0, w, h)
    }
}
