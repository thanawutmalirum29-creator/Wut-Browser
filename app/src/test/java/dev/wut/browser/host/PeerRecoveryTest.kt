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

    private class Page(val profile: String, override var url: String,
        private val started: CompletableDeferred<Unit>? = null) : HostPage {
        override val supportsVideo get() = started == null
        override suspend fun ready() { started?.await() }
        override val title = "Owned fixture"
        var closed = false
        var edits = 0
        var captures = 0
        val videos = mutableListOf<Publisher>()
        override fun publisher(plan: VideoPlan) = Publisher(plan).also(videos::add)
        class Publisher(val plan: VideoPlan) : TabPublisher {
            override var closed = false
            override val moving = true
            val result = CompletableDeferred<String>()
            override suspend fun answer(offer: String): String {
                check(!offer.contains("candidate:"))
                return result.await()
            }
            override fun close() { closed = true }
        }
        override suspend fun navigate(url: String) { this.url = url }
        override suspend fun history(op: String) {}
        override suspend fun resize(height: Int, viewport: HostViewport?) {}
        override suspend fun input(command: JSONObject) = JSONObject().put("ok", true).also { edits++ }
        override suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int) = JSONObject().also { captures++ }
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

    @Test fun pairedGuestCanOpenTheSameSiteTwiceEvenWhileSecondProcessStarts() = runBlocking {
        val device = pair()
        val second = UUID.randomUUID().toString()
        val third = UUID.randomUUID().toString()
        val started = CompletableDeferred<Unit>()
        val tabs = HostSessions({ now }, HostMode.GUEST,
            secondGuest = { profile, _, url -> Page(profile, url, started).also(pages::add) }
        ) { profile, _, url -> Page(profile, url).also(pages::add) }
        tabs.videoCapabilities = capable().videoCapabilities
        suspend fun send(data: JSONObject) = tabs.executePeer(grants.accept(packet(device.key, data)), grants) {}
        suspend fun full() {
            val failure = runCatching { send(body("open", third)) }.exceptionOrNull()
            assertEquals("guestFull", (failure as? HostRejection)?.code)
        }
        assertEquals(2, tabs.capacity)
        assertEquals("[15]", send(body("open")).getJSONArray("videoRates").toString())
        assertNull(tabs.tabLimit)
        val opening = async(start = CoroutineStart.UNDISPATCHED) { send(body("open", second)) }
        val retry = async(start = CoroutineStart.UNDISPATCHED) { send(body("open", second)) }
        assertFalse(opening.isCompleted)
        assertEquals(2, tabs.count)
        assertEquals("guestFull", tabs.tabLimit)
        val info = tabs.availability()
        assertFalse(info.getBoolean("unbounded"))
        assertEquals(2, info.getInt("sessions"))
        assertEquals(2, info.getInt("capacity"))
        assertEquals("guestFull", info.getString("tabLimit"))
        full()
        send(body("frame"))
        assertEquals(1, pages.first().captures)
        assertNotEquals(pages.first().profile, pages.last().profile)
        started.complete(Unit)
        assertEquals("[]", opening.await().getJSONArray("videoRates").toString())
        assertEquals(site, retry.await().getString("url"))
        assertTrue(runCatching { send(body("quality", second).put("prepareVideo", 15)) }.isFailure)
        val control = body("control", second).put("seq", 1).put("commands", JSONArray().put(JSONObject()))
        send(control)
        send(control)
        assertEquals(listOf(0, 1), pages.map { it.edits })
        assertEquals(0, send(body("open")).getInt("seq"))
        send(body("close", second))
        assertEquals(1, tabs.capacity)
        full()
        send(body("frame"))
        assertFalse(pages.first().closed)
        assertTrue(pages.last().closed)
        assertEquals(2, pages.size)
        tabs.close()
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
        assertTrue(runCatching { tabs.executePeer(grants.accept(packet(device.key, body("open"))), grants, checkpoint = failure) }
            .exceptionOrNull() is IOException)
        assertTrue(pages.isEmpty())
        tabs.executePeer(grants.accept(packet(device.key, body("open"))), grants) {}
        assertTrue(runCatching {
            tabs.executePeer(grants.accept(packet(device.key, body("navigate").put("url", "$site/next"))), grants, checkpoint = failure)
        }.exceptionOrNull() is IOException)
        assertEquals(site, pages.single().url)
        val saved = tabs.snapshot()
        tabs.releaseForRestart()
        val dormant = sessions()
        dormant.restore(saved, grants.devices.keys)
        assertTrue(runCatching { dormant.executePeer(grants.accept(packet(device.key, body("frame"))), grants, checkpoint = failure) }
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

    @Test fun hiddenDormantReadsKeepProfilesAsleepAcrossTheRecoveryWindow() = runBlocking {
        val device = pair()
        val sibling = pair()
        val siblingId = UUID.randomUUID().toString()
        val tabs = sessions()
        tabs.executePeer(grants.accept(packet(device.key, body("open"))), grants) {}
        tabs.executePeer(grants.accept(packet(sibling.key, body("open", siblingId))), grants) {}
        tabs.executePeer(grants.accept(packet(device.key, body("navigate").put("url", "$site/saved"))), grants) {}
        tabs.executePeer(grants.accept(packet(device.key, body("control").put("seq", 1)
            .put("commands", JSONArray().put(JSONObject().put("op", "insert").put("text", "owned input"))))), grants) {}
        val savedTabs = tabs.snapshot()
        val firstProfile = pages.first().profile
        val siblingProfile = pages.last().profile
        val savedGrants = grants.checkpoint()
        tabs.releaseForRestart()
        now += 1_000
        val next = PeerGrants { now }
        next.restore(savedGrants)
        val restored = sessions()
        restored.restore(savedTabs, next.devices.keys)
        val baseline = restored.snapshot().toString()
        var checkpoints = 0
        restored.persist = { checkpoints++ }
        now++
        // Both flags are required. A visible metadata request, or an image
        // request carrying only suspend, still follows normal recovery policy.
        for (requestBody in listOf(body("frame").put("metadataOnly", true), body("frame").put("suspend", true))) {
            assertEquals("recovering", (runCatching {
                restored.executePeer(next.accept(packet(device.key, requestBody)), next) { checkpoints++ }
            }.exceptionOrNull() as? HostRejection)?.code)
        }
        for (elapsed in listOf(0L, 120_001L)) {
            now += elapsed
            val response = restored.executePeer(next.accept(packet(device.key, body("frame")
                .put("metadataOnly", true).put("suspend", true))), next) { checkpoints++ }
            assertEquals("$site/saved", response.getString("url"))
            assertEquals(1L, response.getLong("seq"))
            assertTrue(response.getBoolean("snapshotV2"))
            assertTrue(response.getBoolean("autoFit"))
            assertTrue(response.getBoolean("touchScroll"))
            assertEquals(720, response.getInt("maxSnapshot"))
            for (field in listOf("title", "data", "hash", "captureMs", "encodeMs")) assertFalse(field, response.has(field))
            assertEquals(0, checkpoints)
            assertEquals(2, pages.size)
            assertEquals(0, pages.sumOf { it.captures })
            assertEquals(0, restored.count)
            assertEquals(2, restored.resting)
            assertEquals(baseline, restored.snapshot().toString())
        }
        restored.persist = {}
        val opened = restored.executePeer(next.accept(packet(device.key, body("open"))), next) {}
        assertEquals(firstProfile, pages.last().profile)
        assertEquals("$site/saved", opened.getString("url"))
        assertEquals(1L, opened.getLong("seq"))
        assertEquals(0, pages.last().edits)
        assertEquals(1, restored.count)
        assertEquals(1, restored.resting)
        assertEquals(siblingProfile, restored.snapshot().getJSONObject(0).getString("profile"))
    }

    @Test fun visibleDormantMetadataStillRestoresAfterItsRecoveryBarrier() = runBlocking {
        val device = pair()
        val tabs = sessions()
        tabs.executePeer(grants.accept(packet(device.key, body("open"))), grants) {}
        val savedTabs = tabs.snapshot()
        val savedGrants = grants.checkpoint()
        tabs.releaseForRestart()
        now++
        val next = PeerGrants { now }
        next.restore(savedGrants)
        val restored = sessions()
        restored.restore(savedTabs, next.devices.keys)
        now += 120_001
        var checkpoints = 0
        val response = restored.executePeer(next.accept(packet(device.key, body("frame").put("metadataOnly", true))), next) {
            checkpoints++
            assertEquals(1, pages.size)
        }
        assertEquals(1, checkpoints)
        assertEquals(2, pages.size)
        assertEquals(pages.first().profile, pages.last().profile)
        assertEquals(1, restored.count)
        assertEquals(0, restored.resting)
        assertEquals("Owned fixture", response.getString("title"))
        assertEquals(0, pages.sumOf { it.captures })
    }

    @Test fun hiddenMetadataCannotBypassOwnerClosePauseRevokeOrServiceStop() = runBlocking {
        val device = pair()
        val sibling = pair()
        val siblingId = UUID.randomUUID().toString()
        val tabs = sessions()
        tabs.executePeer(grants.accept(packet(device.key, body("open"))), grants) {}
        tabs.executePeer(grants.accept(packet(sibling.key, body("open", siblingId))), grants) {}
        val savedTabs = tabs.snapshot()
        val savedGrants = grants.checkpoint()
        tabs.releaseForRestart()
        fun recovered(): Pair<PeerGrants, HostSessions> {
            now++
            val peer = PeerGrants { now }.apply { restore(savedGrants) }
            val table = sessions().apply { restore(savedTabs, peer.devices.keys) }
            now++
            return peer to table
        }
        fun hidden(tab: String = id) = body("frame", tab).put("metadataOnly", true).put("suspend", true)
        suspend fun read(peer: PeerGrants, table: HostSessions, key: String, tab: String = id) =
            table.executePeer(peer.accept(packet(key, hidden(tab))), peer) { error("Hidden read must never write") }
        val (peer, table) = recovered()
        assertEquals("gone", (runCatching { read(peer, table, sibling.key) }.exceptionOrNull() as? HostRejection)?.code)
        assertEquals("gone", (runCatching { read(peer, table, device.key, UUID.randomUUID().toString()) }
            .exceptionOrNull() as? HostRejection)?.code)
        peer.devices.getValue(device.handle).paused = true
        assertEquals("denied", (runCatching { read(peer, table, device.key) }.exceptionOrNull() as? HostRejection)?.code)
        peer.devices.remove(device.handle)
        assertTrue(runCatching { read(peer, table, device.key) }.isFailure)
        assertEquals(site, read(peer, table, sibling.key, siblingId).getString("url"))
        assertEquals(2, table.resting)

        val (closingPeer, closingTable) = recovered()
        closingTable.executePeer(closingPeer.accept(packet(device.key, body("close"))), closingPeer) {}
        assertEquals("gone", (runCatching { read(closingPeer, closingTable, device.key) }.exceptionOrNull() as? HostRejection)?.code)
        assertEquals(site, read(closingPeer, closingTable, sibling.key, siblingId).getString("url"))
        assertEquals(1, closingTable.resting)

        val (stoppedPeer, stoppedTable) = recovered()
        stoppedTable.releaseForRestart()
        assertEquals("gone", (runCatching { read(stoppedPeer, stoppedTable, device.key) }.exceptionOrNull() as? HostRejection)?.code)
        assertEquals(2, pages.size)
        assertEquals(0, pages.sumOf { it.captures })
    }

    private fun capable() = sessions().apply {
        videoCapabilities = HostVideoCapabilities(listOf(
            HostVideoCapabilities.Candidate("VP8") { w, h, fps -> w == 640 && h == 360 && fps == 15 }
        ))
    }

    private fun offer(ticket: String) = body("rtc").put("videoId", ticket).put("offer", JSONObject()
        .put("type", "offer").put("sdp", "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=recvonly\r\n" +
            "a=fingerprint:sha-256 01:02\r\na=candidate:1 1 udp 1 192.168.1.2 60000 typ host\r\n"))

    @Test fun privateVideoRequiresFreshBoundTicketAndStopsOnSuspensionOrGrantLoss() = runBlocking {
        val device = pair()
        val tabs = capable()
        suspend fun send(data: JSONObject) = tabs.executePeer(grants.accept(packet(device.key, data)), grants) {}
        val opened = send(body("open"))
        assertEquals("[15]", opened.getJSONArray("videoRates").toString())
        val page = pages.single()
        assertTrue(runCatching { send(body("quality").put("prepareVideo",30)) }.isFailure)
        suspend fun prepare() = send(body("quality").put("prepareVideo",15)).getString("videoId")
        val first = prepare()
        assertFalse(tabs.snapshot().toString().contains(first))
        assertTrue(runCatching { send(offer("f".repeat(64))) }.isFailure)
        assertTrue(runCatching { send(offer(first).put("token","b".repeat(64))) }.isFailure)
        assertTrue(page.videos.isEmpty())
        val result = async(start = CoroutineStart.UNDISPATCHED) { send(offer(first)) }
        val video = page.videos.single()
        assertEquals(15, video.plan.fps)
        assertEquals(HostViewport(640,360), video.plan.size)
        video.result.complete("owned-answer")
        assertEquals("owned-answer", result.await().getJSONObject("answer").getString("sdp"))
        assertTrue(runCatching { send(offer(first)) }.isFailure)
        val heartbeat = body("frame").put("metadataOnly",true).put("videoId", first)
        assertTrue(send(heartbeat).getBoolean("videoActive"))
        send(heartbeat.put("suspend",true))
        assertTrue(video.closed)
        assertEquals(0,page.captures)
        send(body("frame"))
        assertEquals(1,page.captures)
        assertFalse(page.closed)
        val second = prepare()
        val pending = async(start = CoroutineStart.UNDISPATCHED) { runCatching { send(offer(second)) } }
        val next = page.videos.last()
        assertFalse(next.closed)
        tabs.disconnect(device.handle)
        next.result.complete("late")
        assertTrue(pending.await().isFailure)
        assertTrue(page.closed && next.closed)
        assertEquals(0,page.edits)
    }

    @Test fun ownerPauseExpiryAndThermalPressureReleaseOnlyTheEncoder() = runBlocking {
        val device = pair()
        val tabs = capable()
        suspend fun send(data: JSONObject) = tabs.executePeer(grants.accept(packet(device.key, data)), grants) {}
        send(body("open"))
        val key = tabs.dashboard().getJSONObject(0).getString("key")
        val page = pages.single()
        suspend fun prepare() = send(body("quality").put("prepareVideo",15)).getString("videoId")
        val stale = prepare()
        now += 16_000
        assertTrue(runCatching { send(offer(stale)) }.isFailure)
        assertTrue(page.videos.isEmpty())
        suspend fun start(): Page.Publisher {
            val ticket = prepare()
            val answer = async(start = CoroutineStart.UNDISPATCHED) { send(offer(ticket)) }
            val video = page.videos.last()
            video.result.complete("answer")
            answer.await()
            return video
        }
        val one = start()
        tabs.manage("pauseTab",key)
        assertTrue(one.closed)
        assertTrue(runCatching { prepare() }.isFailure)
        tabs.manage("resumeTab",key)
        val two = start()
        now += 26_000
        tabs.sweep()
        assertTrue(two.closed)
        val three = start()
        tabs.load.update(now, null, 0, 0, true, 0)
        tabs.checkVideo()
        assertTrue(three.closed)
        assertEquals(0,send(body("frame")).getJSONArray("videoRates").length())
        assertEquals(1,page.captures)
        assertFalse(page.closed)
        assertEquals(1,pages.size)
        assertEquals(0,page.edits)
    }

    @Test fun rejectsOtherMediaAndUnpairedVideo() = runBlocking {
        val tabs = capable()
        val open = tabs.execute(body("open").put("session", tabToken))
        assertFalse(open.has("videoRates"))
        assertTrue(runCatching { tabs.execute(offer(tabToken).put("session", tabToken)) }.isFailure)
        val data = offer(tabToken).getJSONObject("offer")
        val original = data.getString("sdp")
        assertFalse(receiverOffer(data).contains("candidate"))
        for (extra in listOf("m=audio 9 RTP/AVP 0","m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
                "a=sendrecv","a=sendonly","m=video 9 RTP/AVP 96","a=bad\u0000value")) {
            assertTrue(runCatching { receiverOffer(data.put("sdp", original + extra + "\r\n")) }.isFailure)
        }
        assertTrue(pages.single().videos.isEmpty())
    }
}
