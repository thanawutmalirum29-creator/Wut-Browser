package dev.wut.browser.host

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PeerWireTest {
    private var now = 1_800_000_000_000L
    private val grants = PeerGrants { now }
    private fun invite() = PeerWire.decode(grants.invite(listOf("192.168.1.5"), false))
    private fun packet(key: String, op: String) = PeerWire.seal(grants.id, key, JSONObject()
        .put("at", now).put("body", JSONObject().put("op", op).put("name", "phone")))

    @Test fun redemptionIsSingleUseAndRequestAndReplyAreBound() {
        val key = invite().getString("token")
        val request = packet(key, "pair")
        assertTrue(runCatching { grants.accept(packet(key, "open")) }.isFailure)
        val paired = grants.accept(request)
        assertTrue(paired.paired)
        assertNotEquals(key, paired.device.key)
        assertTrue(runCatching { grants.accept(request) }.isFailure)
        val response = PeerWire.seal(grants.id, key, JSONObject().put("grant", paired.device.key), request)
        assertEquals(paired.device.key, PeerWire.open(grants.id, key, response, request).getString("grant"))
        assertTrue(runCatching { PeerWire.open(grants.id, key, response, packet(key, "pair")) }.isFailure)
        val open = packet(paired.device.key, "open")
        assertSame(paired.device, grants.accept(open).device)
        assertTrue(runCatching { grants.accept(open) }.isFailure)
        val tampered = packet(paired.device.key, "info")
        tampered[tampered.lastIndex] = (tampered.last().toInt() xor 1).toByte()
        assertTrue(runCatching { grants.accept(tampered) }.isFailure)
        val other = grants.accept(packet(invite().getString("token"), "pair"))
        grants.devices.remove(paired.device.handle)
        assertTrue(runCatching { grants.accept(packet(paired.device.key, "open")) }.isFailure)
        assertSame(other.device, grants.accept(packet(other.device.key, "open")).device)
    }

    @Test fun seededGrantSurvivesLostReplyButCannotRedeemTheInvitationTwice() {
        val row = invite()
        assertTrue(row.getBoolean("seededGrant"))
        val key = row.getString("token")
        val seed = "01".repeat(32)
        fun pair(value: String) = PeerWire.seal(grants.id, key, JSONObject().put("at", now)
            .put("body", JSONObject().put("op", "pair").put("seed", value)))
        assertTrue(runCatching { grants.accept(pair("short")) }.isFailure)
        grants.accept(pair(seed)) // discard the reply
        assertTrue(runCatching { grants.accept(pair(seed)) }.isFailure)
        val candidate = PeerWire.grant(grants.id, key, seed)
        assertEquals(candidate, grants.accept(packet(candidate, "info")).device.key)
        assertTrue(runCatching { grants.accept(packet(PeerWire.grant(grants.id, key, PeerWire.token()), "info")) }.isFailure)
        assertEquals("ed40eee4ceaa5d2a290ed64905df3878e11e8843711c0f91275b04d86c595439",
            PeerWire.grant("45".repeat(32), "ab".repeat(32), seed))
    }

    @Test fun reusableInviteSurvivesRestartButCannotOverwriteOrTransferAppControl() {
        grants.rotateInvitation()
        val addresses = listOf("192.168.1.5")
        val qr = requireNotNull(grants.refreshInvite(addresses,false))
        val ticket = PeerWire.decode(qr)
        assertTrue(ticket.getBoolean("reusable"))
        assertEquals(0,ticket.getLong("expires"))
        val key = ticket.getString("token")
        fun pair(seed: String) = PeerWire.seal(grants.id,key,JSONObject().put("at",now)
            .put("body",JSONObject().put("op","pair").put("seed",seed)))
        grants.appApprovals[""] = PeerGrants.AppApproval("","{}",true)
        now += 24*60*60*1000
        val first = grants.accept(pair("01".repeat(32))).device
        val second = grants.accept(pair("02".repeat(32))).device
        assertNotEquals(first.handle,second.handle)
        assertEquals(first.handle,grants.appApprovals.values.single().device)
        assertTrue(runCatching { grants.accept(pair("01".repeat(32))) }.isFailure)
        assertTrue(runCatching { grants.accept(packet(key,"pair")) }.isFailure)
        val state = grants.checkpoint()
        assertFalse(state.toString().contains(key))
        val restored = PeerGrants { now }
        restored.restore(state)
        assertEquals(qr,restored.refreshInvite(addresses,false))
        assertEquals(first.handle,restored.appApprovals.values.single().device)
        now++
        restored.revoke(first.handle)
        val next = PeerGrants { now }.apply { restore(restored.checkpoint()) }
        now++
        assertTrue(next.appApprovals.isEmpty())
        assertTrue(runCatching { next.accept(packet(first.key,"info")) }.isFailure)
        assertTrue(runCatching { next.accept(pair("03".repeat(32))) }.isFailure)
        assertEquals(second.handle,next.accept(packet(second.key,"info")).device.handle)
        val replacement = PeerWire.decode(requireNotNull(next.refreshInvite(addresses,false)))
        assertNotEquals(key,replacement.getString("token"))
        next.replaceInvitation()
        val reset = PeerGrants { now }.apply { restore(next.checkpoint()) }
        now++
        assertTrue(reset.devices.isEmpty())
        assertTrue(runCatching { reset.accept(packet(first.key,"info")) }.isFailure)
        assertTrue(runCatching { reset.accept(packet(second.key,"info")) }.isFailure)
        assertTrue(runCatching { reset.accept(pair("04".repeat(32))) }.isFailure)
        assertNotEquals(replacement.getString("token"),
            PeerWire.decode(requireNotNull(reset.refreshInvite(addresses,false))).getString("token"))
    }

    @Test fun desktopFramesAndUntrustedMetadata() {
        // desktop/host/peer.mjs seal(), 12-byte IVs filled with 19 and 20, respectively.
        val b64 = java.util.Base64.getDecoder()
        val request = b64.decode("JxpBO9M5xXCf3OrsQfFPEen7+1BC1y0zHGXzKyhM0JoTExMTExMTExMTExOa5epkJ5zQaq4U5YL2OagpCeXt90yQ1M5fLsBPnFM+2dteA74Isa75LH+KMK38jrEP9Y3AcV3EW9iWnWUI5azHUHajA+TTzsE37Rh+kVefirJAeGsx")
        val response = b64.decode("FBQUFBQUFBQUFBQUZBcmzrUSMnS3OAQQGu6sOLQs1oxCBkdnd200")
        val id = "45".repeat(32)
        val key = "ab".repeat(32)
        assertEquals("มือถือ", PeerWire.open(id, key, request).getJSONObject("body").getString("name"))
        assertTrue(PeerWire.open(id, key, response, request).getBoolean("ok"))
        val code = PeerWire.encode(invite().put("origin", "https://example.com").put("alias", "spoof"))
        assertFalse(PeerWire.decode(code).has("origin"))
        assertFalse(PeerWire.decode(code).has("alias"))
    }

    @Test fun expiryRegenerationAndAddressChecksFailClosed() {
        val old = invite()
        val fresh = invite()
        assertTrue(runCatching { grants.accept(packet(old.getString("token"), "pair")) }.isFailure)
        now += 300001
        assertTrue(runCatching { grants.accept(packet(fresh.getString("token"), "pair")) }.isFailure)
        listOf("127.0.0.1", "169.254.169.254", "::1", "0.0.0.0", "224.0.0.1", "example.com", "fe80::1", "100.64.0.1")
            .forEach { assertTrue(it, runCatching { PeerWire.address(it) }.isFailure) }
        assertNotNull(PeerWire.address("2606:4700:4700::1111"))
    }

    @Test fun restartRestoresOnlyPairedDevicesAndRejectsPreRestartPackets() {
        val invite = invite()
        val paired = grants.accept(packet(invite.getString("token"),"pair"))
        val stale = packet(paired.device.key,"control")
        val state = grants.checkpoint()
        assertFalse(state.toString().contains(invite.getString("token")))
        now += 800
        val next = PeerGrants { now }
        next.restore(state)
        assertEquals(grants.id,next.id)
        assertEquals(0L,next.expires)
        assertTrue(runCatching { next.accept(stale) }.isFailure)
        now += 1
        assertFalse(next.accept(packet(paired.device.key,"info")).paired)
        next.devices.remove(paired.device.handle)
        val another = PeerGrants { now }
        another.restore(next.checkpoint())
        now += 1
        assertTrue(runCatching { another.accept(packet(paired.device.key,"info")) }.isFailure)
    }

    @Test fun interruptedRevokeAndDisconnectOverrideOlderEncryptedCheckpoint() {
        val first = grants.accept(packet(invite().getString("token"), "pair")).device
        val other = grants.accept(packet(invite().getString("token"), "pair")).device
        val live = grants.accept(packet(invite().getString("token"), "pair")).device
        val next = PeerGrants { now }
        next.restore(grants.checkpoint(), mapOf(first.handle to "revoke", other.handle to "disconnect"))
        assertFalse(next.devices.containsKey(first.handle))
        assertTrue(next.devices.getValue(other.handle).paused)
        assertFalse(next.devices.getValue(live.handle).paused)
    }

    @Test fun bootIsOptInAndOwnerStopAlwaysWins() {
        for (boot in listOf(true,false)) {
            assertFalse(HostBackoff.automatic(false,boot,true,false,true))
            assertFalse(HostBackoff.automatic(true,boot,true,true,true))
            assertFalse(HostBackoff.automatic(true,boot,true,false,false))
        }
        assertFalse(HostBackoff.automatic(true,true,false,false,true))
        assertTrue(HostBackoff.automatic(true,true,true,false,true))
        assertTrue(HostBackoff.automatic(true,false,false,false,true))
        assertEquals(listOf(1000L,2000L,4000L,8000L,16000L,32000L,60000L,60000L),
            (0..7).map(HostBackoff::delayMs))
    }

    @Test fun appGrantsRemainSeparateAfterRestartAndRevoke() {
        grants.rotateInvitation()
        val a = PeerGrants.Device(PeerWire.token(),"tablet",now)
        val b = PeerGrants.Device(PeerWire.token(),"phone",now)
        for (device in listOf(a,b)) {
            grants.devices[device.handle] = device
            grants.appApprovals[device.handle] = PeerGrants.AppApproval(device.handle,
                JSONObject().put(device.name,1).toString(),device == a,typing = true)
        }
        val restored = PeerGrants { now }.apply { restore(grants.checkpoint()) }
        assertTrue(restored.appApprovals.getValue(a.handle).control)
        assertTrue(restored.appApprovals.getValue(a.handle).typing)
        assertFalse(restored.appApprovals.getValue(b.handle).typing)
        assertFalse(restored.appApprovals.getValue(b.handle).control)
        restored.revoke(a.handle)
        assertEquals(setOf(b.handle),restored.appApprovals.keys)
        val old = grants.checkpoint()
        old.put("apps",old.getJSONArray("appApprovals").getJSONObject(0))
        old.getJSONObject("apps").remove("typing")
        old.remove("appApprovals")
        val upgraded = PeerGrants { now }.apply { restore(old) }
        assertEquals(setOf(a.handle),upgraded.appApprovals.keys)
        assertTrue(upgraded.appApprovals.getValue(a.handle).control)
        assertFalse(upgraded.appApprovals.getValue(a.handle).typing)
        upgraded.replaceInvitation()
        assertTrue(upgraded.appApprovals.isEmpty())
    }
}
