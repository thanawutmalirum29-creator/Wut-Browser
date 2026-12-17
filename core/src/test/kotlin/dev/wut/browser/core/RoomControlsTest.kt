package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test
import java.awt.image.BufferedImage
import java.io.File
import javax.imageio.ImageIO
import kotlin.math.abs

class RoomControlsTest {
    @Test fun onlyApprovedOrigin() {
        assertTrue(RoomControls.allowed(WOLVESVILLE_URL))
        assertTrue(RoomControls.allowed("https://wolvesville.com:443/"))
        listOf(null, "https://wolvesville.com.example.org/?play", "http://wolvesville.com",
            "https://x@wolvesville.com", "https://www.wolvesville.com:444", "https://elsewhere.org/#wolvesville.com")
            .forEach { assertFalse(RoomControls.allowed(it)) }
    }

    @Test fun everyReadyVisiblePaneOncePerTap() {
        val ids = mutableListOf("a","b","c","a")
        val ready = setOf("a","c","background")
        val targets = RoomControls.targets(ids, ready::contains)
        ids.add("background")
        assertEquals(listOf("a","c"), targets)
        assertEquals(listOf("a"), RoomControls.targets(listOf("a"), ready::contains))
        assertTrue(RoomControls.targets(ids) { false }.isEmpty())
        assertTrue(RoomControls.targets(emptyList(), ready::contains).isEmpty())
    }

    @Test fun inviteCanOnlyContinueToJoin() {
        for (cmd in RoomCommand.entries) for (target in RoomTarget.entries) {
            assertEquals(cmd == RoomCommand.INVITE && target == RoomTarget.JOIN, RoomControls.accepts(cmd,target,true))
            assertEquals((cmd.name == target.name || cmd == RoomCommand.INVITE && target in listOf(RoomTarget.ENVELOPE,RoomTarget.JOIN)), RoomControls.accepts(cmd,target,false))
        }
        val first = RoomPoint(RoomTarget.START,.5f,.6f)
        assertFalse(first.agrees(null))
        assertFalse(first.agrees(first.copy(x=.7f)))
        assertFalse(first.agrees(first.copy(target=RoomTarget.JOIN)))
        assertTrue(first.agrees(first.copy(x=.502f)))
    }

    @Test fun noGuessesOnBlankOrInvalidFrame() {
        for (cmd in RoomCommand.entries) {
            for (c in listOf(0, -1, 0xffeb3974.toInt())) assertNull(RoomVision.find(IntArray(400*600){c},400,600,cmd))
            assertNull(RoomVision.find(intArrayOf(0),400,600,cmd))
        }
    }

    // Exercise all targets on clean CI checkouts. When supplied, private
    // captures go through exactly the same assertions in a second pass.
    @Test fun referenceScreensAtMultipleScales() {
        checkScales(::roomTestFrame)
        System.getenv("WUT_ROOM_FIXTURES")?.let { dir ->
            checkScales { name -> ImageIO.read(File(dir, "$name.jpg")) }
        }
    }

    private fun checkScales(frame: (String) -> BufferedImage) {
        val cases = mapOf("room" to RoomPoint(RoomTarget.START,.857f,.784f),
            "lobby" to RoomPoint(RoomTarget.ENVELOPE,.104f,.811f),
            "invitation" to RoomPoint(RoomTarget.JOIN,.863f,.636f), "overlay" to null,
            "continue" to RoomPoint(RoomTarget.CONTINUE,.5f,.619f),
            "replay" to RoomPoint(RoomTarget.REPLAY,.567f,.95f))
        for (width in listOf(574,480,640,360)) for ((name,expected) in cases) {
            val source = frame(name)
            val sourceHeight = if (name in listOf("continue","replay")) 966 else 746
            val h = sourceHeight*width/574
            val data = IntArray(width*h) { i -> source.getRGB(i%width*574/width,129+i/width*sourceHeight/h) }
            for (cmd in RoomCommand.entries) {
                val target = expected?.takeIf { RoomControls.accepts(cmd,it.target,false) }
                val actual = RoomVision.find(data,width,h,cmd)
                assertEquals("$width $name $cmd", target?.target, actual?.target)
                if (target != null) {
                    assertTrue(abs(target.x-actual!!.x)<.025f)
                    assertTrue(abs(target.y-actual.y)<.025f)
                }
            }
        }
    }
}
