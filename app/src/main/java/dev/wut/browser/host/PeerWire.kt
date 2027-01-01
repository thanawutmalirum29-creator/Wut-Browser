package dev.wut.browser.host

import dev.wut.browser.engine.DirectFailure
import dev.wut.browser.engine.DirectHosts
import dev.wut.browser.engine.DirectIssue
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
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
import okio.buffer
import okio.sink
import okio.source
import org.json.JSONArray
import org.json.JSONObject

/** A random single-use invitation and a different per-device capability. No plaintext TCP commands. */
internal object PeerWire {
    const val PORT = 49637
    const val REQUEST = 128 * 1024
    const val RESPONSE = 4 * 1024 * 1024
    val hex = Regex("[0-9a-f]{64}")
    private val random = SecureRandom()
    private val relayUntil = ConcurrentHashMap<String, Long>()
    private val preferred = ConcurrentHashMap<String, String>()
    private val client = OkHttpClient.Builder().dns(DirectHosts.publicDns).followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false).readTimeout(19, TimeUnit.SECONDS).callTimeout(20, java.util.concurrent.TimeUnit.SECONDS).build()
    fun token() = ByteArray(32).also(random::nextBytes).toByteString().hex()
    fun hash(value: String) = value.encodeUtf8().sha256().hex()
    // The receiver can retain this grant before the single-use invitation is spent.
    // Receivers persist their own grant, never the invitation or the random seed.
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

    // Tethering can be a secondary interface. One disappearing adapter should not
    // suppress all the others. Keep both IP families and leave room for the QR metadata.
    fun candidates(): List<String> = prioritize(NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
        .flatMap { nic ->
            runCatching {
                if (!nic.isUp || nic.isLoopback) emptyList() else nic.inetAddresses.toList().mapNotNull {
                    it.hostAddress?.substringBefore('%')?.let { ip -> nic.name.orEmpty() to ip }
                }
            }.getOrDefault(emptyList())
        })

    internal fun prioritize(interfaces: List<Pair<String, String>>): List<String> {
        val local = Regex("^(ap|swlan|softap|wlan|wifi|eth|rndis|br|usb)")
        val ordered = interfaces.mapNotNull { (name, ip) ->
            val host = runCatching { address(ip) }.getOrNull() ?: return@mapNotNull null
            val rank = when {
                host.isSiteLocalAddress && local.containsMatchIn(name.lowercase()) -> 0
                host.isSiteLocalAddress -> 1
                local.containsMatchIn(name.lowercase()) -> 2
                else -> 3
            }
            rank to ip
        }.sortedWith(compareBy({ it.first }, { it.second })).map { it.second }.distinct()
        val v4 = ordered.filterNot { ':' in it }
        val v6 = ordered.filter { ':' in it }
        return (v4.take(2) + v6.take(2) + ordered).distinct().take(10)
    }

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
                if (row.has("relayHash")) {
                    val digest = row.getString("relayHash")
                    require(row.optBoolean("relay") && hex.matches(digest))
                    it.put("relayHash", digest)
                }
                if (row.has("expires")) it.put("expires", row.getLong("expires"))
                if (row.opt("seededGrant") == true) it.put("seededGrant", true)
                if (row.has("reusable")) {
                    require(row.opt("reusable") == true && row.opt("seededGrant") == true &&
                        row.opt("expires") is Number && row.getDouble("expires") == 0.0)
                    it.put("reusable", true)
                }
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

    /** One connected outbound exchange; authentication remains bound to the caller's packet. */
    fun exchange(socket: Socket, packet: ByteArray, info: Boolean, remaining: Int = 18000): ByteArray {
        require(remaining > 0)
        val timeoutMillis = minOf(remaining, if (info) 3500 else 18000)
        socket.soTimeout = timeoutMillis
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMillis.toLong())
        // Okio's existing socket watchdog closes blocked native I/O. A progressing
        // response cannot renew this deadline; request writes share the same budget.
        val output = socket.sink().buffer()
        output.timeout().deadlineNanoTime(deadline)
        output.writeInt(packet.size).write(packet).flush()
        val input = socket.source().buffer()
        input.timeout().deadlineNanoTime(deadline)
        val size = input.readInt()
        require(size in 28..RESPONSE)
        return input.readByteArray(size.toLong()).also {
            input.timeout().throwIfReached()
        }
    }

    fun lastRoute(id: String) = when {
        relayUntil.containsKey(id) -> "Relay"
        preferred[id]?.contains(':') == true -> "TCP IPv6"
        else -> "TCP IPv4"
    }

    internal fun relayProblem(row: JSONObject, approved: String?): DirectIssue? = when {
        !row.optBoolean("relay") -> DirectIssue.NO_ROUTE
        approved == null || !DirectHosts.publicOrigin(approved) -> DirectIssue.NO_RELAY
        row.has("relayHash") && row.getString("relayHash") != hash(approved) -> DirectIssue.MISMATCH
        else -> null // Legacy hosts advertise only the relay flag. Still require independent approval.
    }

    /** Only the local receiver chooses the relay. Invitation URLs are never followed. */
    fun call(row: JSONObject, body: JSONObject, relay: String?,
             socketFor: (InetAddress) -> Socket = { Socket() }, relayClient: OkHttpClient = client): JSONObject {
        val id = row.getString("id")
        val token = row.getString("token")
        val packet = seal(id, token, JSONObject().put("at", System.currentTimeMillis()).put("body", body))
        require(packet.size <= REQUEST)
        val addresses = row.getJSONArray("addresses")
        val endpoints = List(addresses.length()) { addresses.getString(it) }.distinct().sortedBy { it != preferred[id] }
        var connected = false
        val problem = relayProblem(row, relay)
        val preferRelay = problem == null && (relayUntil[id] ?: Long.MIN_VALUE) > System.nanoTime()
        // The packaged WebView bridge expires after 24 s. A QR with several
        // stale IPs must leave time for a real relay exchange within that window.
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(23)
        fun remaining() = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()).toInt()
        fun direct(): JSONObject? {
            val start = remaining()
            val budget = if (problem == null) 3000 else 9000
            for (ip in endpoints) {
                val left = minOf(remaining(), budget - (start - remaining()))
                if (left <= 0) break
                try {
                    val target = address(ip)
                    socketFor(target).use { socket ->
                        socket.tcpNoDelay = true
                        socket.connect(InetSocketAddress(target, PORT), minOf(left, 900))
                        connected = true
                        val bytes = exchange(socket, packet, body.optString("op") == "info", remaining())
                        return open(id, token, bytes, packet).also { preferred[id] = ip; relayUntil.remove(id) }
                    }
                } catch (_: Exception) { /* Try the same sealed packet on the next route. */ }
            }
            return null
        }
        fun viaRelay(): JSONObject {
            if (problem != null) throw DirectFailure(if (connected) DirectIssue.UNVERIFIED else problem)
            val request = Request.Builder().url("$relay/route/$id")
                .post(packet.toRequestBody("application/octet-stream".toMediaType())).build()
            val call = relayClient.newCall(request)
            call.timeout().deadlineNanoTime(deadline)
            return call.execute().use { response ->
                // A direct request may have consumed a ticket before its reply
                // disappeared. A subsequent relay refusal must not discard that grant.
                if (connected && !response.isSuccessful) throw DirectFailure(DirectIssue.UNVERIFIED)
                if (!response.isSuccessful) throw DirectFailure(when (response.code) {
                    403 -> DirectIssue.RELAY_DENIED
                    429 -> DirectIssue.RATE
                    else -> DirectIssue.RELAY
                })
                val source = requireNotNull(response.body).source()
                require(!source.request(RESPONSE + 1L))
                open(id, token, source.readByteArray(), packet)
            }
        }
        fun relayCall() = try { viaRelay() }
        catch (e: DirectFailure) { throw e }
        catch (_: Exception) { throw DirectFailure(DirectIssue.RELAY) }

        // Do not pay every unreachable LAN address timeout on every frame.
        // Prefer a recently authenticated relay only while it is still enabled.
        // Use the identical sealed request on failover (including its nonce).
        val result = if (preferRelay) {
            try { relayCall() } catch (e: Exception) {
                relayUntil.remove(id)
                direct() ?: throw e
            }
        } else direct() ?: relayCall().also {
            relayUntil[id] = System.nanoTime() + TimeUnit.SECONDS.toNanos(60)
        }
        if (!result.getBoolean("ok")) throw HostRejection(result.optString("error", "denied"))
        return result.getJSONObject("value")
    }
}

