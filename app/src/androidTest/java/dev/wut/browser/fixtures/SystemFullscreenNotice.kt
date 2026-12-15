package dev.wut.browser.fixtures

import android.content.Context
import android.graphics.Rect
import android.os.SystemClock
import androidx.test.core.app.ApplicationProvider
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*

/** Acknowledge only the observed Android first-use immersive tutorial, through its real UI. */
object SystemFullscreenNotice {
    private const val READ_SETTING = "settings --user current get secure immersive_mode_confirmations"
    private const val TITLE = "Viewing full screen"
    private const val DESCRIPTION = "To exit, swipe down from the top of your screen"
    private const val BUTTON = "Got it"
    private val phases = setOf("adaptive-with-tabs", "adaptive-plain", "gaming-unremembered-tabs",
        "gaming-remembered-plain", "gaming-remembered-entry", "gaming-restored-entry")
    // Both exact tuples are present in the failed API35/API37 captures from run 49000935973.
    private val packages = listOf("android", "com.android.systemui")

    private data class Notice(val packageName: String, val titleId: String, val descriptionId: String,
        val buttonId: String, val bounds: Rect, val className: String) {
        fun json() = JSONObject().put("packageName", packageName).put("titleResourceId", titleId)
            .put("title", TITLE).put("descriptionResourceId", descriptionId).put("description", DESCRIPTION)
            .put("buttonResourceId", buttonId).put("label", BUTTON).put("className", className)
            .put("enabled", true).put("clickable", true)
            .put("bounds", JSONArray(listOf(bounds.left, bounds.top, bounds.right, bounds.bottom)))
    }

