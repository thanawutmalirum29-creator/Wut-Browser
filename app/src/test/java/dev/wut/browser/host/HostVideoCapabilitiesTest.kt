package dev.wut.browser.host

import dev.wut.browser.host.HostVideoCapabilities.Candidate
import dev.wut.browser.host.HostVideoCapabilities.Mode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HostVideoCapabilitiesTest {
    @Test fun selectsOnlyAdvertisedRateAndActualOrientation() {
        val supported = HostVideoCapabilities(listOf(
            Candidate("H.264") { w, h, fps -> w == 180 && h == 360 && fps == 15 },
            Candidate("VP8") { w, h, fps -> w == 640 && h == 360 && fps == 30 },
        ))
        assertEquals(Mode("H.264", 15), supported.best(HostViewport(180, 360)))
        assertEquals(Mode("VP8", 30), supported.best(HostViewport(640, 360)))
        assertNull(supported.best(HostViewport(360, 640)))
    }

    @Test fun usesTheHighestKnownRateAndSkipsBrokenVendors() {
        val supported = HostVideoCapabilities(listOf(
            Candidate("H.264") { _, _, _ -> throw IllegalArgumentException() },
            Candidate("H.264") { _, _, fps -> fps == 15 },
            Candidate("VP8") { _, _, _ -> true },
        ))
        assertEquals(Mode("VP8", 30), supported.best(HostViewport.display))
        assertNull(supported.best(HostViewport(179, 360)))
        assertNull(supported.best(HostViewport(1920, 1080)))
        assertNull(HostVideoCapabilities().best(HostViewport.display))
    }
}
