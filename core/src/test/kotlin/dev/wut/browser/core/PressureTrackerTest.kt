package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

class PressureTrackerTest {
    private val gib = 1024L * 1024 * 1024
    private val calibratedThresholds = mapOf(1 to .9333333333333333, 2 to .9666666666666667, 3 to 1.0)
    private fun normal(at: Long) = DeviceMetrics(
        sampledAtElapsedMs = at, totalMemoryBytes = 4 * gib, availableMemoryBytes = 2 * gib,
        memoryThresholdBytes = 128 * 1024 * 1024, lowMemory = false, isLowRamDevice = false,
        thermalStatus = 0, thermalHeadroom = 0.2, appCpuPercentOneCore = 10.0,
        batteryPercent = 80, charging = false, powerSaveMode = false,
    )

    @Test fun `measured low memory and severe thermal status raise pressure immediately`() {
        val ramTracker = PressureTracker()
        assertEquals(PressureLevel.CRITICAL, ramTracker.update(normal(0).copy(lowMemory = true)).pressure)
        val thermalTracker = PressureTracker()
        assertEquals(PressureLevel.CONSTRAINED, thermalTracker.update(normal(0).copy(thermalStatus = 2)).pressure)
        assertEquals(PressureLevel.CRITICAL, thermalTracker.update(normal(1).copy(thermalStatus = 3)).pressure)
        val headroomTracker = PressureTracker()
        assertEquals(PressureLevel.CRITICAL, headroomTracker.update(normal(1).copy(thermalHeadroom = 1.1)).pressure)
    }

    @Test fun `device calibration keeps observed below-light headroom at normal pressure`() {
        val metrics = normal(0).copy(
            totalMemoryBytes = 12 * gib, availableMemoryBytes = 8 * gib,
            thermalHeadroom = .9033333333333333, thermalHeadroomThresholds = calibratedThresholds,
        )
        val state = PressureTracker().update(metrics)
        assertEquals(PressureLevel.NORMAL, state.pressure)
        assertEquals(8, state.recommendedResidentCap)
        assertEquals(metrics, state.metrics)
        assertTrue(state.reasons.isEmpty())
    }

    @Test fun `valid device thresholds classify their actual boundaries and severe remains critical`() {
        val light = calibratedThresholds.getValue(1)
        val moderate = calibratedThresholds.getValue(2)
        val cases = listOf(
            Math.nextDown(light) to PressureLevel.NORMAL,
            light to PressureLevel.ELEVATED,
            Math.nextDown(moderate) to PressureLevel.ELEVATED,
            moderate to PressureLevel.CONSTRAINED,
            Math.nextDown(1.0) to PressureLevel.CONSTRAINED,
            1.0 to PressureLevel.CRITICAL,
            1.1 to PressureLevel.CRITICAL,
        )
        for ((headroom, expected) in cases) {
            val actual = PressureTracker().update(normal(0).copy(
                thermalHeadroom = headroom, thermalHeadroomThresholds = calibratedThresholds,
            ))
            assertEquals("Headroom $headroom uses the reported device thresholds", expected, actual.pressure)
        }
    }

    @Test fun `missing partial and invalid device thresholds retain conservative fallback`() {
        val invalidMaps: List<Map<Int, Double>?> = listOf(
            null,
            emptyMap(),
            mapOf(1 to .9333333333333333, 3 to 1.0),
            calibratedThresholds + (1 to Double.NaN),
            calibratedThresholds + (1 to calibratedThresholds.getValue(2)),
            calibratedThresholds + (3 to .99),
            calibratedThresholds + (7 to 1.2),
        )
        for (thresholds in invalidMaps) {
            for ((headroom, expected) in listOf(.6 to PressureLevel.ELEVATED, .9 to PressureLevel.CONSTRAINED, 1.0 to PressureLevel.CRITICAL)) {
                val state = PressureTracker().update(normal(0).copy(
                    thermalHeadroom = headroom, thermalHeadroomThresholds = thresholds,
                ))
                assertEquals("Unusable calibration $thresholds preserves fallback at $headroom", expected, state.pressure)
            }
        }
    }

