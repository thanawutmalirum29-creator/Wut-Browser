package dev.wut.browser.engine

import android.util.Base64
import dev.wut.browser.host.PeerWire
import dev.wut.browser.core.CloudTarget
import dev.wut.browser.data.SessionStore
import kotlinx.coroutines.Dispatchers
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
import org.json.JSONArray
import org.json.JSONObject
import java.net.InetAddress
import java.security.SecureRandom
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

internal enum class DirectIssue { INVALID, EXPIRED, DENIED, WSS, RATE, STORAGE, OFFLINE }
internal class DirectFailure(val issue: DirectIssue) : Exception(issue.name)

/** Only Wut's tab protocol can consume a grant. Never send credentials on a redirect. */
internal class DirectHosts(private val store: SessionStore, private val relay: String? = null) {
    private val client = OkHttpClient.Builder()
        .dns(object : Dns {
            override fun lookup(hostname: String): List<InetAddress> {
                val addresses = Dns.SYSTEM.lookup(hostname)
                if (!addresses.all { publicAddress(it) }) throw java.net.UnknownHostException("Public address required")
                return addresses
            }
        })
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .callTimeout(6, TimeUnit.SECONDS).connectTimeout(5, TimeUnit.SECONDS).build()

    private fun send(row: JSONObject, path: String, body: JSONObject? = null, auth: Boolean = true): JSONObject {
        val request = Request.Builder().url(row.getString("origin") + path)
        if (auth) request.header("Authorization", "Bearer " + row.getString("token"))
        if (body != null) request.post(body.toString().toRequestBody("application/json".toMediaType()))
        return client.newCall(request.build()).execute().use { response ->
            if (response.code == 403) throw DirectFailure(DirectIssue.DENIED)
            if (response.code == 429) throw DirectFailure(DirectIssue.RATE)
            require(response.code == 200)
            val source = requireNotNull(response.body).source()
            require(!source.request(16385))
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

    private fun prove(row: JSONObject) {
        val origin = row.getString("origin")
        val id = row.getString("id")
        val key = row.getString("token").encodeUtf8().sha256().hex().encodeUtf8()
        val nonce = ByteArray(32).also { SecureRandom().nextBytes(it) }.toByteString().hex()
        val request = JSONObject().put("id", id).put("nonce", nonce).put("handle", key.sha256().hex())
        for (channel in listOf("https", "wss")) {
            val reply = if (channel == "https") send(row, "/v1/direct/probe", request, false) else socket(origin, request)
            val expected = "wut-direct-v1|$channel|$origin|$id|$nonce".encodeUtf8().hmacSha256(key).hex()
            require(reply.getString("id") == id && reply.getString("proof") == expected)
        }
    }

    private fun device(row: JSONObject) =
        row.getString("token").encodeUtf8().sha256().hex().encodeUtf8().sha256().hex().take(16)

    private fun describe(row: JSONObject): CloudMachine {
        if (row.optString("protocol") == "wut-peer-v2") {
            val h = PeerWire.call(row, JSONObject().put("op", "info"), relay)
            require(h.getString("id") == row.getString("id") && h.getString("status") == "Online")
            return CloudMachine(CloudTarget(h.getString("id"), row.optString("alias").ifBlank { h.getString("name") }),
                "Peer · " + h.getInt("sessions") + "/∞ · " + PeerWire.hash(row.getString("token")).take(10), true, true)
        }
        prove(row)
        val hosts = send(row, "/v1/hosts").getJSONArray("hosts")
        val h = hosts.getJSONObject(0)
        require(hosts.length() == 1 && h.getString("id") == row.getString("id") && h.getString("status") == "Online")
        val sessions = h.getInt("sessions")
        val capacity = if (h.optBoolean("unbounded")) null else h.getInt("capacity")
        require(sessions >= 0 && (capacity == null || capacity >= 0))
        return CloudMachine(CloudTarget(h.getString("id"), row.optString("alias").ifBlank { h.getString("name") }),
            "Direct · $sessions/${capacity ?: "∞"} · ${device(row)}", capacity == null || sessions < capacity, true)
    }

    suspend fun pair(code: String): CloudMachine = withContext(Dispatchers.IO) {
        if (code.startsWith("WUT2.")) {
            val peer = try {
                require(code.length <= 1205)
                PeerWire.decode(code)
            } catch (_: Exception) { throw DirectFailure(DirectIssue.INVALID) }
            val now = System.currentTimeMillis()
            if (peer.optLong("expires") !in (now + 1)..(now + 660000)) throw DirectFailure(DirectIssue.EXPIRED)
            val result = PeerWire.call(peer, JSONObject().put("op", "pair").put("name", android.os.Build.MODEL), relay)
            val id = peer.getString("id")
            require(result.getString("id") == id)
            PeerWire.validate(peer.put("token", result.getString("grant")))
            peer.remove("expires")
            peer.put("alias", CloudTarget(id, result.getString("name")).name)
            val machine = describe(peer)
            try { store.updateDirectHosts(id, peer) } catch (_: Exception) { throw DirectFailure(DirectIssue.STORAGE) }
            return@withContext machine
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
        prove(row)
        val result = send(row, "/v1/direct/pair", JSONObject().put("id", id))
        require(result.getString("id") == id && result.getString("scope") == "tabs")
        val grant = validate(JSONObject().put("origin", row.getString("origin")).put("id", id).put("token", result.getString("grant")))
        previous?.optString("alias")?.takeIf { it.isNotBlank() }?.let { grant.put("alias", it) }
        val machine = describe(grant)
        try { store.updateDirectHosts(id, grant) }
        catch (_: Exception) { throw DirectFailure(DirectIssue.STORAGE) }
        machine
    }

    suspend fun rename(id: String, alias: String) = withContext(Dispatchers.IO) {
        require(hex.matches(id) && alias.length <= 48)
        val target = CloudTarget(id, alias.trim())
        store.renameDirectHost(id, target.name)
        target
    }

    suspend fun forget(id: String) = withContext(Dispatchers.IO) { store.updateDirectHosts(id, null) }

    fun saved(): List<JSONObject> {
        val rows = store.directHosts()
        return (0 until rows.length()).mapNotNull { runCatching { validate(rows.getJSONObject(it)) }.getOrNull() }
    }

    fun discover(row: JSONObject) = runCatching { describe(row) }.getOrElse {
        CloudMachine(CloudTarget(row.getString("id"), row.optString("alias").ifBlank {
            row.optString("origin").removePrefix("https://").take(48).ifBlank { "Peer" }
        }), device(row), false, true, (it as? DirectFailure)?.issue ?: DirectIssue.OFFLINE)
    }

    companion object {
        private val endpoint = Regex("""https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}""")
        private val hex = Regex("[a-f0-9]{64}")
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
                if (row.has("alias")) it.put("alias", CloudTarget(row.getString("id"), row.getString("alias")).name)
            }
            val origin = row.getString("origin")
            require(publicOrigin(origin) &&
                hex.matches(row.getString("id")) && hex.matches(row.getString("token")))
            return row
        }
    }
}
