package dev.wut.browser.host

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class FrameTilesTest {
    private val pixels = IntArray(641 * 361) { 0xff000000.toInt() }
    private fun tiles(width: Int = 641, quality: Int = 65) =
        checkNotNull(FrameTiles.scan(width, 361, quality) { strip, y, rows ->
            pixels.copyInto(strip, startIndex = y * width, endIndex = (y + rows) * width)
        })

    @Test fun cropCoversEveryChangedPixelAtOddBoundsAndSavesSerializedBytes() {
        val before = tiles()
        assertEquals(before.hash, tiles().hash)
        for (x in 634..640) for (y in 348..360) pixels[y * 641 + x] = 0xff00ff00.toInt()
        val after = tiles()
        val jpeg = "a".repeat(800)
        val result = checkNotNull(after.smallerPatch(before, before.hash, jpeg) { x,y,w,h ->
            assertEquals(608, x)
            assertEquals(320, y)
            assertEquals(33, w)
            assertEquals(41, h)
            "b".repeat(123)
        })
        val meta = result.getJSONObject("patch")
        assertEquals(before.hash, meta.getString("base"))
        assertNotEquals(before.hash, after.hash)
        assertEquals(641, meta.getInt("fullWidth"))
        assertEquals(361, meta.getInt("fullHeight"))
        assertTrue(result.toString().length < JSONObject().put("data", jpeg).toString().length)
    }

    @Test fun missingOrStaleBaseChangedSettingsAndLargeUpdatesDoNotRequestAPatch() {
        val before = tiles()
        pixels[0]++
        val current = tiles()
        val noPng: (Int, Int, Int, Int) -> String = { _,_,_,_ -> error("must not encode a region") }
        val jpeg = "a".repeat(1200)
        assertNull(current.smallerPatch(null, "", jpeg, noPng))
        assertNull(current.smallerPatch(before, "stale", jpeg, noPng))
        assertNull(current.smallerPatch(current, current.hash, jpeg, noPng))
        assertNull(tiles(quality=66).smallerPatch(before, before.hash, jpeg, noPng))
        assertNull(tiles(width=640).smallerPatch(before, before.hash, jpeg, noPng))
        assertNull(current.smallerPatch(before, before.hash, jpeg) { _,_,_,_ -> null })
        assertNull(current.smallerPatch(before, before.hash, jpeg) { _,_,_,_ -> "x".repeat(1150) })
        pixels[pixels.lastIndex]++
        assertNull(tiles().smallerPatch(before, before.hash, jpeg, noPng))
        assertNull(FrameTiles.scan(64, 64, 65) { _,_,_ -> /* transparent */ })
    }
}