    /**
     * Read the platform confirmation before proceeding: an app control can be visible before
     * Android's delayed tutorial appears. This never writes or disables a system setting.
     * Observation retries contain no input; an observed notice receives at most one real tap.
     */
    fun awaitAcknowledged(device: UiDevice, phase: String): JSONObject {
        require(phase in phases)
        assertEquals("The caller bounds UiAutomator idle observation", 1_000L,
            Configurator.getInstance().waitForIdleTimeout)
        val started = SystemClock.elapsedRealtime()
        val deadline = started + 15_000
        val context: Context = ApplicationProvider.getApplicationContext()
        val directory = File(context.filesDir, "system-fullscreen-notices").apply { mkdirs() }
        for (state in listOf("before", "after")) for (extension in listOf("xml", "png")) {
            File(directory, "$phase-$state.$extension").delete()
        }
        val failureJournal = File(directory, "$phase-failure.json")
        assertTrue("A prior phase failure journal must be removed", !failureJournal.exists() || failureJournal.delete())
        val retries = JSONArray()
        val actions = JSONArray()
        val captures = JSONObject()
        val settingReadbacks = JSONArray()
        var reads = 0
        var initialValue: String? = null
        var lastValue: String? = null
        var lastObservation: JSONObject? = null
        var stage = "initial_setting"
        fun setting(): String {
            val raw = device.executeShellCommand(READ_SETTING)
            // Remove only the command's terminal line ending, never whitespace
            // inside the stored value: Android compares "confirmed" exactly.
            val value = raw.removeSuffix("\n").removeSuffix("\r")
            reads += 1
            lastValue = value
            settingReadbacks.put(JSONObject().put("read", reads).put("rawOutput", raw)
                .put("normalizedValue", value).put("confirmed", value == "confirmed")
                .put("elapsedMs", SystemClock.elapsedRealtime() - started))
            // Android 15 ImmersiveModeConfirmation.loadSetting uses
            // CONFIRMED.equals(value): null and an empty value are unconfirmed.
            // Preserve raw output; an empty transport response can never pass the
            // final exact-confirmed check or replace observing and tapping the OS UI.
            assertTrue("Read-only Android fullscreen confirmation has a known value; raw=${JSONObject.quote(raw)}",
                value.isEmpty() || value == "null" || value == "confirmed")
            return value
        }
        fun observation(): Notice? {
            val notice = observe(device, retries)
            lastObservation = JSONObject().put("elapsedMs", SystemClock.elapsedRealtime() - started)
                .put("noticePresent", notice != null).put("notice", notice?.json() ?: JSONObject.NULL)
            return notice
        }
        try {
            val initial = setting().also { initialValue = it }
            while (SystemClock.elapsedRealtime() < deadline) {
                stage = "observe_notice"
                val notice = observation()
                // Accessibility can finish after the OS changes its setting. Read the
                // confirmation after that observation, never use an earlier snapshot.
                stage = "read_confirmation_after_observation"
                val value = setting()
                if (value == "confirmed" && notice == null) {
                    assertTrue("A new confirmation must follow this helper's one physical acknowledgement",
                        initial == "confirmed" || actions.length() == 1)
                    if (actions.length() == 1) {
                        stage = "capture_after"
                        captures.put("after", capture(device, context, phase, "after"))
                    }
                    return JSONObject().put("status", "passed").put("phase", phase)
                        .put("outcome", if (actions.length() == 0) "already_confirmed" else "acknowledged")
                        .put("settingReadCommand", READ_SETTING).put("settingBefore", initial)
                        .put("settingAfter", value).put("settingReadCount", reads).put("settingWritePerformed", false)
                        .put("settingReadbacks", settingReadbacks)
                        .put("confirmationSemantics", "only_exact_confirmed_is_confirmed")
                        .put("noticeAbsentAfter", true).put("settingConfirmedBeforeAppAssertions", true)
                        .put("actions", actions).put("actionsReplayed", false).put("captures", captures)
                        .put("observerRetries", retries).put("uiAutomatorIdleTimeoutMs", 1_000)
                        .put("waitTimeoutMs", 15_000).put("pollIntervalMs", 100)
                        .put("waitScope", "starting_new_observation_attempts")
                        .put("elapsedMs", SystemClock.elapsedRealtime() - started)
                }
                if (notice != null && actions.length() == 0 && initial != "confirmed") {
                    stage = "capture_before"
                    captures.put("before", capture(device, context, phase, "before"))
                    // Reacquire after capture, then leave the observation retry before delivering input.
                    stage = "reacquire_before_acknowledgement"
                    val fresh = requireNotNull(observation()) { "Observed fullscreen education disappeared before its acknowledgement" }
                    assertEquals("Same exact OS tutorial remains before the tap", notice.packageName, fresh.packageName)
                    val action = fresh.json().put("action", "tap")
                        .put("purpose", "acknowledge observed Android fullscreen education").put("replayed", false)
                    actions.put(action)
                    stage = "acknowledge_notice"
                    action.put("startedElapsedMs", SystemClock.elapsedRealtime() - started)
                    val delivered = device.click(fresh.bounds.centerX(), fresh.bounds.centerY())
                    action.put("delivered", delivered).put("finishedElapsedMs", SystemClock.elapsedRealtime() - started)
                    assertTrue("Physical Android tutorial acknowledgement delivered once", delivered)
                }
                stage = "await_next_observation"
                SystemClock.sleep(100)
            }
            stage = "observation_deadline"
            fail("Android fullscreen education was not confirmed and absent within its observation deadline: $phase")
            error("unreachable")
        } catch (failure: Throwable) {
            try {
                val files = JSONArray()
                for (state in listOf("before", "after")) for (extension in listOf("xml", "png")) {
                    val file = File(directory, "$phase-$state.$extension")
                    if (file.isFile) files.put(JSONObject().put("path", "files/system-fullscreen-notices/${file.name}")
                        .put("bytes", file.length()))
                }
                val record = JSONObject().put("status", "failed").put("phase", phase).put("stage", stage)
                    .put("error", failure.toString()).put("settingReadCommand", READ_SETTING)
                    .put("settingBefore", initialValue ?: JSONObject.NULL).put("lastSettingValue", lastValue ?: JSONObject.NULL)
                    .put("settingReadCount", reads).put("settingReadbacks", settingReadbacks).put("settingWritePerformed", false)
                    .put("lastCompletedObservation", lastObservation ?: JSONObject.NULL)
                    .put("actions", actions).put("actionsReplayed", false).put("observerRetries", retries)
                    .put("captures", captures).put("captureFiles", files)
                    .put("confirmationSemantics", "only_exact_confirmed_is_confirmed")
                    .put("uiAutomatorIdleTimeoutMs", 1_000).put("waitTimeoutMs", 15_000).put("pollIntervalMs", 100)
                    .put("waitScope", "starting_new_observation_attempts")
                    .put("elapsedMs", SystemClock.elapsedRealtime() - started)
                failureJournal.writeText(record.toString(2))
            } catch (diagnosticFailure: Throwable) {
                failure.addSuppressed(diagnosticFailure)
            }
            throw failure
        }
    }

