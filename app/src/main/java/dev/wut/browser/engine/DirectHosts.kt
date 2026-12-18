package dev.wut.browser.engine

import android.util.Base64
import dev.wut.browser.host.PeerWire
import dev.wut.browser.runtime.NativeBinding
import dev.wut.browser.core.CloudTarget
import dev.wut.browser.data.SessionStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.withContext
import okhttp3.Dns
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.encodeUtf8
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import java.net.InetAddress
import java.security.SecureRandom
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** Only the authenticated peer result may request an idempotent session reopen. */
internal fun JSONObject.peerFailure(cause: Exception): JSONObject {
    val code = (cause as? dev.wut.browser.host.HostRejection)?.code
    remove("error")
    put("status", when (code) { "gone" -> 410; "busy", "single", "occupied" -> 429; "denied" -> 403; else -> 503 })
    if (code in setOf("recovering", "single", "occupied")) put("error", code)
    return this
}

/** Only Wut's tab protocol can consume a grant. Never send credentials on a redirect. */
internal class DirectHosts(private val store: SessionStore, val settings: PeerSettings) {
    private val relay get() = settings.relay
    private val client = OkHttpClient.Builder()
        .dns(publicDns)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .callTimeout(6, TimeUnit.SECONDS).connectTimeout(5, TimeUnit.SECONDS).build()

    private fun send(row: JSONObject, path: String, body: JSONObject? = null, auth: Boolean = true): JSONObject {
        val request = Request.Builder().url(row.getString("origin") + path)
        if (auth) request.header("Authorization", "Bearer " + row.getString("token"))
        if (body != null) request.post(body.toString().toRequestBody("application/json".toMediaType()))
        val session = path == "/v1/session"
        val transport = if (session) client.newBuilder().callTimeout(if (body?.optString("op") == "open") 45L else 20L,
            TimeUnit.SECONDS).readTimeout(45, TimeUnit.SECONDS).build() else client
        return transport.newCall(request.build()).execute().use { response ->
            if (response.code == 403) throw DirectFailure(DirectIssue.DENIED)
            if (response.code == 429) throw DirectFailure(DirectIssue.RATE)
            require(response.code == 200)
            val source = requireNotNull(response.body).source()
            require(!source.request(if (session) 4_194_305L else 16_385L))
            JSONObject(source.readUtf8())
        }
    }