/** Main-thread confinement makes grant redemption and replay checks atomic across transport paths. */
internal class PeerGrants(private val now: () -> Long = System::currentTimeMillis) {
    companion object {
        private const val CLOCK_SKEW_MS = 120_000L
        // This bounds replay metadata, not the number of tabs or devices.
        internal const val MAX_MUTATION_NONCES = 16_384
        private val noncePattern = Regex("[0-9a-f]{24}")
    }

    var routeKey = PeerWire.token()
        private set
    val id get() = PeerWire.hash(routeKey)
    class Device(val key: String, val name: String, var seen: Long) {
        val handle = PeerWire.hash(key)
        var paused = false
        val used = mutableMapOf<String, Long>()
        val mutations = mutableMapOf<String, Long>()
    }
    private var ticket: String? = null
    private var generation: String? = null
    val reusable get() = generation != null
    private fun validTicket() = ticket?.takeIf { reusable || now() < expires }
    var expires = 0L
        private set
    val devices = mutableMapOf<String, Device>()
    // Local owner choice. An unbound selection is claimed once, by the next
    // receiver. A second scan cannot take the first device's app permission.
    data class AppApproval(val device: String, val packages: String, val control: Boolean, val typing: Boolean = false, val wpLab: Boolean = false, val wpApprovalId:String?=null)
    val appApprovals = mutableMapOf<String, AppApproval>()
    private var recoveredAt = 0L
    private var mutationAfter = 0L