    private fun observe(device: UiDevice, retries: JSONArray): Notice? {
        var failures = 0
        var firstStaleAt: Long? = null
        while (true) {
            firstStaleAt?.let { assertTrue("System tutorial observation retry window expired",
                SystemClock.elapsedRealtime() - it < 5_000) }
            try {
                val notices = packages.flatMap { packageName ->
                    val titleId = "$packageName:id/immersive_cling_title"
                    device.findObjects(By.pkg(packageName).res(titleId)).mapNotNull { title ->
                        if (Rect(title.visibleBounds).isEmpty) return@mapNotNull null
                        assertEquals("Exact Android tutorial title", TITLE, title.text)
                        assertEquals(packageName, title.applicationPackage)
                        val panel = requireNotNull(title.parent)
                        val descriptionId = "$packageName:id/immersive_cling_description"
                        val descriptions = panel.findObjects(By.pkg(packageName).res(descriptionId))
                        assertEquals("One tutorial explanation in the same OS panel", 1, descriptions.size)
                        assertEquals(DESCRIPTION, descriptions.single().text)
                        val buttonId = "$packageName:id/ok"
                        val buttons = panel.findObjects(By.pkg(packageName).res(buttonId))
                        assertEquals("One acknowledgement in the same OS tutorial panel", 1, buttons.size)
                        val button = buttons.single()
                        assertEquals(BUTTON, button.text)
                        assertEquals(packageName, button.applicationPackage)
                        assertEquals("android.widget.Button", button.className)
                        assertTrue("Tutorial acknowledgement is an enabled actual button", button.isEnabled && button.isClickable)
                        val bounds = Rect(button.visibleBounds)
                        assertFalse("Tutorial acknowledgement is visible", bounds.isEmpty)
                        Notice(packageName, titleId, descriptionId, buttonId, bounds, button.className.orEmpty())
                    }
                }
                assertTrue("At most one exact Android fullscreen tutorial is visible", notices.size <= 1)
                return notices.singleOrNull()
            } catch (stale: StaleObjectException) {
                if (firstStaleAt == null) firstStaleAt = SystemClock.elapsedRealtime()
                failures += 1
                retries.put(JSONObject().put("staleObservation", failures)
                    .put("elapsedSinceFirstStaleMs", SystemClock.elapsedRealtime() - requireNotNull(firstStaleAt)))
                if (failures >= 5 || SystemClock.elapsedRealtime() - requireNotNull(firstStaleAt) >= 5_000) throw stale
            }
        }
    }

    private fun capture(device: UiDevice, context: Context, phase: String, state: String): JSONObject {
        val relative = "system-fullscreen-notices/$phase-$state"
        val xml = File(context.filesDir, "$relative.xml")
        val png = File(context.filesDir, "$relative.png")
        assertFalse("Capture XML must be new", xml.exists())
        assertFalse("Capture PNG must be new", png.exists())
        device.dumpWindowHierarchy(xml)
        assertTrue("Fresh system tutorial hierarchy captured", xml.isFile && xml.length() > 0)
        assertTrue("Fresh system tutorial screenshot captured", device.takeScreenshot(png))
        assertTrue(png.isFile && png.length() > 0)
        return JSONObject().put("hierarchy", "files/$relative.xml").put("screenshot", "files/$relative.png")
    }
}
