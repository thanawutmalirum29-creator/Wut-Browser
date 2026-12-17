package dev.wut.browser.core

import java.net.URI
import kotlin.math.abs
import kotlin.math.sqrt

/** One gesture authorizes only one action per open game tab. No pending action survives the gesture. */
enum class RoomCommand { INVITE, START, CONTINUE, REPLAY }
enum class RoomTarget { ENVELOPE, JOIN, START, CONTINUE, REPLAY }
data class RoomPoint(val target: RoomTarget, val x: Float, val y: Float) {
    fun agrees(other: RoomPoint?) = target == other?.target && abs(x - other.x) < .018f && abs(y - other.y) < .018f
}

object RoomControls {
    fun allowed(url: String?): Boolean = runCatching {
        val uri = URI(requireNotNull(url))
        uri.scheme.equals("https", true) && uri.rawUserInfo == null && uri.port in setOf(-1, 443) &&
            uri.host?.lowercase() in setOf("wolvesville.com", "www.wolvesville.com")
    }.getOrDefault(false)

    /** Snapshot by immutable tab identity. A profile number may be reused while a tap is in flight. */
    fun targets(tabs: Iterable<BrowserTab>): List<BrowserTab> =
        tabs.filter { it.openerTabId == null && allowed(it.url) }.distinctBy { it.id }

    fun accepts(command: RoomCommand, target: RoomTarget, opened: Boolean) = when {
        opened -> command == RoomCommand.INVITE && target == RoomTarget.JOIN
        command == RoomCommand.CONTINUE -> target == RoomTarget.CONTINUE
        command == RoomCommand.REPLAY -> target == RoomTarget.REPLAY
        command == RoomCommand.START -> target == RoomTarget.START
        else -> target == RoomTarget.ENVELOPE || target == RoomTarget.JOIN
    }
}

/**
 * Offline visual fallback for a game canvas or a Cloud frame. Coordinates are always
 * relative to this one frame. Only compact ink-density descriptors are bundled.
 * A different language, ambiguous button, dimmed screen or new layout can yield no hit.
 */
object RoomVision {
    private const val WHITE = 1
    private const val ROSE = 2
    private const val DARK = 3
    private const val CONTINUE = "007300000195000000000000000000050000155134032368323230152053035500320250d6f48b78588a47b580e6d47d3d556cad0a9db9c404a8548a40b580a3f00858a8886f1c3fdac404a8a4ddd0ecd2b0f008505b6aaf4f1fd2a40482d493d0d3f3b0f00850894d2f0df8"
    private const val REPLAY = "00000000000000000060000000000000000088000000000003300000031000000023000000003300000600000a9000003b80000000be000000009a0076b58281992807847595b48272b8288089388446934993b2d74a09b1ebb55b84915b3d95a69fa44eab8988e4964919b2f7b85b69c67b4994e69085adb94988e8864ed6a5d3b8d868d5ce3694a090939a"
    private const val START = "00009000000000000000000230000000000000000002878000000000000000083a893a384850a8a0690bb5fc70a4a5a72c5c52f0fd007d2dac5aa0f0a58f7fa20773c4d35a0d0a3da5f"
    private const val JOIN = "000000d5000000000000000003005503035401564255003000b39cd6d4b9f49fb348e91d57df48ff2f400e5aff8008c0b88fc805d4f300e500cb00aa3efcb6406ffa000a3006400874a59c"
    private const val INVITATION = "0000000000220000009a600000000062000001572000004c10000008a9b39c1b38b84aa8390c2b4b2c1fd9b3093d37993b3d390c1aad1c5f806206264599173894065638495a0000000000000008a10000000000"
    private const val SEAL = "5bbbbefffbbba48ffffffffffffa8fffff744ffffacffffd0008fffdbffff60000dfffbfff600000dfff7ffe544204fff905fffffeafff50003affffffa10000007ecbf70000"

    private data class Box(val l: Int, val t: Int, val r: Int, val b: Int) {
        val w get() = r - l + 1
        val h get() = b - t + 1
        val aspect get() = w.toFloat() / h
        fun part(x: Float, y: Float, xx: Float, yy: Float) =
            Box(l + (w*x).toInt(), t + (h*y).toInt(), l + (w*xx).toInt(), t + (h*yy).toInt())
    }

