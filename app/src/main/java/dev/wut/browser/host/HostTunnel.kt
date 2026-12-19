package dev.wut.browser.host

import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.nio.ByteBuffer
import java.nio.channels.SelectionKey
import java.nio.channels.Selector
import java.nio.channels.ServerSocketChannel
import java.nio.channels.SocketChannel
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** Only the cloud host process installs this loopback proxy. Resolve once and
 * pin the complete, validated DNS answer set before opening a public TLS path. */
internal class HostTunnel : AutoCloseable {
    private val pool = TunnelPool { authority ->
        HostEgress.resolve(authority).take(4).map { InetSocketAddress(it, 443) }
    }
    val proxy = "http://127.0.0.1:${pool.port}"
    val active get() = pool.active
    val busy get() = pool.busy.get()
    val failures get() = pool.failures.get()
    val rejected get() = pool.rejected.get()
    val dnsFailures get() = pool.dnsFailures.get()
    val abandoned get() = pool.abandoned.get()
    override fun close() = pool.close()
}

/** Only handshakes block. Long-lived game sockets do not occupy Android's
 * shared IO workers. Both directions of one CONNECT consume one reservation. */
internal class TunnelPool(private val resolve: (String) -> List<InetSocketAddress>) : AutoCloseable {
    companion object { const val LIMIT = 192 }
    private val closed = AtomicBoolean()
    private val listener = ServerSocketChannel.open().apply {
        bind(InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 128)
    }
    val port = listener.socket().localPort
    val busy = AtomicInteger()
    val failures = AtomicInteger()
    val rejected = AtomicInteger()
    val dnsFailures = AtomicInteger()
    val abandoned = AtomicInteger()
    private val sessions = ConcurrentHashMap.newKeySet<Link>()
    val active get() = sessions.size
    private val selector = Selector.open()
    private val pending = ConcurrentLinkedQueue<Link>()
    private val workers = Executors.newFixedThreadPool(8) { r -> Thread(r, "wut-connect").apply { isDaemon = true } }

    private inner class Link(val client: SocketChannel) {
        @Volatile var remote: SocketChannel? = null
        var lastActivity = System.nanoTime()

        fun stop() {
            runCatching { client.close() }
            runCatching { remote?.close() }
            sessions.remove(this)
        }

        fun prepare() {
            try {
                if (closed.get()) return stop()
                client.socket().soTimeout = 5000
                val input = client.socket().getInputStream()
                val header = StringBuilder()
                while (!header.endsWith("\r\n\r\n")) {
                    val byte = try { input.read() } catch (_: java.net.SocketTimeoutException) {
                        if (header.isNotEmpty()) throw java.io.EOFException()
                        -1
                    }
                    // Chromium may discard a speculative proxy socket before
                    // issuing any request. This is not an upstream failure.
                    if (byte == -1 && header.isEmpty()) {
                        if (!closed.get()) abandoned.incrementAndGet()
                        return stop()
                    }
                    require(byte in 0..127 && header.length < 4096)
                    header.append(byte.toChar())
                }
                val request = header.toString().substringBefore("\r\n").split(' ')
                require(request.size == 3 && request[0] == "CONNECT" && request[2] in setOf("HTTP/1.0", "HTTP/1.1"))
                val addresses = resolve(request[1])
                for (address in addresses) {
                    val upstream = SocketChannel.open()
                    remote = upstream
                    if (closed.get() || !client.isOpen) return stop()
                    try {
                        upstream.socket().connect(address, 10000 / addresses.size)
                    } catch (_: IOException) {
                        upstream.close()
                        continue
                    }
                    // Never retry after this point or inspect/replay any TLS data.
                    client.socket().getOutputStream().write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray())
                    client.configureBlocking(false)
                    upstream.configureBlocking(false)
                    pending.add(this)
                    selector.wakeup()
                    if (closed.get()) stop()
                    return
                }
                failures.incrementAndGet()
            } catch (_: java.net.UnknownHostException) {
                if (!closed.get()) dnsFailures.incrementAndGet()
            } catch (_: IllegalArgumentException) {
                if (!closed.get()) rejected.incrementAndGet()
            } catch (_: Exception) {
                if (!closed.get()) failures.incrementAndGet()
            }
            stop()
        }
    }

    // A full buffer stops reads on this side until the other socket drains it.
    // Preserve half-closes so an origin's last response cannot be truncated.
    private inner class End(val link: Link, val channel: SocketChannel) {
        lateinit var peer: End
        val buffer = ByteBuffer.allocate(16 * 1024)
        val key = channel.register(selector, 0, this)
        var eof = false
        var finished = false
        fun interests() {
            if (peer.eof && peer.buffer.position() == 0 && !finished) {
                channel.shutdownOutput()
                finished = true
            }
            var ops = if (!eof && buffer.hasRemaining()) SelectionKey.OP_READ else 0
            if (peer.buffer.position() > 0) ops = ops or SelectionKey.OP_WRITE
            key.interestOps(ops)
        }
        fun transfer() {
            if (key.isReadable) {
                val n = channel.read(buffer)
                if (n < 0) eof = true
                if (n > 0) link.lastActivity = System.nanoTime()
            }
            if (key.isWritable) {
                val data = peer.buffer
                data.flip()
                if (channel.write(data) > 0) link.lastActivity = System.nanoTime()
                data.compact()
            }
            interests()
            peer.interests()
            if (finished && peer.finished) link.stop()
        }
    }

    init {
        thread(name = "wut-host-network", isDaemon = true) {
            try {
                while (!closed.get()) {
                    while (true) {
                        val link = pending.poll() ?: break
                        try {
                            val a = End(link, link.client)
                            val b = End(link, requireNotNull(link.remote))
                            a.peer = b
                            b.peer = a
                            a.interests()
                            b.interests()
                        } catch (_: Exception) { link.stop() }
                    }
                    selector.select(1000)
                    val keys = selector.selectedKeys().iterator()
                    while (keys.hasNext()) {
                        val key = keys.next()
                        keys.remove()
                        if (!key.isValid) continue
                        val end = key.attachment() as End
                        try { end.transfer() } catch (_: Exception) { end.link.stop() }
                    }
                    val now = System.nanoTime()
                    for (link in sessions) if (now - link.lastActivity > TimeUnit.SECONDS.toNanos(120)) link.stop()
                }
            } finally { close(); selector.close() }
        }
        thread(name = "wut-host-accept", isDaemon = true) {
            try {
                while (!closed.get()) {
                    val client = listener.accept()
                    if (closed.get() || active >= LIMIT) {
                        busy.incrementAndGet()
                        client.close()
                        continue
                    }
                    val link = Link(client)
                    sessions.add(link)
                    if (closed.get()) link.stop()
                    else try { workers.execute(link::prepare) } catch (_: Exception) { link.stop() }
                }
            } catch (_: IOException) { /* Listener closed. */ }
            finally { close() }
        }
    }

    override fun close() {
        if (!closed.compareAndSet(false, true)) return
        runCatching { listener.close() }
        workers.shutdownNow()
        sessions.forEach { it.stop() }
        selector.wakeup()
    }
}
