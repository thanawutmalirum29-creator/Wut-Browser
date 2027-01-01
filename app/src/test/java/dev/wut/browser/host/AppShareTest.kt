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
        override var independent = false
        var editor: String? = null
        var overlays: List<OverlayStamp> = emptyList()
        var writes = 0
        override suspend fun write(pkg: String, frame: AppImage, text: String): Boolean {
            if (editor == null || editor != frame.editor) return false
            writes++
            return true
        }
        var edge = 0
        var opened = 0
        var pressed = 0
        var delayed: CompletableDeferred<Unit>? = null
        override var ready = true
        override var protectedWindow = false
        override var captureTemporary = false
        var visible = true
        override fun open(pkg: String) { if (!independent) assertEquals("my.app",pkg); opened++ }
        override suspend fun capture(pkg: String, maxEdge: Int): AppImage? {
            edge = maxEdge
            delayed?.await()
            if (!visible || protectedWindow || captureTemporary) return null
            return AppImage(1,120,320,now,"image", editor = editor, overlays = overlays)
        }
        override suspend fun act(pkg: String, frame: AppImage, touch: AppTouch): Boolean {
            if (!independent) assertEquals("my.app",pkg)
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
    @Test fun fullDisplaySnapshotIsTemporaryAndNavigationIsTokenBound()=runBlocking {
        var ended=0;var commands=0;var allowed=true;var opened=0
        val source=object:AppWindows{
            override val fullDisplay=true
            override val fullMode="snapshot"
            override val ready get()=ended==0
            override fun end(){ended++}
            override fun open(pkg:String){opened++}
            override fun videoEligible(pkg:String)=allowed&&pkg==FULL_DISPLAY_KEY&&ready
            override suspend fun capture(pkg:String,maxEdge:Int)=if(allowed)AppImage(1,720,960,now,"jpeg") else null
            override suspend fun act(pkg:String,frame:AppImage,touch:AppTouch):Boolean{commands++;return true}
            override suspend fun navigate(pkg:String,frame:AppImage,kind:String):Boolean{commands++;return true}
        }
        permission=AppShare(device.handle,mapOf(FULL_DISPLAY_KEY to "Phone display"),true,source,false,{now})
        val list=send("list");val row=list.getJSONArray("apps").getJSONObject(0)
        assertTrue(row.getBoolean("fullDisplay"));assertEquals("snapshot",row.getString("fullMode"))
        assertFalse(row.getBoolean("canRequest"));assertFalse(list.toString().contains(FULL_DISPLAY_KEY))
        base.put("app",row.getString("id")).put("lease",list.getString("lease"))
        base.put("stream",send("open").getString("stream"))
        assertEquals(0,opened)
        assertTrue(runCatching{send("requestScreen")}.isFailure)
        base.put("kind","home")
        assertTrue(runCatching{send("navigate")}.isFailure)
        base.put("frame",send("frame").getString("frame"))
        assertTrue(send("navigate").getBoolean("accepted"));assertEquals(1,commands)
        assertTrue(runCatching{send("navigate")}.isFailure)
        // Receiver background/resume opens a new stream under the same local
        // consent, but an old stream must never acquire a fresh frame or input.
        val oldStream=base.getString("stream")
        now+=25_000
        val newStream=send("open").getString("stream")
        assertNotEquals(oldStream,newStream);assertEquals(0,ended)
        base.put("stream",oldStream)
        assertTrue(runCatching{send("frame")}.isFailure)
        base.put("stream",newStream)
        assertTrue(runCatching{send("navigate")}.isFailure)
        base.put("frame",send("frame").getString("frame"))
        assertTrue(send("navigate").getBoolean("accepted"));assertEquals(2,commands)
        now+=500;allowed=false
        assertEquals("display-private",send("frame").getString("reason"))
        assertTrue(runCatching{send("navigate")}.isFailure)
        now+=91_000
        assertFalse(permission.active)
        assertTrue(runCatching{send("open")}.isFailure)
        permission.expireVideo()
        assertEquals(1,ended)
        assertTrue(runCatching{send("list")}.isFailure)
        assertTrue(grants.appApprovals.isEmpty())
    }

    @Test fun screenRequestOnlyNotifiesOwnerAndExpires() = runBlocking {
        open()
        val list = send("list")
        val row = list.getJSONArray("apps").getJSONObject(0)
        assertTrue(row.getBoolean("canRequest"))
        assertTrue(PeerWire.hex.matches(row.getString("group")))
        base.put("pkg", "different.app").put("user", 42)
        assertTrue(send("requestScreen").getBoolean("pending"))
        assertTrue(send("requestScreen").getBoolean("pending"))
        assertEquals("my.app", permission.screenRequest)
        assertEquals(1, windows.opened)
        assertTrue(send("input").getBoolean("accepted"))
        assertFalse(send("list").toString().contains("my.app"))
        now += 300001
        assertNull(permission.screenRequest)
        assertTrue(send("requestScreen").getBoolean("pending"))
        permission.declineScreen()
        assertNull(permission.screenRequest)
        assertTrue(runCatching { send("requestScreen") }.isFailure)
        now += 61000
        assertTrue(runCatching { permission.execute(request("requestScreen"), grants) { device.paused = true } }.isFailure)
        assertNull(permission.screenRequest)
    }

    @Test fun noRequestFromViewOnlyOtherDeviceOrOldLease() = runBlocking {
        permission = share(false)
        select()
        assertTrue(runCatching { send("requestScreen") }.isFailure)
        permission = share()
        assertTrue(runCatching { send("requestScreen") }.isFailure)
        select()
        val other = PeerGrants.Device(PeerWire.token(),"other",now).also { grants.devices[it.handle] = it }
        assertTrue(runCatching { permission.execute(request("requestScreen",other),grants) {} }.isFailure)
        assertNull(permission.screenRequest)
        assertEquals(0, windows.opened)
    }

    @Test fun temporaryCaptureWaitInvalidatesInputWithoutPretendingWindowIsHidden() = runBlocking {
        open()
        now += 550
        windows.captureTemporary = true
        val wait = send("frame")
        assertEquals("wait",wait.getString("state"))
        assertEquals("capture-busy",wait.getString("reason"))
        assertFalse(wait.has("jpeg"))
        assertTrue(runCatching { send("input") }.isFailure)
        now += 550
        windows.protectedWindow = true
        assertEquals("protected",send("frame").getString("reason"))
        now += 550
        windows.protectedWindow = false
        windows.captureTemporary = false
        assertEquals("ready",send("frame").getString("state"))
        assertEquals(1,windows.opened)
    }

    @Test fun fasterCaptureIsNegotiatedAndRateLimitedPerStream() = runBlocking {
        select()
        val opened = send("open")
        assertEquals(3, opened.getInt("maxFps"))
        base.put("stream", opened.getString("stream")).put("fps",3)
        assertEquals("ready",send("frame").getString("state"))
        now += 333
        assertEquals("wait",send("frame").getString("state"))
        now += 1
        assertEquals("ready",send("frame").getString("state"))
        base.put("fps",10)
        assertTrue(runCatching { send("frame") }.isFailure)
        windows.independent=true
        permission=share()
        select()
        val native=send("open")
        assertEquals(10,native.getInt("maxFps"))
        base.put("stream",native.getString("stream")).put("fps",10)
        assertEquals("ready",send("frame").getString("state"))
        now += 99
        assertEquals("wait",send("frame").getString("state"))
        now += 1
        assertEquals("ready",send("frame").getString("state"))
        permission=share()
        select()
        base.put("performanceV2",true)
        val performance=send("open")
        assertEquals(15,performance.getInt("maxFps"))
        assertEquals(720,performance.getInt("maxEdge"))
        base.put("stream",performance.getString("stream")).put("fps",15)
        assertEquals("ready",send("frame").getString("state"))
        now += 66
        assertEquals("wait",send("frame").getString("state"))
        now += 1
        assertEquals("ready",send("frame").getString("state"))
    }

    @Test fun resolutionOnlyChangesTheGrantedFrame() = runBlocking {
        open()
        assertEquals(960,windows.edge)
        now += 550
        base.put("maxEdge",1080)
        assertTrue(runCatching { send("frame") }.isFailure)
        base.put("maxEdge",480)
        val next = send("frame")
        assertEquals(480,windows.edge)
        assertEquals(1,windows.opened)
        base.put("frame",next.getString("frame"))
        assertTrue(send("input").getBoolean("accepted"))
        permission.stop()
        assertTrue(runCatching { send("frame") }.isFailure)
    }
    @Test fun onlyCountLeavesHostAndOldTouchExpiresWhenOverlayOwnerChanges() = runBlocking {
        windows.overlays = (2..8).map { OverlayStamp(it,10,20,40,50,it,"private.overlay") }
        open()
        now += 550
        val current = send("frame")
        assertEquals(7,current.getInt("overlayCount"))
        assertFalse(current.toString().contains("private.overlay"))
        base.put("frame",current.getString("frame"))
        windows.overlays = windows.overlays.map { it.copy(owner="different.app") }
        now += 550
        val fresh = send("frame")
        assertTrue(runCatching { send("input") }.isFailure)
        base.put("frame",fresh.getString("frame"))
        assertTrue(send("input").getBoolean("accepted"))
    }

    @Test fun previousFrameIsNotRetainedAcrossCompanionMovement() = runBlocking {
        windows.overlays = listOf(OverlayStamp(7,10,20,40,50,2))
        open()
        val old = base.getString("frame")
        now += 550
        windows.overlays = listOf(OverlayStamp(7,15,20,45,50,2))
        val next = send("frame").getString("frame")
        base.put("frame", old)
        assertTrue(runCatching { send("input") }.isFailure)
        base.put("frame", next)
        assertTrue(send("input").getBoolean("accepted"))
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
        assertTrue(runCatching { send("frame") }.isFailure)
        assertEquals(1,send("list").getJSONArray("apps").length())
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

    @Test fun onlyFreshMatchingFramesCanActAndEachTouchConsumesBothFrames() = runBlocking {
        open()
        now += 650
        val replacement = send("frame").getString("frame")
        base.put("kind","drag").put("endX",0.92).put("endY",0.21)
        assertTrue(send("input").getBoolean("accepted"))
        base.put("frame",replacement)
        assertTrue(runCatching { send("input") }.isFailure)
        assertEquals(1, windows.pressed)
        now += 600
        base.put("frame",send("frame").getString("frame"))
        windows.visible = false
        now += 600
        assertEquals("hidden",send("frame").getString("state"))
        assertTrue(runCatching { send("input") }.isFailure)
    }

    @Test fun dragCannotExitTheWindowOrForgeItsEndPoint() = runBlocking {
        open()
        base.put("kind","drag").put("endX",0.8)
        assertTrue(runCatching { send("input") }.isFailure)
        for (v in listOf(-0.01,1.0,2.0)) {
            base.put("endY",v)
            assertTrue(runCatching { send("input") }.isFailure)
        }
        base.put("kind","tap").put("x",1.0)
        assertTrue(runCatching { send("input") }.isFailure)
        assertEquals(0,windows.pressed)
    }

    @Test fun idleStreamCanReopenButTemporaryPermissionStillExpires() = runBlocking {
        open()
        send("leave")
        now += 91_000
        open()
        assertEquals(2,windows.opened)
        now += 30*60_000
        assertTrue(runCatching { send("list") }.isFailure)
    }

    @Test fun receiverTextIsBoundToTheLiveEditorAndNeverCheckpointed() = runBlocking {
        val editor = PeerWire.token()
        windows.editor = editor
        open()
        base.put("kind", "text").put("editor", editor).put("text", "ทดสอบ Example")
        assertTrue(send("input").getBoolean("accepted"))
        assertTrue(runCatching { send("input") }.isFailure)
        assertFalse(grants.checkpoint().toString().contains("Example"))
        now += 600
        val next = send("frame")
        assertEquals(editor, next.getString("editor"))
        base.put("frame",next.getString("frame")).put("editor",PeerWire.token())
        assertTrue(runCatching { send("input") }.isFailure)
        base.put("editor",editor).put("text","x".repeat(513))
        assertTrue(runCatching { send("input") }.isFailure)
        windows.editor = null
        base.put("text","x")
        assertFalse(send("input").getBoolean("accepted"))
        windows.editor = editor
        permission = share(false)
        open()
        now += 600
        assertFalse(send("frame").has("editor"))
        base.put("kind","text")
        assertTrue(runCatching { send("input") }.isFailure)
        assertEquals(1,windows.writes)
    }

    @Test fun independentCopiesDoNotReplaceEachOthersStreamOrInput() = runBlocking {
        windows.independent = true
        permission = AppShare(device.handle,mapOf("my.app" to "Game #0","copy" to "Game #1"),true,windows) { now }
        val list = send("list")
        assertTrue(list.getBoolean("independent"))
        base.put("lease",list.getString("lease"))
        val ids = List(2) { list.getJSONArray("apps").getJSONObject(it).getString("id") }
        val streams = ids.map {
            base.put("app",it)
            send("open").getString("stream")
        }
        val frames = ids.mapIndexed { i,id ->
            base.put("app",id).put("stream",streams[i])
            send("frame").getString("frame")
        }
        base.put("x",.2).put("y",.2).put("kind","tap").put("frame",frames.first())
        assertTrue(runCatching { send("input") }.isFailure)
        base.put("frame",frames.last())
        assertTrue(send("input").getBoolean("accepted"))
        send("leave")
        base.put("app",ids.first()).put("stream",streams.first()).put("frame",frames.first())
        assertTrue(send("input").getBoolean("accepted"))
        permission.stop()
        assertTrue(runCatching { send("frame") }.isFailure)
    }
}
