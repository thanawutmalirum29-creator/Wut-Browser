package dev.wut.browser.host

import kotlinx.coroutines.withTimeout
import org.json.JSONObject

/** One encoder for one private presentation. All lifecycle calls run on Main. */
internal interface TabPublisher : AutoCloseable {
    val closed: Boolean
    val moving: Boolean
    suspend fun answer(offer: String): String
}

internal data class VideoPlan(
    val size: HostViewport, val fps: Int, val encoders: List<HostVideoCapabilities.Candidate>,
)

/** The signaling path has already verified the device grant, tab capability and replay nonce.
 * Never accept an audio track, a data channel or a target address from a receiver.
 * Let the browser initiate ICE against our answer using its own local candidates.
 */
internal fun receiverOffer(offer: JSONObject): String {
    require(offer.getString("type") == "offer")
    val sdp = offer.get("sdp") as String
    require(sdp.length in 1..65536 && sdp.all { it in ' '..'~' || it == '\r' || it == '\n' })
    val lines = sdp.lineSequence().filter(String::isNotBlank).toList()
    require(lines.first() == "v=0" && lines.size <= 512)
    require(lines.single { it.startsWith("m=") }.startsWith("m=video "))
    require(lines.single { it in setOf("a=sendrecv", "a=sendonly", "a=recvonly", "a=inactive") } == "a=recvonly")
    require(lines.any { it.startsWith("a=fingerprint:sha-256 ", ignoreCase = true) })
    return lines.filterNot { it.startsWith("a=candidate:", true) || it.startsWith("a=remote-candidates:", true) ||
        it == "a=end-of-candidates" }.joinToString("\r\n", postfix = "\r\n")
}

/** Ephemeral, tab-scoped, one-use offer ticket. A late answer cannot revive a stopped stream. */
internal class TabVideo(private val now: () -> Long) {
    private var ticket: String? = null
    private var plan: VideoPlan? = null
    private var current: TabPublisher? = null
    private var expires = 0L
    val active get() = current?.closed == false
    val moving get() = current?.moving == true

    fun stop() {
        val old = current
        ticket = null
        plan = null
        current = null
        old?.close()
    }

    fun expire() {
        if (ticket != null && (now() >= expires || current?.closed == true)) stop()
    }

    fun prepare(request: VideoPlan): String {
        stop()
        plan = request
        expires = now() + 15_000
        return PeerWire.token().also { ticket = it }
    }

    fun keepAlive(id: String): Boolean {
        expire()
        if (!active || ticket != id) return false
        expires = now() + 25_000
        return true
    }

    suspend fun negotiate(page: HostPage, request: JSONObject): JSONObject {
        expire()
        val pending = plan ?: throw HostRejection("invalid")
        if (request.optString("videoId") != ticket) throw HostRejection("invalid")
        plan = null
        val offer = receiverOffer(request.getJSONObject("offer"))
        val publisher = page.publisher(pending)
        current = publisher
        var accepted = false
        try {
            val answer = withTimeout(8_000) { publisher.answer(offer) }
            if (current !== publisher || !keepAlive(request.getString("videoId"))) throw HostRejection("gone")
            accepted = true
            return JSONObject().put("answer", JSONObject().put("type", "answer").put("sdp", answer))
        } finally {
            if (!accepted && current === publisher) stop()
        }
    }
}
