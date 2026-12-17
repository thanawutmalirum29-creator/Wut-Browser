package dev.wut.browser.ui

import dev.wut.browser.host.*
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class SharedGameTest {
    @Test fun twentyExistingScreensUseHostKeysAndLabelsWithoutNewProfiles() {
        val list = JSONArray()
        repeat(20) { i -> list.put(JSONObject().put("id",PeerWire.token()).put("label","Host #$i")) }
        list.put(list.getJSONObject(2))
        val reply = JSONObject().put("screens",list)
        val received = sharedScreens(reply)
        assertEquals(20,received.size)
        assertEquals("Host #2",received[2].label)
        assertEquals(received,sharedScreens(JSONObject(reply.toString())))
        val newKey = PeerWire.token()
        list.put(JSONObject().put("id",newKey).put("label","Host #20"))
        assertEquals(received + SharedScreen(newKey,"Host #20"), sharedScreens(reply))
    }

    @Test fun onlyOneHostApprovalCanConsumeAnAddRequestEvenAfterLostReplies() {
        val request = ScreenRequest()
        val key = request.describe().getString("ticket")
        assertTrue(request.request(key))
        assertFalse(request.request(key))
        assertFalse(request.describe().has("ticket"))
        assertTrue(request.decide(true))
        assertFalse(request.decide(true))
        assertFalse(request.request(key))
        request.finish(true)
        assertEquals("added",request.status)
        assertFalse(request.request(key))
        val next = request.describe().getString("ticket")
        assertTrue(request.request(next))
        request.expire(key)
        assertEquals("waiting",request.status)
        request.expire(next)
        assertEquals("declined",request.status)
        assertFalse(request.decide(true))
    }

    @Test fun noCapacityReportsFailureWithoutAutomaticRetry() {
        val request = ScreenRequest()
        val key = request.describe().getString("ticket")
        assertTrue(request.request(key))
        assertTrue(request.decide(true))
        request.finish(false)
        assertEquals("unavailable",request.status)
        assertFalse(request.request(key))
        assertFalse(request.decide(true))
    }

    @Test fun rejectWrongScreenOldFramesResizeAndReplay() {
        val a = GameFrameTicket()
        val b = GameFrameTicket()
        val frame = a.issue(320,600,0)
        assertFalse(b.consume(frame,320,600,1))
        assertFalse(a.consume(frame,321,600,1))
        assertTrue(a.consume(frame,320,600,1))
        assertFalse(a.consume(frame,320,600,2))
        assertFalse(a.consume(a.issue(320,600,10),320,600,4100))
        val before = a.issue(320,600,5000)
        a.issue(320,600,8900)
        assertFalse(a.consume(before,320,600,9050))
    }

    @Test fun peerChecksDecryptAndBindOnlyWhitelistedScreenMessages() {
        val now = 1800000000000L
        val grants = PeerGrants { now }
        val device = PeerGrants.Device(PeerWire.token(),"Fixture",now)
        grants.devices[device.handle] = device
        fun request(op: String, action: String) = JSONObject().put("op",op).put("host",grants.id)
            .put("action",action).put("ticket",PeerWire.token()).put("screen",PeerWire.token())
            .put("url","https://example.org").put("token","not a game session").put("control",true)
        fun packet(body: JSONObject) = PeerWire.seal(grants.id,device.key,JSONObject().put("at",now).put("body",body))
        val encoded = packet(request("gameScreens","request"))
        val req = grants.accept(encoded)
        val clean = PeerScreens.allowed(req,grants,device.handle)
        assertEquals(setOf("ticket","action"),clean.keys().asSequence().toSet())
        assertTrue(runCatching { grants.accept(encoded) }.isFailure)
        assertTrue(runCatching { PeerScreens.allowed(req,grants,PeerWire.token()) }.isFailure)
        for (body in listOf(request("open","request"),request("gameScreens","open"),request("gameScreens","close"),
            request("gameScreens","tap").put("frame",PeerWire.token()).put("x",2).put("y",0))) {
            assertTrue(runCatching { PeerScreens.allowed(grants.accept(packet(body)),grants,device.handle) }.isFailure)
        }
        device.paused = true
        assertTrue(runCatching { PeerScreens.allowed(req,grants,device.handle) }.isFailure)
    }
}
