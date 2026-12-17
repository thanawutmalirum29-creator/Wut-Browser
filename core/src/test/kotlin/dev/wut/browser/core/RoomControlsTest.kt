package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test
import java.awt.RenderingHints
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

    @Test fun everyOpenGameOnceIncludingBackgroundCloudAndSuspendedTabs() {
        val active = BrowserTab(id = "a", url = WOLVESVILLE_URL, state = TabLifecycle.Active)
        val hidden = active.copy(id = "b", state = TabLifecycle.Background)
        val cloud = hidden.copy(id = "c", cloud = CloudTarget("auto", "Cloud"))
        val sleeping = hidden.copy(id = "d", state = TabLifecycle.Suspended)
        val cold = hidden.copy(id = "e", state = TabLifecycle.Unloaded)
        val tabs = mutableListOf(active, hidden, cloud, sleeping, cold, active,
            hidden.copy(id = "popup", openerTabId = "b"), hidden.copy(id = "other", url = TEST_URL))
        val targets = RoomControls.targets(tabs)
        tabs.clear()
        assertEquals(listOf(active, hidden, cloud, sleeping, cold), targets)
        assertTrue(RoomControls.targets(tabs).isEmpty())
        val games = List(129) { hidden.copy(id = it.toString()) }
        assertEquals(games, RoomControls.targets(games))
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

    @Test fun smallPortraitPanesSeparateEnvelopeAndJoinWithoutGuessing() {
        // At this size the Join label is only about seven pixels high. Vary
        // the crop alignment without changing the meaning of the buttons.
        val width = 176
        val height = 395
        fun find(source: BufferedImage, offset: Int): RoomTarget? {
            val pixels = IntArray(width * height) { i ->
                val y = 373 + (i / width - height / 2) * 574 / width
                if (y in 0..745) source.getRGB(((i % width + offset / 8.0) * 574 / width).toInt(), 129 + y)
                else 0xff719cbf.toInt()
            }
            return RoomVision.find(pixels, width, height, RoomCommand.INVITE)?.target
        }
        val letter = roomTestFrame("lobby")
        val join = roomTestFrame("invitation")
        val missingCancel = roomTestFrame("invitation").apply {
            for (x in 290 until 370) for (y in 463 until 487) setRGB(x, 129 + y, 0xffffff)
        }
        val wrongLabel = roomTestFrame("invitation").apply {
            for (x in 445 until 545) for (y in 463 until 487) setRGB(x, 129 + y, 0xe43c74)
        }
        val missingWolf = roomTestFrame("lobby").apply {
            for (x in 45 until 76) for (y in 588 until 618) setRGB(x, 129 + y, 0xe43c74)
        }
        repeat(8) { offset ->
            assertEquals(RoomTarget.ENVELOPE, find(letter, offset))
            assertEquals(RoomTarget.JOIN, find(join, offset))
            assertNull(find(missingCancel, offset))
            assertNull(find(wrongLabel, offset))
            assertNull(find(missingWolf, offset))
        }
    }

    @Test fun scaledCanvasControlsRejectOtherActionsAndDamagedLabels() {
        val cases = listOf("lobby" to RoomTarget.ENVELOPE, "invitation" to RoomTarget.JOIN,
            "room" to RoomTarget.START, "continue" to RoomTarget.CONTINUE,
            "replay" to RoomTarget.REPLAY, "overlay" to null)
        for ((state, expected) in cases) {
            val height = if (state == "continue" || state == "replay") 966 else 746
            val original = roomTestFrame(state).getSubimage(0, 129, 574, height)
            fun checkControls(target: RoomTarget?) {
                for (w in listOf(176, 200, 240, 300, 360, 480, 520, 574, 640)) {
                    val h = (w * height + 287) / 574
                    val image = BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB)
                    val g = image.createGraphics()
                    try {
                        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR)
                        g.drawImage(original, 0, 0, w, h, null)
                    } finally { g.dispose() }
                    val pixels = image.getRGB(0, 0, w, h, null, 0, w)
                    for (command in RoomCommand.entries) {
                        val want = target?.takeIf { RoomControls.accepts(command, it, false) }
                        assertEquals("$state $target $w $command", want, RoomVision.find(pixels, w, h, command)?.target)
                    }
                }
            }
            checkControls(expected)
            // Preserve the position, color and size but remove the letter shapes.
            val rect = when (state) {
                "room" -> listOf(450, 571, 84, 28)
                "continue" -> listOf(179, 580, 216, 36)
                "replay" -> listOf(225, 897, 240, 42)
                else -> continue
            }
            val (left, top, width, rows) = rect
            for (x in left until left + width) for (y in top until top + rows)
                original.setRGB(x, y, if ((x-left)%12 < 6) 0x222536 else 0xffffff)
            checkControls(null)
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
