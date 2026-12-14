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
import java.util.concurrent.Executors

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

/** On-screen diagnostics only. PSS/package queries run off the UI thread, never in a tight loop. */
class DiagnosticsSampler(context: Context) {
    private val application = context.applicationContext
    private val handler = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor { task -> Thread(task, "wut-diagnostics").apply { isDaemon = true } }
    private var running = false
    private var disposed = false
    private var collecting = false
    private var generation = 0L
    private var previousWall = 0L
    private var previousCpu = 0L
    private var frames = 0L
    private var choreographer: Choreographer? = null
    private var cachedVersion: String? = null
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
            collect()
            handler.postDelayed(this, 3_000L)
        }
    }

    fun start() {
        check(Looper.myLooper() == Looper.getMainLooper())
        if (running || disposed) return
        running = true
        sample = DiagnosticsSample()
        generation++
        frames = 0
        previousWall = SystemClock.elapsedRealtime()
        previousCpu = Process.getElapsedCpuTime()
        choreographer = Choreographer.getInstance()
        choreographer?.postFrameCallback(frameCallback)
        collect()
        handler.postDelayed(tick, 3_000L)
    }

    fun stop() {
        check(Looper.myLooper() == Looper.getMainLooper())
        running = false
        generation++
        handler.removeCallbacks(tick)
        choreographer?.removeFrameCallback(frameCallback)
        choreographer = null
        previousWall = 0
        frames = 0
    }

    fun dispose() {
        stop()
        disposed = true
        worker.shutdownNow()
    }

    private fun collect() {
        if (!running || disposed || collecting) return
        val token = generation
        val now = SystemClock.elapsedRealtime()
        val cpu = Process.getElapsedCpuTime()
        val elapsed = if (previousWall > 0) (now - previousWall).coerceAtLeast(0) else 0
        val cpuPercent = if (elapsed >= 100) (cpu - previousCpu).coerceAtLeast(0).toDouble() * 100.0 / elapsed else null
        val cadence = if (elapsed >= 100) frames.toDouble() * 1000.0 / elapsed else null
        previousWall = now
        previousCpu = cpu
        frames = 0
        collecting = true
        worker.execute {
            val memory = runCatching { Debug.MemoryInfo().also { Debug.getMemoryInfo(it) }.totalPss.takeIf { it > 0 } }.getOrNull()
            val runtime = Runtime.getRuntime()
            val version = cachedVersion ?: runCatching { WebViewCompat.getCurrentWebViewPackage(application)?.let { "${it.packageName} ${it.versionName}" } }.getOrNull().orEmpty().ifEmpty { "Unavailable" }.also { cachedVersion = it }
            val result = DiagnosticsSample(
                timestampMillis = System.currentTimeMillis(),
                memoryPssKb = memory,
                heapUsedBytes = runtime.totalMemory() - runtime.freeMemory(),
                cpuPercentOneCore = cpuPercent,
                uiFrameCallbacksPerSecond = cadence,
                webViewVersion = version,
                sampleWindowMillis = elapsed,
            )
            handler.post {
                collecting = false
                if (running && !disposed && token == generation) sample = result
            }
        }
    }
}
