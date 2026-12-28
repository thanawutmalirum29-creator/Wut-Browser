package dev.wut.browser.host

import java.util.Base64
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject

/** Local pipe for cloud/scan/shared-apps.mjs. No socket or Android device is required. */
private class SharedAppBrowserHost : AppWindows {
    private val grants = PeerGrants()
    private val apps = mapOf("fixture.clock" to "Clock", "fixture.notes" to "Notes",
        "fixture.one" to "First", "fixture.two" to "Second", "fixture.three" to "Wolvesville")
    private val events = JSONArray()
    private var sharing: AppShare? = null
    private var editor: String? = null
    private var edits = 0
    override suspend fun write(pkg: String, frame: AppImage, text: String): Boolean {
        if (pkg != "fixture.clock" || frame.editor != editor || text != "ทดสอบ test") return false
        edits++
        return true
    }
    private var edge = 0
    private var visible = false
    override var protectedWindow = false
    override var captureTemporary = false
    private lateinit var jpeg: String
    override var independent = false
    override val ready = true

    override fun open(pkg: String) {
        events.put("open:$pkg")
    }

    override suspend fun capture(pkg: String, maxEdge: Int): AppImage? {
        edge = maxEdge
        return if (visible && !protectedWindow && !captureTemporary) AppImage(1, 320, 180, System.currentTimeMillis(), jpeg, editor = editor) else null
    }

    override suspend fun act(pkg: String, frame: AppImage, touch: AppTouch): Boolean {
        check(visible && touch.x in 0.45..0.55 && touch.y in 0.45..0.55)
        if (touch.kind == "drag") check(touch.endX > touch.x && touch.endY == touch.y)
        events.put("${touch.kind}:$pkg")
        return true
    }

    private fun info(handle: String) = JSONObject().put("id", grants.id).put("name", "Phone fixture")
        .put("platform", "Android").put("status", "Online").put("sessions", 12).put("unbounded", true)
        .put("capacity", JSONObject.NULL)
        .put("appShare", sharing?.takeIf { it.owner == handle }?.mode ?: "off")

    private suspend fun reply(packet: ByteArray): ByteArray {
        val req = grants.accept(packet)
        grants.authorize(req)
        val value = when (req.body.getString("op")) {
            "pair" -> {
                check(req.paired)
                info(req.device.handle).put("grant", req.device.key)
            }
            "info" -> info(req.device.handle)
            "sharedApp" -> runCatching {
                sharing?.takeIf { it.owner == req.device.handle }?.execute(req, grants) { grants.checkpoint() }
            }.getOrNull()?.also {
                if (req.body.getString("action") == "leave") events.put("leave")
            }
            else -> error("Unexpected browser operation")
        }
        val result = if (value == null) JSONObject().put("ok", false).put("error", "denied")
            else JSONObject().put("ok", true).put("value", value)
        return PeerWire.seal(grants.id, req.key, result, packet)
    }

    // Only the test driver can grant or stop sharing. Browser packets always go through PeerGrants.
    suspend fun command(input: JSONObject): JSONObject {
        val result = JSONObject()
        when (val op = input.getString("op")) {
            "start" -> {
                jpeg = input.getString("jpeg")
                grants.rotateInvitation()
                val qr = grants.refreshInvite(emptyList(), true, PeerWire.hash(input.getString("origin")))
                result.put("code", qr).put("id", grants.id).put("routeKey", grants.routeKey)
            }
            "packet" -> {
                val bytes = reply(Base64.getDecoder().decode(input.getString("bytes")))
                result.put("bytes", Base64.getEncoder().encodeToString(bytes))
            }
            "view", "control", "copies", "expanded" -> {
                sharing?.stop()
                independent = op == "copies" || op == "expanded"
                val selected = when (op) {
                    "expanded" -> mapOf("fixture.clock" to "Clock · #0", "other" to "Other",
                        "copy" to "Clock · #10", "extra" to "Clock · #11")
                    "copies" -> mapOf("copyA" to "Counter A", "copyB" to "Counter B")
                    else -> apps
                }
                sharing = AppShare(grants.devices.keys.first(), selected, op != "view", this, true, System::currentTimeMillis,
                    tabs = selected.keys.associateWith { PeerWire.hash(it) },
                    packages = selected.keys.associateWith { if (it in setOf("copy", "extra")) "fixture.clock" else it })
            }
            "editor" -> editor = if (input.getBoolean("value")) PeerWire.token() else null
            "protected" -> protectedWindow = input.getBoolean("value")
            "temporary" -> captureTemporary = input.getBoolean("value")
            "visible" -> visible = input.getBoolean("value")
            "stop" -> { sharing?.stop(); sharing = null }
            "status" -> result.put("request",sharing?.screenRequest).put("edits",edits).put("events", events).put("device", grants.devices.keys.first().take(10))
                .put("receivers", grants.devices.size).put("edge",edge)
            else -> error("Unexpected fixture operation")
        }
        return result.put("handles", grants.relayHandles())
    }
}

fun main() = runBlocking {
    val host = SharedAppBrowserHost()
    while (true) {
        val line = readlnOrNull() ?: break
        println(host.command(JSONObject(line)))
    }
}
