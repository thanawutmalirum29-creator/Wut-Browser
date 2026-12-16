package dev.wut.browser.lab

import android.content.Intent
import android.os.SystemClock
import androidx.core.content.FileProvider
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

class LabDeviceTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val env get() = instrumentation.targetContext
    private val device get() = UiDevice.getInstance(instrumentation)

    private fun launch(): ActivityScenario<GameLabActivity> {
        check(env.packageName == "dev.wut.browser")
        return ActivityScenario.launch(Intent(env, GameLabActivity::class.java)
            .putExtra("thai", false).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun tap(name: String) {
        // The launcher query can replace a Compose node between lookup and click.
        // Reacquire only a stale node and keep the same overall deadline.
        val deadline = SystemClock.elapsedRealtime() + 15_000
        do {
            val remaining = (deadline - SystemClock.elapsedRealtime()).coerceAtLeast(1)
            val control = requireNotNull(device.wait(Until.findObject(By.text(name)), remaining)) { "Missing $name" }
            try {
                control.click()
                return
            } catch (_: StaleObjectException) {
                // The same named action must still be on screen.
            }
        } while (SystemClock.elapsedRealtime() < deadline)
        fail("Unstable control $name")
    }

    private fun ActivityScenario<GameLabActivity>.waitFor(description: String, state: (GameLabActivity) -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 30_000
        while (SystemClock.elapsedRealtime() < deadline) {
            var ready = false
            onActivity { ready = state(it) }
            if (ready) return
            SystemClock.sleep(150)
        }
        fail(description)
    }

    @Test fun launcherAndClockHistoryRoundTripWithoutRecording() {
        val files = File(env.cacheDir, "fps").apply { mkdirs() }
        val output = File(files, "lab-reports-test")
        val uri = FileProvider.getUriForFile(env, env.packageName + ".files", output)
        lateinit var id: String
        launch().use { screen ->
            tap("Choose game · Direct launch")
            screen.waitFor("launcher query") { it.apps != null }
            screen.onActivity {
                assertTrue(it.apps!!.isNotEmpty())
                assertTrue(it.apps!!.none { item -> item.intent.component?.packageName == env.packageName })
                assertNull(it.capture)
            }
            tap("Cancel")
            tap("Clock")
            tap("Clock · Direct")
            screen.waitFor("live clock with samples") { (it.current?.source ?: 0.0) > 0.0 && (it.current?.ms ?: 0) >= 2000 }
            tap("Stop")
            screen.waitFor("history after stop") { it.history.any { item -> item.summary.mode == Mode.CLOCK } }
            screen.onActivity {
                id = it.history.first { item -> item.summary.mode == Mode.CLOCK }.id
                assertNull(it.capture)
            }
        }
        launch().use { screen ->
            screen.waitFor("reopened report") { it.history.any { item -> item.id == id } }
            lateinit var app: GameLabActivity
            screen.onActivity { app = it }
            app.saveReport(uri, id, false)
            val saved = JSONObject(output.readText())
            assertTrue(saved.getJSONArray("series").length() >= 2)
            assertEquals("CLOCK", saved.getJSONObject("summary").getString("mode"))
            app.saveReport(uri, id, true)
            assertTrue(output.readText().startsWith("batch,mode,"))
            assertTrue(output.readText().contains("clockSourceFps"))
            screen.onActivity { it.delete(id) }
            screen.waitFor("deleted report") { it.history.none { item -> item.id == id } }
        }
        output.delete()
    }
}
