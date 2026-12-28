package dev.wut.browser.host

/** A bounded, in-memory H.264 access-unit queue for one authorized receiver.
 * No recording, URLs, persistence, or unbounded buffering. Receivers that fall
 * behind resume from an actual keyframe instead of decoding missing delta frames.
 */
internal class AppVideoBuffer(
    private val byteLimit: Int = 2 * 1024 * 1024,
    private val batchLimit: Int = 512 * 1024,
) {
    init { require(byteLimit >= batchLimit && batchLimit > 0) }
    data class Unit(val sequence: Long, val ptsUs: Long, val key: Boolean, val bytes: ByteArray)
    data class Batch(val units: List<Unit>, val reset: Boolean, val needKey: Boolean)
    private val queue = ArrayDeque<Unit>()
    private var bytes = 0
    private var sequence = 0L
    private var config = ByteArray(0)
    @Volatile var codec: String? = null
        private set

    @Synchronized fun discardFrames() { queue.clear(); bytes=0 }
    @Synchronized fun clear() {
        discardFrames(); config=ByteArray(0); codec=null
    }

    // Android's AVC encoders generally emit Annex-B CSD; normalize AVCC
    // length-prefixed access units too. Accept only well-formed bounded data.
    private fun annexB(input: ByteArray): ByteArray? {
        if (input.isEmpty() || input.size > byteLimit) return null
        if (input.size >= 4 && input[0]==0.toByte() && input[1]==0.toByte() &&
            (input[2]==1.toByte() || input[2]==0.toByte() && input[3]==1.toByte())) return input.copyOf()
        val out = java.io.ByteArrayOutputStream(input.size)
        var at=0
        while (at+4 <= input.size) {
            val n = (0..3).fold(0L) { value,i -> value*256+(input[at+i].toInt() and 255) }
            at += 4
            if (n <= 0 || n > input.size-at) return null
            out.write(byteArrayOf(0,0,0,1)); out.write(input,at,n.toInt())
            at += n.toInt()
        }
        return out.toByteArray().takeIf { at==input.size && it.isNotEmpty() && it.size<=byteLimit }
    }

    @Synchronized fun configuration(spsPps: ByteArray): Boolean {
        val normalized = annexB(spsPps) ?: return false
        val starts = mutableListOf<Int>()
        var i=0
        while (i+3<normalized.size) {
            if (normalized[i]==0.toByte() && normalized[i+1]==0.toByte()) {
                val header=if(normalized[i+2]==1.toByte()) i+3
                    else if(normalized[i+2]==0.toByte() && normalized[i+3]==1.toByte()) i+4 else -1
                if (header in 0 until normalized.size) {starts.add(header); i=header+1; continue}
            }
            i++
        }
        val sps = starts.firstOrNull { (normalized[it].toInt() and 31)==7 && it+3<normalized.size } ?: return false
        if (starts.none { (normalized[it].toInt() and 31)==8 }) return false
        codec = "avc1.%02X%02X%02X".format(normalized[sps+1].toInt() and 255,
            normalized[sps+2].toInt() and 255, normalized[sps+3].toInt() and 255)
        config=normalized
        queue.clear(); bytes=0
        return true
    }

    @Synchronized fun append(encoded: ByteArray, ptsUs: Long, key: Boolean) {
        if (codec==null || ptsUs<0) return
        val normalized=annexB(encoded) ?: return
        val payload=if(key) config+normalized else normalized
        if (payload.size>batchLimit) { queue.clear(); bytes=0; return }
        if (queue.isEmpty() && !key) return
        val unit=Unit(++sequence,ptsUs,key,payload)
        queue.addLast(unit);bytes+=payload.size
        while (bytes>byteLimit && queue.isNotEmpty()) bytes-=queue.removeFirst().bytes.size
        // Only retain a suffix that begins with a valid independent frame.
        while (queue.isNotEmpty() && !queue.first().key) bytes-=queue.removeFirst().bytes.size
    }

    @Synchronized fun read(after: Long): Batch {
        require(after>=0)
        if(queue.isEmpty()) return Batch(emptyList(),false,true)
        val first=queue.first().sequence
        val reset=after==0L || after<first-1 || after>sequence
        val start=if(reset) queue.last { it.key }.sequence-1 else after
        var total=0
        val selected=queue.asSequence().filter { it.sequence>start }.takeWhile {
            if(total+it.bytes.size>batchLimit) false else {total+=it.bytes.size;true}
        }.take(12).toList()
        return Batch(selected,reset,false)
    }
}
