package dev.wut.browser.host

import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okio.ByteString.Companion.decodeHex
import okio.ByteString.Companion.encodeUtf8
import okio.ByteString.Companion.toByteString
import org.json.JSONArray
import org.json.JSONObject

/** A random single-use invitation and a different per-device capability. No plaintext TCP commands. */
internal object PeerWire {
    const val PORT = 49637
    const val REQUEST = 128 * 1024
    const val RESPONSE = 4 * 1024 * 1024
    val hex = Regex("[0-9a-f]{64}")
    private val random = SecureRandom()
    private val preferred = ConcurrentHashMap<String, String>()
    private val client = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false).callTimeout(20, java.util.concurrent.TimeUnit.SECONDS).build()
    fun token() = ByteArray(32).also(random::nextBytes).toByteString().hex()
    fun hash(value: String) = value.encodeUtf8().sha256().hex()
    // The receiver can retain this grant before the single-use invitation is spent.
    // Never persist the ticket or the independently generated receiver seed.
    fun grant(id: String, ticket: String, seed: String): String {
        require(hex.matches(id) && hex.matches(ticket) && hex.matches(seed))
        return hash("wut-peer-v2|grant|$id|$ticket|$seed")
    }
    fun encode(value: JSONObject) = "WUT2." + Base64.getUrlEncoder().withoutPadding().encodeToString(value.toString().toByteArray())
    fun decode(code: String) = validate(JSONObject(String(Base64.getUrlDecoder().decode(code.substring(5)))))

    // No arbitrary ports, host names, loopback, link-local, metadata, multicast or scoped addresses.
    fun address(ip: String): InetAddress {
        require(ip.matches(Regex("[0-9a-fA-F:.]{3,45}")) && (ip.contains(':') || ip.matches(Regex("[0-9.]+")) && ip.count { it == '.' } == 3))
        val host = InetAddress.getByName(ip)
        val bytes = host.address.map { it.toInt() and 255 }
        require(!host.isAnyLocalAddress && !host.isLoopbackAddress && !host.isLinkLocalAddress && !host.isMulticastAddress)
        if (bytes.size == 4) {
            require(ip == host.hostAddress && bytes[0] in 1..223 && ip != "168.63.129.16")
            require(!(bytes[0] == 100 && bytes[1] in 64..127))
        } else require(bytes[0] in 32..63 || bytes[0] in 252..253)
        return host
    }

    fun candidates() = NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }
        .flatMap { it.inetAddresses.toList() }.mapNotNull { it.hostAddress?.substringBefore('%') }
        .distinct().filter { runCatching { address(it) }.isSuccess }

    fun validate(row: JSONObject): JSONObject {
        require(row.getString("protocol") == "wut-peer-v2" && row.getString("scope") == "tabs")
        require(hex.matches(row.getString("id")) && hex.matches(row.getString("token")))
        val array = row.getJSONArray("addresses")
        require(array.toString().length <= 600)
        repeat(array.length()) { address(array.getString(it)) }
        require(array.length() > 0 || row.optBoolean("relay"))
        // A QR is untrusted metadata. Never admit supplied web origins, aliases or endpoints
        // to the WebView allowlist or credential store.
        return JSONObject().put("protocol", "wut-peer-v2").put("scope", "tabs")
            .put("id", row.getString("id")).put("token", row.getString("token"))
            .put("addresses", array).put("relay", row.optBoolean("relay"))
            .also {
                if (row.has("expires")) it.put("expires", row.getLong("expires"))
                if (row.opt("seededGrant") == true) it.put("seededGrant", true)
            }
    }

    // Independent keys for each direction. A reply authenticates the exact request, including its random IV.
    private fun crypt(id: String, token: String, replyTo: ByteArray?, bytes: ByteArray, encrypt: Boolean): ByteArray {
        val label = "WUT2|$id|" + if (replyTo == null) "request" else "response"
        val key = label.encodeUtf8().hmacSha256(token.decodeHex()).toByteArray()
        val iv = if (encrypt) ByteArray(12).also(random::nextBytes) else bytes.copyOfRange(0, 12)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(if (encrypt) Cipher.ENCRYPT_MODE else Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
        if (replyTo != null) cipher.updateAAD(replyTo.toByteString().sha256().toByteArray())
        return if (encrypt) iv + cipher.doFinal(bytes) else cipher.doFinal(bytes, 12, bytes.size - 12)
    }

    fun seal(id: String, token: String, body: JSONObject, replyTo: ByteArray? = null): ByteArray {
        val prefix = if (replyTo == null) hash(token).decodeHex().toByteArray() else byteArrayOf()
        return prefix + crypt(id, token, replyTo, body.toString().toByteArray(), true)
    }

    fun open(id: String, token: String, bytes: ByteArray, replyTo: ByteArray? = null): JSONObject {
        val packet = if (replyTo == null) bytes.copyOfRange(32, bytes.size) else bytes
        return JSONObject(String(crypt(id, token, replyTo, packet, false)))
    }

    fun receive(socket: Socket, limit: Int): ByteArray {
        val stream = DataInputStream(socket.getInputStream())
        val size = stream.readInt()
        require(size in 28..limit)
        return ByteArray(size).also(stream::readFully)
    }

    fun send(socket: Socket, data: ByteArray) {
        val stream = DataOutputStream(socket.getOutputStream())
        stream.writeInt(data.size)
        stream.write(data)
        stream.flush()
    }

    /** Only the installed application chooses the relay. Invitation URLs are never followed. */
    fun call(row: JSONObject, body: JSONObject, relay: String?): JSONObject {
        val id = row.getString("id")
        val token = row.getString("token")
        val packet = seal(id, token, JSONObject().put("at", System.currentTimeMillis()).put("body", body))
        require(packet.size <= REQUEST)
        val addresses = row.getJSONArray("addresses")
        val endpoints = List(addresses.length()) { addresses.getString(it) }.sortedBy { it != preferred[id] }
        val result = endpoints.firstNotNullOfOrNull { ip ->
            runCatching {
                Socket().use { socket ->
                    socket.connect(InetSocketAddress(address(ip), PORT), 1400)
                    socket.soTimeout = if (body.optString("op") == "info") 3500 else 18000
                    send(socket, packet)
                    open(id, token, receive(socket, RESPONSE), packet).also { preferred[id] = ip }
                }
            }.getOrNull()
        } ?: run {
            require(row.optBoolean("relay") && relay != null) { "Direct route unavailable" }
            val request = Request.Builder().url("$relay/route/$id")
                .post(packet.toRequestBody("application/octet-stream".toMediaType())).build()
            client.newCall(request).execute().use { response ->
                require(response.isSuccessful)
                val source = requireNotNull(response.body).source()
                require(!source.request(RESPONSE + 1L))
                open(id, token, source.readByteArray(), packet)
            }
        }
        if (!result.getBoolean("ok")) throw HostRejection(result.optString("error", "denied"))
        return result.getJSONObject("value")
    }
}

