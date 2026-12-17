package dev.wut.browser.host

import android.os.*
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject

/**
 * A paired device gets an explicit, in-memory reference to an offer in the UI
 * process. This path cannot open, restore or close a HostSessions page.
 */
internal class PeerScreens(val owner: String, private val endpoint: Messenger) {
    private val serial = Mutex()
    private var revoked = false
    fun stop() {
        revoked = true
        runCatching { endpoint.send(Message.obtain(null, STOP)) }
    }

    suspend fun execute(request: PeerGrants.Request, grants: PeerGrants, persist: suspend () -> Unit): JSONObject {
        val command = allowed(request, grants, owner)
        if (command.getString("action") in setOf("tap","request")) {
            grants.protect(request)
            persist()
        }
        return serial.withLock {
            grants.authorize(request)
            if (revoked) throw HostRejection("gone")
            val answer = CompletableDeferred<String?>()
            val message = Message.obtain(null, REQUEST).apply {
                data = Bundle().apply {
                    putString("body", command.toString())
                    putLong("until", SystemClock.elapsedRealtime() + 2500)
                }
                replyTo = Messenger(Handler(Looper.getMainLooper()) {
                    answer.complete(it.data.getString("reply"))
                    true
                })
            }
            endpoint.send(message)
            val reply = answer.await()
            grants.authorize(request)
            if (revoked || reply == null) throw HostRejection("gone")
            JSONObject(reply)
        }
    }

    companion object {
        const val REQUEST = 1
        const val STOP = 2

        fun allowed(req: PeerGrants.Request, grants: PeerGrants, owner: String): JSONObject {
            grants.authorize(req)
            if (req.paired || req.device.handle != owner) throw HostRejection("denied")
            val body = req.body
            require(body.getString("host") == grants.id && body.getString("op") == "gameScreens")
            val action = body.getString("action")
            require(action in setOf("list", "frame", "tap", "request"))
            val command = JSONObject().put("action", action)
            if (action == "request") {
                val ticket = body.getString("ticket")
                require(PeerWire.hex.matches(ticket))
                command.put("ticket",ticket)
            }
            if (action == "tap" || action == "frame") {
                val key = body.getString("screen")
                require(PeerWire.hex.matches(key))
                command.put("screen",key)
            }
            if (action == "frame") command.put("edge",body.optInt("edge",400).coerceIn(160,900))
            if (action == "tap") {
                val frame = body.getString("frame")
                require(PeerWire.hex.matches(frame))
                command.put("frame",frame)
                for (axis in listOf("x","y")) {
                    val value = body.getDouble(axis)
                    require(value in 0.0..1.0)
                    command.put(axis,value)
                }
            }
            return command
        }
    }
}
