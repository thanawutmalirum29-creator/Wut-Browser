package dev.wut.browser.host

/** One small rolling counter per live tab. Send completions run on IO, dashboard reads on main. */
internal class SentFrames(private val clock: () -> Long) {
    private val started = clock()
    private val buckets = IntArray(50)
    private var last = started / 100
    private var total = 0

    private fun advance(time: Long) {
        val tick = time / 100
        if (tick - last >= buckets.size) {
            buckets.fill(0)
            total = 0
            last = tick
        }
        while (last < tick) {
            val index = (++last % buckets.size).toInt()
            total -= buckets[index]
            buckets[index] = 0
        }
    }

    @Synchronized fun sent() {
        advance(clock())
        buckets[(last % buckets.size).toInt()]++
        total++
    }

    @Synchronized fun rate(): Double? {
        val time = clock()
        advance(time)
        val elapsed = minOf(5000L, time - started)
        return if (elapsed < 1000) null else total * 1000.0 / elapsed
    }
}

/** Local to one reply. A transport may complete after the tab has closed or been replaced. */
internal class FrameReceipt {
    var counter: SentFrames? = null
    fun sent(): Boolean {
        val frames = counter ?: return false
        counter = null
        frames.sent()
        return true
    }
}
