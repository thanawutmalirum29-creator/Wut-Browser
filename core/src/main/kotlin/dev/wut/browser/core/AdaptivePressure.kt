package dev.wut.browser.core

enum class PressureLevel { NORMAL, ELEVATED, CONSTRAINED, CRITICAL }

/** Main-process metrics are not per-tab or whole-WebView-renderer measurements. Null is unknown. */
data class DeviceMetrics(
    val sampledAtElapsedMs: Long = 0,
    val totalMemoryBytes: Long? = null,
    val availableMemoryBytes: Long? = null,
    val lowMemory: Boolean? = null,
    val memoryThresholdBytes: Long? = null,
    val isLowRamDevice: Boolean? = null,
    val appCpuPercentOneCore: Double? = null,
    val appPssKb: Int? = null,
    val pssSampledAtElapsedMs: Long? = null,
    val batteryPercent: Int? = null,
    val charging: Boolean? = null,
    val powerSaveMode: Boolean? = null,
    val thermalStatus: Int? = null,
    val thermalHeadroom: Double? = null,
    val thermalHeadroomSampledAtElapsedMs: Long? = null,
    /** Native API35+ status-to-headroom thresholds; absent/partial/invalid maps use the fallback. */
    val thermalHeadroomThresholds: Map<Int, Double>? = null,
)

data class AdaptivePerformanceState(
    val metrics: DeviceMetrics = DeviceMetrics(),
    val pressure: PressureLevel = PressureLevel.NORMAL,
    val recommendedResidentCap: Int = 2,
    val suggestedMaxVisiblePanes: Int = 2,
    val reasons: List<String> = emptyList(),
)

data class ResourceGuidance(
    val residentCap: Int,
    val maxVisiblePanes: Int,
    val reduceBrowserEffects: Boolean,
    val reason: String,
)

private enum class SignalDomain { MEMORY, THERMAL_STATUS, THERMAL_HEADROOM, CPU, POWER, BATTERY }
private data class Signal(val domain: SignalDomain, val level: PressureLevel, val reason: String)

/** Fast escalation; a stable cooldown is required for each one-level recovery. Uses monotonic time. */
class PressureTracker(private val recoveryCooldownMs: Long = 45_000L) {
    var level: PressureLevel = PressureLevel.NORMAL
        private set
    private var recoverySince: Long? = null
    private var previousTime = 0L
    private var heldDomains = emptySet<SignalDomain>()
    private var heldReasons = emptyList<String>()

    init { require(recoveryCooldownMs > 0) }

    /** A real OS trim callback is a pressure signal, not a fabricated RAM measurement. */
    fun raiseMemoryPressure(pressure: PressureLevel, elapsedMs: Long) {
        if (pressure.ordinal < level.ordinal) return
        level = pressure
        previousTime = elapsedMs
        recoverySince = null
        heldDomains = heldDomains + SignalDomain.MEMORY
        heldReasons = (heldReasons + "Android memory trim callback").distinct()
    }

    fun snapshot(metrics: DeviceMetrics): AdaptivePerformanceState = stateFor(metrics, heldReasons)

    fun update(metrics: DeviceMetrics): AdaptivePerformanceState {
        val now = metrics.sampledAtElapsedMs
        if (now < previousTime) recoverySince = null
        previousTime = now
        val signals = classify(metrics)
        val desired = signals.maxByOrNull { it.level.ordinal }?.level
        val availableDomains = signals.map { it.domain }.toSet()
        when {
            desired == null -> recoverySince = null
            desired.ordinal > level.ordinal -> {
                level = desired
                recoverySince = null
                val highest = signals.filter { it.level == desired }
                val unmeasured = heldDomains - availableDomains
                heldDomains = highest.map { it.domain }.toSet() + unmeasured
                heldReasons = (highest.map { it.reason } + if (unmeasured.isEmpty()) emptyList() else heldReasons).distinct()
            }
            desired == level -> {
                recoverySince = null
                val highest = signals.filter { it.level == desired && it.level != PressureLevel.NORMAL }
                val unmeasured = heldDomains - availableDomains
                heldDomains = highest.map { it.domain }.toSet() + unmeasured
                heldReasons = (highest.map { it.reason } + if (unmeasured.isEmpty()) emptyList() else heldReasons).distinct()
            }
            heldDomains.all { it in availableDomains } -> {
                val since = recoverySince
                if (since == null) recoverySince = now
                else if (now - since >= recoveryCooldownMs) {
                    level = PressureLevel.entries[level.ordinal - 1]
                    recoverySince = if (level.ordinal > desired.ordinal) now else null
                    if (level == desired) {
                        val highest = signals.filter { it.level == desired && it.level != PressureLevel.NORMAL }
                        heldDomains = highest.map { it.domain }.toSet()
                        heldReasons = highest.map { it.reason }
                    }
                }
            }
            else -> recoverySince = null
        }
        val reasons = when {
            desired == null -> listOf("Device pressure metrics unavailable; previous pressure retained")
            desired.ordinal < level.ordinal && heldDomains.any { it !in availableDomains } ->
                heldReasons + "Recovery paused until the pressure source can be measured"
            desired.ordinal < level.ordinal -> heldReasons + "Waiting for stable recovery cooldown"
            else -> heldReasons
        }
        return stateFor(metrics, reasons)
    }

