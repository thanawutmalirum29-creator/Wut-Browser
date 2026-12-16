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

    @Test fun openAndCloseNativeCloudWithoutPairingOrProvider() {
        ui.waitUntil(timeoutMillis = 10000) {
            ui.onAllNodes(hasText("Native Cloud") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        ui.onNodeWithText("Native Cloud").performClick()
        ui.waitForIdle()
        ui.onNodeWithText("เชื่อมต่อ").assertIsNotEnabled()
        ui.onNodeWithText("จับคู่โฮสต์").assertIsNotEnabled()
        ui.onNodeWithText("ตัดการเชื่อมต่อ").performClick()
        ui.onNodeWithText("เชื่อมต่อ").assertDoesNotExist()
        ui.runOnIdle {
            assertNull(ui.activity.gecko)
            assertTrue(runCatching { ui.activity.engine }.isFailure)
        }
    }
}
