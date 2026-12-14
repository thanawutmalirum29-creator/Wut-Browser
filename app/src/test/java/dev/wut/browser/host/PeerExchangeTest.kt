package dev.wut.browser.host

import java.io.DataOutputStream
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PeerExchangeTest {
    private val id = "45".repeat(32)
    private val key = "ab".repeat(32)
    private fun request() = PeerWire.seal(id, key, JSONObject().put("at", System.currentTimeMillis())
        .put("body", JSONObject().put("op", "info")))

    /** Only ephemeral loopback sockets; the production address allowlist is unchanged. */
    private fun peer(serve: (Socket) -> Unit, socket: Socket = Socket(), smallBuffers: Boolean = false,
                     use: (Socket) -> Unit) {
        ServerSocket().use { listener ->
            if (smallBuffers) listener.receiveBufferSize = 1024
            listener.bind(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 1)
            listener.soTimeout = 6000
            val worker = Executors.newSingleThreadExecutor()
            val accepted = AtomicReference<Socket>()
            val task = worker.submit<Unit> {
                listener.accept().use { remote -> accepted.set(remote); serve(remote) }
            }
            try {
                socket.use {
                    if (smallBuffers) it.sendBufferSize = 1024
                    it.connect(InetSocketAddress(InetAddress.getLoopbackAddress(), listener.localPort), 1400)
                    use(it)
                }
                task.get(6, TimeUnit.SECONDS)
            } finally {
                accepted.get()?.close()
                listener.close()
                task.cancel(true)
                worker.shutdownNow()
                check(worker.awaitTermination(2, TimeUnit.SECONDS)) { "Fixture thread did not stop" }
            }
        }
    }

    @Test fun fragmentedAuthenticatedReplyPreservesTheExactRequestBinding() {
        val packet = request()
        peer({ remote ->
            val incoming = PeerWire.receive(remote, PeerWire.REQUEST)
            assertArrayEquals(packet, incoming)
            assertEquals("info", PeerWire.open(id, key, incoming).getJSONObject("body").getString("op"))
            val reply = PeerWire.seal(id, key, JSONObject().put("ok", true)
                .put("value", JSONObject().put("status", "Online")), incoming)
            val output = DataOutputStream(remote.getOutputStream())
            output.writeInt(reply.size)
            for (part in reply.asIterable().chunked(11)) {
                output.write(part.toByteArray())
                output.flush()
                Thread.sleep(15)
            }
        }) { socket ->
            val reply = PeerWire.exchange(socket, packet, info = true)
            val decoded = PeerWire.open(id, key, reply, packet)
            assertTrue(decoded.getBoolean("ok"))
            assertEquals("Online", decoded.getJSONObject("value").getString("status"))
            assertTrue(runCatching { PeerWire.open(id, key, reply, request()) }.isFailure)
        }
    }

    @Test fun drippingHeaderAndBodyCannotRenewTheResponseDeadline() {
        val packet = request()
        val peerObservedClose = AtomicBoolean()
        peer({ remote ->
            assertArrayEquals(packet, PeerWire.receive(remote, PeerWire.REQUEST))
            val output = remote.getOutputStream()
            try {
                // A valid length prefix and body arrive continuously, faster than SO_TIMEOUT.
                for (byte in byteArrayOf(0, 0, 4, 0)) {
                    output.write(byte.toInt())
                    output.flush()
                    Thread.sleep(125)
                }
                repeat(80) {
                    output.write(0)
                    output.flush()
                    Thread.sleep(125)
                }
            } catch (_: IOException) {
                peerObservedClose.set(true)
            }
        }) { socket ->
            val worker = Executors.newSingleThreadExecutor()
            val start = System.nanoTime()
            try {
                val exchange = worker.submit<Throwable?> {
                    runCatching { PeerWire.exchange(socket, packet, info = true) }.exceptionOrNull()
                }
                val failure = exchange.get(5500, TimeUnit.MILLISECONDS)
                val elapsed = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start)
                assertTrue("Expected bounded socket failure, got $failure", failure is IOException)
                assertTrue("Response deadline fired early: $elapsed ms", elapsed >= 3300)
                assertTrue("Response deadline did not bound drip: $elapsed ms", elapsed < 5500)
                assertTrue("The timed-out native socket must close", socket.isClosed)
            } finally {
                socket.close()
                worker.shutdownNow()
                check(worker.awaitTermination(2, TimeUnit.SECONDS)) { "Exchange thread did not stop" }
            }
        }
        assertTrue("Peer must observe native socket closure", peerObservedClose.get())
    }

    @Test fun invalidFrameLengthIsRejectedBeforePayloadRead() {
        for (length in listOf(27, PeerWire.RESPONSE + 1, -1)) {
            val packet = request()
            peer({ remote ->
                assertArrayEquals(packet, PeerWire.receive(remote, PeerWire.REQUEST))
                DataOutputStream(remote.getOutputStream()).apply { writeInt(length); flush() }
            }) { socket ->
                val failure = runCatching { PeerWire.exchange(socket, packet, info = true) }.exceptionOrNull()
                assertTrue("Invalid length $length: $failure", failure is IllegalArgumentException)
            }
        }
    }

    @Test fun blockedRequestWriteUsesTheSameResponseDeadline() {
        val release = CountDownLatch(1)
        val inputRequested = AtomicBoolean()
        val client = object : Socket() {
            override fun getInputStream() = super.getInputStream().also { inputRequested.set(true) }
        }
        peer({ remote ->
            // Keep the bounded native receive buffer full without reading the request.
            assertTrue(release.await(6, TimeUnit.SECONDS))
            assertTrue(remote.isConnected)
        }, socket = client, smallBuffers = true) { socket ->
            val worker = Executors.newSingleThreadExecutor()
            val start = System.nanoTime()
            try {
                val exchange = worker.submit<Throwable?> {
                    runCatching { PeerWire.exchange(socket, ByteArray(PeerWire.REQUEST), info = true) }
                        .exceptionOrNull()
                }
                val failure = exchange.get(5500, TimeUnit.MILLISECONDS)
                val elapsed = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start)
                assertTrue("Expected bounded write failure, got $failure", failure is IOException)
                assertTrue("Write deadline fired early: $elapsed ms", elapsed >= 3300)
                assertTrue("Write deadline did not bound native I/O: $elapsed ms", elapsed < 5500)
                assertFalse("Fixture must block the write before response reading", inputRequested.get())
                assertTrue(socket.isClosed)
            } finally {
                socket.close()
                release.countDown()
                worker.shutdownNow()
                check(worker.awaitTermination(2, TimeUnit.SECONDS)) { "Exchange thread did not stop" }
            }
        }
    }
}
