package dev.wut.browser.host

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

        fun from(view: JSONObject): HostViewport {
            val w = view.get("width") as Int
            val h = view.get("height") as Int
            require(w in 64..2048 && h in 64..2048 && w * h <= 2_400_000 && w <= h * 8 && h <= w * 8)
            val scale = minOf(1.0, display.width.toDouble() / w, display.height.toDouble() / h)
            return HostViewport((w * scale).roundToInt(), (h * scale).roundToInt())
        }
    }

    fun image(limit: Int): HostViewport {
        val output = minOf(limit, height)
        return HostViewport((width.toDouble() * output / height).roundToInt().coerceAtLeast(1), output)
    }
}

internal enum class FrameMode { FULL, REGION, PROBE }

internal interface HostPage : AutoCloseable {
    val title: String
    val url: String
    fun preserve() = close()
    fun health() {}
    suspend fun thumbnail(): String? = null
    fun navigate(url: String)
    fun history(op: String)
    fun resize(height: Int, viewport: HostViewport?)
    suspend fun input(command: JSONObject): JSONObject
    suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int, mode: FrameMode): JSONObject
}

internal class HostRejection(val code: String) : Exception()

/**
 * Main dispatcher only. Both gateways share this table. A session digest is scoped by the
 * gateway to the host key and client capability. Never look up or reuse an owner profile.
 */