    private fun trimReplay(time: Long) {
        for (device in devices.values) {
            // The timestamp window is inclusive, so an entry expiring exactly
            // now is still needed to reject a replay at its last valid instant.
            device.used.entries.removeAll { it.value < time }
            device.mutations.entries.removeAll { it.value < time }
        }
    }

    fun checkpoint(): JSONObject {
        trimReplay(now())
        val rows = JSONArray()
        for (device in devices.values) {
            val nonces = JSONObject()
            device.mutations.forEach { (nonce, expires) -> nonces.put(nonce, expires) }
            rows.put(JSONObject().put("key", device.key).put("name", device.name)
                .put("paused", device.paused).put("nonces", nonces))
        }
        // Never persist one-use invitations or the payloads of user commands.
        return JSONObject().put("route", routeKey).put("devices", rows).put("qrGeneration", generation)
            .put("appApprovals", JSONArray().apply {
                appApprovals.values.forEach {
                    put(JSONObject().put("device", it.device).put("packages", JSONObject(it.packages))
                        .put("control", it.control).put("typing", it.control && it.typing).put("wpLab",it.control && it.wpLab).put("wpApprovalId",it.wpApprovalId))
                }
            })
            .put("replayVersion", 1).put("mutationAfter", mutationAfter)
    }

