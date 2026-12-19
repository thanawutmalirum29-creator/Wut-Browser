package dev.wut.browser.engine

import android.os.Handler
import android.os.Looper
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class GameStartQueueTest {
    @Test fun staggerSevenColdStartsAndCancelClosedTabsWhilePaused() {
        val loop = Looper.getMainLooper()
        val queue = GameStartQueue(Handler(loop))
        val started = mutableListOf<Int>()
        for (i in 1..7) queue.enqueue("tab$i") { started.add(i) }
        shadowOf(loop).idleFor(Duration.ofMillis(499))
        assertEquals(listOf(1), started)
        shadowOf(loop).idleFor(Duration.ofMillis(1))
        assertEquals(listOf(1,2), started)
        queue.paused = true
        queue.cancel("tab4")
        shadowOf(loop).idleFor(Duration.ofSeconds(10))
        assertEquals(listOf(1,2), started)
        queue.paused = false
        assertEquals(listOf(1,2,3), started)
        shadowOf(loop).idleFor(Duration.ofSeconds(2))
        assertEquals(listOf(1,2,3,5,6,7), started)
    }
}
