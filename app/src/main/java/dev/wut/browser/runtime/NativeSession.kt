package dev.wut.browser.runtime

import dev.wut.browser.core.UrlPolicy
import dev.wut.browser.host.HostViewport
import dev.wut.browser.host.PeerWire
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

internal class NativeBinding(val host: String, val peer: Boolean, val request: (JSONObject) -> JSONObject)

/** The grant stays inside DirectHosts. This random per-tab capability never enters a URL or disk. */
internal class NativeSession(private val binding: NativeBinding, private val url: String) {
    private val id = UUID.randomUUID().toString()
    private val token = PeerWire.token()
    private var seq: Long? = null
    private var highest = 0L
    private var closed = false
    val peer get() = binding.peer
    var videoId: String? = null
        private set
    var rate = 15
        private set
    var height = 360
        private set

    init {
        require(PeerWire.hex.matches(binding.host) && UrlPolicy.isAllowedNavigation(url) && UrlPolicy.externalLink(url) != null)
    }

    private fun call(op: String, args: JSONObject = JSONObject()): JSONObject {
        check(!closed)
        return binding.request(args.put("op", op).put("id", id).put("host", binding.host).put("token", token))
    }

    fun open() {
        seq = null
        videoId = null
        val view = HostViewport.game
        val reply = call("open", JSONObject().put("url", url).put("height", height).put("fps",1)
            .put("view", JSONObject().put("width",view.width).put("height",view.height)))
        val last = reply.getLong("seq")
        // A lost acknowledgement must never cause a queued gesture to be sent twice.
        require(last in highest..9007199254740991L)
        highest = last
        seq = last
        val rates = reply.optJSONArray("videoRates")
        rate = if (!peer) 15 else (0 until (rates?.length() ?: 0)).map { rates!!.optInt(it) }
            .filter { it in 5..30 }.minByOrNull { kotlin.math.abs(it - 15) } ?: 0
    }

    fun frame(known: String?, streaming: Boolean = false): JSONObject {
        val args = JSONObject()
        if (streaming) args.put("metadataOnly", true).put("videoId", videoId)
        else {
            args.put("capture", JSONObject().put("height", height).put("jpeg", 70).put("fps", 5))
            if (known != null && known.matches(Regex("[a-zA-Z0-9_-]{1,128}"))) args.put("known", known)
        }
        return call("frame", args)
    }

    fun quality(pixels: Int, video: Boolean) {
        require(pixels in listOf(240,360,480,720,1080) && (!video || rate > 0))
        val args = JSONObject().put("height", pixels).put("fps", if (video && !peer) rate else 1)
        if (peer && video) args.put("prepareVideo", rate)
        val reply = call("quality", args)
        videoId = if (peer && video) reply.getString("videoId") else null
        height = pixels
    }

    fun negotiate(sdp: String): String {
        require(!peer || videoId != null)
        require(sdp.startsWith("v=0\r\n") && sdp.length <= 65536)
        val offer = JSONObject().put("type","offer").put("sdp", sdp)
        val answer = call("rtc", JSONObject().put("offer",offer).put("videoId",videoId)).getJSONObject("answer")
        require(answer.getString("type") == "answer")
        return answer.getString("sdp").also { require(it.startsWith("v=0\r\n") && it.length <= 65536) }
    }

    fun input(batch: List<JSONObject>) {
        require(batch.size in 1..64)
        val next = checkNotNull(seq) + 1
        seq = null
        val reply = call("control", JSONObject().put("seq",next).put("commands", JSONArray(batch)))
        require(reply.getJSONArray("results").length() == batch.size && reply.getLong("seq") == next)
        highest = next
        seq = next
    }

    fun close() {
        if (!closed) try { call("close") } finally { closed = true; seq = null }
    }
}

internal object RemoteInput {
    fun game(type: String) = JSONObject().put("op","game").put("type",type)
    fun pointer(type: String, x: Float, y: Float, w: Int, h: Int, frameW: Int, frameH: Int): JSONObject? {
        if (minOf(w,h,frameW,frameH) <= 0 || !x.isFinite() || !y.isFinite()) return null
        val scale = minOf(w.toFloat()/frameW, h.toFloat()/frameH)
        val nx = (x - (w - frameW * scale)/2) / (frameW * scale)
        val ny = (y - (h - frameH * scale)/2) / (frameH * scale)
        if (nx !in 0f..1f || ny !in 0f..1f) return null
        return game(type).put("x",nx.toDouble()).put("y",ny.toDouble())
    }
}
