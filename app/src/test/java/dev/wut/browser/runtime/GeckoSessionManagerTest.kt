package dev.wut.browser.runtime

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test

class GeckoSessionManagerTest {
    @Test fun restoreKeepsProfileBoundariesHistoryAndNoAutoplay() = runBlocking {
        var disk: String? = null
        fun manager() = GeckoSessionManager({ disk }, { disk = it })
        fun tab() = GeckoTab(ProfileManager.newId(), ProfileManager.newId(), "https://game.example/", "เล่น", false)
        val first = tab()
        val second = tab()
        val shared = tab().copy(profile = first.profile)
        val saved = manager()
        assertTrue(saved.restore().isEmpty())
        saved.states[first.id] = "history one"
        saved.states[second.id] = "history two"
        saved.save(listOf(first,second,shared))
        val next = manager()
        val tabs = next.restore()
        assertEquals(3,tabs.size)
        assertEquals(listOf(1, 2, 3), tabs.map { it.number })
        assertEquals(saved.states,next.states)
        next.save(tabs.drop(1))
        assertEquals(listOf(2, 3), manager().restore().map { it.number })
        assertNotEquals(tabs[0].profile,tabs[1].profile)
        assertEquals(tabs[0].profile,tabs[2].profile)
        assertTrue(tabs.all { it.muted })
        assertFalse(next.states.containsKey(first.id))
        assertEquals("เล่น",tabs.first().title)
    }

    @Test fun historyCannotMoveToAnotherContext() = runBlocking {
        var disk: String? = null
        val manager = GeckoSessionManager({ disk }, { disk = it })
        manager.restore()
        val tab = GeckoTab(ProfileManager.newId(), ProfileManager.newId(), "https://owned.example/")
        manager.states[tab.id] = "only mine"
        manager.save(listOf(tab))
        val other = ProfileManager.newId()
        assertTrue(runCatching { manager.save(listOf(tab.copy(profile = other))) }.isFailure)
        disk = JSONArray(disk).apply { getJSONObject(0).put("profile", other) }.toString()
        val reader = GeckoSessionManager({ disk }, { disk = it })
        assertTrue(runCatching { reader.restore() }.isFailure)
        assertTrue(reader.states.isEmpty())
    }

    @Test fun failedRestoreDoesNotReplaceOriginalAndSkipsOversizedHistory() = runBlocking {
        var disk: String? = null
        val manager = GeckoSessionManager({ disk }, { disk = it })
        manager.restore()
        val tab = GeckoTab(ProfileManager.newId(),ProfileManager.newId(),"https://game.example/")
        manager.states[tab.id] = "a".repeat(2_000_001)
        manager.save(listOf(tab))
        val old = JSONArray(disk)
        assertFalse(old.getJSONObject(0).has("history"))
        disk = old.put(old.getJSONObject(0)).toString()
        val unreadable = GeckoSessionManager({ disk }, { disk = it })
        assertTrue(runCatching { unreadable.restore() }.isFailure)
        unreadable.save(emptyList())
        assertEquals(old.toString(),disk)
    }
}
