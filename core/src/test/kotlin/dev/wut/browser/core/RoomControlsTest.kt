package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test
import java.awt.Color
import java.awt.Graphics2D
import java.awt.RenderingHints
import java.awt.image.BufferedImage
import java.io.File
import javax.imageio.ImageIO
import kotlin.math.abs
import kotlin.math.roundToInt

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

    private fun image(w: Int, h: Int, draw: Graphics2D.() -> Unit) =
        BufferedImage(w, h, BufferedImage.TYPE_INT_RGB).apply {
            val g = createGraphics()
            try {
                g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR)
                g.color = Color(0x85c3e1)
                g.fillRect(0, 0, w, h)
                g.draw()
            } finally { g.dispose() }
        }

    private fun BufferedImage.resize(w: Int): BufferedImage {
        val h = (w * height.toFloat() / width).roundToInt()
        return image(w, h) { drawImage(this@resize, 0, 0, w, h, null) }
    }

    private fun BufferedImage.hit(command: RoomCommand = RoomCommand.INVITE) =
        RoomVision.find(getRGB(0, 0, width, height, null, 0, width), width, height, command)

    @Test fun portraitIconsAndDialogSurviveSplitPaneResampling() {
        // The portrait seal spans about 8% of the game width. Use only anonymous
        // masks, with a separate resize for the displayed pane and for PixelCopy.
        val stamp = roomTestFrame("lobby").getSubimage(10, 129 + 575, 100, 91)
        val card = roomTestFrame("invitation")
        fun lobby(wolf: Boolean, envelope: Boolean) = image(720, 1600) {
            drawImage(stamp, 40, 1085, 72, 65, null)
            if (!wolf) {
                color = Color(0xe43c74)
                fillRect(63, 1093, 28, 24)
            }
            if (!envelope) fillRect(40, 1128, 72, 22)
        }
        fun invitation(cancel: Boolean) = image(720, 888) {
            color = Color.WHITE
            fillRect(7, 303, 706, 282)
            drawImage(card.getSubimage(85, 129 + 317, 168, 36), 40, 337, 176, 42, null)
            if (cancel) drawImage(card.getSubimage(290, 129 + 463, 80, 24), 396, 534, 101, 26, null)
            drawImage(card.getSubimage(445, 129 + 463, 100, 24), 565, 533, 114, 28, null)
        }
        val mail = lobby(true, true)
        val noMark = lobby(false, true)
        val noWhite = lobby(true, false)
        val join = invitation(true)
        val noCancel = invitation(false)
        for (width in listOf(176, 200, 240, 262, 300, 360)) {
            for (sample in listOf(width, 608)) {
                fun scan(source: BufferedImage) = source.resize(width).resize(sample).hit()
                val where = "pane=$width sample=$sample"
                assertTrue(where, RoomPoint(RoomTarget.ENVELOPE, .106f, .692f).agrees(scan(mail)))
                assertTrue(where, RoomPoint(RoomTarget.JOIN, .864f, .616f).agrees(scan(join)))
                assertNull(where, scan(noMark))
                assertNull(where, scan(noWhite))
                assertNull(where, scan(noCancel))
            }
        }
    }

    @Test fun tallChatBelowTheResultDoesNotHideContinueButAnOverlappingCardStillBlocksIt() {
        val label = roomTestFrame("continue").getSubimage(179, 129 + 580, 216, 36)
        fun frame(top: Int, left: Int, text: Boolean = true) = image(720, 1510) {
            color = Color(0x293642)
            fillRect(0, 0, 720, 1510)
            color = Color.WHITE
            fillRoundRect(210, 674, 300, 74, 18, 18)
            if (text) drawImage(label, 279, 697, 162, 23, null)
            fillRect(left, top, 720 - 2*left, 1510 - top)
        }
        for (w in listOf(360, 540, 608)) {
            val full = frame(896, 3).resize(w)
            assertEquals(RoomTarget.CONTINUE, full.hit(RoomCommand.CONTINUE)?.target)
            assertNull(full.hit(RoomCommand.REPLAY))
            assertNull(full.hit(RoomCommand.INVITE))
            assertNull(frame(896, 3, false).resize(w).hit(RoomCommand.CONTINUE))
            assertNull(frame(710, 3).resize(w).hit(RoomCommand.CONTINUE))
            assertNull(frame(896, 52).resize(w).hit(RoomCommand.CONTINUE))
        }
    }

    @Test fun compressedStartLabelStillRequiresAnAlignedInviteOutline() {
        val label = roomTestFrame("room").getSubimage(450, 129 + 571, 84, 28)
        fun room(inviteY: Int, text: Boolean = true) = image(720, 1510) {
            color = Color(0x292d2e)
            fillRect(0, 0, 720, 1510)
            color = Color(0x902d45)
            stroke = java.awt.BasicStroke(6f)
            drawRoundRect(30, inviteY, 115, 76, 18, 18)
            color = Color.WHITE
            fillRoundRect(541, 1264, 152, 82, 22, 22)
            if (text) drawImage(label, 575, 1294, 84, 20, null)
        }
        for (w in listOf(360, 540, 608)) {
            assertEquals("width $w", RoomTarget.START, room(1267).resize(w).hit(RoomCommand.START)?.target)
            assertNull(room(1120).resize(w).hit(RoomCommand.START))
            assertNull(room(1267, false).resize(w).hit(RoomCommand.START))
        }
    }

    @Test fun portraitWaitingRoomAndResultScreensTargetOnlyTheRequestedAction() {
        // Relative positions from the game area, excluding Android and browser controls.
        // Reuse the existing anonymous text masks. No chat or player data.
        val room = image(720, 888) {
            color = Color(0x292d2e)
            fillRect(0, 0, 720, 888)
            color = Color(0xe43c74)
            stroke = java.awt.BasicStroke(6f)
            drawRoundRect(30, 647, 115, 76, 18, 18) // Invite
            color = Color.WHITE
            drawRoundRect(182, 647, 324, 76, 18, 18) // Allow/block invitations
            fillRoundRect(541, 644, 152, 82, 22, 22)
            drawImage(roomTestFrame("room").getSubimage(450, 129 + 571, 84, 28), 575, 667, null)
        }
        val result = image(720, 1210) {
            color = Color.WHITE
            fillRoundRect(210, 712, 300, 74, 18, 18)
            drawImage(roomTestFrame("continue").getSubimage(179, 129 + 580, 216, 36), 279, 737, 162, 23, null)
            fillRect(0, 970, 720, 240) // Chat below the results
        }
        val replay = image(720, 1210) {
            color = Color.WHITE
            fillOval(160, 1112, 82, 76) // Home
            fillRoundRect(257, 1112, 303, 76, 20, 20)
            drawImage(roomTestFrame("replay").getSubimage(225, 129 + 897, 240, 42), 313, 1130, 230, 31, null)
            color = Color(0xe57999)
            stroke = java.awt.BasicStroke(3f)
            drawPolygon(intArrayOf(274, 299, 274), intArrayOf(1134, 1148, 1162), 3)
        }
        val cases = listOf(room to RoomPoint(RoomTarget.START, .857f, .771f),
            result to RoomPoint(RoomTarget.CONTINUE, .5f, .619f),
            replay to RoomPoint(RoomTarget.REPLAY, .567f, .95f))
        for ((source, button) in cases) for (width in listOf(360, 480, 608, 640)) {
            val frame = source.resize(width)
            for (command in RoomCommand.entries) {
                val hit = frame.hit(command)
                if (command.name == button.target.name) assertTrue("$command at $width", button.agrees(hit))
                else assertNull("$command on ${button.target} at $width", hit)
            }
        }
    }

    @Test fun mutedReplayOutlineStillNeedsAnIconAndTheCorrectLabel() {
        fun result(color: Int?, label: Boolean = true) = image(720, 1210) {
            this.color = Color(0x25282b)
            fillRect(0, 0, 720, 1210)
            this.color = Color.WHITE
            fillRoundRect(257, 1112, 303, 76, 20, 20)
            if (label) drawImage(roomTestFrame("replay").getSubimage(225, 129 + 897, 240, 42),
                313, 1130, 230, 31, null)
            if (color != null) {
                this.color = Color(color)
                stroke = java.awt.BasicStroke(5f)
                drawPolygon(intArrayOf(274, 299, 274), intArrayOf(1134, 1148, 1162), 3)
            }
        }
        for (w in listOf(270, 360, 540, 608)) {
            assertEquals("w=$w", RoomTarget.REPLAY, result(0xeebfd0).resize(w).hit(RoomCommand.REPLAY)?.target)
            assertNull(result(null).resize(w).hit(RoomCommand.REPLAY))
            assertNull(result(0xc0c0c0).resize(w).hit(RoomCommand.REPLAY))
            assertNull(result(0xeebfd0, false).resize(w).hit(RoomCommand.REPLAY))
            assertNull(result(0xeebfd0).resize(w).hit(RoomCommand.CONTINUE))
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
