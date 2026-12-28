package dev.wut.browser.host

import org.junit.Assert.*
import org.junit.Test

class WutFlowOverlayTest {
    private val installed = setOf(HAY_DAY_PACKAGE,WUT_FLOW_PACKAGE,"other.app")
    @Test fun hayDayOffersOnlyItsInstalledCompanion() {
        assertEquals(setOf(HAY_DAY_PACKAGE,WUT_FLOW_PACKAGE),
            selectSharedApp(emptySet(),HAY_DAY_PACKAGE,true,installed))
        assertEquals(setOf(HAY_DAY_PACKAGE),
            selectSharedApp(emptySet(),HAY_DAY_PACKAGE,true,installed-WUT_FLOW_PACKAGE))
        assertEquals(setOf("other.app"),selectSharedApp(emptySet(),"other.app",true,installed))
        assertEquals(setOf(HAY_DAY_PACKAGE),selectSharedApp(setOf(HAY_DAY_PACKAGE,WUT_FLOW_PACKAGE),
            WUT_FLOW_PACKAGE,false,installed))
    }

    @Test fun oldOrUnrelatedGrantsDoNotAcquireCompanion() {
        assertFalse(companionPermitted(HAY_DAY_PACKAGE,setOf(HAY_DAY_PACKAGE)))
        assertFalse(companionPermitted("other.app",installed))
        assertFalse(companionPermitted(WUT_FLOW_PACKAGE,installed))
        assertTrue(companionPermitted(HAY_DAY_PACKAGE,installed))
    }

    @Test fun positionUsesHalfOpenFrameCoordinates() {
        val stamp = OverlayStamp(7,100,50,130,80,2)
        assertTrue(stamp.contains(100,50))
        assertTrue(stamp.contains(129,79))
        assertFalse(stamp.contains(130,79))
        assertFalse(stamp.contains(129,80))
        assertNotEquals(stamp,stamp.copy(left=101))
        assertNotEquals(stamp,stamp.copy(id=8))
    }

    @Test fun selectionNeverExceedsExistingGrantLimit() {
        val prior = (0 until 23).map { "app.$it" }.toSet()
        assertEquals(prior+HAY_DAY_PACKAGE,selectSharedApp(prior,HAY_DAY_PACKAGE,true,installed))
        assertEquals(prior+HAY_DAY_PACKAGE,selectSharedApp(prior+HAY_DAY_PACKAGE,"other.app",true,installed))
    }
}
