package dev.wut.browser.host

import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine

internal class CapturedResource<T>(val value: T, private val release: (T) -> Unit) : AutoCloseable {
    private val closed = AtomicBoolean(false)
    override fun close() {
        if (closed.compareAndSet(false, true)) release(value)
    }
}

/**
 * Native capture owns the destination until its completion callback. Cancellation
 * must not recycle it while native code is writing, or lose it between a callback
 * resuming the coroutine and the coroutine actually receiving the result.
 */
internal suspend fun <T> awaitCapture(
    value: T,
    release: (T) -> Unit,
    start: (T, (Exception?) -> Unit) -> Unit,
): CapturedResource<T> = suspendCancellableCoroutine { continuation ->
    val captured = CapturedResource(value, release)
    if (!continuation.isActive) {
        captured.close()
        return@suspendCancellableCoroutine
    }
    val completed = AtomicBoolean(false)
    fun finish(error: Exception?) {
        if (!completed.compareAndSet(false, true)) return
        if (error != null) {
            captured.close()
            continuation.resumeWithException(error)
        } else continuation.resume(captured) { _, resource, _ -> resource.close() }
    }
    try { start(value, ::finish) }
    catch (error: Exception) { finish(error) }
}
