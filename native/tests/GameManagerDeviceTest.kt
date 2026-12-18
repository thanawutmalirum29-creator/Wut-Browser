package dev.wut.browser

import android.content.Context
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.*
import dev.wut.browser.core.*
import dev.wut.browser.data.SessionStore
import dev.wut.browser.games.WorkCopy
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Compiled only for disposable CI guests, never part of the installed app. */
@RunWith(AndroidJUnit4::class)
class GameManagerDeviceTest {
    @Test fun ownerCanManageWithoutGrantingRoot() {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val context: Context = ApplicationProvider.getApplicationContext()
        val store = SessionStore(context)
        store.save(BrowserSnapshot(settings = BrowserSettings(language = "en", orientation = "portrait")))
        assertTrue(store.awaitIdle())
        fun dialogState(): String {
            val known = listOf("Cancel","Save","480p","5 FPS","Manage","Apps","Open","Create another copy","Refresh","Set up access","Next Native display","Group")
            val views = device.findObjects(By.pkg(context.packageName))
            return views.mapNotNull { view ->
                runCatching {
                    val label = known.firstOrNull { view.text?.contains(it, ignoreCase = true) == true }
                    if (label != null || view.isClickable) {
                        "${label ?: "-"}.${view.className.orEmpty().substringAfterLast('.')}@${view.visibleBounds.toShortString()}"
                    } else null
                }.getOrNull()
            }.take(40).joinToString(",")
        }
        fun find(selector: BySelector) = requireNotNull(device.wait(Until.findObject(selector), 15000)) {
            "Missing $selector in ${device.currentPackageName}: ${dialogState()}"
        }
        fun tap(label: String) {
            // Wait for the last dialog to finish moving before using screen coordinates.
            device.waitForIdle(1500)
            find(By.text(label)).click()
            InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        }
        ActivityScenario.launch(MainActivity::class.java).use {
            assertTrue("Wut unavailable in ${device.currentPackageName}", device.wait(Until.hasObject(By.pkg(context.packageName)), 45000))
            if (!device.wait(Until.hasObject(By.text("Android Game Manager")), 30000)) {
                find(By.desc("Quick actions, drag to move")).click()
                tap("Menu")
            }
            tap("Android Game Manager")
            tap("Access")
            find(By.text("Shizuku · ADB"))
            tap("Devices")
            find(By.text("Native host · HTTPS"))
            tap("Apps")
            val input = find(By.clazz("android.widget.EditText"))
            input.text = "Wut Counter"
            find(By.text("Wut Counter"))
            tap("Create another copy")
            if (WorkCopy.available(context)) {
                tap("Create work copy · no root or ADB")
                find(By.textContains("administrator of a new work profile"))
                tap("Cancel")
                tap("Create another copy")
            }
            find(By.text("Set up access"))
            tap("Cancel")
            tap("Manage")
            find(By.text("Save"))
            tap("480p")
            find(By.textContains("× 480"))
            tap("5 FPS")
            tap("Save")
            tap("Open")
            assertTrue(device.wait(Until.hasObject(By.pkg("dev.wut.fixture")), 15000))
            // The Counter fixture consumes every key, including Android Back.
            device.executeShellCommand("am force-stop --user 0 dev.wut.fixture")
            // Some launchers return to Home after force-stop. Select Wut's existing
            // task just as the owner would, then verify the saved game options.
            if (!device.wait(Until.hasObject(By.pkg(context.packageName)), 5000)) {
                context.startActivity(requireNotNull(context.packageManager.getLaunchIntentForPackage(context.packageName)))
            }
            find(By.text("Wut Counter"))
            tap("Manage")
            find(By.textContains("× 480"))
            tap("Cancel")
        }
        val prefs = context.getSharedPreferences("android-game-settings", 0)
        val height = prefs.all.keys.single { it.startsWith("height/") && it.endsWith("/dev.wut.fixture") }
        assertEquals(480, prefs.getInt(height, -1))
        assertEquals(5, prefs.getInt("fps/" + height.removePrefix("height/"), -1))
    }
}