internal class HostSessions(
    private val now: () -> Long,
    private val create: (profile: String, height: Int, url: String) -> HostPage,
) : AutoCloseable {
    private class Tab(val page: HostPage, var seen: Long, val owner: String, val profile: String,
        val tabId: String, var height: Int, var viewport: HostViewport? = null) {
        var muted = false
        val queue = Mutex()
        val capture = Mutex()
        val preview = Mutex()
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
    var retireProfile: (String) -> Unit = {}
    var allowRecovery = false
    private var frames = 0L
    val sentFrames get() = frames
    val resting get() = dormant.size
    fun health() = tabs.values.forEach { it.page.health() }
    private fun record(key: String, t: Tab) =
        JSONObject().put("session", key).put("owner", t.owner)
            .put("id", t.tabId).put("profile", t.profile).put("url", t.page.url)
            .put("height", t.height).put("seq", t.seq).put("muted", t.muted).apply {
                t.viewport?.let { put("view", JSONObject().put("width", it.width).put("height", it.height)) }
            }

    fun snapshot(): JSONArray = JSONArray().apply {
        for (row in dormant.values) put(row)
        tabs.forEach { (key,t) ->
            if (t.owner.isNotEmpty()) put(record(key,t))
        }
    }
    fun restore(saved: JSONArray, owners: Set<String>): Set<String> {
        check(tabs.isEmpty() && dormant.isEmpty())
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
        // A saved tab must remain manageable without recreating its display or
        // loading a website on the owner's behalf.
        when (op) {
            "stopTab" -> remove(key)
            "pauseTab", "resumeTab" -> {
                val paused = op == "pauseTab"
                tabs[key]?.muted = paused
                dormant[key]?.put("muted", paused)
            }
        }
    }

    fun dashboard() = JSONArray().apply {
        tabs.forEach { (key,t) -> put(JSONObject().put("key",key).put("title",t.page.title.take(80))
            .put("device",t.owner.take(10)).put("height",t.height).put("paused",t.muted)
            .put("id",t.tabId.take(8)).put("viewportWidth",(t.viewport ?: HostViewport.display).width)
            .put("viewportHeight",(t.viewport ?: HostViewport.display).height)) }
        dormant.forEach { (key,row) -> put(JSONObject().put("key",key).put("dormant",true)
            .put("device",row.getString("owner").take(10)).put("id",row.getString("id").take(8))
            .put("height",row.getInt("height")).put("paused",row.optBoolean("muted"))) }
    }

    suspend fun preview(key: String): String? {
        val tab = tabs[key] ?: return null
        // The owner can inspect a live page even while its remote stream is
        // paused. Never wait behind another preview or hold the client's lock.
        if (!tab.preview.tryLock()) return null
        return try {
            tab.page.thumbnail()?.takeIf { tabs[key] === tab && it.length in 4..80000 }
        } finally { tab.preview.unlock() }
    }
    private var stopped = false
    val count get() = tabs.size

    private fun website(task: JSONObject) = task.getString("url").also { require(HostEgress.allowed(it)) }
    private fun height(task: JSONObject) = task.getInt("height").also {
        require(it in listOf(144, 240, 360, 480, 720, 1080) && task.getInt("fps") == 1)
    }

    private fun hiddenMetadata(task: JSONObject) = task.optBoolean("metadataOnly") && task.optBoolean("suspend")
    private fun metadata(reply: JSONObject, url: String, seq: Long, owner: String) = reply
        .put("snapshotV2", true).put("maxSnapshot", 720).put("maxSnapshotFps", MAX_SNAPSHOT_FPS)
        .put("region", owner.isNotEmpty())
        .put("autoFit", true).put("touchScroll", true)
        .put("url", url).put("seq", seq)

    fun disconnect(owner: String) {
        dormant.filterValues { it.getString("owner") == owner }.keys.forEach(::remove)
        tabs.filterValues { it.owner == owner }.keys.toList().forEach(::remove)
    }

    /** Private peer dispatch keeps the durable replay barrier ahead of every side effect. */
    suspend fun executePeer(request: PeerGrants.Request, grants: PeerGrants, checkpoint: suspend () -> Unit): JSONObject {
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
        return execute(body, owner).also { grants.authorize(request) }
    }

    suspend fun execute(task: JSONObject, owner: String = ""): JSONObject {
        val session = task.getString("session")
        require(session.matches(Regex("[0-9a-f]{64}")))
        val op = task.getString("op")
        if (stopped || ended.containsKey(session)) throw HostRejection("gone")
        val viewport = if (op in listOf("open", "quality") && !task.isNull("view"))
            HostViewport.from(task.getJSONObject("view")) else null
        val tab = tabs[session] ?: run {
            val saved = dormant[session]
            if (saved != null) {
                if (saved.getString("owner") != owner || saved.getString("id") != task.optString("id")) throw HostRejection("gone")
                if (op == "frame" && hiddenMetadata(task)) {
                    // Hidden panes keep their saved binding alive without
                    // allocating a display, loading a site or writing storage.
                    // A dormant page has no live title or captured image.
                    return metadata(JSONObject(), saved.getString("url"), saved.getLong("seq"), owner)
                }
                if (op == "close") {
                    remove(session)
                    persist()
                    return JSONObject()
                }
                // Do not open any website on boot or replay an input on reconnect.
                if (op !in listOf("open", "frame")) throw HostRejection("recovering")
                val profile = saved.getString("profile")
                val h = saved.getInt("height")
                val view = saved.optJSONObject("view")?.let { HostViewport.from(it) }
                val page = create(profile, h, website(saved))
                Tab(page, now(), owner, profile, saved.getString("id"), h, view).also {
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
                val page = create(profile, h, website(task))
                Tab(page, now(), owner, profile, task.optString("id"), h).also { tabs[session] = it }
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
            val reply = if (op == "frame") {
                // A slow capture or JPEG encoder must never hold the control queue.
                if (task.optBoolean("metadataOnly") || tab.muted) JSONObject()
                else {
                    if (!tab.capture.tryLock()) throw HostRejection("busy")
                    try {
                        val capture = task.optJSONObject("capture")
                        val limit = capture?.getInt("height")
                        val jpeg = capture?.getInt("jpeg") ?: 65
                        val fps = if (capture?.has("fps") == true) capture.getInt("fps") else 1
                        require((limit == null || limit in 64..1080) &&
                            jpeg in 30..90 && fps in 1..MAX_SNAPSHOT_FPS)
                        val mode = when {
                            task.optBoolean("probe") -> FrameMode.PROBE
                            owner.isNotEmpty() && task.opt("region") == true -> FrameMode.REGION
                            else -> FrameMode.FULL
                        }
                        page.snapshot(task.optString("known"), limit, jpeg, fps, mode).also {
                            if (mode == FrameMode.PROBE || tab.muted) {
                                it.remove("patch")
                                it.put("data", JSONObject.NULL)
                            } else if (!it.isNull("data")) frames++
                        }
                    } finally { tab.capture.unlock() }
                }
            } else tab.queue.withLock {
                if (tabs[session] !== tab) throw HostRejection("gone")
                when (op) {
                    "open" -> if (viewport != null) page.resize(height(task), viewport) else Unit
                    "navigate" -> page.navigate(website(task))
                    "quality" -> page.resize(height(task), viewport)
                    "back", "forward", "reload" -> page.history(op)
                    "control" -> return@withLock control(tab, task)
                    else -> throw HostRejection("invalid")
                }
                JSONObject()
            }
            if (tabs[session] !== tab) throw HostRejection("gone")
            if (op != "frame" && op != "control") {
                if (op == "open" || op == "quality") {
                    tab.height = height(task)
                    if (viewport != null) tab.viewport = viewport
                }
                persist()
                if (tabs[session] !== tab) throw HostRejection("gone")
            }
            return metadata(reply, page.url, tab.seq, owner).put("title", page.title.take(160))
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
        dormant.remove(session)?.let {
            ended[session] = now()
            retireProfile(it.getString("profile"))
            return
        }
        val tab = tabs.remove(session) ?: return
        ended[session] = now()
        tab.page.close()
    }

    fun sweep() {
        val time = now()
        ended.entries.removeAll { time - it.value >= 180_000 }
        tabs.entries.toList().forEach { (id, tab) ->
            if (time - tab.seen >= 180_000 && tab.pending == 0 && allowRecovery && PeerWire.hex.matches(tab.owner)) {
                // Release the virtual display after a long outage but retain the
                // encrypted profile binding for this exact paired owner only.
                dormant[id] = record(id,tab)
                tabs.remove(id)
                tab.page.preserve()
            } else if (time - tab.seen >= 180_000 && tab.pending == 0) remove(id)
            else if (time - tab.lastAnswer >= 30_000) tab.answer = null
        }
    }

    fun releaseForRestart() {
        stopped = true
        tabs.values.forEach { it.page.preserve() }
        tabs.clear()
    }
    override fun close() {
        stopped = true
        dormant.keys.toList().forEach(::remove)
        tabs.keys.toList().forEach(::remove)
        ended.clear()
    }

    private companion object {
        const val MAX_SNAPSHOT_FPS = 10
    }
}