    @Test fun `calibration never overrides actual thermal status memory pressure or recovery cooldown`() {
        val cool = normal(0).copy(thermalHeadroom = .9033333333333333, thermalHeadroomThresholds = calibratedThresholds)
        assertEquals(PressureLevel.CONSTRAINED, PressureTracker().update(cool.copy(thermalStatus = 2)).pressure)
        assertEquals(PressureLevel.CRITICAL, PressureTracker().update(cool.copy(thermalStatus = 3)).pressure)
        assertEquals(PressureLevel.CRITICAL, PressureTracker().update(cool.copy(lowMemory = true)).pressure)
        val tracker = PressureTracker()
        tracker.update(cool.copy(thermalHeadroom = 1.0))
        tracker.update(cool.copy(sampledAtElapsedMs = 1))
        assertEquals(PressureLevel.CRITICAL, tracker.update(cool.copy(sampledAtElapsedMs = 45_000)).pressure)
        assertEquals(PressureLevel.CONSTRAINED, tracker.update(cool.copy(sampledAtElapsedMs = 45_001)).pressure)
    }

    @Test fun `recovery needs stable cooldown for every level rather than jumping back to normal`() {
        val tracker = PressureTracker()
        tracker.update(normal(0).copy(lowMemory = true))
        assertEquals(PressureLevel.CRITICAL, tracker.update(normal(8_000)).pressure)
        assertEquals(PressureLevel.CRITICAL, tracker.update(normal(52_999)).pressure)
        assertEquals(PressureLevel.CONSTRAINED, tracker.update(normal(53_000)).pressure)
        assertEquals(PressureLevel.ELEVATED, tracker.update(normal(98_000)).pressure)
        assertEquals(PressureLevel.NORMAL, tracker.update(normal(143_000)).pressure)
    }

    @Test fun `renewed pressure and clock rollback restart recovery cooldown`() {
        val tracker = PressureTracker()
        tracker.update(normal(0).copy(lowMemory = true))
        tracker.update(normal(10_000))
        tracker.update(normal(30_000).copy(lowMemory = true))
        tracker.update(normal(31_000))
        assertEquals(PressureLevel.CRITICAL, tracker.update(normal(75_999)).pressure)
        assertEquals(PressureLevel.CONSTRAINED, tracker.update(normal(76_000)).pressure)
        tracker.update(normal(77_000).copy(lowMemory = true))
        tracker.update(normal(80_000))
        tracker.update(normal(1_000))
        assertEquals(PressureLevel.CRITICAL, tracker.update(normal(45_999)).pressure)
        assertEquals(PressureLevel.CONSTRAINED, tracker.update(normal(46_000)).pressure)
    }

    @Test fun `unknown and NaN metrics never stand in for a previously pressured source recovering`() {
        val tracker = PressureTracker()
        tracker.update(normal(0).copy(thermalHeadroom = 1.1))
        assertEquals(PressureLevel.CRITICAL, tracker.update(normal(1).copy(thermalHeadroom = Double.NaN)).pressure)
        assertEquals(PressureLevel.CRITICAL, tracker.update(normal(100_000).copy(thermalHeadroom = null)).pressure)
        assertEquals(PressureLevel.CRITICAL, tracker.update(DeviceMetrics(sampledAtElapsedMs = 200_000)).pressure)
        tracker.update(normal(201_000))
        assertEquals(PressureLevel.CONSTRAINED, tracker.update(normal(246_000)).pressure)
    }

    @Test fun `partial thermal callbacks do not lose an unresolved memory pressure source`() {
        val tracker = PressureTracker()
        tracker.update(normal(0).copy(lowMemory = true))
        tracker.update(DeviceMetrics(sampledAtElapsedMs = 1, thermalStatus = 3))
        tracker.update(DeviceMetrics(sampledAtElapsedMs = 2, thermalStatus = 0))
        val unresolved = tracker.update(DeviceMetrics(sampledAtElapsedMs = 100_000, thermalStatus = 0))
        assertEquals(PressureLevel.CRITICAL, unresolved.pressure)
        assertTrue(unresolved.reasons.any { it.contains("pressure source") })
        tracker.update(normal(101_000))
        assertEquals(PressureLevel.CONSTRAINED, tracker.update(normal(146_000)).pressure)
    }