    private fun stateFor(metrics: DeviceMetrics, reasons: List<String>): AdaptivePerformanceState {
        val cap = baseResidentCap(metrics)
        val pressureCap = when (level) {
            PressureLevel.NORMAL -> cap
            PressureLevel.ELEVATED -> minOf(cap, 4)
            PressureLevel.CONSTRAINED -> minOf(cap, 2)
            PressureLevel.CRITICAL -> 1
        }
        val panes = when {
            level == PressureLevel.CRITICAL || metrics.isLowRamDevice == true || cap <= 1 -> 1
            level == PressureLevel.CONSTRAINED || cap <= 2 -> 2
            else -> 4
        }
        return AdaptivePerformanceState(metrics, level, pressureCap, panes, reasons)
    }

    companion object {
        private const val MIB = 1024L * 1024

        /** Conservative starting budgets, not per-tab RAM estimates or promises of capacity. */
        fun baseResidentCap(metrics: DeviceMetrics): Int = when {
            metrics.isLowRamDevice == true -> 1
            metrics.totalMemoryBytes == null || metrics.totalMemoryBytes <= 0 -> 2
            metrics.totalMemoryBytes < 3L * 1024 * MIB -> 1
            metrics.totalMemoryBytes < 5L * 1024 * MIB -> 2
            metrics.totalMemoryBytes < 7L * 1024 * MIB -> 3
            // Kernel-reported RAM is lower than the advertised 8/12 GB device classes.
            metrics.totalMemoryBytes < 11L * 1024 * MIB -> 4
            else -> 8
        }

        private fun classify(m: DeviceMetrics): List<Signal> = buildList {
            val total = m.totalMemoryBytes?.takeIf { it > 0 }
            val available = m.availableMemoryBytes?.takeIf { it >= 0 && (total == null || it <= total) }
            if (m.lowMemory == true) add(Signal(SignalDomain.MEMORY, PressureLevel.CRITICAL, "Android reports low system memory"))
            else if (total != null && available != null) {
                val ratio = available.toDouble() / total
                val threshold = m.memoryThresholdBytes?.takeIf { it in 1..total } ?: 0L
                val level = when {
                    available <= maxOf(threshold, 128 * MIB) || ratio <= .07 -> PressureLevel.CRITICAL
                    available <= 256 * MIB || ratio <= .14 -> PressureLevel.CONSTRAINED
                    available <= 512 * MIB || ratio <= .22 -> PressureLevel.ELEVATED
                    else -> PressureLevel.NORMAL
                }
                add(Signal(SignalDomain.MEMORY, level, "System available memory pressure"))
            }
            val status = m.thermalStatus?.takeIf { it in 0..6 }
            val headroom = m.thermalHeadroom?.takeIf { it.isFinite() && it >= 0 }
            if (status != null) {
                val statusLevel = when {
                    status == 0 -> PressureLevel.NORMAL
                    status >= 3 -> PressureLevel.CRITICAL
                    status == 2 -> PressureLevel.CONSTRAINED
                    else -> PressureLevel.ELEVATED
                }
                add(Signal(SignalDomain.THERMAL_STATUS, statusLevel, "Android thermal status pressure"))
            }
            if (headroom != null) {
                // A sub-1.0 headroom does not identify the same throttling status on every
                // device. Use the platform's complete calibration when available; never
                // substitute an assumed value for a missing, sparse or invalid native map.
                val thresholds = m.thermalHeadroomThresholds?.takeIf { values ->
                    (1..3).all(values::containsKey) && values[3] == 1.0 &&
                        values.keys.all { it in 1..6 } && values.values.all { it.isFinite() && it > 0 } &&
                        values.toSortedMap().values.zipWithNext().all { (lower, higher) -> lower < higher }
                }
                val headroomLevel = when {
                    headroom >= 1.0 -> PressureLevel.CRITICAL
                    headroom >= (thresholds?.get(2) ?: .8) -> PressureLevel.CONSTRAINED
                    headroom >= (thresholds?.get(1) ?: .5) -> PressureLevel.ELEVATED
                    else -> PressureLevel.NORMAL
                }
                val basis = if (thresholds == null) "fallback thresholds" else "device thresholds"
                add(Signal(SignalDomain.THERMAL_HEADROOM, headroomLevel, "Android thermal headroom pressure ($basis)"))
            }
            m.appCpuPercentOneCore?.takeIf { it.isFinite() && it >= 0 }?.let {
                add(Signal(SignalDomain.CPU, if (it >= 160) PressureLevel.ELEVATED else PressureLevel.NORMAL, "High measured main-process CPU usage"))
            }
            m.powerSaveMode?.let {
                add(Signal(SignalDomain.POWER, if (it) PressureLevel.ELEVATED else PressureLevel.NORMAL, "Android power saver is enabled"))
            }
            m.batteryPercent?.takeIf { it in 0..100 && (it > 15 || m.charging != null) }?.let {
                add(Signal(SignalDomain.BATTERY, if (it <= 15 && m.charging == false) PressureLevel.ELEVATED else PressureLevel.NORMAL, "Low battery while not charging"))
            }
        }
    }
}
