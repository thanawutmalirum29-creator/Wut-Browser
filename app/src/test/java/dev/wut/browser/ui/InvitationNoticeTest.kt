package dev.wut.browser.ui

import dev.wut.browser.core.CloudTarget
import dev.wut.browser.engine.CloudMachine
import org.junit.Assert.*
import org.junit.Test

class InvitationNoticeTest {
    @Test fun gameTabsRestoreOnlyNamesAndReceiverIdentity() {
        val host = CloudMachine(CloudTarget("ab".repeat(32),"Phone"),"unused connection details",true,
            deviceCode="1122334455",appShare="control")
        val tab = SharedAppTab(host,"bc".repeat(32),"Game")
        val data = tabBookmarks(listOf(tab))
        assertFalse(data.contains("control"))
        assertFalse(data.contains("unused"))
        val restored = savedAppTabs(data).single()
        assertEquals(tab.id,restored.id)
        assertEquals("Game",restored.title)
        assertEquals("off",restored.host.appShare)
        assertTrue(savedAppTabs("invalid").isEmpty())
    }

    @Test fun reusableAndTemporaryCodesAreNeverConfused() {
        for (thai in listOf(true,false)) {
            val reusable = invitationNotice(thai,true)
            assertTrue(reusable.contains(if (thai) "ไม่มีวันหมดอายุ" else "no expiry"))
            assertFalse(reusable.contains("5"))
            assertTrue(invitationNotice(thai,false).contains(if (thai) "5 นาที" else "5 minutes"))
        }
    }
}