/** Main-thread confinement makes grant redemption and replay checks atomic across transport paths. */
internal class PeerGrants(private val now: () -> Long = System::currentTimeMillis) {
    var routeKey = PeerWire.token()
        private set
    val id get() = PeerWire.hash(routeKey)
    class Device(val key: String, val name: String, var seen: Long) {
        val handle = PeerWire.hash(key)
        var paused = false
        val used = mutableMapOf<String, Long>()
    }
    private var ticket: String? = null
    var expires = 0L
        private set
    val devices = mutableMapOf<String, Device>()
    private var recoveredAt = 0L
    fun checkpoint(): JSONObject {
        val rows = JSONArray()
        for (device in devices.values) {
            rows.put(JSONObject().put("key", device.key).put("name", device.name).put("paused", device.paused))
        }
        // Never persist one-use invitations or the payloads of user commands.
        return JSONObject().put("route", routeKey).put("devices", rows)
    }

    fun restore(state: JSONObject, interrupted: Map<String, String> = emptyMap()) {
        require(devices.isEmpty() && ticket == null)
        val route = state.getString("route").also { require(PeerWire.hex.matches(it)) }
        val rows = state.getJSONArray("devices")
        val valid = mutableMapOf<String, Device>()
        repeat(rows.length()) { i ->
            val row = rows.getJSONObject(i)
            val device = Device(row.getString("key").also { require(PeerWire.hex.matches(it)) },
                row.getString("name").also { require(it.length <= 48 && it.none(Char::isISOControl)) }, 0)
            // Owner actions recorded before an interrupted encrypted checkpoint
            // can only restrict a grant. A torn resume must never widen access.
            if (interrupted[device.handle] == "revoke") return@repeat
            device.paused = row.getBoolean("paused") || interrupted.containsKey(device.handle)
            require(valid.put(device.handle, device) == null)
        }
        routeKey = route
        recoveredAt = now()
        devices.putAll(valid)
    }

    fun invite(ips: List<String>, relay: Boolean): String {
        val secret = PeerWire.token()
        expires = now() + 300_000
        val code = PeerWire.encode(JSONObject().put("protocol", "wut-peer-v2").put("scope", "tabs")
            .put("id", id).put("token", secret).put("expires", expires).put("seededGrant", true)
            .put("addresses", JSONArray(ips)).put("relay", relay))
        require(code.length <= 1205)
        PeerWire.decode(code)
        ticket = secret
        return code
    }
    fun forgetInvite() { ticket = null; expires = 0 }
    data class Request(val device: Device, val body: JSONObject, val key: String, val paired: Boolean)
    fun accept(packet: ByteArray): Request {
        require(packet.size in 60..PeerWire.REQUEST)
        val handle = packet.toByteString(0, 32).hex()
        val device = devices[handle]
        val key = device?.key ?: requireNotNull(ticket?.takeIf { now() < expires && PeerWire.hash(it) == handle })
        val message = PeerWire.open(id, key, packet)
        val at = message.getLong("at")
        val time = now()
        require(at in (time - 120_000)..(time + 120_000))
        val body = message.getJSONObject("body")
        if (device == null) {
            require(body.getString("op") == "pair")
            val grantKey = if (body.has("seed")) PeerWire.grant(id, key, body.get("seed") as String)
                else PeerWire.token() // pre-0.2.1 receivers
            forgetInvite()
            val name = body.optString("name").filterNot(Char::isISOControl).take(48).ifBlank { "Wut" }
            val grant = Device(grantKey, name, time)
            devices[grant.handle] = grant
            return Request(grant, body, key, true)
        }
        // Nonce sets are intentionally ephemeral. Disallow pre-recovery mutations.
        // Reads still require a fresh signed connection and a valid capability.
        require(at > recoveredAt || recoveredAt == 0L)
        device.used.entries.removeAll { it.value < time }
        val nonce = packet.toByteString(32, 12).hex()
        require(device.used.putIfAbsent(nonce, at + 120_000) == null)
        if (!device.paused) device.seen = time
        return Request(device, body, key, false)
    }
}
