package dev.wut.browser.host

import org.json.JSONArray
import org.json.JSONObject

/** Only a local owner can construct this in-memory permission. Pairing alone never starts it. */
internal class AppShare(
    val owner: String,
    private val apps: Map<String, String>,
    private val control: Boolean,
    private val windows: AppWindows,
    remembered: Boolean,
    private val now: () -> Long,
    val ownerSelection: String? = null,
) {
    constructor(owner: String, apps: Map<String,String>, control: Boolean, windows: AppWindows, now: () -> Long) :
        this(owner, apps, control, windows, false, now)
    private val lease = PeerWire.token()
    private val ids = apps.keys.associateBy { PeerWire.token() }
    private val expires = if (remembered) Long.MAX_VALUE else now() + 30 * 60_000
    private var deadline = expires
    private var selected: String? = null
    private var stream: String? = null
    // Local owner UI only. Never expose package names in a peer response.
    val requestedApp get() = selected?.takeIf { stream != null && active }
    private var lastFrame: AppImage? = null
    private var nextCapture = 0L
    private var capturing = false
    private var stopped = false
    val active: Boolean get() = !stopped && now() < deadline && windows.ready
    val mode get() = if (control) "control" else "view"

    fun stop() {
        stopped = true
        lastFrame = null
        stream = null
    }

    private fun requireLive() {
        if (!active) { stop(); throw HostRejection("denied") }
    }

    suspend fun execute(req: PeerGrants.Request, grants: PeerGrants, save: suspend () -> Unit): JSONObject {
        grants.authorize(req)
        requireLive()
        val body = req.body
        require(!req.paired && owner == req.device.handle && body.getString("host") == grants.id)
        val action = body.getString("action")
        if (action == "list") {
            val rows = JSONArray()
            ids.forEach { (id, pkg) -> rows.put(JSONObject().put("id", id).put("name", apps.getValue(pkg))) }
            return JSONObject().put("lease", lease).put("mode", mode).put("apps", rows)
        }
        require(body.getString("lease") == lease)
        val pkg = requireNotNull(ids[body.getString("app")])
        if (action == "open" || action == "input" || action == "leave") {
            grants.protect(req)
            save()
            grants.authorize(req)
            requireLive()
        }
        if (action == "open") {
            lastFrame = null
            stream = null
            if (control) windows.open(pkg)
            selected = pkg
            stream = PeerWire.token()
            deadline = minOf(expires, now() + 90_000)
            return JSONObject().put("stream", stream)
        }
        require(selected == pkg && body.getString("stream") == stream)
        if (action == "leave") {
            lastFrame = null
            stream = null
            return JSONObject()
        }
        if (action == "input") {
            require(control)
            val frame = requireNotNull(lastFrame)
            val x = body.getDouble("x")
            val y = body.getDouble("y")
            val kind = body.getString("kind")
            require(x in 0.0..1.0 && y in 0.0..1.0 && kind in setOf("tap","hold","forward","backward"))
            require(frame.token == body.getString("frame") && now() - frame.time in 0..4500)
            lastFrame = null
            return JSONObject().put("accepted", windows.act(pkg,frame,x,y,kind))
        }
        require(action == "frame")
        if (capturing || now() < nextCapture) return JSONObject().put("state","wait")
        capturing = true
        val current = stream
        try {
            nextCapture = now() + 500
            val frame = windows.capture(pkg)
            grants.authorize(req)
            requireLive()
            require(current == stream)
            lastFrame = frame?.copy(jpeg = "")
            if (frame == null) return JSONObject().put("state","hidden")
                .put("reason", if (windows.protectedWindow) "protected" else "background")
            deadline = minOf(expires, now() + 90_000)
            return JSONObject().put("state","ready").put("jpeg",frame.jpeg).put("frame",frame.token)
        } finally { capturing = false }
    }
}

internal data class AppImage(
    val window: Int, val width: Int, val height: Int, val time: Long,
    val jpeg: String, val token: String = PeerWire.token()
)

internal interface AppWindows {
    val ready: Boolean
    val protectedWindow: Boolean get() = false
    fun open(pkg: String)
    suspend fun capture(pkg: String): AppImage?
    fun act(pkg: String, frame: AppImage, x: Double, y: Double, kind: String): Boolean
}
