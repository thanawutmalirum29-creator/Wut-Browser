package dev.wut.browser.core

import org.junit.Assert.assertEquals
import org.junit.Test

class SessionNumbersTest {
    @Test fun lowestHoleWithoutReassigningOtherProfiles() {
        val first = BrowserProfile(id = "first", name = "เซสชัน 1")
        val second = BrowserProfile(id = "second", name = "Session 2")
        val renamed = BrowserProfile(id = "renamed", name = "Main", sessionNumber = 4)
        val game = BrowserProfile(id = "instance", name = "Game · 2", gameId = "game")
        val all = listOf(BrowserProfile(), second, renamed, first, game)
        assertEquals(3, SessionNumbers.next(all, null))
        assertEquals(1, SessionNumbers.next(all - first, null))
        assertEquals(1, SessionNumbers.next(all, "game"))
        assertEquals(2, SessionNumbers.next(all - second, null))
        assertEquals(10001, SessionNumbers.firstFree(1..10000))
    }
}