    fun find(pixels: IntArray, width: Int, height: Int, command: RoomCommand): RoomPoint? {
        if (width !in 160..1440 || height !in 160..1440 || width*height != pixels.size) return null
        val ink = ByteArray(pixels.size)
        for (i in pixels.indices) {
            val p = pixels[i]
            val r = p ushr 16 and 255
            val g = p ushr 8 and 255
            val b = p and 255
            ink[i] = when {
                p ushr 24 < 200 -> 0
                minOf(r,g,b) > 224 -> WHITE
                r >= 157 && r-g > 51 && b-g > 9 && r-b > 25 -> ROSE
                // In a scaled waiting room the thin invite outline can blend into
                // the dark background. Never use this color for a Join decision.
                command == RoomCommand.START && r >= 110 && r-g > 52 && b-g > 9 && r-b > 25 -> ROSE
                maxOf(r,g,b) < 145 -> DARK
                else -> 0
            }.toByte()
        }
        return Frame(ink, pixels, width, height).locate(command)
    }

    private class Frame(val ink: ByteArray, val pixels: IntArray, val width: Int, val height: Int) {
        fun locate(command: RoomCommand): RoomPoint? {
            val white = mutableListOf<Box>()
            val pink = mutableListOf<Box>()
            val seen = BooleanArray(ink.size)
            val queue = IntArray(ink.size)
            // Flood fill only the two foreground colors. Never guess a fixed touch position.
            for (i in ink.indices) {
                val color = ink[i].toInt()
                if (seen[i] || color != WHITE && color != ROSE) continue
                var n = 1
                var head = 0
                queue[0] = i
                seen[i] = true
                var l = i % width
                var r = l
                val t = i / width
                var b = t
                while (head < n) {
                    val k = queue[head++]
                    val x = k % width
                    l = minOf(x,l)
                    r = maxOf(x,r)
                    b = maxOf(k / width,b)
                    if (x > 0 && !seen[k-1] && ink[k-1] == ink[i]) { seen[k-1] = true; queue[n++] = k-1 }
                    if (x+1 < width && !seen[k+1] && ink[k+1] == ink[i]) { seen[k+1] = true; queue[n++] = k+1 }
                    if (k >= width && !seen[k-width] && ink[k-width] == ink[i]) { seen[k-width] = true; queue[n++] = k-width }
                    if (k+width < ink.size && !seen[k+width] && ink[k+width] == ink[i]) { seen[k+width] = true; queue[n++] = k+width }
                }
                if (r-l < 13 || b-t < 9 || n < 60) continue
                val box = Box(l,t,r,b)
                if (color == WHITE && n > box.w*box.h*.57f) white.add(box)
                if (color == ROSE) pink.add(box)
                if (white.size + pink.size > 160) return null
            }
            val dialogs = white.filter { it.w > width*.53 && it.h > height*.105 && it.t < height*.72 && it.b > height*.25 }
            // A tall phone can show the bottom chat panel and the result above
            // it together. Any other large card still blocks all result taps.
            val chat = dialogs.singleOrNull()?.takeIf {
                command == RoomCommand.CONTINUE && it.w > width*.94f &&
                    it.b > height*.97f && it.t > height*.53f
            }
            if (dialogs.isNotEmpty() && chat == null) {
                val card = dialogs.singleOrNull() ?: return null
                if (command != RoomCommand.INVITE || card.aspect !in 1.5f..4.4f) return null
                val heading = bounds(card.part(.018f,.04f,.60f,.31f), DARK) ?: return null
                val join = bounds(card.part(.745f,.68f,.992f,.99f), ROSE) ?: return null
                val cancel = bounds(card.part(.35f,.68f,.734f,.99f), ROSE) ?: return null
                // At low resolutions the tone marks can disappear. Require the
                // relative widths of both labels as well as their ink patterns.
                val aligned = heading.w.toFloat()/card.w in 0.21f..0.40f &&
                    join.w.toFloat()/card.w in 0.14f..0.24f && abs(cancel.h - join.h) <= 3
                val small = aligned && (card.w < 232 || join.w < 50)
                val headingRange = if (small) 3.4f..7.4f else 3.6f..6.4f
                val joinRange = if (small) 3.25f..5.6f else 3.55f..5.3f
                if (heading.aspect !in headingRange || join.aspect !in joinRange ||
                    abs(cancel.t-join.t) > join.h*.42f || cancel.w.toFloat() !in join.w*.52f..join.w*1.2f ||
                    !matches(heading, DARK, INVITATION, 28, .26, small) ||
                    !matches(join, ROSE, JOIN, 25, .28, coarseLimit = when {
                        small -> .28
                        aligned -> .22
                        else -> 0.0
                    })) return null
                return point(join, RoomTarget.JOIN)
            }
            if (command == RoomCommand.CONTINUE || command == RoomCommand.REPLAY) {
                val replay = command == RoomCommand.REPLAY
                val action = white.singleOrNull { button ->
                    if (button.aspect !in 3.45f..4.8f || button.w < 74 || button.t < height*.43f ||
                        button.w > width*.80f) return@singleOrNull false
                    if (replay) {
                        val label = bounds(button.part(.17f,.10f,.98f,.92f), DARK) ?: return@singleOrNull false
                        button.b > height*.76f && hasReplayIcon(button) &&
                            label.w.toFloat() in button.w*.63f..button.w*.86f &&
                            matches(label, DARK, REPLAY, 40, .265, small = label.w < 96)
                    } else {
                        val label = bounds(button.part(.05f,.08f,.95f,.92f), DARK) ?: return@singleOrNull false
                        if (chat != null && button.b >= chat.t) return@singleOrNull false
                        val compact = chat != null && label.aspect in 8f..13f &&
                            label.w.toFloat() in button.w*.50f..button.w*.59f
                        abs(button.l+button.r-width) < width*.16f &&
                            label.w.toFloat() in button.w*.44f..button.w*.65f &&
                            abs(label.l+label.r-button.l-button.r) < button.w*.12f &&
                            matches(label, DARK, CONTINUE, 36, .26,
                                coarseLimit = if (compact) .24 else if (label.w < 86) .26 else 0.0,
                                compressed = compact)
                    }
                } ?: return null
                return point(action, if (replay) RoomTarget.REPLAY else RoomTarget.CONTINUE)
            }
            if (command == RoomCommand.START) {
                val button = white.singleOrNull { box ->
                    if (box.aspect !in 1.58f..2.25f || box.l < width*.50f || box.t < height*.42f ||
                        box.w < 39 || box.w > width*.36f) return@singleOrNull false
                    val label = bounds(box.part(.065f,.13f,.935f,.87f), DARK) ?: return@singleOrNull false
                    // Downscaling can erase isolated Thai tone marks. In a compact
                    // pane require the expected label width and adjacent invite button.
                    val small = label.w < 36 && label.w.toFloat() in box.w*.51f..box.w*.62f
                    val compressed = label.aspect in 3.5f..4.9f && label.w.toFloat() in box.w*.51f..box.w*.62f &&
                        box.l > width*.70f && box.t > height*.65f && box.aspect in 1.75f..2.08f
                    val startLabel = if (small && label.aspect > 3.5f) {
                        val expected = (label.w + 1) / 3
                        label.copy(t = maxOf(box.t, label.b + 1 - minOf(expected, label.h + 3)))
                    } else label
                    label.w.toFloat() in box.w*.43f..box.w*.70f &&
                        abs(label.l+label.r-box.l-box.r) < box.w*.14f &&
                        pink.any { it.r < box.l && it.aspect in 1.08f..2.1f &&
                            abs(it.t-box.t) < box.h*.27 && abs(it.h-box.h) < box.h*.30 } &&
                        ((startLabel.aspect in 2.34f..3.5f && matches(startLabel, DARK, START, 21, .26, small)) ||
                            (compressed && matches(label, DARK, START, 21, .26, small = true, compressed = true)))
                } ?: return null
                return point(button, RoomTarget.START)
            }
            val envelope = pink.singleOrNull { seal ->
                if (seal.w >= width*.24f || seal.aspect !in 1.17f..1.66f ||
                    seal.l >= width*.27f || seal.t <= height*.27f ||
                    fill(seal.part(-.05f,1.03f,1.05f,1.42f), WHITE) <= .75f) return@singleOrNull false
                // PixelCopy can enlarge a small pane. Check the two white folds
                // beside the tapered tip before trusting a coarser seal match.
                val folds = fill(seal.part(.02f,.85f,.15f,.99f), WHITE) > .5f &&
                    fill(seal.part(.85f,.85f,.98f,.99f), WHITE) > .5f
                val dark = fill(seal.part(.31f,.22f,.73f,.75f), DARK)
                val minDark = if (folds && seal.w < 28) .32f else .40f
                if (dark <= minDark || (seal.w < 18 && !folds)) return@singleOrNull false
                matches(seal, ROSE, SEAL, 14, .24, coarseLimit = if (seal.w < 42 || folds) .21 else 0.0)
            } ?: return null
            return point(envelope, RoomTarget.ENVELOPE)
        }

