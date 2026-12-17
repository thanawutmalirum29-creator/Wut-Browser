package dev.wut.browser.lab

import android.app.ActivityManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import org.junit.Assert.*
import org.junit.Test
import java.util.regex.Pattern

/** Disposable API 35 emulator only. Interact with the real single-app chooser.
 * The only selectable test target is the local, permission-free moving chart.
 * Never proceed through an entire-display consent prompt.
 */
class ProjectionDeviceTest {
    private enum class Exit { NORMAL, CANCEL, NOTIFICATION }

    @Test fun consentAndReceiveOnlyTheEmulatorChart() = exercise(Mode.APP_VIEW)
    @Test fun writeAndDecodePng() = exercise(Mode.APP_PNG)
    @Test fun writeAndDecodeSilentVideo() = exercise(Mode.APP_MP4)
    @Test fun cancelAfterChoosingFileAndApp() = exercise(Mode.APP_PNG, Exit.CANCEL)
    @Test fun stopFromNotificationWhileChartIsVisible() = exercise(Mode.APP_VIEW, Exit.NOTIFICATION)

    private fun exercise(mode: Mode, exit: Exit = Exit.NORMAL) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        check(Build.VERSION.SDK_INT == 35 && Build.HARDWARE in listOf("ranchu", "goldfish"))
        check(context.packageName == "dev.wut.browser")
        check(InstrumentationRegistry.getArguments().getString("wutFixture") == "temporary-chart")
        val device = UiDevice.getInstance(instrumentation)
        val fixture = "dev.wut.chartfixture"
        val launch = checkNotNull(context.packageManager.getLaunchIntentForPackage(fixture))
        check(launch.component?.className == "$fixture.Chart")
        val app = Intent(context, GameLabActivity::class.java)
            .putExtra("thai", false).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ActivityScenario.launch<GameLabActivity>(app).use { scenario ->
            lateinit var host: GameLabActivity
            scenario.onActivity { host = it }
            fun await(name: String, predicate: () -> Boolean) {
                val until = SystemClock.elapsedRealtime() + 30_000
                while (SystemClock.elapsedRealtime() < until) {
                    var yes = false
                    instrumentation.runOnMainSync { yes = predicate() }
                    if (yes) return
                    SystemClock.sleep(200)
                }
                fail("Chart test timed out at $name, step ${host.step}, status ${host.message}")
            }
            fun foregroundLab() {
                val task = (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager)
                    .appTasks.first { it.taskInfo?.taskId == host.taskId }
                task.moveToFront()
                await("Lab focus") { host.hasWindowFocus() }
            }
            val notifications = context.getSystemService(NotificationManager::class.java)
            fun labNote() = notifications.activeNotifications.firstOrNull {
                it.notification.channelId == LabService.CHANNEL
            }?.notification
            fun awaitStopped() = await("no grant in use, output, preview or notification") {
                host.step == Step.HOME && host.sessionId == null && host.capture == null &&
                    host.media == null && !host.preview && host.lastDraw.isEmpty() && labNote() == null
            }
            await("Lab ready") { host.hasWindowFocus() }
            val started = System.currentTimeMillis()
            scenario.onActivity { it.chooseApp(mode) }
            if (mode != Mode.APP_VIEW) {
                val save = checkNotNull(device.wait(Until.findObject(By.text(Pattern.compile("(?i)save"))), 20000)) {
                    "System file picker missing Save"
                }
                check(device.currentPackageName in setOf("com.google.android.documentsui", "com.android.documentsui"))
                check(device.hasObject(By.text(Pattern.compile("Wut-\\d+(?:\\.(?:png|mp4))?"))))
                save.click()
            }
            val single = By.text(Pattern.compile("(?i)(a single app|single app|one app|one app only)"))
            val start = By.text(Pattern.compile("(?i)start( now)?|continue"))
            check(device.wait(Until.hasObject(single), 15000)) { "No explicit single-app option" }
            val proceed = checkNotNull(device.wait(Until.findObject(start), 8000)) { "No confirmation for single app" }
            check(device.currentPackageName == "com.android.systemui" && device.hasObject(single))
            var file: Uri? = null
            instrumentation.runOnMainSync { file = host.media }
            assertEquals(mode != Mode.APP_VIEW, file != null)
            proceed.click()
            // Android redraws the recent-apps grid as thumbnails arrive. A replaced
            // accessibility node must be looked up again, never tapped by stale coordinates.
            val chart = By.text("A Wut Chart")
            val deadline = SystemClock.elapsedRealtime() + 20_000
            while (true) {
                val left = deadline - SystemClock.elapsedRealtime()
                check(left > 0) { "Chart picker did not settle" }
                val item = checkNotNull(device.wait(Until.findObject(chart), left)) { "Chart not offered" }
                try {
                    item.click()
                    break
                } catch (_: StaleObjectException) {
                    if (device.hasObject(By.pkg(fixture))) break
                    SystemClock.sleep(100)
                }
            }
            check(device.wait(Until.hasObject(By.pkg(fixture)), 20000)) { "Chart not opened" }
            foregroundLab()
            await("grant delivered") { host.step == Step.CONFIRM }
            if (exit == Exit.CANCEL) {
                checkNotNull(device.wait(Until.findObject(By.text("Cancel")), 10000)).click()
                awaitStopped()
                context.contentResolver.openInputStream(checkNotNull(file)).use {
                    assertEquals("Cancelled PNG must stay empty", -1, checkNotNull(it).read())
                }
                // A new attempt must return to System UI, even after Android granted the first one.
                scenario.onActivity { it.chooseApp(Mode.APP_VIEW) }
                check(device.wait(Until.hasObject(single), 15000)) { "Missing fresh single-app prompt" }
                val cancel = checkNotNull(device.wait(Until.findObject(By.text(Pattern.compile("(?i)cancel"))), 8000)) {
                    "Missing Cancel in the system prompt"
                }
                check(device.currentPackageName == "com.android.systemui" && device.hasObject(single))
                cancel.click()
                check(device.wait(Until.gone(single), 10000)) { "Android consent prompt still open" }
                awaitStopped()
                await("Lab focused after Android cancellation") { host.hasWindowFocus() && host.message == "Cancelled" }
                return
            }
            instrumentation.runOnMainSync { host.confirm() }
            await("only hidden chart accepted") { host.step == Step.SWITCH }
            instrumentation.runOnMainSync { host.startActivity(launch) }
            if (mode == Mode.APP_PNG) {
                await("PNG saved") { host.step == Step.HOME && host.message == "PNG saved" }
                foregroundLab()
                context.contentResolver.openInputStream(checkNotNull(file)).use { input ->
                    checkChart(checkNotNull(BitmapFactory.decodeStream(input)))
                }
                assertNull(host.capture)
                return
            }
            if (mode == Mode.APP_MP4) {
                await("video recording") { host.step == Step.RUN && (host.current?.ms ?: 0) > 3000 }
                foregroundLab()
                await("video finalized when app hidden") {
                    host.step == Step.HOME && host.history.any { it.summary.mode == Mode.APP_MP4 && it.summary.end == End.HIDDEN }
                }
                val reader = MediaMetadataRetriever()
                try {
                    reader.setDataSource(context, checkNotNull(file))
                    assertEquals("yes", reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO))
                    assertNull(reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO))
                    checkChart(checkNotNull(reader.getFrameAtTime(1500000L, MediaMetadataRetriever.OPTION_CLOSEST)))
                } finally { reader.release() }
                assertNull(host.capture)
                return
            }
            await("live projection") { host.step == Step.RUN && (host.current?.received ?: 0.0) > 0.0 }
            if (exit == Exit.NOTIFICATION) {
                await("foreground service stop action") { labNote()?.actions?.size == 1 && host.preview }
                check(device.wait(Until.hasObject(By.pkg(fixture)), 10000))
                val stop = checkNotNull(labNote()?.actions).single()
                assertEquals("Stop sharing", stop.title.toString())
                checkNotNull(stop.actionIntent).send()
                awaitStopped()
                foregroundLab()
            } else {
                foregroundLab()
                await("hidden frame cleared") { !host.preview }
                instrumentation.runOnMainSync { host.finishRun(End.USER) }
                awaitStopped()
            }
            await("release and local evidence") {
                host.history.firstOrNull()?.summary?.let {
                    it.time >= started && it.mode == Mode.APP_VIEW && it.end == End.USER && (it.received ?: 0.0) > 0
                } == true
            }
        }
    }

    private fun checkChart(image: Bitmap) {
        assertTrue(image.width > 0 && image.height > 0)
        val pixel = image.getPixel(image.width / 4, image.height / 4)
        assertTrue("Expected the blue chart background", Color.blue(pixel) > Color.green(pixel) + 20 &&
            Color.green(pixel) > Color.red(pixel) + 15)
    }
}
