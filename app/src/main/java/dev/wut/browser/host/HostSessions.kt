package dev.wut.browser.host

import dev.wut.browser.core.isKnownGameUrl

import java.security.MessageDigest
import kotlin.math.roundToInt
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

/** Fit the whole pane inside the existing virtual display without enlarging its buffers. */
internal data class HostViewport(val width: Int, val height: Int) {
    companion object {
        val display = HostViewport(1280, 720)
        val game = HostViewport(360, 800)
        val presets = listOf(game, HostViewport(360,640), HostViewport(400,720), HostViewport(800,360))

        fun from(view: JSONObject): HostViewport {
            val w = view.get("width") as Int
            val h = view.get("height") as Int
            require(w in 64..2048 && h in 64..2048 && w * h <= 2_400_000 && w <= h * 8 && h <= w * 8)
            if (view.optBoolean("fixed")) require(HostViewport(w,h) in presets)
            if (w == game.width && h == game.height) return game
            val scale = minOf(1.0, display.width.toDouble() / w, display.height.toDouble() / h)
            return HostViewport((w * scale).roundToInt(), (h * scale).roundToInt())
        }
    }

    fun image(limit: Int): HostViewport {
        val output = minOf(limit, height, display.height)
        return HostViewport((width.toDouble() * output / height).roundToInt().coerceAtLeast(1), output)
    }

    fun videoSize(limit: Int): HostViewport = image(limit).let {
        HostViewport(it.width and -2, it.height and -2)
    }
}

internal interface HostPage : AutoCloseable {
    val title: String
    val url: String
    val blockAds: Boolean get() = true
    val serverError: Int? get() = null
    val supportsVideo: Boolean get() = true
    suspend fun ready() {}
    fun preserve() = close()
    fun health() {}
    fun wakeDisplay() {}
    fun publisher(plan: VideoPlan): TabPublisher = throw HostRejection("unsupported")
    suspend fun thumbnail(): String? = null
    suspend fun navigate(url: String)
    suspend fun history(op: String)
    suspend fun resize(height: Int, viewport: HostViewport?)
    suspend fun input(command: JSONObject): JSONObject
    suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int): JSONObject
}

internal class HostRejection(val code: String) : Exception()

/**
 * Main dispatcher only. Both gateways share this table. A session digest is scoped by the
 * gateway to the host key and client capability. Never look up or reuse an owner profile.
 */
