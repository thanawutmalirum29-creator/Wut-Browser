package dev.wut.browser.host

import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** Host policy is stricter than owner browsing. Only public DNS names and TLS on port 443. */
internal object HostEgress {
    private val blockedSuffixes = setOf("localhost", "local", "lan", "internal", "home", "arpa", "onion", "invalid")
    private val label = Regex("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")

    private fun domain(name: String): Boolean {
        val parts = name.split('.')
        return name.length <= 253 && parts.size > 1 && parts.all { it.matches(label) } &&
            parts.last() !in blockedSuffixes && parts.last().first().isLetter()
    }

    fun allowed(value: String): Boolean = value.length in 1..8192 && runCatching {
        val url = URI(value)
        url.scheme == "https" && url.rawUserInfo == null && url.port in setOf(-1, 443) &&
            domain(url.host.lowercase())
    }.getOrDefault(false)

    private fun publicAddress(ip: InetAddress): Boolean {
        val bytes = ip.address.map { it.toInt() and 255 }
        val (a, b, c, d) = bytes
        // Global IPv6 unicast, excluding special-use, documentation and transition ranges.
        if (bytes.size == 16) return a in 0x20..0x3f &&
            !(a == 0x20 && (b == 2 || b == 1 && (c <= 1 || c == 13 && d == 184))) &&
            !(a == 0x3f && b == 0xff)
        return a !in setOf(0, 10, 127) && a < 224 &&
            !(a == 100 && b in 64..127) && !(a == 169 && b == 254) &&
            !(a == 172 && b in 16..31) && !(a == 192 && (b == 168 ||
                b == 0 && c in setOf(0, 2) || b == 88 && c == 99)) &&
            !(a == 198 && (b in 18..19 || b == 51 && c == 100)) &&
            !(a == 203 && b == 0 && c == 113) && !(a == 168 && b == 63 && c == 129 && d == 16)
    }

    fun resolve(
        authority: String,
        lookup: (String) -> Array<InetAddress> = InetAddress::getAllByName,
        local: (InetAddress) -> Boolean = { NetworkInterface.getByInetAddress(it) != null },
    ): List<InetAddress> {
        require(authority.endsWith(":443"))
        val name = authority.removeSuffix(":443").lowercase()
        require(domain(name))
        val answers = lookup("$name.")
        require(answers.isNotEmpty() && answers.all { publicAddress(it) && !local(it) })
        // Pin a single fully validated DNS answer set. Give the other family
        // a chance before retrying additional addresses on a broken stack.
        val first = answers.first()
        val other = answers.firstOrNull { it.address.size != first.address.size }
        return (listOfNotNull(first, other) + answers).distinct()
    }
}

/** Used only by the isolated host process. Never apply this override to the owner's WebViews. */
internal class HostTunnel : AutoCloseable {
    private val scope = CoroutineScope(Dispatchers.IO)
    private val listener = ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"))
    private val clients = ConcurrentHashMap.newKeySet<Socket>()
    val proxy = "http://127.0.0.1:${listener.localPort}"

    init {
        scope.launch {
            while (isActive) {
                val client = runCatching { listener.accept() }.getOrNull() ?: break
                if (!isActive || clients.size >= 48) { client.close(); continue }
                clients.add(client)
                launch {
                    try { client.use { relay(it) } }
                    catch (_: Exception) { /* Invalid or closed tunnel. Never dial another target. */ }
                    finally { clients.remove(client) }
                }.invokeOnCompletion { runCatching { client.close() } }
            }
        }
    }

    private fun relay(client: Socket) {
        client.soTimeout = 5_000
        val input = client.getInputStream()
        val head = StringBuilder()
        while (!head.endsWith("\r\n\r\n")) {
            val byte = input.read()
            require(byte in 0..127 && head.length < 4096)
            head.append(byte.toChar())
        }
        val request = head.toString().substringBefore("\r\n").split(' ')
        require(request.size == 3 && request[0] == "CONNECT" && request[2] in setOf("HTTP/1.0", "HTTP/1.1"))
        val addresses = HostEgress.resolve(request[1]).take(4)
        // Fail over only before the CONNECT acknowledgement, never replay page traffic.
        for (ip in addresses) {
            val upstream = Socket()
            clients.add(upstream)
            try {
                if (!scope.isActive || client.isClosed) return
                try { upstream.connect(InetSocketAddress(ip, 443), 10_000 / addresses.size) }
                catch (_: java.io.IOException) { continue }
                client.soTimeout = 120_000
                upstream.soTimeout = 120_000
                client.getOutputStream().write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray())
                scope.launch {
                    runCatching { upstream.getInputStream().copyTo(client.getOutputStream()) }
                    runCatching { client.close() }
                }
                input.copyTo(upstream.getOutputStream())
                return
            } finally {
                clients.remove(upstream)
                upstream.close()
            }
        }
    }

    override fun close() {
        scope.cancel()
        listener.close()
        clients.forEach { runCatching { it.close() } }
    }
}
