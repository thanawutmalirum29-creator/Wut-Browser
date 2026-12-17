package dev.wut.browser.engine

import dev.wut.browser.core.RoomCommand
import dev.wut.browser.core.RoomControls
import dev.wut.browser.core.RoomTarget
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class RoomGestureTest {
    @Test fun tapEnvelopeOnceThenJoinOnlyWhenTheDialogArrives() = runBlocking {
        val taps = mutableListOf<RoomTarget>()
        var elapsed = 0L
        val gesture = RoomGesture()
        gesture.send({ true }, { elapsed += it }) { joinOnly ->
            val visible = if (elapsed < 2100L) RoomTarget.ENVELOPE else RoomTarget.JOIN
            visible.takeIf { RoomControls.accepts(RoomCommand.INVITE, it, joinOnly) }?.also(taps::add)
        }
        assertEquals(listOf(RoomTarget.ENVELOPE, RoomTarget.JOIN), taps)
        assertEquals(RoomTarget.JOIN, gesture.touched)
    }

    @Test fun alreadyOpenDialogNeedsOnlyOneTap() = runBlocking {
        val gesture = RoomGesture()
        gesture.send({ true }, { fail("Already joined") }) { joinOnly ->
            assertFalse(joinOnly)
            RoomTarget.JOIN
        }
        assertEquals(RoomTarget.JOIN, gesture.touched)
    }

    @Test fun documentChangeOrMissingJoinReportsOnlyTheEnvelope() = runBlocking {
        for (changed in listOf(true, false)) {
            var current = true
            val gesture = RoomGesture()
            gesture.send({ current }, { current = !changed }) { joinOnly ->
                assertTrue(current)
                if (joinOnly) null else RoomTarget.ENVELOPE
            }
            assertEquals(RoomTarget.ENVELOPE, gesture.touched)
        }
    }
}
