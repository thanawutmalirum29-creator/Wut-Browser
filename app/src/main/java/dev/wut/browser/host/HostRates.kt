package dev.wut.browser.host

/** Per-listener counters. Never report a configured frame rate as measured. */
internal class HostRates(startMs: Long, frames: Long) {
    data class Sample(val fps: Double, val uploadKbps: Double, val downloadKbps: Double)

    private var lastMs = startMs
    private var lastFrames = frames
    private var lastSent = 0L
    private var lastReceived = 0L
    private var sample: Sample? = null

    fun update(nowMs: Long, frames: Long, sent: Long, received: Long): Sample? {
        val elapsed = nowMs - lastMs
        if (elapsed < 1000L) return sample
        sample = Sample((frames - lastFrames) * 1000.0 / elapsed,
            (sent - lastSent) * 8.0 / elapsed, (received - lastReceived) * 8.0 / elapsed)
        lastFrames = frames
        lastSent = sent
        lastReceived = received
        lastMs = nowMs
        return sample
    }
}
