package dev.wut.browser.performance

import android.app.ActivityManager
import android.content.BroadcastReceiver
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import android.util.Log
import androidx.annotation.RequiresApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import dev.wut.browser.BuildConfig
import dev.wut.browser.core.AdaptivePerformanceState
import dev.wut.browser.core.DeviceMetrics
import dev.wut.browser.core.PressureLevel
import dev.wut.browser.core.PressureTracker
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/**
 * Foreground-only, low-frequency observation of actual Android APIs. No game scripts, frame
 * busy-loop, renderer-memory attribution or per-tab memory guesses. PSS is sampled >=30s apart;
 * thermal headroom >=15s apart. Values unsupported by firmware remain null.
 */
class AdaptivePerformanceManager(context: Context, onSample: (AdaptivePerformanceState) -> Unit) {
    private val app = context.applicationContext
    private val activityManager = app.getSystemService(ActivityManager::class.java)
    private val powerManager = app.getSystemService(PowerManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor { task -> Thread(task, "WutPressureSampler").apply { isDaemon = true } }
    private var callback: ((AdaptivePerformanceState) -> Unit)? = onSample
    private val tracker = PressureTracker()
    @Volatile private var running = false
    private var disposed = false
    private var generation = 0L
    private var sampling = false
    private var receiverRegistered = false
    private var removeThermalListener: (() -> Unit)? = null
    @Volatile private var batteryPercent: Int? = null
    @Volatile private var charging: Boolean? = null
    @Volatile private var thermalStatus: Int? = null
    private var lastCpu: Long? = null
    private var lastCpuAt: Long? = null
    private var lastPssAt: Long? = null
    private var lastPss: Int? = null
    private var lastHeadroomAt: Long? = null
    private var lastHeadroom: Double? = null
    private var lastHeadroomThresholds: Map<Int, Double>? = null
    private var lastRequestAt = Long.MIN_VALUE
    private var workerGeneration = -1L
    var state by mutableStateOf(AdaptivePerformanceState())
        private set

    private val tick = Runnable { requestSample() }
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (!running || intent == null) return
            if (intent.action == Intent.ACTION_BATTERY_CHANGED) updateBattery(intent)
            requestSampleSoon()
        }
    }

    fun start() {
        checkMain()
        if (running || disposed) return
        running = true
        generation++
        if (!receiverRegistered) runCatching {
            val filter = IntentFilter(Intent.ACTION_BATTERY_CHANGED).apply { addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED) }
            ContextCompat.registerReceiver(app, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)?.let(::updateBattery)
            receiverRegistered = true
        }
        if (Build.VERSION.SDK_INT >= 29) registerThermalListener()
        requestSampleSoon()
    }

    fun stop() {
        checkMain()
        running = false
        generation++
        main.removeCallbacks(tick)
        if (receiverRegistered) runCatching { app.unregisterReceiver(receiver) }
        receiverRegistered = false
        removeThermalListener?.invoke()
        removeThermalListener = null
    }

    fun dispose() {
        checkMain()
        if (disposed) return
        stop()
        disposed = true
        callback = null
        worker.shutdownNow()
    }

    @Suppress("DEPRECATION")
    fun onTrimMemory(level: Int) {
        checkMain()
        // Android can request reclamation after onStop. React to that real callback without
        // restarting the sampler or adding a background timer.
        if (disposed) return
        val pressure = when {
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL || level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND -> PressureLevel.CRITICAL
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW -> PressureLevel.CONSTRAINED
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE -> PressureLevel.ELEVATED
            else -> return
        }
        tracker.raiseMemoryPressure(pressure, SystemClock.elapsedRealtime())
        publish(tracker.snapshot(state.metrics))
        requestSampleSoon()
    }

    private fun requestSampleSoon() {
        if (!running || disposed) return
        main.removeCallbacks(tick)
        val elapsed = if (lastRequestAt == Long.MIN_VALUE) 1_000L else SystemClock.elapsedRealtime() - lastRequestAt
        main.postDelayed(tick, (1_000L - elapsed).coerceAtLeast(0))
    }

    private fun requestSample() {
        checkMain()
        if (!running || disposed) return
        if (sampling) { main.postDelayed(tick, SAMPLE_INTERVAL_MS); return }
        sampling = true
        val capturedGeneration = generation
        lastRequestAt = SystemClock.elapsedRealtime()
        worker.execute {
            if (workerGeneration != capturedGeneration) { lastCpu = null; lastCpuAt = null; workerGeneration = capturedGeneration }
            val metrics = runCatching { measure() }.getOrElse { DeviceMetrics(sampledAtElapsedMs = SystemClock.elapsedRealtime()) }
            main.post {
                sampling = false
                if (running && !disposed && generation == capturedGeneration) {
                    publish(tracker.update(metrics))
                    main.removeCallbacks(tick)
                    main.postDelayed(tick, SAMPLE_INTERVAL_MS)
                } else if (running && !disposed) requestSampleSoon()
            }
        }
    }

    private fun measure(): DeviceMetrics {
        val now = SystemClock.elapsedRealtime()
        val memory = runCatching { ActivityManager.MemoryInfo().also { activityManager.getMemoryInfo(it) } }.getOrNull()
        val cpu = Process.getElapsedCpuTime()
        val previousCpuAt = lastCpuAt
        val previousCpu = lastCpu
        val elapsed = previousCpuAt?.let { now - it }
        val percentage = if (elapsed != null && elapsed >= 250 && previousCpu != null && cpu >= previousCpu) {
            (cpu - previousCpu).toDouble() * 100.0 / elapsed
        } else null
        lastCpu = cpu
        lastCpuAt = now
        if (lastPssAt == null || now - lastPssAt!! >= PSS_INTERVAL_MS) {
            lastPss = runCatching { Debug.MemoryInfo().also { Debug.getMemoryInfo(it) }.totalPss.takeIf { it > 0 } }.getOrNull()
            lastPssAt = now
        }
        if (Build.VERSION.SDK_INT >= 30 && (lastHeadroomAt == null || now - lastHeadroomAt!! >= HEADROOM_INTERVAL_MS)) {
            lastHeadroom = runCatching { powerManager.getThermalHeadroom(10).toDouble().takeIf { it.isFinite() && it >= 0 } }.getOrNull()
            // API36+ thresholds may change. Observe them with each headroom sample rather
            // than caching one boot-time calibration or inferring it from the OS version.
            lastHeadroomThresholds = if (Build.VERSION.SDK_INT >= 35) readHeadroomThresholds() else null
            lastHeadroomAt = now
        }
        val status = if (Build.VERSION.SDK_INT >= 29) runCatching { powerManager.currentThermalStatus }.getOrNull() else null
        thermalStatus = status
        return DeviceMetrics(
            sampledAtElapsedMs = now,
            totalMemoryBytes = memory?.totalMem?.takeIf { it > 0 },
            availableMemoryBytes = memory?.availMem?.takeIf { it >= 0 },
            lowMemory = memory?.lowMemory,
            memoryThresholdBytes = memory?.threshold?.takeIf { it > 0 },
            isLowRamDevice = runCatching { activityManager.isLowRamDevice }.getOrNull(),
            appCpuPercentOneCore = percentage,
            appPssKb = lastPss,
            pssSampledAtElapsedMs = lastPssAt,
            batteryPercent = batteryPercent,
            charging = charging,
            powerSaveMode = runCatching { powerManager.isPowerSaveMode }.getOrNull(),
            thermalStatus = status,
            thermalHeadroom = lastHeadroom,
            thermalHeadroomSampledAtElapsedMs = lastHeadroomAt,
            thermalHeadroomThresholds = lastHeadroomThresholds,
        )
    }

    @RequiresApi(35)
    private fun readHeadroomThresholds(): Map<Int, Double>? = runCatching {
        powerManager.thermalHeadroomThresholds.mapValues { (_, value) -> value.toDouble() }
    }.getOrNull()

    @RequiresApi(29)
    private fun registerThermalListener() {
        if (removeThermalListener != null) return
        runCatching {
            val listener = PowerManager.OnThermalStatusChangedListener { value ->
                if (running && !disposed) {
                    thermalStatus = value
                    // Thermal status is a fresh real measurement; avoid waiting for the next poll.
                    val thermalOnly = DeviceMetrics(sampledAtElapsedMs = SystemClock.elapsedRealtime(), thermalStatus = value)
                    val pressureState = tracker.update(thermalOnly)
                    if (pressureState.pressure != state.pressure) publish(tracker.snapshot(state.metrics.copy(thermalStatus = value)))
                    requestSampleSoon()
                }
            }
            powerManager.addThermalStatusListener(ContextCompat.getMainExecutor(app), listener)
            removeThermalListener = { runCatching { powerManager.removeThermalStatusListener(listener) }; Unit }
        }
    }

    private fun updateBattery(intent: Intent) {
        val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        batteryPercent = if (level >= 0 && scale > 0) ((level.toLong() * 100) / scale).toInt().coerceIn(0, 100) else null
        charging = when (intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)) {
            BatteryManager.BATTERY_STATUS_CHARGING, BatteryManager.BATTERY_STATUS_FULL -> true
            BatteryManager.BATTERY_STATUS_DISCHARGING, BatteryManager.BATTERY_STATUS_NOT_CHARGING -> false
            else -> null
        }
    }

    private fun publish(value: AdaptivePerformanceState) {
        state = value
        if (BuildConfig.DEBUG) {
            // CI retains logcat. These are actual API observations, not inputs to policy;
            // omit page/session identifiers and keep unsupported values explicitly null.
            val metrics = value.metrics
            val thresholds = metrics.thermalHeadroomThresholds?.let { values ->
                JSONObject().apply {
                    values.forEach { (status, headroom) ->
                        put(status.toString(), headroom.takeIf(Double::isFinite) ?: JSONObject.NULL)
                    }
                }
            }
            val observation = JSONObject().put("sampledAtElapsedMs", metrics.sampledAtElapsedMs)
                .put("pressure", value.pressure.name).put("recommendedResidentCap", value.recommendedResidentCap)
                .put("reasons", JSONArray(value.reasons))
                .put("totalMemoryBytes", metrics.totalMemoryBytes ?: JSONObject.NULL)
                .put("availableMemoryBytes", metrics.availableMemoryBytes ?: JSONObject.NULL)
                .put("lowMemory", metrics.lowMemory ?: JSONObject.NULL)
                .put("memoryThresholdBytes", metrics.memoryThresholdBytes ?: JSONObject.NULL)
                .put("isLowRamDevice", metrics.isLowRamDevice ?: JSONObject.NULL)
                .put("appCpuPercentOneCore", metrics.appCpuPercentOneCore?.takeIf(Double::isFinite) ?: JSONObject.NULL)
                .put("appPssKb", metrics.appPssKb ?: JSONObject.NULL)
                .put("pssSampledAtElapsedMs", metrics.pssSampledAtElapsedMs ?: JSONObject.NULL)
                .put("batteryPercent", metrics.batteryPercent ?: JSONObject.NULL)
                .put("charging", metrics.charging ?: JSONObject.NULL)
                .put("powerSaveMode", metrics.powerSaveMode ?: JSONObject.NULL)
                .put("thermalStatus", metrics.thermalStatus ?: JSONObject.NULL)
                .put("thermalHeadroom", metrics.thermalHeadroom?.takeIf(Double::isFinite) ?: JSONObject.NULL)
                .put("thermalHeadroomSampledAtElapsedMs", metrics.thermalHeadroomSampledAtElapsedMs ?: JSONObject.NULL)
                .put("thermalHeadroomThresholds", thresholds ?: JSONObject.NULL)
            Log.i("WutPressure", observation.toString())
        }
        callback?.invoke(value)
    }
    private fun checkMain() = check(Looper.myLooper() == Looper.getMainLooper()) { "Sampler lifecycle must run on main thread" }

    companion object {
        const val SAMPLE_INTERVAL_MS = 8_000L
        const val PSS_INTERVAL_MS = 30_000L
        const val HEADROOM_INTERVAL_MS = 15_000L
    }
}
