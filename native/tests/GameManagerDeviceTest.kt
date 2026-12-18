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
        fun find(selector: BySelector) = requireNotNull(device.wait(Until.findObject(selector), 15000)) {
            "Missing $selector"
        }
        fun tap(label: String) = find(By.text(label)).click()
        ActivityScenario.launch(MainActivity::class.java).use {
            if (!device.wait(Until.hasObject(By.text("Android Game Manager")), 10000)) {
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
            tap("480p")
            tap("5 FPS")
            tap("Save")
            tap("Open")
            assertTrue(device.wait(Until.hasObject(By.pkg("dev.wut.fixture")), 15000))
            // The Counter fixture consumes every key, including Android Back.
            device.executeShellCommand("am force-stop --user 0 dev.wut.fixture")
            find(By.text("Wut Counter"))
        }
        val prefs = context.getSharedPreferences("android-game-settings", 0)
        assertTrue(prefs.all.any { (key, value) -> key.endsWith("/dev.wut.fixture") && value == 480 })
    }
}
