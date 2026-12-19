package dev.wut.browser.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import dev.wut.browser.core.RoomCommand
import dev.wut.browser.engine.RoomDispatch
import dev.wut.browser.engine.RoomInspection
import dev.wut.browser.core.RoomTarget
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w360dp-h800dp-mdpi")
class RoomMenuLocalTest {
    // Register a blank activity in the test sandbox only. Do not launch the browser or game.
    @get:Rule(order = 0) val registerActivity = object : org.junit.rules.ExternalResource() {
        override fun before() {
            val app = org.robolectric.RuntimeEnvironment.getApplication()
            val pm = org.robolectric.Shadows.shadowOf(app.packageManager)
            pm.addActivityIfNotPresent(android.content.ComponentName(app, androidx.activity.ComponentActivity::class.java))
        }
    }
    @get:Rule(order = 1) val ui = createComposeRule()

    @Test fun distinguishInspectedTabsFromUnavailableTabsEvenWhenOnlyMailWasTapped() {
        val mixed = RoomDispatch(sent = 2, awaitingJoin = 1, total = 6, unavailable = 1)
        assertEquals("ตรวจแล้ว 5/6 แท็บเกม · แตะ “เข้าร่วม” 2 จอ · แตะได้เฉพาะซอง 1 จอ · ยังไม่พร้อม 1 จอ",
            mixed.summary(RoomCommand.INVITE, true))
        assertEquals("ตรวจแล้ว 4/4 แท็บเกม · ยังยืนยันคำเชิญไม่ได้ ลองเปิดซองชมพูแล้วกด “รับคำเชิญ” อีกครั้ง",
            RoomDispatch(0, 0, 4, 0).summary(RoomCommand.INVITE, true))
        assertEquals("Checked 0/2 game tabs · 2 unavailable",
            RoomDispatch(0, 0, 2, 2).summary(RoomCommand.START, false))
    }

    @Test fun perScreenResultDoesNotClaimThatSendingATapProvesSuccess() {
        assertEquals("ส่งการแตะแล้ว", RoomInspection(RoomTarget.JOIN, true).description(true))
        assertEquals("ต้องยืนยันด้วยตัวเอง", RoomInspection(null, true, manual = true).description(true))
        assertEquals("Tap sent · Replay button visible",
            RoomInspection(RoomTarget.CONTINUE, true, next = RoomTarget.REPLAY).description(false))
        assertEquals("Not ready", RoomInspection(null, false).description(false))
    }

    @Test fun quickActionsAvoidPaneControlsWithoutLosingTheSavedPosition() {
        var headers by mutableStateOf(emptyList<androidx.compose.ui.geometry.Rect>())
        ui.setContent { MaterialTheme { RoomBall(true, 0, headers) {} } }
        fun bounds() = ui.onNodeWithContentDescription("คำสั่งด่วน ลากเพื่อย้าย")
            .fetchSemanticsNode().boundsInRoot
        val preferred = bounds()
        ui.runOnIdle { headers = listOf(preferred) }
        assertFalse(bounds().overlaps(preferred))
        ui.runOnIdle { headers = emptyList() }
        assertEquals(preferred, bounds())
    }

