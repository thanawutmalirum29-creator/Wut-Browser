package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

class LocalQualityTest {
    @Test fun tabSiteAndDefaultAreScopedToTheMatchingLocalProfile() {
        val settings = BrowserSettings(localDefault = LocalQuality(LocalPreset.HIGH))
        val site = LocalQuality(LocalPreset.BATTERY, saveData = true)
        val profile = BrowserProfile(siteQuality = mapOf("https://example.org" to site))
        val tab = BrowserTab(url = "https://EXAMPLE.org:443/path?secret=1")
        assertEquals(site, tab.localQuality(profile, settings))
        assertEquals(settings.localDefault, tab.copy(url = "https://example.org:444/").localQuality(profile, settings))
        assertEquals(settings.localDefault, tab.copy(url = "https://other.example.org/").localQuality(profile, settings))
        assertEquals(LocalQuality(), tab.copy(localOverride = LocalQuality()).localQuality(profile, settings))
        assertNull(tab.localQuality(profile.copy(id = "another"), settings))
        assertNull(tab.localQuality(profile.copy(cloud = CloudTarget.Auto), settings))
        assertNull(tab.copy(cloud = CloudTarget.Auto).localQuality(profile, settings))
        assertNull(tab.copy(url = "about:blank").localQuality(profile, settings))
    }

    @Test fun autoFollowsPressureWhileManualRequestsAndDataSaverAreIndependent() {
        val auto = LocalQuality(LocalPreset.AUTO, saveData = true)
        val levels = PressureLevel.entries.map { auto.resolve(it, false, false) }
        assertEquals(listOf(1080, 480, 360, 144), levels.map { it.height })
        assertEquals(listOf(60, 30, 15, 5), levels.map { it.fps })
        assertTrue(levels.all { it.saveData })
        val manual = auto.choose(LocalPreset.CUSTOM).copy(height = 720, fps = 10)
        assertEquals(DrawingRequest(720, 10, false, true), manual.resolve(PressureLevel.CRITICAL, false, false))
        assertEquals(DrawingRequest(0, 0, false, false), LocalQuality().resolve(PressureLevel.CRITICAL, true, false))
        assertTrue(runCatching { manual.copy(fps = 200) }.isFailure)
        assertTrue(runCatching { manual.copy(height = 20) }.isFailure)
    }

    @Test fun backgroundDrawingReductionRequiresConsentAndRespectsKeepAlive() {
        val mode = LocalQuality(LocalPreset.BALANCED)
        assertEquals(30, mode.resolve(PressureLevel.NORMAL, true, false).fps)
        val low = mode.copy(reduceBackground = true)
        assertEquals(1, low.resolve(PressureLevel.NORMAL, true, false).fps)
        assertEquals(30, low.resolve(PressureLevel.NORMAL, true, true).fps)
        assertEquals(30, low.resolve(PressureLevel.NORMAL, false, false).fps)
        assertTrue(low.resolve(PressureLevel.NORMAL, true, false).reduceEffects)
    }
}
