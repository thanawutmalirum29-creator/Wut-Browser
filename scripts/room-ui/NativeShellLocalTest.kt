package dev.wut.browser.runtime

import android.content.pm.PackageInfo
import android.os.Looper
import android.webkit.WebView
import dev.wut.browser.MainActivity
import dev.wut.browser.core.EngineRoute
import dev.wut.browser.core.ProviderState
import java.time.Duration
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements

@Implements(WebView::class)
class MissingProvider {
    companion object {
        @JvmStatic @Implementation fun getCurrentWebViewPackage(): PackageInfo? = null
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [26,27,28,29,30,31,32,33,34,35,36], shadows = [MissingProvider::class])
class NativeShellLocalTest {
    // Comparable host JVM timings only. Excludes Robolectric startup, includes activity creation.
    @Test fun noProviderCanLaunchAndStopWithoutRenderer() {
        val factory = Class.forName("java.lang.management.ManagementFactory")
        val jvm = factory.getMethod("getRuntimeMXBean").invoke(null)
        val cpu = factory.getMethod("getOperatingSystemMXBean").invoke(null)
        val wallClock = Class.forName("java.lang.management.RuntimeMXBean").getMethod("getUptime")
        val cpuClock = Class.forName("com.sun.management.OperatingSystemMXBean").getMethod("getProcessCpuTime")
        fun wallMs() = wallClock.invoke(jvm) as Long
        fun cpuNs() = cpuClock.invoke(cpu) as Long
        val loop = shadowOf(Looper.getMainLooper())
        repeat(if (android.os.Build.VERSION.SDK_INT == 35) 4 else 1) { i ->
            val start = wallMs()
            val used = cpuNs()
            val activity = Robolectric.buildActivity(MainActivity::class.java).setup()
            val main = activity.get()
            while (runCatching { main.engines }.isFailure && wallMs() - start < 10000) {
                loop.idleFor(Duration.ofMillis(16))
                Thread.sleep(5)
            }
            loop.idleFor(Duration.ofMillis(64))
            val elapsed = wallMs() - start
            val cpuMs = (cpuNs() - used) / 1000000
            val heapMiB = Runtime.getRuntime().let { it.totalMemory() - it.freeMemory() } / 1048576
            println("sdk=${android.os.Build.VERSION.SDK_INT} shell run=$i wallMs=$elapsed jvmCpuMs=$cpuMs jvmHeapMiB=$heapMiB")
            assertEquals(ProviderState.MISSING, main.engines.report.capabilities.provider)
            assertEquals(EngineRoute.NATIVE, main.engines.route)
            assertNull(main.gecko)
            assertTrue(runCatching { main.engine }.isFailure)
            assertTrue(main.window.decorView.isAttachedToWindow)
            activity.pause().stop().destroy()
            loop.idle()
        }
    }
}
