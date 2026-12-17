package dev.wut.browser.runtime

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import dev.wut.browser.MainActivity
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "th-rTH-w360dp-h800dp-mdpi", shadows = [MissingProvider::class])
class CloudShellLocalTest {
    @get:Rule val ui = createAndroidComposeRule<MainActivity>()

    @Test fun keyboardChoiceInNativeSettingsSurvivesReopening() {
        ui.onNodeWithText("ตั้งค่า").performClick()
        ui.onNodeWithText("แป้นพิมพ์ระบบ").performClick()
        ui.onNodeWithContentDescription("ปิด").performClick()
        ui.onNodeWithText("ตั้งค่า").performClick()
        ui.onNodeWithText("แป้นพิมพ์ระบบ").assertIsSelected()
        ui.onNodeWithText("แป้นพิมพ์ Wut").performClick()
        ui.onNodeWithText("English").performClick()
        ui.onNodeWithContentDescription("ปิด").performClick()
        ui.onNodeWithText("ตั้งค่า").performClick()
        ui.onNodeWithText("English").assertIsSelected()
    }

    @Test fun updatesOpenWithoutAnyBrowserEngine() {
        ui.waitUntil(timeoutMillis = 10000) {
            ui.onAllNodes(hasText("Wut Update Center") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        ui.onNodeWithText("Wut Update Center").performScrollTo().performClick()
        ui.onNodeWithText("Stable · ${dev.wut.browser.BuildConfig.VERSION_NAME}").assertExists()
        ui.onNodeWithText("ตรวจสอบอัปเดต").assertIsEnabled()
        ui.onNodeWithText("ปิด").performClick()
        ui.onNodeWithText("ตรวจสอบอัปเดต").assertDoesNotExist()
        ui.runOnIdle {
            assertNull(ui.activity.gecko)
            assertTrue(runCatching { ui.activity.engine }.isFailure)
        }
    }

    @Test fun openAndCloseNativeCloudWithoutPairingOrProvider() {
        ui.waitUntil(timeoutMillis = 10000) {
            ui.onAllNodes(hasText("Native Cloud") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        ui.onNodeWithText("Native Cloud").performClick()
        ui.waitForIdle()
        ui.onNodeWithText("เชื่อมต่อ").assertIsNotEnabled()
        ui.onNodeWithText("จับคู่โฮสต์").assertIsNotEnabled()
        ui.onNodeWithText("สแกนรูป QR").assertIsEnabled()
        ui.onNodeWithText("ส่งออกบันทึกข้อผิดพลาด").assertIsEnabled()
        ui.onNodeWithText("ตรวจสอบการเชื่อมต่อ").performScrollTo().performClick()
        ui.waitUntil(timeoutMillis = 10000) {
            ui.onAllNodes(hasText("ไม่มีเครื่องที่บันทึกไว้", substring = true)).fetchSemanticsNodes().isNotEmpty()
        }
        ui.onNodeWithText("ตัดการเชื่อมต่อ").performClick()
        ui.onNodeWithText("เชื่อมต่อ").assertDoesNotExist()
        ui.runOnIdle {
            assertNull(ui.activity.gecko)
            assertTrue(runCatching { ui.activity.engine }.isFailure)
        }
    }
}
