package dev.wut.browser.core

import java.awt.image.BufferedImage

// Align the same pixel fixture with the private screenshot crop used by RoomControlsTest.
internal fun roomTestFrame(state: String) = BufferedImage(574, 1095, BufferedImage.TYPE_INT_RGB).apply {
    setRGB(0, 129, 574, 966, roomMask(state), 0, 574)
}
