package dev.wut.browser.engine

import dev.wut.browser.core.RoomCommand
import dev.wut.browser.core.RoomControls
import dev.wut.browser.core.RoomPoint
import dev.wut.browser.core.RoomTarget
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.*
import org.junit.Test

class RoomGestureTest {
    @Test fun lostJoinAcknowledgementNeverRetriesThePress() = runBlocking {
        val gesture = RoomGesture()
        var attempts = 0
        gesture.send({ true }, {}) { opened ->
            if (!opened) RoomTarget.ENVELOPE else {
                gesture.beginTouch(RoomTarget.JOIN)
                attempts++
                null
            }
        }
        assertEquals(1, attempts)
        assertEquals(RoomTarget.ENVELOPE, gesture.touched)
    }

    @Test fun delayedEnvelopeAndMovingTargetAreObservedBeforeAnyPress() = runBlocking {
        val envelope = RoomPoint(RoomTarget.ENVELOPE, .1f, .7f)
        val join = RoomPoint(RoomTarget.JOIN, .87f, .62f)
        val samples = listOf(null, envelope, envelope.copy(y = .8f), envelope, envelope, join, join)
        var reads = 0
        val presses = mutableListOf<RoomTarget>()
        RoomGesture().send({ true }, {}) { opened ->
            stableRoomPoint(RoomCommand.INVITE, opened, { true }, {}) {
                samples[reads++]
            }?.target?.also(presses::add)
        }
        assertEquals(listOf(RoomTarget.ENVELOPE, RoomTarget.JOIN), presses)
        assertEquals(samples.size, reads)
    }

    @Test fun boundedMissAndCancellationNeverSendTouches() = runBlocking {
        var reads = 0
        assertNull(stableRoomPoint(RoomCommand.REPLAY, false, { true }, {}) {
            reads++
            null
        })
        assertEquals(4, reads)
        var current = true
        val hit = RoomPoint(RoomTarget.REPLAY, .57f, .95f)
        assertNull(stableRoomPoint(RoomCommand.REPLAY, false, { current }, { current = false }) { hit })
        assertNull(stableRoomPoint(RoomCommand.CONTINUE, false, { true }, {}) { hit })
    }

    @Test fun everyCommandFinishesOneTabBeforeCheckingTheNext() = runBlocking {
        val tabs = (1..17).toList()
        for (command in RoomCommand.entries) {
            val finished = mutableListOf<Int>()
            val dispatch = inspectInOrder(tabs, { true }) { id, number ->
                assertEquals(id, number)
                assertEquals(number - 1, finished.size)
                yield()
                finished += id
                when (id) {
                    3 -> RoomInspection(null, false)
                    7 -> RoomInspection(null, true)
                    else -> RoomInspection(when (command) {
                        RoomCommand.INVITE -> if (id == 1) RoomTarget.ENVELOPE else RoomTarget.JOIN
                        else -> RoomTarget.valueOf(command.name)
                    }, true)
                }
            }
            assertEquals(tabs, finished)
            val onlyMail = if (command == RoomCommand.INVITE) 1 else 0
            assertEquals(RoomDispatch(15 - onlyMail, onlyMail, 17, 1), dispatch)
        }
    }

    @Test fun stopBeforeTheNextTabWhenTheUserSwitchesAway() = runBlocking {
        var current = true
        val result = inspectInOrder((1..12).toList(), { current }) { id, _ ->
            assertEquals(1, id)
            current = false
            RoomInspection(null, true)
        }
        assertEquals(RoomDispatch(0, 0, 12, 11), result)
    }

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
