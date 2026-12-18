package dev.wut.browser.host

import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AppShareTest {
    private var now = 1_800_000_000_000L
    private val grants = PeerGrants { now }
    private val device = PeerGrants.Device(PeerWire.token(),"tablet",now).also { grants.devices[it.handle] = it }
    private val windows = object : AppWindows {
        var opened = 0
        var pressed = 0
        var delayed: CompletableDeferred<Unit>? = null
        override var ready = true
        override var protectedWindow = false
        var visible = true
        override fun open(pkg: String) { assertEquals("my.app",pkg); opened++ }
        override suspend fun capture(pkg: String): AppImage? {
            delayed?.await()
            if (!visible || protectedWindow) return null
            return AppImage(1,120,320,now,"image")
        }
        override fun act(pkg: String, frame: AppImage, x: Double, y: Double, kind: String): Boolean {
            assertEquals("my.app",pkg)
            pressed++
            return true
        }
    }
    private fun share(control: Boolean = true) = AppShare(device.handle,mapOf("my.app" to "Clock"), control, windows) { now }
    private var permission = share()
    private val base = JSONObject().put("host",grants.id).put("op","sharedApp")
    private fun request(action: String, from: PeerGrants.Device = device) = grants.accept(
        PeerWire.seal(grants.id,from.key,JSONObject().put("at",now)
            .put("body",JSONObject(base.toString()).put("action",action))))
    private suspend fun send(action: String) = permission.execute(request(action),grants) {}
    private suspend fun select() {
        val list = send("list")
        assertFalse(list.toString().contains("my.app"))
        base.put("lease",list.getString("lease")).put("app",list.getJSONArray("apps").getJSONObject(0).getString("id"))
    }
    private suspend fun open() {
        select()
        base.put("stream",send("open").getString("stream"))
        base.put("frame",send("frame").getString("frame")).put("x",.45).put("y",.3).put("kind","tap")
    }
    @Test fun separateApprovalAndFrameOwnership() = runBlocking {
        val other = PeerGrants.Device(PeerWire.token(),"other",now).also { grants.devices[it.handle]=it }
        assertTrue(runCatching { permission.execute(request("list",other),grants) {} }.isFailure)
        select()
        base.put("app","my.app")
        assertTrue(runCatching { send("open") }.isFailure)
        open()
        assertEquals(1,windows.opened)
        assertTrue(send("input").getBoolean("accepted"))
        assertTrue(runCatching { send("input") }.isFailure)
        assertEquals(1,windows.pressed)
        send("leave")
        assertTrue(runCatching { send("frame") }.isFailure)
        permission = share()
        assertTrue(runCatching { send("open") }.isFailure)
        assertFalse(grants.checkpoint().toString().contains("my.app"))
    }
    @Test fun noInputAfterExpiryLockOrRevocation() = runBlocking {
        open()
        now += 5000
        assertTrue(runCatching { send("input") }.isFailure)
        now += 90_000
        assertTrue(runCatching { send("list") }.isFailure)
        permission = share()
        open()
        windows.ready = false
        assertTrue(runCatching { send("input") }.isFailure)
        windows.ready = true
        permission = share()
        open()
        assertTrue(runCatching { permission.execute(request("input"),grants) { device.paused = true } }.isFailure)
        assertEquals(0,windows.pressed)
    }
    @Test fun viewOnlyCanResumeAfterOwnerLaunchButProtectedFramesAreNeverShared() = runBlocking {
        permission = share(false)
        windows.visible = false
        select()
        assertNull(permission.requestedApp)
        base.put("stream", send("open").getString("stream"))
        assertEquals("my.app", permission.requestedApp)
        val waiting = send("frame")
        assertEquals("background", waiting.getString("reason"))
        assertFalse(waiting.toString().contains("my.app"))
        assertFalse(waiting.has("jpeg"))
        windows.visible = true
        now += 600
        assertEquals("ready", send("frame").getString("state"))
        windows.protectedWindow = true
        now += 600
        val hidden = send("frame")
        assertEquals("protected", hidden.getString("reason"))
        assertFalse(hidden.has("jpeg"))
        send("leave")
        assertNull(permission.requestedApp)
        assertEquals(0, windows.opened)
        assertEquals(0, windows.pressed)
    }

    @Test fun viewOnlyDoesNotLaunchOrPressAndStopDropsInFlightImage() = runBlocking {
        permission = share(false)
        open()
        assertEquals(0,windows.opened)
        assertTrue(runCatching { send("input") }.isFailure)
        now += 600
        windows.delayed = CompletableDeferred()
        val pending = async(start = CoroutineStart.UNDISPATCHED) { runCatching { send("frame") } }
        permission.stop()
        windows.delayed!!.complete(Unit)
        assertTrue(pending.await().isFailure)
        assertEquals(0,windows.pressed)
    }
}