    private fun socket(origin: String, request: JSONObject): JSONObject {
        val response = CompletableFuture<String>()
        val ws = client.newWebSocket(Request.Builder().url("$origin/v1/direct/probe").build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { webSocket.send(request.toString()) }
            override fun onMessage(webSocket: WebSocket, text: String) { response.complete(text.take(1024)) }
            override fun onFailure(webSocket: WebSocket, t: Throwable, reason: Response?) { response.completeExceptionally(t) }
        })
        return try { JSONObject(response.get(6, TimeUnit.SECONDS)) }
        catch (_: Exception) { throw DirectFailure(DirectIssue.WSS) }
        finally { ws.cancel() }
    }

    private fun prove(row: JSONObject): Boolean {
        val origin = row.getString("origin")
        val id = row.getString("id")
        val key = row.getString("token").encodeUtf8().sha256().hex().encodeUtf8()
        val nonce = ByteArray(32).also { SecureRandom().nextBytes(it) }.toByteString().hex()
        val request = JSONObject().put("id", id).put("nonce", nonce).put("handle", key.sha256().hex()).put("features", true)
        var seeded = false
        for (channel in listOf("https", "wss")) {
            val reply = if (channel == "https") send(row, "/v1/direct/probe", request, false) else socket(origin, request)
            val expected = "wut-direct-v1|$channel|$origin|$id|$nonce".encodeUtf8().hmacSha256(key).hex()
            require(reply.getString("id") == id && reply.getString("proof") == expected)
            if (channel == "https") seeded = reply.opt("seededGrant") == true
        }
        return seeded
    }

    private fun device(row: JSONObject) =
        row.getString("token").encodeUtf8().sha256().hex().encodeUtf8().sha256().hex().take(16)

    private fun describe(row: JSONObject): CloudMachine {
        if (row.optString("protocol") == "wut-peer-v2") {
            val h = PeerWire.call(row, JSONObject().put("op", "info"), relay, settings::socketFor)
            require(h.getString("id") == row.getString("id") && h.getString("status") == "Online")
            return peerMachine(row, h, PeerWire.lastRoute(h.getString("id")))
        }
        prove(row)
        val hosts = send(row, "/v1/hosts").getJSONArray("hosts")
        val h = hosts.getJSONObject(0)
        require(hosts.length() == 1 && h.getString("id") == row.getString("id") && h.getString("status") == "Online")
        val sessions = h.getInt("sessions")
        val capacity = if (h.optBoolean("unbounded")) null else h.getInt("capacity")
        require(sessions >= 0 && (capacity == null || capacity >= 0))
        return CloudMachine(CloudTarget(h.getString("id"), row.optString("alias").ifBlank { hostName(h) }),
            listOf("Direct", "$sessions/${capacity ?: "∞"}", device(row), h.optString("version"),
                h.optString("updateState")).filter { it.isNotBlank() }.joinToString(" · "),
            (capacity == null || sessions < capacity) && h.optString("updateState") != "pending", true,
            route = "HTTPS + WSS", canUpdate = sessions == 0 && h.optBoolean("updateAllowed") && h.optString("updateState") != "pending")
    }

    suspend fun sharedApp(host: CloudMachine, action: String, args: JSONObject) =
        pairedRequest(host, "sharedApp", action, args)

    suspend fun gameScreens(host: CloudMachine, action: String, args: JSONObject) =
        pairedRequest(host, "gameScreens", action, args)

    private suspend fun pairedRequest(host: CloudMachine, op: String, action: String, args: JSONObject) = withContext(Dispatchers.IO) {
        val id = host.target.id
        val row = saved().single { it.getString("id") == id && it.optString("protocol") == "wut-peer-v2" }
        require(host.appShare != null && host.deviceCode == PeerWire.hash(row.getString("token")).take(10))
        val body = JSONObject(args.toString()).put("op",op).put("host",id).put("action",action)
        PeerWire.call(row,body,relay,settings::socketFor)
    }

    private fun persist(edit: dev.wut.browser.data.DirectGrants.() -> Unit) {
        try { store.editDirectHosts(edit) }
        catch (_: Exception) { throw DirectFailure(DirectIssue.STORAGE) }
    }

    // Stage only the derived device grant, never a QR, ticket or seed. Older hosts
    // return a random grant. For those, a random placeholder preflights secure storage.
    private fun redeem(candidate: JSONObject, seeded: Boolean, request: () -> JSONObject): CloudMachine {
        val expected = candidate.getString("token")
        val id = candidate.getString("id")
        persist { stage(candidate) }
        val response = try { request() } catch (error: Exception) {
            val ambiguous = error !is dev.wut.browser.host.HostRejection &&
                (error !is DirectFailure || error.issue in setOf(DirectIssue.UNVERIFIED, DirectIssue.RELAY))
            if (!seeded || !ambiguous) {
                persist { discard(id, expected) }
                throw error
            }
            // The server may have spent the ticket. Ask with the new key only.
            val recovered = discover(candidate, pending = true)
            // Do not present an unproved provisional row as a successful pairing.
            if (recovered.issue != null) throw DirectFailure(
                if (recovered.issue == DirectIssue.STORAGE) recovered.issue else error.directIssue())
            return recovered
        }
        val token = response.getString("grant")
        require(response.getString("id") == id && hex.matches(token) && (!seeded || token == expected))
        candidate.put("token", token)
        if (!candidate.has("alias") && response.has("name")) {
            candidate.put("alias", hostName(response))
        }
        persist { confirm(candidate, expected) }
        return discover(candidate)
    }

    suspend fun pair(code: String): CloudMachine = withContext(Dispatchers.IO) {
        if (code.startsWith("WUT2.")) {
            val peer = try {
                require(code.length <= 1205)
                PeerWire.decode(code)
            } catch (_: Exception) { throw DirectFailure(DirectIssue.INVALID) }
            val now = System.currentTimeMillis()
            if (!peer.optBoolean("reusable") && peer.optLong("expires") <= now) throw DirectFailure(DirectIssue.EXPIRED)
            if (peer.optLong("expires") > now + 660000) throw DirectFailure(DirectIssue.CLOCK)
            if (peer.getJSONArray("addresses").length() == 0) {
                PeerWire.relayProblem(peer, relay)?.let { throw DirectFailure(it) }
            }
            val id = peer.getString("id")
            val invitation = if (peer.optBoolean("reusable"))
                PeerWire.hash("WUT2|invite|" + peer.getString("token")) else null
            if (invitation != null) {
                val (active, pending) = candidates().find { (old, next) ->
                    (old ?: next)?.optString("id") == id
                } ?: (null to null)
                // Retry the existing device, even during a network interruption.
                // Never replace a proven app grant just because discovery timed out.
                if (pending?.optString("invitation") == invitation) {
                    val recovered = discover(pending, pending = true)
                    if (recovered.issue == null) return@withContext recovered
                }
                if (active?.optString("protocol") == "wut-peer-v2") {
                    val existing = discover(active)
                    if (existing.issue == null || active.optString("invitation") == invitation)
                        return@withContext existing
                }
            }
            val seed = PeerWire.token()
            val seeded = peer.optBoolean("seededGrant")
            val candidate = PeerWire.validate(peer)
            candidate.remove("expires")
            candidate.remove("reusable")
            candidate.remove("seededGrant")
            if (invitation != null) candidate.put("invitation",invitation)
            candidate.put("token", PeerWire.grant(id, peer.getString("token"), seed))
            saved().find { it.getString("id") == id }?.optString("alias")?.takeIf { it.isNotBlank() }
                ?.let { candidate.put("alias", it) }
            return@withContext redeem(candidate, seeded) {
                val body = JSONObject().put("op", "pair").put("name", android.os.Build.MODEL)
                if (seeded) body.put("seed", seed)
                PeerWire.call(peer, body, relay, settings::socketFor)
            }
        }
        val row = try {
            require(code.matches(Regex("WUT1\\.[A-Za-z0-9_-]{1,1200}")))
            validate(JSONObject(String(Base64.decode(code.drop(5), Base64.URL_SAFE or Base64.NO_WRAP)))).also {
                require(it.getString("protocol") == "wut-direct-v1" && it.getString("scope") == "tabs")
            }
        } catch (_: Exception) { throw DirectFailure(DirectIssue.INVALID) }
        val now = System.currentTimeMillis()
        if (row.optLong("expires") !in (now + 1)..(now + 660000)) throw DirectFailure(DirectIssue.EXPIRED)
        val id = row.getString("id")
        val hosts = saved()
        val previous = hosts.find { it.getString("id") == id }
        val seeded = prove(row)
        val seed = PeerWire.token()
        val candidate = directGrant(row, seed)
        previous?.optString("alias")?.takeIf { it.isNotBlank() }?.let { candidate.put("alias", it) }
        redeem(candidate, seeded) {
            val body = JSONObject().put("id", id)
            if (seeded) body.put("seed", seed)
            send(row, "/v1/direct/pair", body).also { require(it.getString("scope") == "tabs") }
        }
    }

    suspend fun rename(id: String, alias: String) = withContext(Dispatchers.IO) {
        require(hex.matches(id) && alias.length <= 48)
        val target = CloudTarget(id, alias.trim())
        persist { rename(id, target.name) }
        target
    }

    suspend fun requestUpdate(id: String) = withContext(Dispatchers.IO) {
        val row = saved().single { it.getString("id") == id && it.optString("protocol") != "wut-peer-v2" }
        require(describe(row).canUpdate)
        require(send(row, "/v1/direct/update", JSONObject().put("id", id).put("action", "update")).optBoolean("queued"))
    }

    suspend fun forget(id: String) = withContext(Dispatchers.IO) { persist { forget(id) } }

    private fun checked(rows: List<JSONObject>) = rows.mapNotNull { runCatching { validate(it) }.getOrNull() }

    private fun readGrants() = try { store.directHosts() }
        catch (_: Exception) { throw DirectFailure(DirectIssue.STORAGE) }

    fun saved() = checked(readGrants().active())

    suspend fun checkSaved(): List<CloudMachine> = withContext(Dispatchers.IO) {
        candidates().map { (active, pending) ->
            async {
                val recovered = pending?.let { discover(it, pending = true) }
                if (active != null && (recovered == null || recovered.issue != null)) discover(active)
                else requireNotNull(recovered)
            }
        }.awaitAll()
    }

    // Do not copy a grant to the UI. Bind once to a proven, already paired device and recheck
    // revocation on every request, including reconnect and shutdown. Never follow a new origin.
    fun bindNative(id: String): NativeBinding {
        val row = saved().single { it.getString("id") == id }
        val peer = row.optString("protocol") == "wut-peer-v2"
        val machine = describe(row)
        if (!machine.available) throw DirectFailure(DirectIssue.RATE)
        return NativeBinding(id, peer) { body ->
            val current = saved().single { it.getString("id") == id }
            check(current.getString("token") == row.getString("token") &&
                current.optString("origin") == row.optString("origin") &&
                current.optString("protocol") == row.optString("protocol") && body.getString("host") == id)
            if (peer) PeerWire.call(current, body, relay, settings::socketFor) else send(current, "/v1/session", body)
        }
    }

    fun candidates(): List<Pair<JSONObject?, JSONObject?>> {
        val rows = readGrants()
        val active = checked(rows.active()).associateBy { it.getString("id") }
        val pending = checked(rows.pending()).associateBy { it.getString("id") }
        return (active.keys + pending.keys).map { active[it] to pending[it] }
    }

    fun discover(row: JSONObject, pending: Boolean = false) = runCatching {
        val machine = describe(row)
        if (pending) {
            if (row.optString("alias").isBlank()) row.put("alias", machine.target.name)
            persist { confirm(row, row.getString("token")) }
        }
        machine
    }.getOrElse {
        CloudDiagnostics.record(it.directIssue())
        val label = row.optString("alias").ifBlank { row.optString("origin").removePrefix("https://").take(48) }
        val target = runCatching { CloudTarget(row.getString("id"), label.ifBlank { "Peer" }) }
            .getOrElse { CloudTarget(row.getString("id"), "Wut") }
        CloudMachine(target, if (row.optString("protocol") == "wut-peer-v2") PeerWire.hash(row.getString("token")).take(10)
            else device(row), false, true, it.directIssue())
    }

    companion object {
        internal fun peerMachine(row: JSONObject, info: JSONObject, route: String): CloudMachine {
            val sessions = info.getInt("sessions")
            val capacity = if (info.optBoolean("unbounded", true)) null else info.getInt("capacity")
            require(sessions >= 0 && (capacity == null || capacity >= 0))
            val available = capacity == null || sessions < capacity
            val code = PeerWire.hash(row.getString("token")).take(10)
            return CloudMachine(CloudTarget(info.getString("id"), row.optString("alias").ifBlank { hostName(info) }),
                "$route · $sessions/${capacity ?: "∞"} · $code", available, true, route = route, deviceCode = code,
                gameScreens = info.optBoolean("gameScreens"),
                appShare = if (info.optString("platform") == "Android") info.optString("appShare", "legacy") else null)
        }

        internal fun hostName(reply: JSONObject) = reply.optString("name")
            .filterNot { it.isISOControl() || it.category == CharCategory.FORMAT }.trim().take(48).ifBlank { "Wut" }

        internal fun directGrant(row: JSONObject, seed: String): JSONObject {
            val origin = row.getString("origin")
            val id = row.getString("id")
            val token = row.getString("token")
            require(hex.matches(seed) && hex.matches(token))
            return validate(JSONObject().put("origin", origin).put("id", id)
                .put("token", PeerWire.hash("wut-direct-v1|grant|$origin|$id|$token|$seed")))
        }

        private val endpoint = Regex("""https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}""")
        private val hex = Regex("[a-f0-9]{64}")
        internal val publicDns: Dns = object : Dns {
            override fun lookup(hostname: String): List<InetAddress> {
                val addresses = Dns.SYSTEM.lookup(hostname)
                if (!addresses.all { publicAddress(it) }) throw java.net.UnknownHostException("Public address required")
                return addresses
            }
        }

        private fun publicAddress(address: InetAddress): Boolean {
            if (address.isAnyLocalAddress || address.isLoopbackAddress || address.isLinkLocalAddress ||
                address.isSiteLocalAddress || address.isMulticastAddress) return false
            val bytes = address.address.map { it.toInt() and 255 }
            if (bytes.size == 16) return bytes[0] in 32..63 && bytes.take(4) != listOf(32, 1, 13, 184)
            val (a, b, c) = bytes
            return a in 1..223 && !(a == 100 && b in 64..127) && !(a == 198 && b in 18..19) &&
                address.hostAddress != "168.63.129.16" &&
                "$a.$b.$c" !in setOf("192.0.0", "192.0.2", "192.88.99", "192.175.48", "192.31.196",
                    "192.52.193", "198.51.100", "203.0.113")
        }

        internal fun publicOrigin(origin: String): Boolean {
            if (origin.length >= 262 || !origin.startsWith("https://")) return false
            if (endpoint.matches(origin)) return origin.substringAfterLast('.') !in
                listOf("local", "localhost", "internal", "home", "lan", "invalid", "arpa")
            // OkHttp may bypass Dns for IP literals. Check canonical octets before connecting.
            val parts = origin.removePrefix("https://").split('.')
            if (parts.size != 4 || parts.any { part ->
                val n = part.toIntOrNull()
                n == null || n !in 0..255 || n.toString() != part
            }) return false
            return publicAddress(InetAddress.getByAddress(parts.map { it.toInt().toByte() }.toByteArray()))
        }

        internal fun validate(row: JSONObject): JSONObject {
            if (row.optString("protocol") == "wut-peer-v2") return PeerWire.validate(row).also {
                if (hex.matches(row.optString("invitation"))) it.put("invitation",row.getString("invitation"))
                if (row.has("alias")) it.put("alias", CloudTarget(row.getString("id"), row.getString("alias")).name)
            }
            val origin = row.getString("origin")
            require(publicOrigin(origin) &&
                hex.matches(row.getString("id")) && hex.matches(row.getString("token")))
            return row
        }
    }
}
