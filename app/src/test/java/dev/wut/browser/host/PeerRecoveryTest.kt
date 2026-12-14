package dev.wut.browser.host

import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

/** Real encrypted peer packets and the production dispatch gate, without device rendering. */
class PeerRecoveryTest {
    private var now = 1_800_000_000_000L
    private val grants = PeerGrants { now }
    private val site = "https://game.example/path"
    private val id = UUID.randomUUID().toString()
    private val tabToken = "7".repeat(64)
    private val pages = mutableListOf<Page>()

    private class Page(val profile: String, override var url: String) : HostPage {
        override val title = "Owned fixture"
        var closed = false
        var edits = 0
        override fun navigate(url: String) { this.url = url }
        override fun history(op: String) {}
        override fun resize(height: Int, viewport: HostViewport?) {}
        override suspend fun input(command: JSONObject) = JSONObject().put("ok", true).also { edits++ }
        override suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int) = JSONObject()
        override fun close() { closed = true }
    }

    private fun sessions() = HostSessions({ now }) { profile, _, url -> Page(profile, url).also(pages::add) }
    private fun body(op: String, tab: String = id) = JSONObject().put("op", op).put("host", grants.id)
        .put("token", tabToken).put("id", tab).put("url", site).put("height", 360).put("fps", 1)
    private fun packet(key: String, body: JSONObject, at: Long = now) = PeerWire.seal(grants.id, key,
        JSONObject().put("at", at).put("body", body))
    private fun pair(): PeerGrants.Device {
        val invite = PeerWire.decode(grants.invite(listOf("192.168.1.5"), false))
        return grants.accept(packet(invite.getString("token"), JSONObject().put("op", "pair").put("name", "phone"))).device
    }
    private fun copy(value: JSONObject) = JSONObject(value.toString())
    private fun legacy(value: JSONObject) = copy(value).apply {
        remove("replayVersion")
        remove("mutationAfter")
        val rows = getJSONArray("devices")
        repeat(rows.length()) { rows.getJSONObject(it).remove("nonces") }
    }

    @Test fun futureDatedMutationCannotReplayAfterRestartAndFreshOpenStillWorks() = runBlocking {
        val device = pair()
        val tabs = sessions()
        val earlier = packet(device.key, body("open"), now + 60_000)
        val request = grants.accept(earlier)
        var saved = JSONObject()
        tabs.persist = { saved = grants.checkpoint() }
        tabs.executePeer(request, grants) {
            assertTrue(pages.isEmpty())
            saved = grants.checkpoint()
            assertEquals(1, saved.getJSONArray("devices").getJSONObject(0).getJSONObject("nonces").length())
        }
        val tabState = tabs.snapshot()
        tabs.releaseForRestart()
        now += 1_000
        val next = PeerGrants { now }
        next.restore(saved)
        assertTrue("The same future-dated ciphertext must remain a replay", runCatching { next.accept(earlier) }.isFailure)
        val restored = sessions()
        restored.restore(tabState, next.devices.keys)
        now++
        restored.executePeer(next.accept(packet(device.key, body("open"))), next) {}
        assertEquals(pages.first().profile, pages.last().profile)
        assertEquals(1, restored.count)
        assertEquals(0, pages.last().edits)
    }

    @Test fun failedCheckpointCannotCreateNavigateOrRestoreAPage() = runBlocking {
        val device = pair()
        val tabs = sessions()
        val failure: suspend () -> Unit = { throw IOException("owned storage failure") }
        assertTrue(runCatching { tabs.executePeer(grants.accept(packet(device.key, body("open"))), grants, failure) }
            .exceptionOrNull() is IOException)
        assertTrue(pages.isEmpty())
        tabs.executePeer(grants.accept(packet(device.key, body("open"))), grants) {}
        assertTrue(runCatching {
            tabs.executePeer(grants.accept(packet(device.key, body("navigate").put("url", "$site/next"))), grants, failure)
        }.exceptionOrNull() is IOException)
        assertEquals(site, pages.single().url)
        val saved = tabs.snapshot()
        tabs.releaseForRestart()
        val dormant = sessions()
        dormant.restore(saved, grants.devices.keys)
        assertTrue(runCatching { dormant.executePeer(grants.accept(packet(device.key, body("frame"))), grants, failure) }
            .exceptionOrNull() is IOException)
        assertEquals(1, pages.size)
        assertEquals(1, dormant.resting)
        assertEquals(0, dormant.count)
    }

    @Test fun revocationWhileCheckpointWaitsPreventsAllSideEffects() = runBlocking {
        val device = pair()
        val tabs = sessions()
        val saved = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        val outcome = async(start = CoroutineStart.UNDISPATCHED) {
            runCatching {
                tabs.executePeer(grants.accept(packet(device.key, body("open"))), grants) {
                    saved.complete(Unit)
                    release.await()
                }
            }
        }
        saved.await()
        grants.devices.remove(device.handle)
        release.complete(Unit)
        assertEquals("denied", (outcome.await().exceptionOrNull() as? HostRejection)?.code)
        assertTrue(pages.isEmpty())
        assertEquals(0, tabs.count)
    }

    @Test fun oldReadCannotBecomeARestoreButFreshOpenRestoresOnlyItsOwnProfile() = runBlocking {
        val device = pair()
        val otherId = UUID.randomUUID().toString()
        val tabs = sessions()
        for (tab in listOf(id, otherId)) tabs.executePeer(grants.accept(packet(device.key, body("open", tab))), grants) {}
        val oldRead = packet(device.key, body("frame").put("metadataOnly", true), now + 60_000)
        val before = grants.checkpoint().toString()
        tabs.executePeer(grants.accept(oldRead), grants) { error("Active frame must not write a checkpoint") }
        assertEquals(before, grants.checkpoint().toString())
        val saved = tabs.snapshot()
        tabs.releaseForRestart()
        now += 1_000
        val next = PeerGrants { now }
        next.restore(JSONObject(before))
        val restored = sessions()
        restored.restore(saved, next.devices.keys)
        val replay = next.accept(oldRead)
        assertEquals("recovering", (runCatching {
            restored.executePeer(replay, next) { error("Barrier precedes durable reservation and allocation") }
        }.exceptionOrNull() as? HostRejection)?.code)
        assertEquals(2, pages.size)
        assertEquals(2, restored.resting)
        assertTrue(runCatching { next.accept(oldRead) }.isFailure)
        now++
        restored.executePeer(next.accept(packet(device.key, body("open"))), next) {}
        assertEquals(pages.first().profile, pages.last().profile)
        assertEquals(1, restored.resting)
        assertEquals(1, restored.count)
        restored.executePeer(next.accept(packet(device.key, body("frame").put("metadataOnly", true))), next) {
            error("A fresh active frame must not write a checkpoint")
        }
        assertEquals(0, pages.last().edits)
        assertEquals(saved.getJSONObject(1).getString("profile"), restored.snapshot().getJSONObject(0).getString("profile"))
    }

    @Test fun legacyGuardSurvivesAnotherRestartAndEventuallyAllowsFreshRequests() = runBlocking {
        val device = pair()
        val tabs = sessions()
        tabs.executePeer(grants.accept(packet(device.key, body("open"))), grants) {}
        val savedTabs = tabs.snapshot()
        val oldState = legacy(grants.checkpoint())
        val oldPacket = packet(device.key, body("navigate"), now + 120_000)
        now++
        val next = PeerGrants { now }
        next.restore(oldState)
        val restored = sessions()
        restored.restore(savedTabs, next.devices.keys)
        assertEquals("recovering", (runCatching {
            restored.executePeer(next.accept(oldPacket), next) { error("Legacy barrier precedes writes") }
        }.exceptionOrNull() as? HostRejection)?.code)
        val migrated = next.checkpoint()
        val cutoff = migrated.getLong("mutationAfter")
        now += 1_000
        val again = PeerGrants { now }
        again.restore(migrated)
        assertEquals(cutoff, again.checkpoint().getLong("mutationAfter"))
        now++
        assertFalse(again.accept(packet(device.key, JSONObject().put("op", "info"))).paired)
        now = cutoff
        assertEquals("recovering", (runCatching {
            restored.executePeer(again.accept(packet(device.key, body("open"))), again) {}
        }.exceptionOrNull() as? HostRejection)?.code)
        now++
        restored.executePeer(again.accept(packet(device.key, body("open"))), again) {}
        assertEquals(pages.first().profile, pages.last().profile)
    }

    @Test fun replayExpiryIncludesItsLastValidInstant() {
        val device = pair()
        val future = packet(device.key, body("close"), now + 60_000)
        grants.protect(grants.accept(future))
        val state = grants.checkpoint()
        val expiry = now + 180_000
        now++
        val next = PeerGrants { now }
        next.restore(state)
        now = expiry
        assertEquals(1, next.checkpoint().getJSONArray("devices").getJSONObject(0).getJSONObject("nonces").length())
        assertTrue(runCatching { next.accept(future) }.isFailure)
        now++
        assertEquals(0, next.checkpoint().getJSONArray("devices").getJSONObject(0).getJSONObject("nonces").length())
        assertTrue(runCatching { next.accept(future) }.isFailure)
    }

    @Test fun corruptReplayMetadataFailsBeforeAnyGrantIsRestored() {
        val device = pair()
        grants.protect(grants.accept(packet(device.key, body("open"))))
        val good = grants.checkpoint()
        val cases = listOf(
            copy(good).put("replayVersion", 2),
            copy(good).put("mutationAfter", now + 120_001),
            copy(good).put("mutationAfter", "0"),
            copy(good).apply { getJSONArray("devices").getJSONObject(0).remove("nonces") },
            copy(good).apply { getJSONArray("devices").getJSONObject(0).put("nonces", JSONObject().put("short", now)) },
            copy(good).apply { getJSONArray("devices").getJSONObject(0).put("nonces", JSONObject().put("a".repeat(24), now + 240_001)) },
            copy(good).apply { getJSONArray("devices").getJSONObject(0).put("nonces", JSONObject().put("a".repeat(24), 1.5)) },
            copy(good).apply { remove("replayVersion") },
        )
        for (bad in cases) {
            val next = PeerGrants { now }
            val before = next.id
            assertTrue(runCatching { next.restore(bad) }.isFailure)
            assertEquals(before, next.id)
            assertTrue(next.devices.isEmpty())
        }
    }

    @Test fun fullReplayLedgerRejectsNewMutationWithoutEvictingValidEntries() {
        val device = pair()
        val state = grants.checkpoint()
        val nonces = JSONObject()
        repeat(PeerGrants.MAX_MUTATION_NONCES) { nonces.put(it.toString(16).padStart(24, '0'), now + 120_000) }
        state.getJSONArray("devices").getJSONObject(0).put("nonces", nonces)
        val next = PeerGrants { now }
        next.restore(state)
        now++
        val request = next.accept(packet(device.key, body("open")))
        assertEquals("busy", (runCatching { next.protect(request) }.exceptionOrNull() as? HostRejection)?.code)
        assertEquals(PeerGrants.MAX_MUTATION_NONCES,
            next.checkpoint().getJSONArray("devices").getJSONObject(0).getJSONObject("nonces").length())
        val oversized = copy(state)
        oversized.getJSONArray("devices").getJSONObject(0).getJSONObject("nonces").put("f".repeat(24), now + 120_000)
        assertTrue(runCatching { PeerGrants { now }.restore(oversized) }.isFailure)
        now += 120_000
        next.protect(next.accept(packet(device.key, body("open"))))
        assertEquals(1, next.checkpoint().getJSONArray("devices").getJSONObject(0).getJSONObject("nonces").length())
    }
}
