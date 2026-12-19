package dev.wut.browser.ui

import android.content.ComponentName
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "th-rTH-w360dp-h640dp-mdpi")
class MenuKeyboardLocalTest {
    private val prefs get() = KeyboardPrefs.store(RuntimeEnvironment.getApplication())
    @get:Rule(order = 0) val register = object : org.junit.rules.ExternalResource() {
        override fun before() {
            val app = RuntimeEnvironment.getApplication()
            Shadows.shadowOf(app.packageManager).addActivityIfNotPresent(ComponentName(app, ComponentActivity::class.java))
            prefs.edit().clear().commit()
        }
    }
    @get:Rule(order = 1) val ui = createComposeRule()

    @Test fun endFlingsKeepHeaderAndLastRowFixedAndAllowReturn() {
        ui.setContent {
            MaterialTheme {
                var nested by remember { mutableStateOf(true) }
                BrowserMenuSheet(if (nested) "ตั้งค่า" else "เมนู", true, nested, { nested = false }, { error("Dismissed on scroll") }) {
                    SettingsScroll {
                        SettingsGroup { KeyboardSettings(true) }
                        repeat(18) { Text("Row $it", Modifier.fillMaxWidth().height(52.dp)) }
                        Text("Last")
                    }
                }
            }
        }
        val top = ui.onNodeWithText("ตั้งค่า").fetchSemanticsNode().boundsInRoot
        val last = ui.onNodeWithText("Last")
        last.performScrollTo()
        val list = ui.onNode(hasScrollAction())
        list.performTouchInput { swipeUp() }
        ui.waitForIdle()
        val end = last.assertIsDisplayed().fetchSemanticsNode().boundsInRoot
        repeat(4) {
            list.performTouchInput { swipeUp() }
            ui.waitForIdle()
            assertEquals(top, ui.onNodeWithText("ตั้งค่า").fetchSemanticsNode().boundsInRoot)
            assertEquals(end, last.fetchSemanticsNode().boundsInRoot)
        }
        ui.onNodeWithContentDescription("กลับไปเมนู").assertIsDisplayed().performClick()
        ui.onNodeWithText("เมนู").assertIsDisplayed()
    }

    @Test fun invitationKeepsSpaceAndHidesThePreviousCodeOnReplacement() {
        val ticket = mutableStateOf("WUT2.local-one")
        val relay = mutableStateOf(false)
        ui.setContent {
            MaterialTheme { SettingsScroll { HostInvitation(true, ticket.value, relay.value, reusable = false) } }
        }
        ui.onNode(hasText("iPad", substring = true)).assertExists()
        ui.waitUntil(6000) { ui.onAllNodesWithContentDescription("QR").fetchSemanticsNodes().size == 1 }
        val box = ui.onNodeWithContentDescription("QR").fetchSemanticsNode().boundsInRoot
        ui.onNodeWithText("WUT2.local-one").assertDoesNotExist()
        ui.onNodeWithText("แสดงรหัสเชิญ").performClick()
        ui.onNodeWithText("WUT2.local-one").assertExists()
        ui.runOnIdle { ticket.value = "WUT2.local-two" }
        ui.waitUntil(6000) { ui.onAllNodesWithContentDescription("QR").fetchSemanticsNodes().size == 1 }
        assertEquals(box, ui.onNodeWithContentDescription("QR").fetchSemanticsNode().boundsInRoot)
        ui.onNodeWithText("WUT2.local-one").assertDoesNotExist()
        ui.onNodeWithText("WUT2.local-two").assertDoesNotExist()
        ui.runOnIdle { relay.value = true }
        ui.onNode(hasText("iPad", substring = true)).assertDoesNotExist()
    }

    @Test fun exportWritesOnlyTheRedactedReportToTheSelectedDocument() {
        val resolver = RuntimeEnvironment.getApplication().contentResolver
        val uri = android.net.Uri.parse("content://local.fixture/log")
        val bytes = java.io.ByteArrayOutputStream()
        Shadows.shadowOf(resolver).registerOutputStream(uri, bytes)
        dev.wut.browser.engine.CloudDiagnostics.record(dev.wut.browser.engine.DirectIssue.NO_RELAY)
        writeCloudLog(resolver, uri)
        val text = bytes.toString("UTF-8")
        assertTrue(text.contains("NO_RELAY"))
        assertEquals(dev.wut.browser.engine.CloudDiagnostics.report(), text)
        assertFalse(text.contains("WUT2."))
    }

    @Test fun globeSurvivesNewEditorAndNumberFieldsWithoutSavingInput() {
        val kind = mutableStateOf("text")
        ui.setContent {
            MaterialTheme {
                if (kind.value.isNotEmpty()) WutKeyboardLayout(kind.value, kind.value, true, Modifier.fillMaxWidth(),
                    { _, _ -> error("Unexpected edit") }, {}, {}, null)
            }
        }
        ui.onNodeWithText("ไทย").assertIsDisplayed()
        ui.onNodeWithContentDescription("Language").performClick()
        ui.onNodeWithText("English").assertIsDisplayed()
        ui.runOnIdle { kind.value = "" }
        ui.waitForIdle()
        ui.runOnIdle { kind.value = "pin" }
        ui.onNodeWithText("ABC").assertIsDisplayed()
        ui.runOnIdle { kind.value = "password" }
        ui.onNodeWithText("English").assertIsDisplayed()
        assertEquals(mapOf("language" to "en"), prefs.all)
        ui.onNodeWithContentDescription("Language").performClick()
        ui.runOnIdle { assertEquals("th", KeyboardPrefs.language(prefs)) }
    }

    @Test fun systemChoiceSurvivesClosingSettingsAndNeverShowsBothKeyboards() {
        val settings = mutableStateOf(true)
        ui.setContent {
            MaterialTheme {
                if (settings.value) KeyboardSettingsPanel()
                else WutTextField(false, "", { error("Unexpected edit") }, label = { Text("Field") })
            }
        }
        ui.onNodeWithText("แป้นพิมพ์ Wut").assertIsSelected()
        ui.onNodeWithText("ไทย").performClick()
        ui.onNodeWithText("แป้นพิมพ์ระบบ").performClick()
        ui.onNodeWithText("แป้นพิมพ์ระบบ").assertIsSelected()
        ui.runOnIdle { settings.value = false }
        ui.onNode(hasSetTextAction()).performClick()
        ui.onNode(hasSetTextAction()).assertIsFocused()
        ui.onNodeWithContentDescription("Language").assertDoesNotExist()
        ui.runOnIdle { settings.value = true }
        ui.onNodeWithText("แป้นพิมพ์ระบบ").assertIsSelected()
        ui.onNodeWithText("แป้นพิมพ์ Wut").performClick()
        ui.runOnIdle { settings.value = false }
        ui.onNode(hasSetTextAction()).performClick()
        ui.onNodeWithContentDescription("Language").assertIsDisplayed()
        ui.onNodeWithText("ไทย").assertIsDisplayed()
    }

    @Composable
    private fun KeyboardSettingsPanel() = SettingsGroup { KeyboardSettings(true) }
}
