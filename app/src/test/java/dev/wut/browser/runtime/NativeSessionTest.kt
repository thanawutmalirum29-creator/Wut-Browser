package dev.wut.browser.runtime

import dev.wut.browser.host.*
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

class NativeSessionTest {
    private val url = "https://game.example/play"

    @Test fun peerWithoutVideoRatesOnlyOffersSnapshots() {
        val calls = mutableListOf<String>()
        val session = NativeSession(NativeBinding("f".repeat(64), true) { request ->
            calls += request.getString("op")
            JSONObject().put("seq", 0).put("videoRates", JSONArray())
        }, url)
        session.open()
        assertEquals(0, session.rate)
        assertThrows(IllegalArgumentException::class.java) { session.quality(360, true) }
        session.quality(360, false)
        assertEquals(listOf("open", "quality"), calls)
    }

    @Test fun wut2RealPacketAndSessionGateWithOfflinePage() {
        val now = 1800000000000L
        val grants = PeerGrants { now }
        val invite = PeerWire.decode(grants.invite(listOf("192.168.1.10"), false))
        fun packet(token: String, body: JSONObject) = PeerWire.seal(grants.id, token,
            JSONObject().put("at",now).put("body",body))
        val device = grants.accept(packet(invite.getString("token"), JSONObject().put("op","pair").put("name","local"))).device
        var edits = 0
        var closed = false
        var created = 0
        val host = HostSessions({ now }) { _, _, initial ->
            created++
            object : HostPage {
                override val title = "Offline"
                override val url = initial
                override suspend fun navigate(url: String) = error("navigation")
                override suspend fun history(op: String) = error("history")
                override suspend fun resize(height: Int, viewport: HostViewport?) {}
                override suspend fun input(command: JSONObject): JSONObject {
                    edits++
                    return JSONObject().put("ok",true)
                }
                override suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int) =
                    JSONObject().put("hash","ready").put("height", limit)
                override fun close() { closed = true }
            }
        }
        var drop = true
        val session = NativeSession(NativeBinding(grants.id, true) { body ->
            val request = grants.accept(packet(device.key, body))
            val answer = runBlocking { host.executePeer(request, grants) {} }
            if (drop && body.getString("op") == "control") { drop = false; throw IOException("ack lost") }
            answer
        }, url)
        session.open()
        assertEquals("ready", session.frame(null).getString("hash"))
        session.quality(480,false)
        assertEquals(480, session.frame("ready").getInt("height"))
        val command = listOf(JSONObject().put("op","insert").put("typed",true).put("text","ทดสอบ"))
        assertThrows(IOException::class.java) { session.input(command) }
        assertThrows(IllegalStateException::class.java) { session.input(command) }
        session.open()
        assertEquals(1, created)
        assertEquals(1, edits)
        session.input(listOf(RemoteInput.game("release")))
        assertEquals(2, edits)
        device.paused = true
        assertTrue(runCatching { session.frame(null) }.isFailure)
        device.paused = false
        session.close()
        assertTrue(closed)
        assertThrows(IllegalStateException::class.java) { session.open() }
    }

    @Test fun wut1CommandsStayBoundAndVideoDoesNotUsePeerTicket() {
        val host = "1".repeat(64)
        val commands = mutableListOf<JSONObject>()
        val binding = NativeBinding(host,false) { request ->
            commands += request
            when (request.getString("op")) {
                "open" -> JSONObject().put("seq",0)
                "control" -> JSONObject().put("seq",1).put("results", JSONArray().put(JSONObject()))
                "rtc" -> JSONObject().put("answer",JSONObject().put("type","answer").put("sdp","v=0\r\n"))
                else -> JSONObject()
            }
        }
        val session = NativeSession(binding,url)
        assertTrue(commands.isEmpty())
        session.open()
        session.input(listOf(RemoteInput.game("key").put("key","KeyA").put("down",true)))
        session.quality(720,true)
        assertEquals("v=0\r\n",session.negotiate("v=0\r\n"))
        session.frame(null,true)
        session.close()
        assertEquals(1,commands.map { it.getString("token") }.distinct().size)
        assertEquals(1,commands.map { it.getString("id") }.distinct().size)
        assertTrue(commands.all { it.getString("host") == host && !it.has("videoId") && !it.has("prepareVideo") })
        assertEquals(15,commands[2].getInt("fps"))
        assertTrue(commands[4].getBoolean("metadataOnly"))
        assertThrows(IllegalArgumentException::class.java) { NativeSession(binding,"http://credentials:pw@a.example/") }
    }

    @Test fun peerVideoNeedsAdvertisedRateTicketAndMetadata() {
        val session = NativeSession(NativeBinding("f".repeat(64),true) { command ->
            when (command.getString("op")) {
                "open" -> JSONObject().put("seq",0).put("videoRates",JSONArray(listOf(5,10)))
                "quality" -> {
                    assertEquals(10, command.getInt("prepareVideo"))
                    assertEquals(1,command.getInt("fps"))
                    JSONObject().put("videoId","ticket")
                }
                "rtc" -> {
                    assertEquals("ticket",command.getString("videoId"))
                    JSONObject().put("answer",JSONObject().put("type","answer").put("sdp","v=0\r\n"))
                }
                else -> {
                    assertTrue(command.getBoolean("metadataOnly"))
                    assertEquals("ticket",command.getString("videoId"))
                    JSONObject()
                }
            }
        },url)
        session.open()
        assertThrows(IllegalArgumentException::class.java) { session.negotiate("v=0\r\n") }
        session.quality(360,true)
        session.negotiate("v=0\r\n")
        session.frame(null,true)
    }

    @Test fun fitLetterboxAndIndependentContainerIds() {
        val center = RemoteInput.pointer("touchStart",500f,500f,1000,1000,360,800)!!
        assertEquals(.5,center.getDouble("x"),.001)
        assertEquals(.5,center.getDouble("y"),.001)
        assertNull(RemoteInput.pointer("down",0f,100f,1000,1000,360,800))
        assertNull(RemoteInput.pointer("up", Float.NaN,0f,1000,1000,360,800))
        val first = ProfileManager.newId()
        assertNotEquals(ProfileManager.container(first),ProfileManager.container(ProfileManager.newId()))
        assertThrows(IllegalArgumentException::class.java) { ProfileManager.container("../default") }
    }
}