    @Test fun `real trim pressure joins the same cooldown and lower trim cannot prematurely downgrade`() {
        val tracker = PressureTracker()
        val sample = normal(10_000)
        tracker.update(sample)
        tracker.raiseMemoryPressure(PressureLevel.CRITICAL, 20_000)
        val raised = tracker.snapshot(sample)
        assertEquals(sample, raised.metrics)
        assertEquals(PressureLevel.CRITICAL, raised.pressure)
        tracker.raiseMemoryPressure(PressureLevel.CONSTRAINED, 21_000)
        assertEquals(PressureLevel.CRITICAL, tracker.level)
        tracker.update(normal(22_000))
        assertEquals(PressureLevel.CRITICAL, tracker.update(normal(66_999)).pressure)
        assertEquals(PressureLevel.CONSTRAINED, tracker.update(normal(67_000)).pressure)
    }

    @Test fun `one core CPU percentage and power hints cannot declare critical pressure on their own`() {
        assertEquals(PressureLevel.ELEVATED, PressureTracker().update(normal(0).copy(appCpuPercentOneCore = 350.0)).pressure)
        assertEquals(PressureLevel.ELEVATED, PressureTracker().update(normal(0).copy(powerSaveMode = true)).pressure)
        assertEquals(PressureLevel.ELEVATED, PressureTracker().update(normal(0).copy(batteryPercent = 10)).pressure)
        assertEquals(PressureLevel.NORMAL, PressureTracker().update(normal(0).copy(batteryPercent = 10, charging = true)).pressure)
    }

    @Test fun `invalid observations remain unknown while zero available memory is a real critical reading`() {
        val unknown = DeviceMetrics(totalMemoryBytes = -1, availableMemoryBytes = -1, thermalStatus = -1,
            thermalHeadroom = Double.NaN, appCpuPercentOneCore = Double.NaN, batteryPercent = 150)
        val state = PressureTracker().update(unknown)
        assertEquals(PressureLevel.NORMAL, state.pressure)
        assertEquals(unknown, state.metrics)
        assertNull(state.metrics.appPssKb)
        assertTrue(state.reasons.single().contains("unavailable"))
        assertEquals(PressureLevel.CRITICAL, PressureTracker().update(normal(0).copy(availableMemoryBytes = 0)).pressure)
    }

    @Test fun `initial unknown device allows only two AUTO residents and two panes before sampling`() {
        val initial = AdaptivePerformanceState()
        assertNull(initial.metrics.totalMemoryBytes)
        assertNull(initial.metrics.availableMemoryBytes)
        assertNull(initial.metrics.appCpuPercentOneCore)
        assertEquals(0L, initial.metrics.sampledAtElapsedMs)
        val guidance = ResourcePolicy.guidance(BrowserSettings(), initial)
        assertEquals(2, guidance.residentCap)
        assertEquals(2, guidance.maxVisiblePanes)
    }

    @Test fun `automatic budgets start conservatively across actual RAM classes and low RAM flag wins`() {
        fun budget(gibTotal: Double) = PressureTracker.baseResidentCap(DeviceMetrics(totalMemoryBytes = (gibTotal * gib).toLong()))
        assertEquals(1, budget(1.8))
        assertEquals(1, budget(2.8))
        assertEquals(2, budget(3.7))
        assertEquals(3, budget(5.6))
        assertEquals(4, budget(7.4))
        assertEquals(8, budget(11.3))
        assertEquals(2, PressureTracker.baseResidentCap(DeviceMetrics()))
        val lowRam = PressureTracker().update(normal(0).copy(totalMemoryBytes = 12 * gib, isLowRamDevice = true))
        assertEquals(1, lowRam.recommendedResidentCap)
        assertEquals(1, lowRam.suggestedMaxVisiblePanes)
        assertEquals(1, ResourcePolicy.residentCap(BrowserSettings(), lowRam))
    }
}
