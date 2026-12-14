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
        var edits = 0
        var snapshots = 0
        var closed = false
        val allowCapture = CompletableDeferred<Unit>()
        override fun navigate(url: String) { this.url = url }
        override fun history(op: String) { error("unexpected") }
        override fun resize(height: Int) { this.height = height }
        override fun close() { closed = true }
        override suspend fun input(command: JSONObject): JSONObject {
            check(!closed)
            edits++
            return JSONObject().put("ok", true)
        }
        override suspend fun snapshot(known: String, limit: Int, jpeg: Int): JSONObject {
            snapshots++
            allowCapture.await()
            return JSONObject().put("hash", "new")
        }
    }

    private fun task(op: String, session: String = first) = JSONObject().put("op", op).put("session", session)
        .put("url", site).put("height", 360).put("fps", 1)

    private fun control(seq: Int, value: String = "ไทย") = task("control").put("seq", seq)
        .put("commands", JSONArray().put(JSONObject().put("op", "insert").put("text", value)))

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

    @Test fun rejectsNonHttpsLocalDestinationsAndMixedDnsAnswers() {
        listOf("file:///a", "content://provider/a", "javascript:1", "https://127.0.0.1/",
            "http://example.com", "https://a.local/", "https://a.localhost/", "https://example.com:444/",
            "https://[::1]/", "https://user:pass@example.com/", "https://wut-cloud.invalid/").forEach {
            assertFalse(it, HostEgress.allowed(it))
        }
        assertTrue(HostEgress.allowed(site))
        val address = InetAddress.getByName("1.1.1.1")
        var lookups = 0
        assertEquals(address, HostEgress.resolve("game.example:443", {
            assertEquals("game.example.", it)
            lookups++
            arrayOf(address)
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
}