        // Scaling can blend a thin pink outline into its white button. Only allow
        // muted ink in the replay icon slot, never in the envelope or Join text.
        private fun hasReplayIcon(button: Box): Boolean {
            val slot = button.part(.01f,.10f,.16f,.90f)
            if ((bounds(slot, ROSE)?.h ?: 0) > button.h * .2f) return true
            var count = 0
            var left = slot.r
            var right = slot.l
            var top = slot.b
            var bottom = slot.t
            for (y in slot.t..slot.b) for (x in slot.l..slot.r) {
                val p = pixels[y*width+x]
                val r = p ushr 16 and 255
                val g = p ushr 8 and 255
                val b = p and 255
                if (p ushr 24 < 200 || r < 157 || r-g < 20 || b-g < 2 || r-b < 9) continue
                left = minOf(left,x); right = maxOf(right,x)
                top = minOf(top,y); bottom = maxOf(bottom,y)
                count++
            }
            return count >= maxOf(6, slot.w*slot.h/30) &&
                bottom-top+1 > button.h*.25f && right-left+1 > button.h*.18f &&
                abs(top+bottom-button.t-button.b) < button.h*.35f
        }

        private fun point(box: Box, target: RoomTarget) =
            RoomPoint(target,(box.l+box.r+1)*.5f/width,(box.t+box.b+1)*.5f/height)

