package dev.wut.browser.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class WebsiteKeyboardTest {
    @Test fun bothLanguagesAndNumericPagesFollowTheStandard() {
        assertSame(KeyboardStandard.EN, keyboardRows(false, false, false, 0))
        assertEquals("QWERTYUIOP", keyboardRows(false, false, false, 2).first())
        assertSame(KeyboardStandard.TH, keyboardRows(true, false, false, 0))
        assertSame(KeyboardStandard.UPPER, keyboardRows(true, false, false, 1))
        assertSame(KeyboardStandard.NUM, keyboardRows(true, true, false, 0))
        assertSame(KeyboardStandard.SYM, keyboardRows(false, true, true, 0))
    }

    @Test fun capsLockNeedsTwoQuickTaps() {
        val window = KeyboardStandard.SHIFT_MS.toLong()
        assertEquals(1, nextShift(0, window))
        assertEquals(2, nextShift(1, window - 1))
        assertEquals(0, nextShift(1, window))
        assertEquals(0, nextShift(2, 10))
    }

    @Test fun combiningMarksUseADisplayBaseAndAlternatesKeepCase() {
        assertEquals("◌ั", keyCaption('ั'))
        assertEquals("ก", keyCaption('ก'))
        assertTrue(KeyboardStandard.alternatives("เ").isEmpty())
        assertTrue("๑" in KeyboardStandard.alternatives("1"))
        assertTrue("Á" in KeyboardStandard.alternatives("A"))
        assertTrue("á" in KeyboardStandard.alternatives("a"))
    }

    @Test fun heldArrowsRespectShiftAndBackspaceAlwaysDeletes() {
        for (arrow in listOf("ArrowLeft", "ArrowRight")) {
            assertEquals("key", repeatOperation(arrow, 0))
            assertEquals("extend", repeatOperation(arrow, 1))
            assertEquals("extend", repeatOperation(arrow, 2))
        }
        assertEquals("key", repeatOperation("Backspace", 1))
        assertEquals("key", repeatOperation("Backspace", 2))
    }

    @Test fun maskedPreviewsAndSecureFieldsBothBlockCopy() {
        val text = InputPreview("test", 0, 4)
        assertEquals("InputPreview(redacted)", text.toString())
        assertFalse(protectedInput("text", text))
        assertTrue(protectedInput("text", InputPreview.Masked))
        assertTrue(protectedInput("password", text))
        assertTrue(protectedInput("pin", null))
    }
}
