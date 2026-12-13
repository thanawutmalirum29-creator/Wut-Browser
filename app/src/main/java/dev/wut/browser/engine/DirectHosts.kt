package dev.wut.browser.engine

import android.util.Base64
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

/** Only Wut's tab protocol can consume a grant. Never send credentials on a redirect. */
internal class DirectHosts(private val store: SessionStore) {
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
        return try { JSONObject(response.get(6, TimeUnit.SECONDS)) } finally { ws.cancel() }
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

    private fun describe(row: JSONObject): CloudMachine {
        prove(row)
        val hosts = send(row, "/v1/hosts").getJSONArray("hosts")
        val h = hosts.getJSONObject(0)
        require(hosts.length() == 1 && h.getString("id") == row.getString("id") && h.getString("status") == "Online")
        val sessions = h.getInt("sessions")
        val capacity = h.getInt("capacity")
        require(sessions in 0..64 && capacity in 0..64)
        val device = row.getString("token").encodeUtf8().sha256().hex().encodeUtf8().sha256().hex().take(16)
        return CloudMachine(CloudTarget(h.getString("id"), h.getString("name")),
            "Direct · $sessions/$capacity · $device", sessions < capacity, true)
    }

    suspend fun pair(code: String): CloudMachine = withContext(Dispatchers.IO) {
        require(code.matches(Regex("WUT1\\.[A-Za-z0-9_-]{1,1200}")))
        val row = validate(JSONObject(String(Base64.decode(code.drop(5), Base64.URL_SAFE or Base64.NO_WRAP))))
        require(row.getString("protocol") == "wut-direct-v1" && row.getString("scope") == "tabs" &&
            row.getLong("expires") - System.currentTimeMillis() in 1..660000)
        val id = row.getString("id")
        require(saved().let { it.size < 16 || it.any { h -> h.getString("id") == id } })
        prove(row)
        val result = send(row, "/v1/direct/pair", JSONObject().put("id", id))
        require(result.getString("id") == id && result.getString("scope") == "tabs")
        val grant = validate(JSONObject().put("origin", row.getString("origin")).put("id", id).put("token", result.getString("grant")))
        val machine = describe(grant)
        store.updateDirectHosts(id, grant)
        machine
    }

    suspend fun forget(id: String) = withContext(Dispatchers.IO) { store.updateDirectHosts(id, null) }

    fun saved(): List<JSONObject> {
        val rows = store.directHosts()
        return (0 until rows.length()).mapNotNull { runCatching { validate(rows.getJSONObject(it)) }.getOrNull() }
    }

    fun discover(row: JSONObject) = runCatching { describe(row) }.getOrElse {
        CloudMachine(CloudTarget(row.getString("id"), row.getString("origin").removePrefix("https://").take(48)),
            "Unreachable", false, true)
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
            val origin = row.getString("origin")
            require(publicOrigin(origin) &&
                hex.matches(row.getString("id")) && hex.matches(row.getString("token")))
            return row
        }
    }
}