        private fun bounds(region: Box, color: Int): Box? {
            var l = width
            var r = -1
            var t = height
            var b = -1
            for (y in region.t..region.b) for (x in region.l..region.r) {
                if (ink[y*width+x].toInt() == color) {
                    l = minOf(x,l); r = maxOf(x,r); t = minOf(y,t); b = maxOf(y,b)
                }
            }
            return if (r < l) null else Box(l,t,r,b)
        }

        private fun fill(box: Box, color: Int): Float {
            if (box.l < 0 || box.t < 0 || box.r >= width || box.b >= height) return 0f
            var n = 0
            for (y in box.t..box.b) for (x in box.l..box.r) if (ink[y*width+x].toInt() == color) n++
            return n.toFloat() / (box.w*box.h)
        }

        private fun matches(box: Box, color: Int, template: String, cols: Int, limit: Double,
                            small: Boolean = false, coarseLimit: Double = if (small) limit else 0.0,
                            compressed: Boolean = false): Boolean {
            val rows = template.length / cols
            if (box.w < cols || box.h < (if (compressed) (rows + 1) / 2 else rows)) return false
            var diff = 0.0
            if (box.h >= rows) for (k in template.indices) {
                val x = k % cols
                val y = k / cols
                fun edge(index: Int, span: Int, cells: Int) = (index*span+cells-1)/cells
                val area = Box(box.l+edge(x,box.w,cols),box.t+edge(y,box.h,rows),
                    box.l+edge(x+1,box.w,cols)-1,box.t+edge(y+1,box.h,rows)-1)
                val d = fill(area,color) - template[k].digitToInt(16)/15.0
                diff += d*d
            }
            if (box.h >= rows && sqrt(diff/template.length) < limit) return true
            // Several source pixels can collapse into a single pixel in a small
            // pane. Compare ink density in pairs of adjacent cells, preserving
            // the independent heading, cancel, seal and hit-test checks.
            if (coarseLimit == 0.0) return false
            var error = 0.0
            var count = 0
            for (y in 0 until rows step 2) for (x in 0 until cols step 2) {
                val endX = minOf(x + 2, cols)
                val endY = minOf(y + 2, rows)
                val area = Box(box.l + x*box.w/cols, box.t + y*box.h/rows,
                    box.l + endX*box.w/cols - 1, box.t + endY*box.h/rows - 1)
                var total = 0
                for (v in y until endY) for (u in x until endX) total += template[v*cols+u].digitToInt(16)
                val delta = fill(area, color) - total / (15.0 * (endX - x) * (endY - y))
                error += delta * delta
                count++
            }
            return sqrt(error/count) < coarseLimit
        }
    }
}
