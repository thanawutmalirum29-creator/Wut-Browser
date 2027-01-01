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

    private val game = "future.game"
    private val approved = setOf(game, WUT_FLOW_PACKAGE, "another.overlay")
    private fun layer(id: Int, owner: String = WUT_FLOW_PACKAGE, kind: WindowKind = WindowKind.FLOATING,
                      active: Boolean = false, focused: Boolean = false, parentId: Int? = null) =
        WindowLayer(OverlayStamp(id, 10, 20, 160, 100, id, owner), kind, active, focused, parentId)
    private val base = layer(1, game, WindowKind.APPLICATION, active = true, focused = true)

    @Test fun poolAndNewGamesCanOfferWutFlowWithoutOverridingOptOut() {
        val all = installed + POOL_PACKAGE + game
        assertEquals(setOf(POOL_PACKAGE, WUT_FLOW_PACKAGE), selectSharedApp(emptySet(),POOL_PACKAGE,true,all))
        assertEquals(setOf(game, WUT_FLOW_PACKAGE), selectSharedApp(emptySet(),game,true,all,true))
        assertEquals(setOf(game), selectSharedApp(emptySet(),game,true,all,false))
    }

    @Test fun allApprovedOverlaysInLayerOrderOnUnknownGameAndOwnApp() {
        val windows = (2..8).map { layer(it, if (it % 2 == 0) WUT_FLOW_PACKAGE else "another.overlay") }
        val layout = sharedLayout(game, approved, windows.reversed() + base)!!
        assertEquals(windows.map { it.stamp }, layout.overlays)
        val own = base.copy(stamp = base.stamp.copy(owner = WUT_FLOW_PACKAGE))
        assertEquals(listOf(layer(2).stamp),
            sharedLayout(WUT_FLOW_PACKAGE, setOf(WUT_FLOW_PACKAGE), listOf(own, layer(2)))!!.overlays)
    }

    @Test fun noOverlayFromAnotherGrantSystemOrOutsideForeground() {
        val offscreen = layer(4).let { it.copy(stamp=it.stamp.copy(left=160,right=240)) }
        val all = listOf(base, layer(0), layer(2), layer(3, "not.shared"), offscreen, layer(5,kind=WindowKind.OTHER))
        assertTrue(sharedLayout(game,setOf(game),all)!!.overlays.isEmpty())
        assertEquals(listOf(layer(2).stamp),sharedLayout(game,approved,all)!!.overlays)
        assertNull(sharedLayout(game,approved-game,all))
        assertNull(sharedLayout(game,approved,all + layer(6,"another.overlay",WindowKind.APPLICATION)))
    }

    @Test fun splitOrFloatingFocusRequiresApprovedForegroundAndRejectsSystemUi() {
        val panel = layer(3,active=true)
        val focused = base.copy(active=false)
        assertNotNull(sharedLayout(game,approved,listOf(focused,panel)))
        assertNotNull(sharedLayout(game,approved,listOf(focused.copy(focused=false),panel.copy(focused=true))))
        assertNull(sharedLayout(game,setOf(game),listOf(focused,panel)))
        assertNull(sharedLayout(game,approved,listOf(focused,panel.copy(kind=WindowKind.OTHER))))
        assertNull(sharedLayout(game,approved,listOf(focused,panel.copy(active=false))))
        assertNull(sharedLayout(game,approved,listOf(focused,panel,layer(4,"other",WindowKind.APPLICATION))))
    }

    @Test fun attachedPopupUsesItsParentsCoordinatesAndTracksOwner() {
        val popup = layer(3,game,WindowKind.APPLICATION,true,true,1)
        val layout = sharedLayout(game,approved,listOf(popup,base.copy(active=false,focused=false)))!!
        assertEquals(base.stamp, layout.base)
        assertEquals(listOf(popup.stamp), layout.overlays)
        assertNotEquals(popup.stamp, popup.stamp.copy(owner="another.overlay"))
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
