package dev.wut.browser.engine

import kotlin.math.abs

internal enum class GameHealth {
    NORMAL, VERIFY, STRIPES, BLANK, UNRESPONSIVE, OFFLINE, UNKNOWN;

    /** Small, transient samples only. A static lobby is healthy unless we also see a fault. */
    companion object {
        fun sample(pixels: IntArray, width: Int, height: Int): GameHealth {
            if (width !in 32..512 || height !in 32..512 || pixels.size != width * height) return UNKNOWN
            val gray = IntArray(pixels.size) { index ->
                val p = pixels[index]
                ((p shr 16 and 255) + 2 * (p shr 8 and 255) + (p and 255)) / 4
            }
            val inner = gray.sliceArray((height / 10 * width) until (height * 9 / 10 * width))
            if (inner.count { it < 12 } > inner.size * .985 ||
                inner.count { it > 245 } > inner.size * .985) return BLANK

            // A long contrast edge is common in menus. Require a series of
            // such edges across most of a frame before reporting corruption.
            fun bands(lines: Int, length: Int, step: Int, across: Int): Boolean {
                var edges = 0
                for (line in 1 until lines) {
                    var strong = 0
                    for (offset in 0 until length) {
                        val i = line * step + offset * across
                        if (abs(gray[i] - gray[i-step]) >= 46) strong++
                    }
                    if (strong > length * .78) edges++
                }
                return edges >= maxOf(10, lines / 9)
            }
            if (bands(height,width,width,1) || bands(width,height,1,width)) return STRIPES
            // A possible manual verification card on a remote image. No
            // coordinates leave the classifier and it can never dispatch input.
            fun portion(row: Int, from: Int, to: Int, bright: Boolean): Boolean {
                var count = 0
                for (x in from until to) {
                    val shade = gray[row * width + x]
                    if (if (bright) shade > 228 else shade in 24..88) count++
                }
                return count > (to - from) * .74
            }
            var card = 0
            var amber = 0
            for (y in height / 5 until 4 * height / 5) {
                val dark = portion(y,width/8,width*7/8,false)
                if (dark && portion(y,0,width/16,true) && portion(y,width*15/16,width,true)) {
                    card++
                    for (x in width * 2 / 3 until width * 9 / 10) {
                        val p = pixels[y*width+x]
                        if ((p shr 16 and 255) > 202 && (p shr 8 and 255) in 95..212 && (p and 255) < 103) amber++
                    }
                } else {
                    if (card >= height/18 && amber >= 3) return VERIFY
                    card = 0
                    amber = 0
                }
            }
            return NORMAL
        }

        fun confirm(first: GameHealth, second: GameHealth): GameHealth =
            if (first == second) first else UNKNOWN
    }
}
