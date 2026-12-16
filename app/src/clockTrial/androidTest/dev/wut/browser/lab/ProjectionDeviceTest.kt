package dev.wut.browser.lab

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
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
    @Test fun consentAndReceiveOnlyTheEmulatorChart() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        check(Build.VERSION.SDK_INT == 35 && Build.HARDWARE in listOf("ranchu", "goldfish"))
        check(context.packageName == "dev.wut.browser.trial041")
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
                    .appTasks.first { it.taskInfo.taskId == host.taskId }
                task.moveToFront()
                await("Lab focus") { host.hasWindowFocus() }
            }
            await("Lab ready") { host.hasWindowFocus() }
            scenario.onActivity { it.chooseApp(Mode.APP_VIEW) }
            val single = By.text(Pattern.compile("(?i)(a single app|single app|one app|one app only)"))
            val start = By.text(Pattern.compile("(?i)start( now)?|continue"))
            check(device.wait(Until.hasObject(single), 15000)) { "No explicit single-app option" }
            val proceed = checkNotNull(device.wait(Until.findObject(start), 8000)) { "No confirmation for single app" }
            check(device.currentPackageName == "com.android.systemui" && device.hasObject(single))
            proceed.click()
            val chart = checkNotNull(device.wait(Until.findObject(By.text("A Wut Chart")), 20000)) { "Chart not offered" }
            chart.click()
            check(device.wait(Until.hasObject(By.pkg(fixture)), 20000)) { "Chart not opened" }
            foregroundLab()
            await("grant delivered") { host.step == Step.CONFIRM }
            instrumentation.runOnMainSync { host.confirm() }
            await("only hidden chart accepted") { host.step == Step.SWITCH }
            instrumentation.runOnMainSync { host.startActivity(launch) }
            await("live projection") { host.step == Step.RUN && (host.current?.received ?: 0.0) > 0.0 }
            foregroundLab()
            await("hidden frame cleared") { !host.preview }
            instrumentation.runOnMainSync { host.finishRun(End.USER) }
            await("release and local evidence") {
                host.sessionId == null && host.capture == null && host.history.any {
                    it.summary.mode == Mode.APP_VIEW && (it.summary.received ?: 0.0) > 0
                }
            }
        }
    }
}