    fun restore(state: JSONObject, interrupted: Map<String, String> = emptyMap()) {
        require(devices.isEmpty() && ticket == null)
        val time = now()
        val replay = state.has("replayVersion")
        val cutoff = if (replay) {
            require(state.get("replayVersion") == 1)
            exactLong(state.get("mutationAfter")).also { require(it in 0..(time + CLOCK_SKEW_MS)) }
        } else {
            require(!state.has("mutationAfter"))
            // Development checkpoints made before replay metadata existed
            // cannot identify previously accepted future-dated packets. Keep
            // the grants and profiles, but wait out their timestamp window.
            time + CLOCK_SKEW_MS
        }
        val route = state.getString("route").also { require(PeerWire.hex.matches(it)) }
        val rows = state.getJSONArray("devices")
        val valid = mutableMapOf<String, Device>()
        var count = 0
        repeat(rows.length()) { i ->
            val row = rows.getJSONObject(i)
            val device = Device(row.getString("key").also { require(PeerWire.hex.matches(it)) },
                row.getString("name").also { require(it.length <= 48 && it.none(Char::isISOControl)) }, 0)
            // Owner actions recorded before an interrupted encrypted checkpoint
            // can only restrict a grant. A torn resume must never widen access.
            if (interrupted[device.handle] == "revoke") return@repeat
            device.paused = row.getBoolean("paused") || interrupted.containsKey(device.handle)
            if (replay) {
                val nonces = row.getJSONObject("nonces")
                require(nonces.length() <= MAX_MUTATION_NONCES - count)
                count += nonces.length()
                for (nonce in nonces.keys()) {
                    val expires = exactLong(nonces.get(nonce))
                    require(noncePattern.matches(nonce))
                    require(expires in 1..(time + 2 * CLOCK_SKEW_MS))
                    if (expires >= time) {
                        device.mutations[nonce] = expires
                        device.used[nonce] = expires
                    }
                }
            } else require(!row.has("nonces"))
            require(valid.put(device.handle, device) == null)
        }
        routeKey = route
        if (state.has("qrGeneration")) {
            val generation = state.getString("qrGeneration").also { require(PeerWire.hex.matches(it)) }
            if (interrupted.containsValue("revoke")) rotateInvitation() else useGeneration(generation)
        }
        recoveredAt = time
        mutationAfter = cutoff
        devices.putAll(valid)
        // Read the single-device approval stored by 0.5.3/4 on upgrade.
        val approvals = state.optJSONArray("appApprovals") ?: JSONArray().apply {
            state.optJSONObject("apps")?.let { put(it) }
        }
        repeat(approvals.length()) { i ->
            val row = approvals.getJSONObject(i)
            val owner = row.getString("device")
            if ((owner.isEmpty() && reusable && interrupted.isEmpty()) || devices[owner]?.paused == false) {
                appApprovals[owner] = AppApproval(owner, row.getJSONObject("packages").toString(), row.getBoolean("control"),
                    row.getBoolean("control") && row.opt("typing") == true, row.getBoolean("control") && row.opt("wpLab") == true, row.optString("wpApprovalId").takeIf{it.matches(Regex("[0-9a-f]{64}"))})
            }
        }
    }

    private fun exactLong(value: Any): Long = when (value) {
        is Long -> value
        is Int -> value.toLong()
        else -> throw IllegalArgumentException("Invalid replay metadata")
    }

    fun authorize(request: Request) {
        if (request.device.paused || devices[request.device.handle] !== request.device) throw HostRejection("denied")
    }

    /** Reserve before the caller durably checkpoints and dispatches a mutation. */
    fun protect(request: Request, restoringFrame: Boolean = false) {
        authorize(request)
        require(!request.paired)
        val time = now()
        require(request.at in (time - CLOCK_SKEW_MS)..(time + CLOCK_SKEW_MS))
        // Active-frame reads are not written for every screenshot. A frame
        // accepted as a read before process death must not later reopen a page.
        // A fresh, idempotent open can restore that exact session immediately.
        val frameCutoff = if (restoringFrame && recoveredAt != 0L) recoveredAt + CLOCK_SKEW_MS else 0L
        if (request.at <= maxOf(mutationAfter, frameCutoff)) throw HostRejection("recovering")
        trimReplay(time)
        val nonce = requireNotNull(request.nonce)
        require(request.device.used[nonce] == request.at + CLOCK_SKEW_MS)
        require(!request.device.mutations.containsKey(nonce))
        if (devices.values.sumOf { it.mutations.size } >= MAX_MUTATION_NONCES) throw HostRejection("busy")
        request.device.mutations[nonce] = request.at + CLOCK_SKEW_MS
    }

    fun invite(ips: List<String>, relay: Boolean, relayHash: String? = null): String {
        forgetInvite()
        ticket = PeerWire.token()
        expires = now() + 300_000
        return try { requireNotNull(refreshInvite(ips, relay, relayHash)) }
        catch (e: Exception) { forgetInvite(); throw e }
    }

