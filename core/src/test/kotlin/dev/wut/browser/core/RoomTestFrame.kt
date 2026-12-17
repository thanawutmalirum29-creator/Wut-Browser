package dev.wut.browser.core

import java.awt.image.BufferedImage

/**
 * Anonymous pixel masks for the six states used by RoomControlsTest.
 * They use flat panels and four levels of ink, without account data,
 * game art or fonts. Draw a source once at the reference resolution
 * and let the test resample and crop it just as it does local captures.
 */
internal fun roomTestFrame(state: String): BufferedImage {
    val image = BufferedImage(574, 1095, BufferedImage.TYPE_INT_RGB)
    val white = 0xffffff
    val pink = 0xe43c74
    val dark = 0x222536

    fun box(x: Int, y: Int, w: Int, h: Int, color: Int) {
        for (row in y until y + h) for (col in x until x + w) image.setRGB(col, row + 129, color)
    }

    fun mark(x: Int, y: Int, cell: Int, color: Int, vararg mask: String) {
        for ((row, line) in mask.withIndex()) for ((col, c) in line.withIndex()) {
            val shade = c.digitToInt()
            for (v in 0 until cell) for (u in 0 until cell) {
                if ((u + v * 2) % 3 < shade) image.setRGB(x + cell * col + u, 129 + y + cell * row + v, color)
            }
        }
    }

    box(0, 0, 574, 966, 0x719cbf)
    when (state) {
        "room" -> {
            box(290, 546, 111, 78, pink)
            box(418, 546, 148, 78, white)
            mark(450, 571, 4, dark,
                "000020000000000000000", "000100000000000000000", "002120000000000000000",
                "212221212121022201202", "213210212121021210303", "300130322122030212313", "200111213112030213213")
        }
        "lobby" -> {
            box(10, 575, 100, 91, white)
            box(18, 575, 84, 60, pink)
            box(18, 575, 32, 2, white)
            box(70, 575, 32, 2, white)
            box(18, 575, 2, 23, white)
            box(100, 575, 2, 23, white)
            box(54, 589, 16, 10, dark)
            box(51, 593, 24, 20, dark)
            box(45, 603, 30, 9, dark)
            box(60, 609, 12, 8, dark)
            for ((step, edge) in listOf(26, 14, 7, 2).withIndex()) {
                box(18, 629 - 6 * step, edge, 6, white)
                box(102 - edge, 629 - 6 * step, edge, 6, white)
            }
        }
        "invitation", "overlay" -> {
            box(57, 298, 504, 212, white)
            mark(85, 317, 6, dark,
                "0000000000000000002210000000", "0010000000110000001200000002",
                "2221220212221222120202120203", "3221021311221213120202230213",
                "2010010111220112210111121212", "0000000000000002200000000000")
            box(290, 463, 80, 24, pink)
            mark(445, 463, 4, pink,
                "0000003100000000000000000", "1001101011100111011001000",
                "2122313122312321123203113", "3123303100312332002202223",
                "2201313100310022002213322", "1101332000210011002112122")
            if (state == "overlay") box(40, 119, 436, 120, white)
        }
        "continue" -> {
            box(92, 549, 390, 98, white)
            mark(179, 580, 6, dark,
                "001100000021000000000000000000010000", "011011010112101010010011011100100010",
                "313122121222112120313113131112230223", "222101221122102120213002122222130213",
                "322101222133303230203002101212231303", "302101203121303131203002102213030332")
        }
        "replay" -> {
            box(157, 876, 336, 84, white)
            box(178, 897, 22, 35, pink)
            mark(225, 897, 6, dark,
                "0000000000000000001000000000000000002200", "0000000001100000010000000001000000001100",
                "0001000002200000122000000023000000002200", "1121202022020121112121201022022022122111",
                "2112212031120220322112212012132121232113", "2222223121120220312212122112122131202123",
                "2212223221133121312232123123112120202122")
        }
        else -> error("Unknown control fixture")
    }
    return image
}
