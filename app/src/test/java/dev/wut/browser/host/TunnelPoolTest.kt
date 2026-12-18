package dev.wut.browser.host

import java.io.DataInputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.Timeout

class TunnelPoolTest {
    // Keep test methods discoverable by the release evidence inventory.
    @get:Rule val timeout: Timeout = Timeout.seconds(30)

    private val local = InetAddress.getByName("127.0.0.1")
    private val request = "CONNECT game.example:443 HTTP/1.1\r\nHost: game.example:443\r\n\r\n".toByteArray()
    private val reply = "HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray()
    private fun read(socket: Socket, size: Int) = ByteArray(size).also { DataInputStream(socket.getInputStream()).readFully(it) }

    @Test fun independentLongLivedConnectionsAndDuplexBackPressure() {
        ServerSocket(0, 128, local).use { origin ->
            origin.soTimeout = 5000
            val clients = mutableListOf<Socket>()
            val servers = mutableListOf<Socket>()
            val relay = TunnelPool {
                require(it == "game.example:443")
                listOf(InetSocketAddress(local, origin.localPort))
            }
            try {
                repeat(72) { i ->
                    val client = Socket(local, relay.port).apply { soTimeout = 5000 }
                    clients.add(client)
                    client.getOutputStream().write(request + i.toByte())
                    val remote = origin.accept().apply { soTimeout = 5000 }
                    servers.add(remote)
                    assertArrayEquals(reply, read(client, reply.size))
                    assertEquals(i, remote.getInputStream().read())
                }
                assertEquals(72, relay.active)
                val payload = ByteArray(96 * 1024) { (it % 251).toByte() }
                clients[0].getOutputStream().write(payload)
                clients[0].shutdownOutput()
                assertArrayEquals(payload, servers[0].getInputStream().readBytes())
                servers[0].getOutputStream().write(payload)
                servers[0].shutdownOutput()
                assertArrayEquals(payload, clients[0].getInputStream().readBytes())
                for (i in 71 downTo 1) servers[i].getOutputStream().write(i)
                for (i in 1..71) assertEquals(i, clients[i].getInputStream().read())
                assertEquals(0, relay.busy.get())
                relay.close()
                assertEquals(-1, clients.last().getInputStream().read())
            } finally {
                relay.close()
                clients.forEach { it.close() }
                servers.forEach { it.close() }
            }
        }
    }

    @Test fun emptyPreconnectAndDnsFailureAreNotUpstreamErrors() {
        TunnelPool { throw java.net.UnknownHostException() }.use { pool ->
            for (data in listOf(byteArrayOf(), request)) {
                Socket(local, pool.port).use { client ->
                    client.soTimeout = 2000
                    client.getOutputStream().write(data)
                    client.shutdownOutput()
                    assertEquals(-1, client.getInputStream().read())
                }
            }
            assertEquals(1, pool.abandoned.get())
            assertEquals(1, pool.dnsFailures.get())
            assertEquals(0, pool.rejected.get())
            assertEquals(0, pool.failures.get())
        }
    }

    @Test fun invalidMethodAndPrivateAddressesStayBlocked() {
        HostTunnel().use { tunnel ->
            for (message in listOf("GET / HTTP/1.1", "CONNECT localhost:443 HTTP/1.1", "CONNECT 127.0.0.1:443 HTTP/1.1")) {
                Socket(local, tunnel.proxy.substringAfterLast(':').toInt()).use {
                    it.soTimeout = 1500
                    it.getOutputStream().write((message + "\r\n\r\n").toByteArray())
                    assertEquals(-1, it.getInputStream().read())
                }
            }
            assertEquals(3, tunnel.rejected)
            assertEquals(0, tunnel.failures)
        }
    }
}
