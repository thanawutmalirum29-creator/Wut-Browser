package dev.wut.browser.engine

import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import dev.wut.browser.host.PeerGrants
import dev.wut.browser.host.PeerWire
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketAddress
import java.util.concurrent.FutureTask
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CloudRouteTest {
    private val origin = "https://relay.example.org"
    private val lan = "192.168.43.1"
    private var now = System.currentTimeMillis()
    private val grants = PeerGrants { now }

    @Test fun hotspotFirstAndBothFamiliesFitInOneRealQr() {
        val interfaces = listOf("rmnet" to "10.0.0.1", "rmnet" to "100.64.0.1", "ap0" to lan,
            "wlan0" to "fe80::1", "wlan1" to "fd00::1") +
            List(19) { "wlan0" to "2606:4700:1234:4567:7890:1234:4567:10$it" }
        val ips = PeerWire.prioritize(interfaces)
        assertEquals(ips, PeerWire.prioritize(interfaces.reversed()))
        assertEquals(lan, ips.first())
        assertTrue(ips.any { ':' in it })
        assertFalse(ips.contains("100.64.0.1") || ips.contains("fe80::1"))
        val invitation = grants.invite(ips, true, PeerWire.hash(origin))
        val qr = QRCodeWriter().encode(invitation, BarcodeFormat.QR_CODE, 640, 640)
        val code = DirectInvitation.decode(640, 640, IntArray(640*640) { if (qr[it%640,it/640]) 0xff000000.toInt() else -1 })
        assertEquals(invitation, code)
        assertEquals(grants.id, PeerWire.decode(code).getString("id"))
    }

    @Test fun scanFilterOnlyContainsDoubleHashesOfCurrentActiveCapabilities() {
        val ticket = PeerWire.decode(grants.invite(emptyList(), true, PeerWire.hash(origin))).getString("token")
        assertEquals(PeerWire.hash(PeerWire.hash(ticket)), grants.relayHandles())
        val request = PeerWire.seal(grants.id, ticket, JSONObject().put("at", now)
            .put("body", JSONObject().put("op","pair")))
        val device = grants.accept(request).device
        assertEquals(PeerWire.hash(device.handle), grants.relayHandles())
        device.paused = true
        assertEquals("", grants.relayHandles())
        grants.invite(emptyList(), true, PeerWire.hash(origin))
        now += 300000
        assertEquals("", grants.relayHandles())
        device.paused = false
        assertEquals(PeerWire.hash(device.handle), grants.relayHandles())
        grants.devices.remove(device.handle)
        assertEquals("", grants.relayHandles())
    }

    @Test fun routeRefreshPreservesExpiryAndSingleUse() {
        val initial = PeerWire.decode(grants.invite(listOf(lan), false))
        now += 290000
        assertNull(grants.refreshInvite(emptyList(), false))
        val refreshed = PeerWire.decode(grants.refreshInvite(listOf("192.168.1.8"), false)!!)
        assertEquals(initial.getString("token"), refreshed.getString("token"))
        assertEquals(initial.getLong("expires"), refreshed.getLong("expires"))
        val packet = PeerWire.seal(grants.id, initial.getString("token"), JSONObject().put("at", now)
            .put("body", JSONObject().put("op","pair")))
        assertTrue(grants.accept(packet).paired)
        assertNull(grants.refreshInvite(listOf(lan), false))
        assertTrue(runCatching { grants.accept(packet) }.isFailure)
        grants.invite(listOf(lan), false)
        now += 300000
        assertNull(grants.refreshInvite(listOf(lan), false))
    }

    @Test fun clockErrorRequiresAuthenticatedPacketAndDoesNotSpendTicket() {
        val ticket = PeerWire.decode(grants.invite(listOf(lan), false)).getString("token")
        val packet = PeerWire.seal(grants.id, ticket, JSONObject().put("at", now+120001)
            .put("body", JSONObject().put("op","pair")))
        val err = assertThrows(PeerGrants.ClockRejected::class.java) { grants.accept(packet) }
        assertEquals(ticket, err.replyKey)
        val changed = packet.clone().apply { this[lastIndex] = (last().toInt() xor 1).toByte() }
        assertFalse(runCatching { grants.accept(changed) }.exceptionOrNull() is PeerGrants.ClockRejected)
        assertTrue(grants.devices.isEmpty())
        now++
        assertTrue(grants.accept(packet).paired)
    }

    @Test fun relayRequiresIndependentApprovalAndMatchingDigest() {
        val row = PeerWire.decode(grants.invite(emptyList(), true, PeerWire.hash(origin)))
        assertNull(PeerWire.relayProblem(row, origin))
        assertEquals(DirectIssue.MISMATCH, PeerWire.relayProblem(row,"https://other.example.org"))
        assertEquals(DirectIssue.NO_RELAY, PeerWire.relayProblem(row, null))
        assertEquals(DirectIssue.NO_RELAY, PeerWire.relayProblem(row, "https://127.0.0.1"))
        row.remove("relayHash")
        assertNull(PeerWire.relayProblem(row, origin))
        assertEquals(DirectIssue.NO_ROUTE, PeerWire.relayProblem(row.put("relay",false), origin))
    }

    @Test fun tcpFailureFallsBackWithIdenticalPacketAndAuthenticatedAnswer() {
        val row = PeerWire.decode(grants.invite(listOf(lan), true, PeerWire.hash(origin)))
        val key = row.getString("token")
        val loopback = InetAddress.getLoopbackAddress()
        ServerSocket(0, 1, loopback).use { listener ->
            listener.soTimeout = 4000
            val packet = FutureTask { listener.accept().use { PeerWire.receive(it, PeerWire.REQUEST) } }
            Thread(packet).start()
            val client = OkHttpClient.Builder().addInterceptor { chain ->
                val req = chain.request()
                assertEquals("$origin/route/${grants.id}", req.url.toString())
                val bytes = Buffer().also { req.body!!.writeTo(it) }.readByteArray()
                assertArrayEquals(packet.get(), bytes)
                val grant = grants.accept(bytes)
                assertTrue(grant.paired)
                val value = JSONObject().put("id",grants.id).put("grant",grant.device.key)
                val reply = PeerWire.seal(grants.id, key, JSONObject().put("ok",true).put("value",value),bytes)
                Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                    .body(reply.toResponseBody()).build()
            }.build()
            val seed = PeerWire.token()
            val body = JSONObject().put("op","pair").put("seed",seed)
            val answer = PeerWire.call(row, body, origin, { target ->
                assertEquals(lan, target.hostAddress)
                object : Socket() {
                    override fun connect(endpoint: SocketAddress, timeout: Int) {
                        assertEquals(PeerWire.PORT,(endpoint as InetSocketAddress).port)
                        super.connect(InetSocketAddress(loopback,listener.localPort),timeout)
                    }
                }
            },client)
            assertEquals(PeerWire.grant(grants.id,key,seed), answer.getString("grant"))
        }
    }

    @Test fun staleLanIpFallsThroughToHotspotThenReusesVerifiedRoute() {
        val row = PeerWire.decode(grants.invite(listOf("10.0.0.2",lan), false))
        val loopback = InetAddress.getLoopbackAddress()
        val attempts = mutableListOf<String>()
        ServerSocket(0, 2, loopback).use { listener ->
            listener.soTimeout = 4000
            val serve = FutureTask {
                repeat(2) {
                    listener.accept().use { socket ->
                        val packet = PeerWire.receive(socket, PeerWire.REQUEST)
                        val request = grants.accept(packet)
                        val value = JSONObject().put("name","มือถือ").put("id",grants.id)
                        if (request.paired) value.put("grant", request.device.key)
                        else assertEquals("info",request.body.getString("op"))
                        PeerWire.send(socket, PeerWire.seal(grants.id, request.key,
                            JSONObject().put("ok",true).put("value",value),packet))
                    }
                }
            }
            Thread(serve).start()
            fun send(op: String) = PeerWire.call(row, JSONObject().put("op",op), null, { target ->
                attempts += target.hostAddress!!
                if (target.hostAddress != lan) throw java.net.ConnectException()
                object : Socket() {
                    override fun connect(endpoint: SocketAddress, timeout: Int) {
                        super.connect(InetSocketAddress(loopback,listener.localPort), timeout)
                    }
                }
            })
            row.put("token",send("pair").getString("grant"))
            assertEquals("มือถือ",send("info").getString("name"))
            serve.get()
            assertEquals(listOf("10.0.0.2",lan,lan),attempts)
            assertEquals("TCP IPv4", PeerWire.lastRoute(grants.id))
        }
    }

    @Test fun onlyEnumeratedDiagnosticsAreExported() {
        val secret = "WUT2." + PeerWire.token()
        CloudDiagnostics.record(IllegalArgumentException(secret).directIssue(DirectIssue.SENDER))
        assertFalse(CloudDiagnostics.report().contains(secret))
        assertTrue(CloudDiagnostics.report().contains("SENDER"))
        assertEquals("ชื่อเครื่อง",DirectHosts.hostName(JSONObject().put("name"," ชื่อ\u200bเครื่อง\n")))
    }
}
