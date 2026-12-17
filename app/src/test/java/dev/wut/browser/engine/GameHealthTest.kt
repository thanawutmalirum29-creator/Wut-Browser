package dev.wut.browser.engine

import org.junit.Assert.assertEquals
import org.junit.Test

class GameHealthTest {
    private fun scan(pixel: (Int,Int) -> Int) =
        GameHealth.sample(IntArray(144*192) { pixel(it%144, it/144) },144,192)

    @Test fun bothStripeDirectionsAndBlankImages() {
        for (direction in listOf(true,false)) {
            val image = scan { x,y -> if ((if (direction) x else y)%6 == 0) 0x101010 else 0xb0c0d0 }
            assertEquals(GameHealth.STRIPES,image)
        }
        for (color in listOf(0,0xffffff)) assertEquals(GameHealth.BLANK,scan { _,_-> color })
    }

    @Test fun stillLobbySingleEdgesAndNormalGridDoNotLookFrozen() {
        val sample = scan { x,y -> if (x%36==0 || y%48==0) 0xeeeeee else 0x334455 }
        assertEquals(GameHealth.NORMAL,sample)
        assertEquals(GameHealth.NORMAL,GameHealth.confirm(sample,sample))
        assertEquals(GameHealth.UNKNOWN,GameHealth.confirm(sample,GameHealth.BLANK))
        assertEquals(GameHealth.UNKNOWN,GameHealth.sample(intArrayOf(),144,192))
    }

    @Test fun distinguishPossibleReviewCardFromADarkBanner() {
        fun card(mark: Boolean) = scan { x,y -> when {
            y !in 63..129 -> 0x778899
            x !in 12..131 || y !in 80..111 -> 0xffffff
            mark && x in 105..116 && y in 87..92 -> 0xf49233
            else -> 0x333333
        } }
        assertEquals(GameHealth.VERIFY,card(true))
        assertEquals(GameHealth.NORMAL,card(false))
    }
}
