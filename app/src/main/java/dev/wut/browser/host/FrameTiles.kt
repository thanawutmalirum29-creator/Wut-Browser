package dev.wut.browser.host

import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.Base64
import org.json.JSONObject

/**
 * One page-local fingerprint per output tile. Never persist source pixels. At
 * 720p the retained map is 40 × 23 × 32 bytes, independent of the JPEG size.
 */
internal class FrameTiles private constructor(
    private val width: Int,
    private val height: Int,
    private val quality: Int,
    private val signatures: ByteArray,
    val hash: String,
) {
    companion object {
        private const val TILE = 32
        private const val DIGEST = 32

        /** Read original opaque ARGB strips before lossy JPEG compression. */
        fun scan(width: Int, height: Int, quality: Int, read: (IntArray, Int, Int) -> Unit): FrameTiles? {
            require(width in 1..HostViewport.display.width && height in 1..HostViewport.display.height)
            val count = ((width + TILE - 1) / TILE) * ((height + TILE - 1) / TILE)
            val signatures = ByteArray(count * DIGEST)
            val buffer = ByteBuffer.allocate(TILE * TILE * 4)
            val block = buffer.asIntBuffer()
            val strip = IntArray(TILE * width)
            val digest = MessageDigest.getInstance("SHA-256")
            var offset = 0
            for (y in 0 until height step TILE) {
                val rows = minOf(TILE, height - y)
                read(strip, y, rows)
                // An alpha-blended PNG would leave pixels of the previous
                // frame visible. Always use a full frame on such surfaces.
                for (i in 0 until rows * width) if (strip[i] ushr 24 != 255) return null
                for (x in 0 until width step TILE) {
                    val columns = minOf(TILE, width - x)
                    block.clear()
                    for (row in 0 until rows) block.put(strip, row * width + x, columns)
                    digest.update(buffer.array(), 0, block.position() * 4)
                    digest.digest(signatures, offset, DIGEST)
                    offset += DIGEST
                }
            }
            digest.update(ByteBuffer.allocate(12).putInt(width).putInt(height).putInt(quality).array())
            val hash = Base64.getUrlEncoder().withoutPadding().encodeToString(digest.digest(signatures))
            return FrameTiles(width, height, quality, signatures, hash)
        }
    }

    fun smallerPatch(previous: FrameTiles?, known: String, jpeg: String,
                     encodePng: (Int, Int, Int, Int) -> String?): JSONObject? {
        if (previous == null || previous.hash != known || hash == known ||
            width != previous.width || height != previous.height || quality != previous.quality) return null
        var left = width
        var right = 0
        var top = height
        var bottom = 0
        var offset = 0
        for (y in 0 until height step TILE) {
            for (x in 0 until width step TILE) {
                for (i in offset until offset + DIGEST) {
                    if (signatures[i] == previous.signatures[i]) continue
                    left = minOf(left, x)
                    right = maxOf(right, minOf(width, x + TILE))
                    top = minOf(top, y)
                    bottom = maxOf(bottom, minOf(height, y + TILE))
                    break
                }
                offset += DIGEST
            }
        }
        val w = right - left
        val h = bottom - top
        if (w <= 0 || h <= 0 || (w == width && h == height)) return null
        val data = encodePng(left, top, w, h) ?: return null
        if (data.length >= jpeg.length) return null
        val rect = JSONObject().put("base", known).put("x", left).put("y", top)
            .put("width", w).put("height", h).put("fullWidth", width).put("fullHeight", height)
        val patch = JSONObject().put("patch", rect).put("data", data)
        // All other fields and encryption overhead are identical. These two
        // alternatives are ASCII, so serialization accounts for Base64, JSON
        // escaping and patch metadata without estimating the payload size.
        return patch.takeIf { it.toString().length < JSONObject().put("data", jpeg).toString().length }
    }
}