    @Test fun dragTapAndSendOnlyOnExplicitClick() {
        val calls = mutableListOf<RoomCommand>()
        var shield = 0
        ui.setContent {
            MaterialTheme {
                var open by remember { mutableStateOf(false) }
                Box(Modifier.fillMaxSize()) {
                    if (!open) RoomBall(true, 0) { open = true }
                    else RoomPanel(true, 1, 4, false, { open = false }, calls::add,
                        { shield++ }, {}, {}, {}, {}, null, {})
                }
            }
        }
        fun ball() = ui.onNodeWithContentDescription("คำสั่งด่วน ลากเพื่อย้าย")
        val initial = ball().fetchSemanticsNode().boundsInRoot
        ball().performTouchInput { swipe(center, center + Offset(-150f, 100f), durationMillis = 550) }
        ui.waitForIdle()
        val moved = ball().fetchSemanticsNode().boundsInRoot
        assertTrue(moved.left < initial.left - 80f)
        assertTrue(moved.top > initial.top + 50f)
        assertTrue(calls.isEmpty())
        for ((idx, title) in listOf("รับคำเชิญ", "เริ่มเกม", "ดำเนินการต่อ", "เล่นกับเพื่อนอีกครั้ง").withIndex()) {
            ball().performTouchInput { click() }
            ui.onNodeWithText("ปุ่มเกม · ทุกแท็บเกม (4)").assertIsDisplayed()
            ui.onNodeWithText("จอนี้").assertDoesNotExist()
            assertEquals(idx, calls.size)
            ui.onNodeWithText(title).performScrollTo().assertIsDisplayed().performTouchInput { click() }
            ui.waitForIdle()
            assertEquals(RoomCommand.entries.take(idx + 1), calls)
            assertEquals(moved, ball().fetchSemanticsNode().boundsInRoot)
        }
        ball().performClick()
        ui.onNodeWithText("Cloudflare · ขยายเพื่อแตะเอง").performScrollTo().performClick()
        ui.waitForIdle()
        assertEquals(1, shield)
        assertEquals(4, calls.size)
        ball().performClick()
        ui.onNodeWithContentDescription("ปิดคำสั่งด่วน").performClick()
        ball().assertIsDisplayed()
        assertEquals(4, calls.size)
    }

    @Test fun sevenScreensKeepTheGameAndLayoutCommandsInReach() {
        val calls = mutableListOf<String>()
        ui.setContent {
            MaterialTheme {
                Box(Modifier.size(360.dp, 720.dp)) {
                    RoomPanel(false, 7, 7, false, {}, { calls.add(it.name) }, {},
                        { calls.add("split") }, { calls.add("full") }, {}, {}, false, {},
                        screenSize = {}, hostApps = {})
                }
            }
        }
        listOf("Start game", "Play with friends again", "Split view", "Gaming mode").forEach {
            ui.onNodeWithText(it).assertIsDisplayed().assertIsEnabled()
        }
        ui.onNodeWithText("Gaming mode").performTouchInput { click() }
        ui.waitForIdle()
        assertEquals(listOf("full"), calls)
    }

    @Test fun compactWindowCanScrollAndDisabledCommandsNeverSend() {
        val calls = mutableListOf<String>()
        ui.setContent {
            MaterialTheme {
                Box(Modifier.size(320.dp, 250.dp)) {
                    RoomPanel(false, 0, 0, true, {}, { calls.add(it.name) }, {}, {},
                        { calls.add("exit") }, { calls.add("menu") }, {}, null, {})
                }
            }
        }
        ui.onNodeWithText("Start game").performScrollTo().assertIsNotEnabled().performTouchInput { click() }
        ui.onNodeWithText("Menu").performScrollTo().assertIsDisplayed().performClick()
        ui.onNodeWithText("Exit full screen").performScrollTo().assertIsDisplayed().performClick()
        ui.waitForIdle()
        assertEquals(listOf("menu", "exit"), calls)
    }

    @Test fun manualVerificationOnlyChangesThePaneOnRequest() {
        val ids = listOf("left", "middle", "right")
        var active by mutableStateOf("middle")
        var closed = false
        val visited = mutableListOf<String>()
        ui.setContent {
            MaterialTheme {
                PaneFocusBar(ids, active, true, { id -> visited.add(id); active = id }, { active = "middle"; closed = true })
            }
        }
        ui.onNodeWithText("2 / 3").assertIsDisplayed()
        ui.onNodeWithContentDescription("แตะยืนยันด้วยตนเอง").assertHasNoClickAction()
        ui.onNodeWithContentDescription("จอถัดไป").performClick()
        ui.onNodeWithText("3 / 3").assertIsDisplayed()
        ui.onNodeWithContentDescription("จอถัดไป").assertIsNotEnabled()
        repeat(2) { ui.onNodeWithContentDescription("จอก่อนหน้า").performTouchInput { click() } }
        ui.onNodeWithText("1 / 3").assertIsDisplayed()
        ui.onNodeWithContentDescription("จอก่อนหน้า").assertIsNotEnabled()
        assertEquals(listOf("right", "middle", "left"), visited)
        ui.onNodeWithContentDescription("กลับสู่ชุดจอเดิม").performClick()
        ui.waitForIdle()
        assertTrue(closed)
        assertEquals("middle", active)
    }
}
