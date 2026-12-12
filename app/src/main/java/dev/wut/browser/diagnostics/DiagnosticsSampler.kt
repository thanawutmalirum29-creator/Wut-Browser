package dev.wut.browser.diagnostics

import android.content.Context
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.view.Choreographer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.webkit.WebViewCompat

data class DiagnosticsSample(
    val timestampMillis: Long = 0,
    val memoryPssKb: Int? = null,
    val heapUsedBytes: Long? = null,
    /** One fully used CPU core is 100%; multiple busy app threads may exceed 100%. */
    val cpuPercentOneCore: Double? = null,
    /** Callback cadence in the app UI process, not WebView/game rendered FPS. */
    val uiFrameCallbacksPerSecond: Double? = null,
    val webViewVersion: String = "Unknown",
    val sampleWindowMillis: Long = 0,
)

/** No telemetry leaves the device. Collection is explicitly stopped outside diagnostics/foreground. */
class DiagnosticsSampler(context: Context) {
    private val application = context.applicationContext
    private val handler = Handler(Looper.getMainLooper())
    private var running = false
    private var previousWall = 0L
    private var previousCpu = 0L
    private var frames = 0L
    private var choreographer: Choreographer? = null
    var sample by mutableStateOf(DiagnosticsSample())
        private set

    private val frameCallback = object : Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            if (!running) return
            frames++
            choreographer?.postFrameCallback(this)
        }
    }
    private val tick = object : Runnable {
        override fun run() {
            if (!running) return
            sampleNow()
            handler.postDelayed(this, 2_000L)
        }
    }

    fun start() {
        check(Looper.myLooper() == Looper.getMainLooper())
        if (running) return
        running = true
        frames = 0
        previousWall = SystemClock.elapsedRealtime()
        previousCpu = Process.getElapsedCpuTime()
        choreographer = Choreographer.getInstance()
        choreographer?.postFrameCallback(frameCallback)
        sample = readSample(null, null, 0)
        handler.postDelayed(tick, 2_000L)
    }

    fun stop() {
        check(Looper.myLooper() == Looper.getMainLooper())
        running = false
        handler.removeCallbacks(tick)
        choreographer?.removeFrameCallback(frameCallback)
        choreographer = null
        previousWall = 0
        frames = 0
    }

    fun sampleNow(): DiagnosticsSample {
        check(Looper.myLooper() == Looper.getMainLooper())
        val now = SystemClock.elapsedRealtime()
        val cpu = Process.getElapsedCpuTime()
        val elapsed = if (previousWall > 0) (now - previousWall).coerceAtLeast(0) else 0
        val cpuPercent = if (elapsed >= 100) (cpu - previousCpu).coerceAtLeast(0).toDouble() * 100.0 / elapsed else null
        val cadence = if (running && elapsed >= 100) frames.toDouble() * 1000.0 / elapsed else null
        previousWall = now
        previousCpu = cpu
        frames = 0
        sample = readSample(cpuPercent, cadence, elapsed)
        return sample
    }

    private fun readSample(cpu: Double?, cadence: Double?, window: Long): DiagnosticsSample {
        val memory = runCatching { Debug.MemoryInfo().also { Debug.getMemoryInfo(it) }.totalPss.takeIf { it > 0 } }.getOrNull()
        val runtime = Runtime.getRuntime()
        val version = runCatching { WebViewCompat.getCurrentWebViewPackage(application)?.let { "${it.packageName} ${it.versionName}" } }
            .getOrNull() ?: "Unavailable"
        return DiagnosticsSample(
            timestampMillis = System.currentTimeMillis(),
            memoryPssKb = memory,
            heapUsedBytes = runtime.totalMemory() - runtime.freeMemory(),
            cpuPercentOneCore = cpu,
            uiFrameCallbacksPerSecond = cadence,
            webViewVersion = version,
            sampleWindowMillis = window,
        )
    }
}
