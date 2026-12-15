package dev.wut.browser.host

import org.junit.Assert.assertEquals
import org.junit.Test

class HostLoadTest {
    private val load = HostLoad()
    private fun sample(now: Long, cpu: Long? = 0, freeMiB: Long = 2048, lowMemory: Boolean = false, thermal: Int = 0): Int {
        load.update(now,cpu,freeMiB * 1048576,4096L * 1048576,lowMemory,thermal)
        return load.level
    }

    @Test fun heatAndLowMemoryBackOffImmediatelyAndRecoveryRequiresFreshSamples() {
        assertEquals(0, sample(0, cpu = null))
        assertEquals(1, sample(10, thermal = 2))
        assertEquals(2, sample(20, thermal = 3))
        assertEquals(2, sample(100))
        assertEquals(2, sample(4099))
        assertEquals(2, sample(4100, lowMemory = true))
        assertEquals(2, sample(6000))
        assertEquals(1, sample(10000))
        assertEquals(1, sample(12000))
        assertEquals(0, sample(16000))
    }

    @Test fun cpuAndFreeMemoryReduceAutomaticSnapshotsWithoutRevealingResourceValues() {
        assertEquals(1, sample(0, cpu = 85))
        assertEquals(1, sample(2000, cpu = 100))
        assertEquals(1, sample(10000, freeMiB = 300))
        assertEquals(1, sample(20000, freeMiB = 400))
        assertEquals(2, sample(21000, lowMemory = true))
    }
}
