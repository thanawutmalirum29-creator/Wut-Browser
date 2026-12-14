package dev.wut.browser.host

import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class CaptureResourceTest {
    private class Frame {
        var releases = 0
        fun release() { releases++ }
    }

    private class QueuedDispatcher : CoroutineDispatcher() {
        private val queue = ArrayDeque<Runnable>()
        override fun dispatch(context: CoroutineContext, block: Runnable) { queue.addLast(block) }
        fun next() { queue.removeFirst().run() }
    }

    @Test fun successfulCaptureTransfersOwnershipAndClosesOnlyOnce() = runBlocking {
        val frame = Frame()
        val dispatcher = QueuedDispatcher()
        lateinit var complete: (Exception?) -> Unit
        val job = async(dispatcher) {
            awaitCapture(frame, Frame::release) { target, callback ->
                assertSame(frame, target)
                complete = callback
            }
        }
        dispatcher.next()
        complete(null)
        assertEquals(0, frame.releases)
        dispatcher.next()
        val captured = job.await()
        assertSame(frame, captured.value)
        captured.close()
        captured.close()
        assertEquals(1, frame.releases)
    }

    @Test fun cancellationBeforeNativeCompletionDoesNotRecycleAnInFlightDestination() = runBlocking {
        val frame = Frame()
        val dispatcher = QueuedDispatcher()
        lateinit var complete: (Exception?) -> Unit
        val job = async(dispatcher) { awaitCapture(frame, Frame::release) { _, callback -> complete = callback } }
        dispatcher.next()
        job.cancel()
        dispatcher.next()
        assertTrue(job.isCancelled)
        assertEquals(0, frame.releases)
        // The native callback, rather than coroutine cancellation, transfers
        // ownership away from native code and makes recycling safe.
        complete(null)
        assertEquals(1, frame.releases)
    }

    @Test fun cancellationAfterCallbackButBeforeCoroutineDeliveryRecyclesTheFrame() = runBlocking {
        val frame = Frame()
        val dispatcher = QueuedDispatcher()
        lateinit var complete: (Exception?) -> Unit
        val job = async(dispatcher) { awaitCapture(frame, Frame::release) { _, callback -> complete = callback } }
        dispatcher.next()
        complete(null)
        assertEquals(0, frame.releases)
        job.cancel()
        dispatcher.next()
        assertTrue(job.isCancelled)
        assertEquals(1, frame.releases)
    }

    @Test fun synchronousRegistrationFailureReleasesTheAllocatedDestination() = runBlocking {
        val frame = Frame()
        val failure = IllegalArgumentException("Owned invalid surface")
        val result = runCatching { awaitCapture(frame, Frame::release) { _, _ -> throw failure } }
        val observed = result.exceptionOrNull()
        assertTrue(observed is IllegalArgumentException)
        assertEquals(failure.message, observed?.message)
        // Coroutine stack-trace recovery can copy a standard exception while
        // retaining the original as its cause. Keep that identity proof too.
        assertTrue(generateSequence(observed) { it.cause }.any { it === failure })
        assertEquals(1, frame.releases)
    }

    @Test fun nativeFailureReleasesTheFrameAndPreservesTheFailure() = runBlocking {
        val frame = Frame()
        val dispatcher = QueuedDispatcher()
        val failure = HostRejection("recovering")
        lateinit var complete: (Exception?) -> Unit
        val job = async(dispatcher) {
            runCatching { awaitCapture(frame, Frame::release) { _, callback -> complete = callback } }
        }
        dispatcher.next()
        complete(failure)
        dispatcher.next()
        assertSame(failure, job.await().exceptionOrNull())
        assertEquals(1, frame.releases)
        complete(null)
        complete(failure)
        assertEquals(1, frame.releases)
    }
}
