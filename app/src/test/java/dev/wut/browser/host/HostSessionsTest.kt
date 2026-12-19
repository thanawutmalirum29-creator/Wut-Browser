package dev.wut.browser.host

import java.net.InetAddress
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class HostSessionsTest {
    private val first = "a".repeat(64)
    private val second = "b".repeat(64)
    private val site = "https://game.example/path"
    private var now = 0L
    private val pages = mutableListOf<Page>()
    private val sessions = HostSessions({ now }) { profile, height, url ->
        Page(profile, height, url).also(pages::add)
    }

    private class Page(val profile: String, var height: Int, override var url: String) : HostPage {
        override val title = "Test"
        override var serverError: Int? = null
        var edits = 0
        var snapshots = 0
        var missingDraw = false
        var wakes = 0
        override fun wakeDisplay() { wakes++ }
        var includeImage = false
        var viewport = HostViewport.display
        var rate = 0
        var closed = false
        val allowCapture = CompletableDeferred<Unit>()
        override suspend fun navigate(url: String) { this.url = url }
        override suspend fun history(op: String) { error("unexpected") }
        override suspend fun resize(height: Int, viewport: HostViewport?) {
            this.height = height
            if (viewport != null) this.viewport = viewport
        }
        override fun close() { closed = true }
        override suspend fun input(command: JSONObject): JSONObject {
            check(!closed)
            edits++
            return JSONObject().put("ok", true)
        }
        override suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int): JSONObject {
            rate = fps
            snapshots++
            if (missingDraw) throw HostRejection("recovering")
            allowCapture.await()
            return JSONObject().put("hash", "new").apply { if (includeImage) put("data","jpeg") }
        }
    }

    private fun task(op: String, session: String = first) = JSONObject().put("op", op).put("session", session)
        .put("url", site).put("height", 360).put("fps", 1)

    private fun control(seq: Int, value: String = "ไทย") = task("control").put("seq", seq)
        .put("commands", JSONArray().put(JSONObject().put("op", "insert").put("text", value)))

    @Test fun presetReachesTheFirstLayoutAndSurvivesRestartWithoutChangingOtherTabs() = runBlocking {
        val owner = "5".repeat(64)
        val id = java.util.UUID.randomUUID().toString()
        val initial = mutableListOf<HostViewport?>()
        fun host() = HostSessions({ now }) { profile, height, url, view ->
            initial.add(view)
            Page(profile, height, url).also { it.allowCapture.complete(Unit); pages.add(it) }
        }
        val tabs = host()
        val game = "https://www.wolvesville.com/?play"
        fun view(w: Int, h: Int) = JSONObject().put("width",w).put("height",h).put("fixed",true)
        val firstOpen = task("open").put("url",game).put("id",id)
        // Reject non-presets even if display scaling would map them to a valid preset.
        assertTrue(runCatching { tabs.execute(firstOpen.put("view",view(800,1440)),owner) }.isFailure)
        assertTrue(initial.isEmpty())
        tabs.execute(firstOpen.put("view",view(400,720)),owner)
        tabs.execute(task("open",second).put("url",game).put("id",java.util.UUID.randomUUID().toString()),owner)
        assertEquals(listOf(HostViewport(400,720),HostViewport.game),initial)
        tabs.execute(task("quality").put("view",view(800,360)),owner)
        assertEquals(HostViewport.game,pages.last().viewport)
        val snapshot = tabs.snapshot()
        tabs.releaseForRestart()
        val restored = host()
        restored.restore(snapshot,setOf(owner))
        assertEquals(2,initial.size)
        restored.execute(task("frame").put("id",id),owner)
        assertEquals(HostViewport(800,360),initial.last())
        assertEquals(HostViewport(800,360),pages.last().viewport)
        restored.close()
    }

    @Test fun reportsServerFailuresOnlyToTheAffectedTabAndClearsThem() = runBlocking {
        sessions.execute(task("open"))
        sessions.execute(task("open", second))
        pages.forEach { it.allowCapture.complete(Unit) }
        pages[1].serverError = 500
        assertFalse(sessions.execute(task("frame")).has("serverError"))
        assertEquals(500, sessions.execute(task("frame", second)).getInt("serverError"))
        assertEquals(500, sessions.execute(task("frame", second).put("metadataOnly", true)).getInt("serverError"))
        pages[1].serverError = 429
        assertEquals(429, sessions.execute(task("frame", second)).getInt("serverError"))
        assertFalse(sessions.execute(task("frame")).has("serverError"))
        for (code in listOf(400, 428, 430, 600, null)) {
            pages[1].serverError = code
            assertFalse(sessions.execute(task("frame", second)).has("serverError"))
        }
    }

    @Test fun onlyExplicitPresetChangesTheGameSize() = runBlocking {
        fun view(w: Int,h: Int) = JSONObject().put("width",w).put("height",h)
        sessions.execute(task("open").put("url","https://www.wolvesville.com/?play").put("view",view(610,500)))
        val page = pages.single()
        assertEquals(HostViewport(360,800),page.viewport)
        sessions.execute(task("quality").put("view",view(800,360)))
        assertEquals(HostViewport.game,page.viewport)
        sessions.execute(task("quality").put("view",view(800,360).put("fixed",true)))
        assertEquals(HostViewport(800,360),page.viewport)
        sessions.execute(task("quality").put("view",view(520,600)).put("height",144))
        assertEquals(HostViewport(800,360),page.viewport)
        assertEquals(HostViewport(324,720),HostViewport.game.image(1080))
    }

    @Test fun allRenderersAdmitNewScreensWithoutAnActivationQuota() = runBlocking {
        for (mode in HostMode.entries) {
            val opened = mutableListOf<Page>()
            val tabs = HostSessions({ now }, mode) { profile, h, url -> Page(profile, h, url).also(opened::add) }
            suspend fun send(op: String, i: Int) = tabs.execute(task(op, i.toString(16).padStart(64, '0')), first)
            repeat(65) { send("open", it) }
            repeat(32) { send("close", it) }
            repeat(32) { send("open", it + 65) }
            val info = tabs.availability()
            assertTrue(info.getBoolean("unbounded"))
            assertTrue(info.isNull("capacity"))
            assertFalse(info.has("tabLimit"))
            assertEquals(65, info.getInt("sessions"))
            assertEquals(97, opened.map { it.profile }.distinct().size)
            assertTrue(opened.take(32).all { it.closed })
            assertTrue(opened.drop(32).none { it.closed })
            tabs.close()
        }
    }

    @Test fun legacyStorageNeverPassesToAnotherReceiverOrAnAnonymousGateway() = runBlocking {
        val tabs = HostSessions({ now }, HostMode.COMPAT) { profile, h, url -> Page(profile, h, url).also(pages::add) }
        suspend fun denied(owner: String) {
            val failure = runCatching { tabs.execute(task("open", second), owner) }.exceptionOrNull()
            assertEquals("denied", (failure as? HostRejection)?.code)
        }
        denied("")
        tabs.execute(task("open"), first)
        denied(second)
        tabs.disconnect(first)
        denied(second)
        tabs.execute(task("open", second), first)
        assertEquals(2, pages.size)
        assertTrue(pages.first().closed)
        tabs.close()
    }

    @Test fun pairedGuestAndCompatResumeAfterDisplayExpiryOnlyForTheSameReceiver() = runBlocking {
        for (mode in listOf(HostMode.COMPAT, HostMode.GUEST)) {
            val opened = mutableListOf<Page>()
            val tabs = HostSessions({ now }, mode) { profile, h, url ->
                Page(profile, h, url).also { it.allowCapture.complete(Unit); opened.add(it) }
            }
            val id = java.util.UUID.randomUUID().toString()
            fun request(op: String) = task(op).put("id", id)
            tabs.execute(request("open"), first)
            tabs.execute(control(1).put("id", id), first)
            now += 180_001
            tabs.sweep()
            assertTrue(opened.single().closed)
            assertEquals(1, tabs.resting)
            val denied = runCatching { tabs.execute(request("frame"), second) }.exceptionOrNull()
            assertEquals("gone", (denied as HostRejection).code)
            tabs.execute(request("frame").put("metadataOnly", true).put("suspend", true), first)
            assertEquals(1, opened.size)
            assertEquals(1L, tabs.execute(request("frame"), first).getLong("seq"))
            assertEquals(2, opened.size)
            assertEquals(opened.first().profile, opened.last().profile)
            assertEquals(0, opened.last().edits)
            assertTrue(runCatching { tabs.execute(control(1).put("id", id), first) }.isFailure)
            tabs.execute(control(2).put("id", id), first)
            assertEquals(1, opened.last().edits)
            tabs.disconnect(first)
            assertEquals(0, tabs.count)
            assertEquals(0, tabs.resting)
            tabs.close()
        }
    }

    @Test fun failedAllocationCanRetryWithoutClosingAnotherTab() = runBlocking {
        var attempt = 0
        val tabs = HostSessions({ now }, HostMode.GUEST) { profile, h, url ->
            if (++attempt == 2) throw HostRejection("open")
            Page(profile, h, url).also(pages::add)
        }
        tabs.execute(task("open"))
        assertTrue(runCatching { tabs.execute(task("open", second)) }.isFailure)
        tabs.execute(task("open", second))
        assertEquals(2, tabs.count)
        assertFalse(pages.first().closed)
        tabs.close()
    }

    @Test fun countsOnlyAcceptedImageWritesOnTheirOwnTabAndExpiresIdleRates() = runBlocking {
        sessions.execute(task("open"))
        sessions.execute(task("open", second))
        pages.forEach { it.allowCapture.complete(Unit) }
        fun rate(index: Int) = sessions.dashboard().getJSONObject(index).getDouble("sentFps")
        suspend fun prepare(request: JSONObject): FrameReceipt {
            val receipt = FrameReceipt()
            sessions.execute(request, receipt = receipt)
            return receipt
        }
        assertTrue(sessions.dashboard().getJSONObject(0).isNull("sentFps"))
        assertFalse(prepare(task("frame")).sent()) // Hash only
        pages[0].includeImage = true
        assertFalse(prepare(task("frame").put("probe",true)).sent())
        assertFalse(prepare(task("frame").put("metadataOnly",true)).sent())
        pages[0].missingDraw = true
        assertFalse(prepare(task("frame")).sent())
        pages[0].missingDraw = false
        prepare(task("frame")) // A dropped reply must not count.
        now = 1000
        assertEquals(0.0, rate(0), 0.0)
        val delivery = prepare(task("frame"))
        assertTrue(delivery.sent())
        assertFalse(delivery.sent())
        assertEquals(1.0, rate(0), 0.0)
        assertEquals(0.0, rate(1), 0.0)
        now = 5000
        val status = sessions.execute(task("frame").put("metadataOnly",true))
        assertEquals(.2, status.getDouble("sentFps"), .001)
        now = 6000
        assertEquals(0.0, rate(0), 0.0)
    }

    @Test fun wakingDuringCaptureKeepsTheSameTabWithoutBusyOrDuplicateInput() = runBlocking {
        sessions.execute(task("open"))
        val page = pages.single()
        val slow = async(start = CoroutineStart.UNDISPATCHED) { sessions.execute(task("frame")) }
        sessions.wakeDisplay()
        assertEquals(1, page.wakes)
        sessions.execute(control(1))
        repeat(3) {
            val pending = sessions.execute(task("frame"))
            assertTrue(pending.getBoolean("framePending"))
            assertTrue(pending.isNull("data"))
            assertEquals(1L, pending.getLong("seq"))
        }
        assertEquals(1, page.snapshots)
        page.allowCapture.complete(Unit)
        slow.await()
        assertEquals("new", sessions.execute(task("frame")).getString("hash"))
        assertSame(page, pages.single())
        assertEquals(1, page.edits)
    }

    @Test fun missedDrawStaysLiveWithoutReopeningOrLosingControls() = runBlocking {
        val opened = sessions.execute(task("open"))
        assertEquals(10, opened.getInt("adaptiveFps"))
        val page = pages.single()
        page.missingDraw = true
        repeat(3) {
            val pending = sessions.execute(task("frame"))
            assertTrue(pending.getBoolean("framePending"))
            assertTrue(pending.isNull("data"))
        }
        sessions.execute(control(1))
        page.missingDraw = false
        page.allowCapture.complete(Unit)
        val fresh = sessions.execute(task("frame"))
        assertEquals(1L, fresh.getLong("seq"))
        assertEquals("new", fresh.getString("hash"))
        assertSame(page, pages.single())
        assertEquals(1, page.edits)
    }

    @Test fun twoProfilesReconnectAndOwnerStopRemainScoped() = runBlocking {
        sessions.execute(task("open"))
        sessions.execute(task("open", second))
        assertEquals(2, pages.size)
        assertNotEquals(pages[0].profile, pages[1].profile)
        sessions.execute(task("navigate").put("url", site + "/next"))
        assertEquals(site + "/next", sessions.execute(task("open")).getString("url"))
        assertEquals(2, pages.size)
        assertEquals(site, pages[1].url)
        for (n in 1..128) sessions.execute(task("open", n.toString(16).padStart(64, '0')))
        assertEquals(130, sessions.count)
        assertEquals(130, pages.map { it.profile }.toSet().size)
        assertEquals("gone", (runCatching { sessions.execute(task("frame", "c".repeat(64))) }
            .exceptionOrNull() as HostRejection).code)
        assertTrue(runCatching { sessions.execute(task("restartMachine")) }.isFailure)
        sessions.execute(task("close"))
        assertTrue(pages[0].closed)
        assertFalse(pages[1].closed)
        assertTrue(runCatching { sessions.execute(task("open")) }.isFailure)
        sessions.close()
        assertTrue(pages[1].closed)
        assertTrue(runCatching { sessions.execute(task("open")) }.isFailure)
    }

    @Test fun stalledCaptureDoesNotDelayControlAndACrossGatewayRetryEditsOnce() = runBlocking {
        sessions.execute(task("open"))
        sessions.execute(task("frame").put("metadataOnly", true))
        assertEquals(0, pages[0].snapshots)
        val capture = async(start = CoroutineStart.UNDISPATCHED) { sessions.execute(task("frame")) }
        assertEquals(1, pages[0].snapshots)
        withTimeout(2_000) {
            val response = sessions.execute(control(1))
            assertTrue(response.getJSONArray("results").getJSONObject(0).getBoolean("ok"))
            assertEquals(response.toString(), sessions.execute(control(1)).toString())
            assertTrue(runCatching { sessions.execute(control(1, "other")) }.isFailure)
            assertTrue(runCatching { sessions.execute(control(3)) }.isFailure)
            assertEquals(1, pages[0].edits)
        }
        pages[0].allowCapture.complete(Unit)
        assertEquals("new", capture.await().getString("hash"))
        now = 180_001L
        sessions.sweep()
        assertTrue(pages[0].closed)
        assertEquals(0, sessions.count)
    }

    @Test fun portraitAndSplitUseTheSamePageAndFrameRateStaysIndependent() = runBlocking {
        fun view(w: Int, h: Int) = JSONObject().put("width", w).put("height", h)
        for (bad in listOf(view(0, 500), view(64, 1500), view(2000, 2000))) {
            assertTrue(runCatching { sessions.execute(task("open").put("view", bad)) }.isFailure)
        }
        assertTrue(pages.isEmpty())
        val opened = sessions.execute(task("open").put("view", view(540, 1080)))
        assertTrue(opened.getBoolean("autoFit") && opened.getBoolean("touchScroll"))
        val page = pages.single()
        assertEquals(HostViewport(360, 720), page.viewport)
        page.allowCapture.complete(Unit)
        val capture = JSONObject().put("height", 240).put("fps", 5).put("jpeg", 65)
        sessions.execute(task("frame").put("capture", capture))
        assertEquals(5, page.rate)
        assertEquals(HostViewport(120, 240), page.viewport.image(240))
        assertTrue(runCatching { sessions.execute(task("frame").put("capture", capture.put("fps", 99))) }.isFailure)
        sessions.execute(task("quality").put("view", view(880, 500)))
        assertEquals(HostViewport(880, 500), page.viewport)
        assertSame(page, pages.single())
    }

    @Test fun rejectsNonHttpsLocalDestinationsAndMixedDnsAnswers() {
        listOf("file:///a", "content://provider/a", "javascript:1", "https://127.0.0.1/",
            "http://example.com", "https://a.local/", "https://a.localhost/", "https://example.com:444/",
            "https://[::1]/", "https://user:pass@example.com/", "https://wut-cloud.invalid/").forEach {
            assertFalse(it, HostEgress.allowed(it))
        }
        assertTrue(HostEgress.allowed(site))
        val address = InetAddress.getByName("1.1.1.1")
        var lookups = 0
        val v6 = InetAddress.getByName("2606:4700:4700::1111")
        val other = InetAddress.getByName("2606:4700:4700::1001")
        assertEquals(listOf(v6, address, other), HostEgress.resolve("game.example:443", {
            assertEquals("game.example.", it)
            lookups++
            arrayOf(v6, other, address, v6)
        }, { false }))
        assertEquals(1, lookups)
        listOf("10.1.2.3", "192.168.0.1", "169.254.169.254", "168.63.129.16", "172.31.255.255",
            "0.0.0.0", "100.64.0.1", "::1", "fd00::1", "fe80::1", "2001:db8::1", "2002::1").forEach {
            assertThrows(IllegalArgumentException::class.java) {
                HostEgress.resolve("game.example:443", { _ -> arrayOf(address, InetAddress.getByName(it)) }, { false })
            }
        }
        assertThrows(IllegalArgumentException::class.java) {
            HostEgress.resolve("game.example:443", { arrayOf(address) }, { true })
        }
        assertThrows(IllegalArgumentException::class.java) {
            HostEgress.resolve("game.example:80", { error("should not resolve") }, { false })
        }
    }

    @Test fun authorizedRestoreIsLazyScopedAndNeverReplaysAControl() = runBlocking {
        val owner = "5".repeat(64)
        val id = java.util.UUID.randomUUID().toString()
        val view = JSONObject().put("width",360).put("height",720)
        sessions.execute(task("open").put("id",id).put("view",view),owner)
        var durable = ""
        sessions.persist = {
            assertEquals(0,pages.single().edits)
            durable = sessions.snapshot().toString()
        }
        sessions.execute(control(1,"private keyboard input").put("id",id),owner)
        assertEquals(1,pages.single().edits)
        assertFalse(durable.contains("private keyboard input"))
        val partition = pages.single().profile
        sessions.releaseForRestart()
        val next = HostSessions({ now }) { profile,h,url ->
            Page(profile,h,url).also(pages::add)
        }
        assertEquals(setOf(partition),next.restore(JSONArray(durable),setOf(owner)))
        assertEquals(0,next.count)
        assertEquals(1,next.resting)
        assertTrue(runCatching { next.execute(task("frame").put("id",id),second) }.isFailure)
        assertTrue(runCatching { next.execute(control(1).put("id",id),owner) }.isFailure)
        assertEquals(1,pages.size)
        val state = next.execute(task("frame").put("id",id).put("metadataOnly",true),owner)
        assertEquals(1L,state.getLong("seq"))
        assertEquals(partition,pages.last().profile)
        assertEquals(HostViewport(360,720),pages.last().viewport)
        assertTrue(runCatching { next.execute(control(1),owner) }.isFailure)
        assertEquals(0,pages.last().edits)
        next.execute(control(2),owner)
        assertEquals(1,pages.last().edits)
        next.disconnect(owner)
        assertEquals(0,next.snapshot().length())
        assertTrue(pages.last().closed)
        val revoked = HostSessions({now}) { _,_,_->error("no access") }
        assertTrue(revoked.restore(JSONArray(durable),emptySet()).isEmpty())
    }

    @Test fun abandonedProfileCannotBeAttachedTwiceOrAsOwnerData() = runBlocking {
        val owner = "6".repeat(64)
        sessions.execute(task("open").put("id",java.util.UUID.randomUUID().toString()),owner)
        val rows = sessions.snapshot()
        val copy = JSONObject(rows.getJSONObject(0).toString()).put("session",second)
        val fresh = HostSessions({now}) { _,_,_->error("no startup load") }
        assertThrows(IllegalArgumentException::class.java) { fresh.restore(rows.put(copy),setOf(owner)) }
        assertEquals(0,fresh.resting)
        assertThrows(IllegalArgumentException::class.java) {
            fresh.restore(JSONArray().put(copy.put("profile","Default")),setOf(owner))
        }
        assertEquals(0,fresh.resting)
    }

    @Test fun closingADormantTabRejectsDelayedReopenAndPreservesItsSibling() = runBlocking {
        val owner = "5".repeat(64)
        val otherOwner = "6".repeat(64)
        val id = java.util.UUID.randomUUID().toString()
        val otherId = java.util.UUID.randomUUID().toString()
        sessions.execute(task("open").put("id", id), owner)
        sessions.execute(task("open", second).put("id", otherId), otherOwner)
        val saved = sessions.snapshot()
        val siblingProfile = pages.last().profile
        sessions.releaseForRestart()
        val restored = HostSessions({ now }) { profile, h, url ->
            Page(profile, h, url).also(pages::add)
        }
        val retired = mutableListOf<String>()
        restored.retireDormant = { retired.add(it) }
        restored.restore(saved, setOf(owner, otherOwner))
        assertEquals(2, restored.resting)
        assertTrue(runCatching { restored.execute(task("close").put("id", id), otherOwner) }.isFailure)
        assertEquals(2, restored.resting)
        var durable = JSONArray()
        restored.persist = {
            durable = restored.snapshot()
            // Closing a saved tab must not recreate its WebView, including
            // while the encrypted checkpoint is still being written.
            assertEquals(2, pages.size)
            val replay = runCatching { restored.execute(task("open").put("id", id), owner) }
            assertEquals("gone", (replay.exceptionOrNull() as? HostRejection)?.code)
        }
        assertTrue(retired.isEmpty())
        restored.execute(task("close").put("id", id), owner)
        assertEquals(listOf(pages.first().profile), retired)
        assertEquals(1, restored.resting)
        assertEquals(second, durable.getJSONObject(0).getString("session"))
        for (op in listOf("open", "frame")) {
            val replay = runCatching { restored.execute(task(op).put("id", id), owner) }
            assertEquals("gone", (replay.exceptionOrNull() as? HostRejection)?.code)
        }
        assertEquals(2, pages.size)
        restored.persist = {}
        restored.execute(task("frame", second).put("id", otherId).put("metadataOnly", true), otherOwner)
        assertEquals(siblingProfile, pages.last().profile)
        restored.execute(control(1).put("session", second).put("id", otherId), otherOwner)
        assertEquals(1, pages.last().edits)
        assertFalse(pages.last().closed)
    }

    @Test fun ownerPauseAndClosingOneDisplayDoNotAffectOtherPages() = runBlocking {
        sessions.execute(task("open"))
        sessions.execute(task("open",second))
        sessions.manage("pauseTab",first)
        val result = sessions.execute(task("frame"))
        assertFalse(result.has("data"))
        assertEquals(0,pages.first().snapshots)
        sessions.manage("stopTab",first)
        assertTrue(pages.first().closed)
        assertFalse(pages.last().closed)
        assertEquals(1,sessions.count)
    }
}
