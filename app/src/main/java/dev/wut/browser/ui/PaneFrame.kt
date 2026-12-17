package dev.wut.browser.ui

import android.content.Context
import android.content.res.Configuration
import android.widget.FrameLayout
import kotlin.math.roundToInt

/**
 * A split changes the presentation scale, never the website's layout width.
 * Android inverts the child's view matrix for all pointers, including multi-touch.
 * Keep headers and split handles outside the scaled view.
 */
internal class PaneFrame(context: Context) : FrameLayout(context) {
    // Set by the grid only for the pane receiving the full available area.
    var enlarged = false
    var split = false
        set(value) {
            if (field == value) return
            field = value
            requestLayout()
        }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        if (!split || childCount == 0) {
            super.onMeasure(widthMeasureSpec, heightMeasureSpec)
            return
        }
        val landscape = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        val density = resources.displayMetrics.density
        fun exact(dp: Int) = MeasureSpec.makeMeasureSpec((dp * density).roundToInt(), MeasureSpec.EXACTLY)
        getChildAt(0).measure(exact(if (landscape) 800 else 360), exact(if (landscape) 360 else 800))
        setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        val page = getChildAt(0) ?: return
        val w = page.measuredWidth
        val h = page.measuredHeight
        val scale = if (split && w > 0 && h > 0) minOf(width.toFloat() / w, height.toFloat() / h) else 1f
        page.pivotX = 0f
        page.pivotY = 0f
        page.scaleX = scale
        page.scaleY = scale
        page.translationX = if (split) (width - w * scale) / 2f else 0f
        page.translationY = if (split) (height - h * scale) / 2f else 0f
        page.layout(0, 0, w, h)
    }
}