internal class HostSessions(
    private val now: () -> Long,
    private val mode: HostMode = HostMode.FULL,
    private val create: (profile: String, height: Int, url: String, viewport: HostViewport?, blockAds: Boolean) -> HostPage,
) : AutoCloseable {
    constructor(now: () -> Long, mode: HostMode = HostMode.FULL,
        create: (String, Int, String, HostViewport?) -> HostPage) : this(now, mode, { profile, height, url, view, _ ->
            create(profile, height, url, view)
        })
    constructor(now: () -> Long, mode: HostMode = HostMode.FULL,
        create: (String, Int, String) -> HostPage) : this(now, mode, { profile, height, url, _ ->
            create(profile, height, url)
        })

    private inner class Tab(val page: HostPage, var seen: Long, val owner: String, val profile: String,
        val tabId: String, var height: Int, var viewport: HostViewport? = null) {
        val sentFrames = SentFrames(now)
        val video = TabVideo(now)
        val videoSize get() = (viewport ?: HostViewport.display).videoSize(height)
        var muted = false
        var fixedGame = isKnownGameUrl(page.url)
        val queue = Mutex()
        val capture = Mutex()
        var seq = 0L
        var digest: ByteArray? = null
        var answer: JSONObject? = null
        var lastAnswer = 0L
        var pending = 0
    }

    private val tabs = mutableMapOf<String, Tab>()
    private val dormant = mutableMapOf<String, JSONObject>()
    private val ended = mutableMapOf<String, Long>()
    var persist: suspend () -> Unit = {}
    var retireDormant: (String) -> Unit = {}
    val resting get() = dormant.size
    fun health() = tabs.values.forEach { it.page.health() }
    fun wakeDisplay() = tabs.values.filterNot { it.muted }.forEach { it.page.wakeDisplay() }
    private fun record(key: String, t: Tab) =
        JSONObject().put("session", key).put("owner", t.owner)
            .put("id", t.tabId).put("profile", t.profile).put("url", t.page.url)
            .put("blockAds", t.page.blockAds).put("fixedGame",t.fixedGame).put("height", t.height).put("seq", t.seq).put("muted", t.muted).apply {
                t.viewport?.let { put("view", JSONObject().put("width", it.width).put("height", it.height)) }
            }

    fun snapshot(): JSONArray = JSONArray().apply {
        for (row in dormant.values) put(row)
        tabs.forEach { (key,t) ->
            if (t.owner.isNotEmpty()) put(record(key,t))
        }
    }
    fun restore(saved: JSONArray, owners: Set<String>): Set<String> {
        check(mode == HostMode.FULL && tabs.isEmpty() && dormant.isEmpty())
        val profiles = mutableSetOf<String>()
        val validated = mutableMapOf<String,JSONObject>()
        repeat(saved.length()) { i ->
            val row = saved.getJSONObject(i)
            if (row.getString("owner") !in owners) return@repeat
            val key = row.getString("session")
            require(PeerWire.hex.matches(key) && PeerWire.hex.matches(row.getString("owner")))
            val profile = row.getString("profile")
            require(profile.startsWith("host-") && UUID.fromString(profile.removePrefix("host-")).toString() == profile.removePrefix("host-"))
            require(UUID.fromString(row.getString("id")).toString() == row.getString("id"))
            require(profiles.add(profile) && validated.put(key,row)==null)
            website(row)
            require(row.getInt("height") in listOf(144,240,360,480,720,1080) && row.getLong("seq") in 0..9007199254740991L)
            row.optJSONObject("view")?.let { HostViewport.from(it) }
        }
        dormant.putAll(validated)
        return profiles
    }

    fun manage(op: String, key: String) {
        val tab = tabs[key] ?: return
        when (op) {
            "stopTab" -> remove(key)
            "pauseTab" -> { tab.muted = true; tab.video.stop() }
            "resumeTab" -> tab.muted = false
        }
    }

    val load = HostLoad()
    var videoCapabilities = HostVideoCapabilities()

    fun checkVideo() {
        for (tab in tabs.values) {
            if (load.level == 2) tab.video.stop() else tab.video.expire()
        }
    }

    private fun videoRates(tab: Tab, size: HostViewport = tab.videoSize): List<Int> {
        if (!tab.page.supportsVideo || tab.muted || load.level == 2 || tabs.values.any { it !== tab && it.video.active }) return emptyList()
        return listOf(15, 30).filter { videoCapabilities.encoders(size, it).isNotEmpty() }
    }

    fun dashboard() = JSONArray().apply {
        tabs.forEach { (key,t) ->
            val size = t.videoSize
            val mode = if (t.page.supportsVideo) videoCapabilities.best(size) else null
            put(JSONObject().put("key",key).put("title",t.page.title.take(80))
                .put("profileBound", (t.page as? HostedWebView)?.profileMatches(t.profile) == true)
                .put("siteRequests", (t.page as? HostedWebView)?.traffic?.totals()?.requests)
                .put("serverError", t.page.serverError).put("device",t.owner.take(10)).put("height",t.height).put("paused",t.muted)
                .put("sentFps",if (t.video.active) null else t.sentFrames.rate()).put("video",t.video.active)
                .put("encoderSize", "${size.width}×${size.height}")
                .put("encoderFormat", mode?.format).put("encoderMaxTarget", mode?.fps))
        }
    }
    suspend fun preview(key: String): String? {
        val tab = tabs[key] ?: return null
        if (tab.muted || tab.capture.isLocked) return null
        return tab.page.thumbnail()?.takeIf { tabs[key] === tab && !tab.muted && it.length in 4..80000 }
    }
    private var stopped = false
    val count get() = tabs.size

    fun availability() = JSONObject().put("sessions", count).put("unbounded", true)
        .put("capacity", JSONObject.NULL)

    // A legacy WebView has one cookie store per process. Pin that temporary
    // store to the authenticated receiver for its entire lifetime, even if
    // all its tabs close or the first construction fails. Never use it on
    // an anonymous gateway. Profile-capable providers isolate every tab.
    private var compatibilityOwner: String? = null

    private fun newPage(owner: String, profile: String, height: Int, url: String, viewport: HostViewport?, blockAds: Boolean): HostPage {
        if (mode == HostMode.COMPAT) {
            if (!PeerWire.hex.matches(owner) || (compatibilityOwner != null && compatibilityOwner != owner))
                throw HostRejection("denied")
            compatibilityOwner = owner
        }
        return create(profile, height, url, viewport, blockAds)
    }

    private fun website(task: JSONObject) = task.getString("url").also { require(HostEgress.allowed(it)) }
    private fun height(task: JSONObject) = task.getInt("height").also {
        require(it in listOf(144, 240, 360, 480, 720, 1080) && task.getInt("fps") == 1)
    }

    private fun hiddenMetadata(task: JSONObject) = task.optBoolean("metadataOnly") && task.optBoolean("suspend")
    private fun metadata(reply: JSONObject, url: String, seq: Long) = reply
        .put("adaptiveFps", 10).put("snapshotV2", true).put("maxSnapshot", 720).put("autoFit", true).put("touchScroll", true)
        .put("url", url).put("seq", seq)

    fun describe() = JSONArray().apply {
        tabs.values.forEach { put(it.owner.take(10) + " · " + it.page.title.take(80)) }
    }

    fun disconnect(owner: String) {
        dormant.filterValues { it.getString("owner") == owner }.forEach { (id, row) ->
            dormant.remove(id)
            retireDormant(row.getString("profile"))
        }
        tabs.filterValues { it.owner == owner }.keys.toList().forEach(::remove)
    }

    /** Private peer dispatch keeps the durable replay barrier ahead of every side effect. */
    suspend fun executePeer(request: PeerGrants.Request, grants: PeerGrants, receipt: FrameReceipt? = null,
                            checkpoint: suspend () -> Unit): JSONObject {
        grants.authorize(request)
        require(!request.paired)
        val body = JSONObject(request.body.toString())
        require(body.getString("host") == grants.id && PeerWire.hex.matches(body.getString("token")))
        val tabId = body.getString("id")
        require(UUID.fromString(tabId).toString() == tabId)
        val owner = request.device.handle
        val session = PeerWire.hash(listOf(grants.id, owner, tabId, body.getString("token")).joinToString("|"))
        body.remove("token")
        body.put("session", session)
        val frame = body.getString("op") == "frame"
        val restoringFrame = frame && dormant.containsKey(session) && !hiddenMetadata(body)
        if (!frame || restoringFrame) {
            grants.protect(request, restoringFrame)
            checkpoint()
            // Owner revocation, pause or stop can occur while storage is writing.
            grants.authorize(request)
        }
        // Video is available only on the authenticated WUT2 route, never
        // through a public gateway, an invitation or a dormant profile.
        if (body.getString("op") == "rtc") {
            val tab = tabs[session] ?: throw HostRejection("gone")
            if (tab.owner != owner || tab.muted || load.level == 2 ||
                tabs.values.any { it !== tab && it.video.active }) throw HostRejection("denied")
            val answer = tab.video.negotiate(tab.page, body)
            try {
                grants.authorize(request)
                if (tabs[session] !== tab || tab.muted) throw HostRejection("gone")
                return answer
            } catch (error: Exception) {
                tab.video.stop()
                throw error
            }
        }
        return execute(body, owner, receipt).also { result ->
            grants.authorize(request)
            if (frame || body.getString("op") == "open") tabs[session]?.let { tab ->
                result.put("videoRates", JSONArray(videoRates(tab)))
            }
        }
    }

    suspend fun execute(task: JSONObject, owner: String = "", receipt: FrameReceipt? = null): JSONObject {
        val session = task.getString("session")
        require(session.matches(Regex("[0-9a-f]{64}")))
        val op = task.getString("op")
        if (stopped || ended.containsKey(session)) throw HostRejection("gone")
        val requestedView = if (op in listOf("open", "quality") && !task.isNull("view"))
            HostViewport.from(task.getJSONObject("view")) else null
        val tab = tabs[session] ?: run {
            val saved = dormant[session]
            if (saved != null) {
                if (saved.getString("owner") != owner || saved.getString("id") != task.optString("id")) throw HostRejection("gone")
                if (op == "frame" && hiddenMetadata(task)) {
                    // Hidden panes keep their saved binding alive without
                    // allocating a display, loading a site or writing storage.
                    // A dormant page has no live title or captured image.
                    return metadata(JSONObject(), saved.getString("url"), saved.getLong("seq"))
                }
                if (op == "close") {
                    dormant.remove(session)
                    // Match active-tab close: a delayed open must not create a
                    // replacement while the encrypted removal is being saved.
                    ended[session] = now()
                    persist()
                    retireDormant(saved.getString("profile"))
                    return JSONObject()
                }
                // Do not open any website on boot or replay an input on reconnect.
                if (op !in listOf("open", "frame")) throw HostRejection("recovering")
                val profile = saved.getString("profile")
                val h = saved.getInt("height")
                val savedView = saved.optJSONObject("view")?.let { HostViewport.from(it) }
                val view = if (saved.optBoolean("fixedGame") && savedView in HostViewport.presets) savedView
                    else if (isKnownGameUrl(website(saved))) HostViewport.game else savedView
                val page = newPage(owner, profile, h, website(saved), view, saved.opt("blockAds") != false)
                Tab(page, now(), owner, profile, saved.getString("id"), h, view).also {
                    if (saved.optBoolean("fixedGame")) it.fixedGame = true
                    it.seq = saved.getLong("seq")
                    it.muted = saved.optBoolean("muted")
                    if (view != null) page.resize(h,view)
                    tabs[session] = it
                    dormant.remove(session)
                }
            } else {
                if (op != "open") throw HostRejection("gone")
                val profile = "host-${UUID.randomUUID()}"
                val h = height(task)
                val url = website(task)
                // Page construction can start scripts synchronously. Apply the
                // preset before the first navigation, including after a restart.
                val initial = when {
                    task.optJSONObject("view")?.optBoolean("fixed") == true -> requestedView
                    isKnownGameUrl(url) -> HostViewport.game
                    else -> requestedView
                }
                val page = newPage(owner, profile, h, url, initial, task.opt("blockAds") != false)
                Tab(page, now(), owner, profile, task.optString("id"), h, initial).also { tabs[session] = it }
            }
        }
        if (tab.owner != owner) throw HostRejection("gone")
        tab.seen = now()
        if (op == "close") {
            remove(session)
            persist()
            return JSONObject()
        }
        if (tab.pending >= 10) throw HostRejection("busy")
        tab.pending++
        try {
            val page = tab.page
            page.ready()
            if (tabs[session] !== tab) throw HostRejection("gone")
            val reply = if (op == "frame") {
                if (hiddenMetadata(task)) tab.video.stop()
                if (task.has("videoId") && task.optBoolean("metadataOnly")) {
                    val active = tab.video.keepAlive(task.getString("videoId"))
                    return metadata(JSONObject().put("videoActive",active).put("videoMoving",active && tab.video.moving),
                        page.url, tab.seq)
                        .put("title",page.title.take(160)).put("snapshotLoad",load.level)
                        .put("siteRequests", (page as? HostedWebView)?.traffic?.totals()?.requests)
                        .put("serverError",page.serverError?.takeIf { it == 429 || it in 500..599 })
                }
                if (!task.optBoolean("metadataOnly") && tab.video.active) tab.video.stop()
                // A slow capture or JPEG encoder must never hold the control queue.
                if (task.optBoolean("metadataOnly") || tab.muted) JSONObject()
                // A suspended receiver can resume while its previous capture is in flight.
                // The tab is healthy. Keep its sequence and never queue another capture.
                else if (!tab.capture.tryLock()) JSONObject().put("framePending", true)
                else {
                    try {
                        val capture = task.optJSONObject("capture")
                        val limit = capture?.getInt("height")
                        val jpeg = capture?.getInt("jpeg") ?: 65
                        val fps = if (capture?.has("fps") == true) capture.getInt("fps") else 1
                        require((limit == null || limit in 64..1080) &&
                            jpeg in 30..90 && fps in listOf(1, 2, 5, 10))
                        // Only a dormant binding needs a new authenticated open. A live
                        // page can miss a draw during layout or renderer reattachment.
                        val frame = try {
                            page.snapshot(task.optString("known"), limit, jpeg, fps)
                        } catch (e: HostRejection) {
                            if (e.code != "recovering") throw e
                            JSONObject().put("framePending", true)
                        }
                        if (task.optBoolean("probe") || tab.muted) frame.put("data", JSONObject.NULL)
                        frame
                    } finally { tab.capture.unlock() }
                }
            } else tab.queue.withLock {
                if (tabs[session] !== tab) throw HostRejection("gone")
                val response = JSONObject()
                when (op) {
                    "open", "quality" -> {
                        val manual = task.optJSONObject("view")?.optBoolean("fixed") == true
                        if (manual) require(requestedView in HostViewport.presets)
                        val fixed = manual || tab.fixedGame || isKnownGameUrl(page.url)
                        val viewport = when {
                            manual || !fixed -> requestedView
                            tab.fixedGame -> tab.viewport?.takeIf { it in HostViewport.presets } ?: HostViewport.game
                            else -> HostViewport.game
                        }
                        val h = height(task)
                        val video = if (op == "quality" && task.has("prepareVideo")) {
                            val fps = task.get("prepareVideo") as Int
                            val size = (viewport ?: tab.viewport ?: HostViewport.display).videoSize(h)
                            if (!PeerWire.hex.matches(owner) || fps !in videoRates(tab,size)) throw HostRejection("unsupported")
                            VideoPlan(size, fps, videoCapabilities.encoders(size, fps))
                        } else null
                        tab.video.stop()
                        if (op == "quality" || viewport != null) page.resize(h, viewport)
                        tab.fixedGame = fixed
                        tab.height = h
                        if (viewport != null) tab.viewport = viewport
                        if (video != null) response.put("videoId", tab.video.prepare(video))
                    }
                    "navigate" -> {
                        val url = website(task)
                        if (!tab.fixedGame && isKnownGameUrl(url)) {
                            tab.video.stop()
                            page.resize(tab.height, HostViewport.game)
                            tab.viewport = HostViewport.game
                            tab.fixedGame = true
                        }
                        page.navigate(url)
                    }
                    "reload" -> {
                        if (page is HostedWebView && task.has("blockChallenge")) {
                            page.blockChallenge = task.opt("blockChallenge") as? Boolean ?: throw HostRejection("invalid")
                        }
                        page.history(op)
                    }
                    "back", "forward" -> page.history(op)
                    "control" -> return@withLock control(tab, task)
                    else -> throw HostRejection("invalid")
                }
                response
            }
            if (tabs[session] !== tab) throw HostRejection("gone")
            if (op != "frame" && op != "control") {
                persist()
                if (tabs[session] !== tab) throw HostRejection("gone")
            }
            val result = metadata(reply, page.url, tab.seq).put("title", page.title.take(160))
            if (page is HostedWebView) result.put("blockChallenge", page.blockChallenge)
            if (op == "frame") {
                // Only the transport can count this image. A probe, a missed draw or
                // an unchanged hash must never raise the measured send rate.
                if (!reply.isNull("data") && reply.optString("data").isNotEmpty()) receipt?.counter = tab.sentFrames
                if (page is HostedWebView) result.put("siteRequests", page.traffic.totals().requests)
                result.put("serverError", page.serverError?.takeIf { it == 429 || it in 500..599 })
                result.put("sentFps", tab.sentFrames.rate()).put("snapshotLoad", load.level).put("paused", tab.muted)
            }
            return result
        } catch (e: HostRejection) {
            if (e.code == "gone" && tabs[session] === tab) remove(session)
            throw e
        } finally { tab.pending-- }
    }

    private suspend fun control(tab: Tab, task: JSONObject): JSONObject {
        val seq = task.getLong("seq")
        val commands = task.getJSONArray("commands")
        require(seq in 1..9007199254740991L && commands.length() in 1..64)
        val digest = MessageDigest.getInstance("SHA-256").digest(commands.toString().toByteArray())
        if (seq == tab.seq && digest.contentEquals(tab.digest)) {
            return tab.answer?.let { JSONObject(it.toString()) } ?: throw HostRejection("invalid")
        }
        require(seq == tab.seq + 1)
        // Reserve before dispatch. A timeout after a partial edit must not replay it.
        tab.seq = seq
        tab.digest = digest
        tab.answer = null
        persist()
        check(!stopped && tabs.containsValue(tab))
        val results = JSONArray()
        for (i in 0 until commands.length()) {
            val result = try { tab.page.input(commands.getJSONObject(i)) }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) { JSONObject().put("ok", false) }
            results.put(result)
        }
        tab.lastAnswer = now()
        return JSONObject().put("results", results).also { tab.answer = JSONObject(it.toString()) }
    }

    private fun remove(session: String) {
        val tab = tabs.remove(session) ?: return
        ended[session] = now()
        tab.video.stop()
        tab.page.close()
    }

    fun sweep() {
        checkVideo()
        val time = now()
        ended.entries.removeAll { time - it.value >= 180_000 }
        tabs.entries.toList().forEach { (id, tab) ->
            if (time - tab.seen >= 180_000 && tab.pending == 0 && mode != HostMode.TEXT && PeerWire.hex.matches(tab.owner)) {
                // Sleep can outlast the display lease. Reattach the same profile for this
                // paired receiver. Only FULL can restore it across host process restarts.
                dormant[id] = record(id,tab)
                tabs.remove(id)
                tab.page.preserve()
            } else if (time - tab.seen >= 180_000 && tab.pending == 0) remove(id)
            else if (time - tab.lastAnswer >= 30_000) tab.answer = null
        }
    }

    fun releaseForRestart() {
        stopped = true
        tabs.values.forEach { it.video.stop(); it.page.preserve() }
        tabs.clear()
    }
    override fun close() {
        stopped = true
        dormant.values.forEach { retireDormant(it.getString("profile")) }
        dormant.clear()
        tabs.keys.toList().forEach(::remove)
        ended.clear()
    }
}
