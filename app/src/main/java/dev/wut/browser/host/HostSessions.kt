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

internal interface HostPage : AutoCloseable {
    val title: String
    val url: String
    fun navigate(url: String)
    fun history(op: String)
    fun resize(height: Int, viewport: HostViewport?)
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
    private val create: (profile: String, height: Int, url: String) -> HostPage,
) : AutoCloseable {
    private class Tab(val page: HostPage, var seen: Long, val owner: String) {
        val queue = Mutex()
        val capture = Mutex()
        var seq = 0L
        var digest: ByteArray? = null
        var answer: JSONObject? = null
        var lastAnswer = 0L
        var pending = 0
    }

    private val tabs = mutableMapOf<String, Tab>()
    private val ended = mutableMapOf<String, Long>()
    private var stopped = false
    val count get() = tabs.size

    private fun website(task: JSONObject) = task.getString("url").also { require(HostEgress.allowed(it)) }
    private fun height(task: JSONObject) = task.getInt("height").also {
        require(it in listOf(144, 240, 360, 480, 720, 1080) && task.getInt("fps") == 1)
    }

    fun describe() = JSONArray().apply {
        tabs.values.forEach { put(it.owner.take(10) + " · " + it.page.title.take(80)) }
    }

    fun disconnect(owner: String) {
        tabs.filterValues { it.owner == owner }.keys.toList().forEach(::remove)
    }

    suspend fun execute(task: JSONObject, owner: String = ""): JSONObject {
        val session = task.getString("session")
        require(session.matches(Regex("[0-9a-f]{64}")))
        val op = task.getString("op")
        if (stopped || ended.containsKey(session)) throw HostRejection("gone")
        val viewport = if (op in listOf("open", "quality") && !task.isNull("view"))
            HostViewport.from(task.getJSONObject("view")) else null
        val tab = tabs[session] ?: run {
            if (op != "open") throw HostRejection("gone")
            val page = create("host-${UUID.randomUUID()}", height(task), website(task))
            Tab(page, now(), owner).also { tabs[session] = it }
        }
        if (tab.owner != owner) throw HostRejection("gone")
        tab.seen = now()
        if (op == "close") {
            remove(session)
            return JSONObject()
        }
        if (tab.pending >= 10) throw HostRejection("busy")
        tab.pending++
        try {
            val page = tab.page
            val reply = if (op == "frame") {
                // A slow capture or JPEG encoder must never hold the control queue.
                if (task.optBoolean("metadataOnly")) JSONObject()
                else {
                    if (!tab.capture.tryLock()) throw HostRejection("busy")
                    try {
                        val capture = task.optJSONObject("capture")
                        val limit = capture?.getInt("height")
                        val jpeg = capture?.getInt("jpeg") ?: 65
                        val fps = if (capture?.has("fps") == true) capture.getInt("fps") else 1
                        require((limit == null || limit in 64..1080) &&
                            jpeg in 30..90 && fps in listOf(1, 2, 5, 10))
                        page.snapshot(task.optString("known"), limit, jpeg, fps).also {
                            if (task.optBoolean("probe")) it.put("data", JSONObject.NULL)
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
            return reply.put("snapshotV2", true).put("maxSnapshot", 720).put("autoFit", true).put("touchScroll", true).put("url", page.url).put("title", page.title.take(160)).put("seq", tab.seq)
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
        tab.page.close()
    }

    fun sweep() {
        val time = now()
        ended.entries.removeAll { time - it.value >= 180_000 }
        tabs.entries.toList().forEach { (id, tab) ->
            if (time - tab.seen >= 180_000) remove(id)
            else if (time - tab.lastAnswer >= 30_000) tab.answer = null
        }
    }

    override fun close() {
        stopped = true
        tabs.keys.toList().forEach(::remove)
        ended.clear()
    }
}