    private fun useGeneration(value: String) {
        generation = value
        ticket = PeerWire.hash("wut-peer-v2|invitation|$routeKey|$value")
        expires = 0L
    }
    fun rotateInvitation() = useGeneration(PeerWire.token())

    // Dropping one grant must also retire the bearer QR, otherwise the removed
    // receiver could immediately enroll again. Keep other grants and replay fences.
    fun revoke(handle: String) {
        if (devices.remove(handle) == null) return
        appApprovals.remove(handle)
        if (reusable) rotateInvitation()
    }

    fun replaceInvitation() {
        if (reusable) {
            devices.clear()
            appApprovals.clear()
        }
        rotateInvitation()
    }

    // A changed address list may change the QR image, never its authority or expiry.
    fun refreshInvite(ips: List<String>, relay: Boolean, relayHash: String? = null): String? {
        val secret = validTicket() ?: return null
        if (ips.isEmpty() && !relay) return null
        val code = PeerWire.encode(JSONObject().put("protocol", "wut-peer-v2").put("scope", "tabs")
            .put("id", id).put("token", secret).put("expires", expires).put("seededGrant", true)
            .apply { if (reusable) put("reusable", true) }
            .put("addresses", JSONArray(ips)).put("relay", relay).put("relayHash", relayHash))
        require(code.length <= 1205)
        PeerWire.decode(code)
        return code
    }
    fun forgetInvite() { ticket = null; generation = null; expires = 0 }
    // Hash the opaque wire handles once more. A relay cannot reconstruct
    // the invitation or a device credential from this in-memory filter.
    fun relayHandles(): String = buildList {
        validTicket()?.let { add(PeerWire.hash(PeerWire.hash(it))) }
        devices.values.filterNot { it.paused }.forEach { add(PeerWire.hash(it.handle)) }
    }.joinToString(",")
    data class Request(val device: Device, val body: JSONObject, val key: String, val paired: Boolean,
        val at: Long, val nonce: String?)
    // Only a valid AES-GCM packet under a current key may receive an encrypted
    // time error. Never grant access, spend a ticket, or dispatch on a time failure.
    class ClockRejected(val replyKey: String) : Exception()

    fun accept(packet: ByteArray): Request {
        require(packet.size in 60..PeerWire.REQUEST)
        val handle = packet.toByteString(0, 32).hex()
        val device = devices[handle]
        val key = device?.key ?: requireNotNull(validTicket()?.takeIf { PeerWire.hash(it) == handle })
        val message = PeerWire.open(id, key, packet)
        val at = message.getLong("at")
        val time = now()
        if (at !in (time - CLOCK_SKEW_MS)..(time + CLOCK_SKEW_MS)) throw ClockRejected(key)
        val body = message.getJSONObject("body")
        if (device == null) {
            require(body.getString("op") == "pair")
            if (reusable) require(body.has("seed"))
            val grantKey = if (body.has("seed")) {
                PeerWire.grant(id, key, body.get("seed") as String)
            } else PeerWire.token() // pre-0.2.1 receivers
            // A replay must never replace a paused grant or clear its nonce history.
            require(!devices.containsKey(PeerWire.hash(grantKey)))
            if (!reusable) forgetInvite()
            val name = body.optString("name").filterNot(Char::isISOControl).take(48).ifBlank { "Wut" }
            val grant = Device(grantKey, name, time)
            devices[grant.handle] = grant
            if (reusable) appApprovals.remove("")?.let {
                appApprovals[grant.handle] = it.copy(device = grant.handle)
            }
            return Request(grant, body, key, true, at, null)
        }
        // Reject stale requests as before. Durable mutation nonces additionally
        // reject already accepted packets whose client clock was ahead of ours.
        require(at > recoveredAt || recoveredAt == 0L)
        device.used.entries.removeAll { it.value < time }
        val nonce = packet.toByteString(32, 12).hex()
        require(device.used.putIfAbsent(nonce, at + CLOCK_SKEW_MS) == null)
        if (!device.paused) device.seen = time
        return Request(device, body, key, false, at, nonce)
    }
}
