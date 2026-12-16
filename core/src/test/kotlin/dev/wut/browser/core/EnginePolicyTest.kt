package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

class EnginePolicyTest {
    private val normal = EngineCapabilities(35, ProviderState.READY, true, true, true, 0x30002)

    @Test fun android8Through16DecisionMatrix() {
        for (sdk in 26..36) {
            val device = normal.copy(sdk = sdk)
            assertEquals(EngineRoute.SYSTEM, device.route(EngineChoice.AUTO))
            assertEquals(EngineRoute.GECKO, device.route(EngineChoice.GECKO))
            for (state in listOf(ProviderState.MISSING, ProviderState.DISABLED, ProviderState.FAILED)) {
                val noWebView = device.copy(provider = state)
                assertEquals(EngineRoute.GECKO, noWebView.route(EngineChoice.AUTO))
                assertEquals(EngineRoute.NATIVE, noWebView.route(EngineChoice.SYSTEM))
                assertEquals(EngineRoute.NATIVE, noWebView.copy(geckoInstalled = false).route(EngineChoice.AUTO))
                assertEquals(EngineRoute.NATIVE, noWebView.copy(glEs = 0x10001).route(EngineChoice.AUTO))
            }
        }
    }

    @Test fun limitedFeatureProvidersAndExplicitPreferences() {
        for (provider in listOf(normal.copy(profiles = false), normal.copy(messages = false),
            normal.copy(provider = ProviderState.LIMITED))) {
            assertEquals(EngineRoute.GECKO, provider.route(EngineChoice.AUTO))
            assertEquals(EngineRoute.SYSTEM, provider.route(EngineChoice.SYSTEM))
            assertEquals(EngineRoute.SYSTEM, provider.copy(geckoInstalled = false).route(EngineChoice.AUTO))
            assertEquals(EngineRoute.NATIVE, provider.copy(geckoInstalled = false).route(EngineChoice.GECKO))
        }
    }

    @Test fun resourcePressureProtectsVisibleTabsAndGames() {
        assertEquals(4, EngineResourceManager.budget(4096, false, 0))
        assertEquals(2, EngineResourceManager.budget(768, false, 1))
        assertEquals(1, EngineResourceManager.budget(256, false, 0))
        assertEquals(1, EngineResourceManager.budget(4096, true, 0))
        assertEquals(1, EngineResourceManager.budget(4096, false, 4))
        assertEquals(1, EngineResourceManager.budget(4096, false, 0, true))
        val resident = listOf("game", "visible", "old", "playing", "last")
        val visible = setOf("visible", "playing")
        val games = setOf("game", "playing")
        assertEquals(listOf("old", "last"), EngineResourceManager.reclaim(resident, visible, games, 1))
        assertEquals(listOf("old"), EngineResourceManager.reclaim(resident, visible, games, 4))
    }
}
