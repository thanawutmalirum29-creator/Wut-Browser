package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

class CloudTargetTest {
    @Test fun onlyOpaqueMachineIdsAndPlainLabelsAreAccepted() {
        for (id in listOf("", "../relative", "auto#token", "https://host.example", "x".repeat(129))) {
            assertThrows(IllegalArgumentException::class.java) { CloudTarget(id, "Linux") }
        }
        for (label in listOf(" ", "name\nLocal", "spoof\u202e", "x".repeat(81))) {
            assertThrows(IllegalArgumentException::class.java) { CloudTarget("node-1", label) }
        }
        assertEquals("auto", CloudTarget.Auto.id)
        assertEquals("เครื่องไทย", CloudTarget("node_1", "เครื่องไทย").name)
    }

    @Test fun sameHostDoesNotSelectTabIdentity() {
        val target = CloudTarget("one", "Linux 01")
        val tabs = List(8) { BrowserTab(cloud = target, profileId = "profile-$it") }
        assertEquals(8, tabs.map { it.id }.distinct().size)
        val refreshed = tabs.first().copy(title = "Updated")
        assertEquals(tabs.first().id, refreshed.id)
        assertEquals(tabs.first().profileId, refreshed.profileId)
        assertEquals(target, refreshed.cloud)
        assertNull(BrowserTab().cloud)
        assertNull(BrowserProfile().cloud)
    }
}
