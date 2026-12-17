package dev.wut.browser

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Color
import android.os.Build
import android.os.SystemClock
import android.util.Base64
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebResourceResponse
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import dev.wut.browser.fixtures.LocalNetworkFixture
import dev.wut.browser.host.HostGateway
import dev.wut.browser.host.HostMode
import dev.wut.browser.host.HostIdentity
import dev.wut.browser.host.HostRejection
import dev.wut.browser.host.PeerGrants
import dev.wut.browser.host.PeerWire
import dev.wut.browser.host.HostSessions
import dev.wut.browser.host.HostedWebView
import dev.wut.browser.host.HostVideoCapabilities
import dev.wut.browser.host.HostViewport
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.decodeHex
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Real outbound WSS, Keystore, displays, WebView profiles and PixelCopy on the canonical device.
 * The gateway peer and the HTTPS document are owned fixtures. No public DNS or user data. */
@RunWith(AndroidJUnit4::class)
class AndroidHostDeviceTest {
    @Test fun guestTabsKeepSeparateStorageImagesAndTapsAfterReopening() = runBlocking {
        check(BuildConfig.WUT_NETWORK_FIXTURES)
        val context = ApplicationProvider.getApplicationContext<Context>()
        val editor = context.assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
        val site = "https://guest.example.test/?" + UUID.randomUUID()
        val first = "a".repeat(64)
        val second = "b".repeat(64)
        val third = "c".repeat(64)
        val tabs = HostSessions(SystemClock::elapsedRealtime, HostMode.GUEST) { profile, height, url ->
            HostedWebView(context, profile, height, url, editor, HostMode.GUEST) { target ->
                check(target == site)
                WebResourceResponse("text/html", "utf-8", context.assets.open("guest-tab.html"))
            }
        }
        suspend fun send(id: String, op: String, body: JSONObject = JSONObject()) = withContext(Dispatchers.Main) {
            tabs.execute(body.put("op", op).put("session", id))
        }
        fun label(id: String) = id.take(1)
        val slow = InstrumentationRegistry.getArguments()
            .getString("wutSlowAvd") == "true"
        suspend fun picture(id: String, title: String) {
            var frame = JSONObject()
            fun correctPixels(): Boolean {
                if (frame.isNull("data")) return false
                val bytes = Base64.decode(frame.getString("data"), Base64.DEFAULT)
                val image = requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
                try {
                    assertEquals(360, image.height)
                    val pixel = image.getPixel(image.width / 2, image.height / 2)
                    // The fixture switches from green to purple on tap. A JPEG alone
                    // cannot distinguish a working tab from a black or stale surface.
                    return if (title == "tapped") Color.blue(pixel) > Color.green(pixel) + 60
                        else Color.green(pixel) > Color.red(pixel) + 35
                } finally { image.recycle() }
            }
            val ready = withTimeoutOrNull(if (slow) 180_000 else 30_000) {
                do {
                    delay(if (slow) 1000 else 200)
                    frame = send(id, "frame")
                } while (frame.optString("title") != title || !correctPixels())
                true
            }
            check(ready == true) {
                "${label(id)} guest expected $title, matchedTitle=${frame.optString("title") == title}, " +
                    "hasImage=${!frame.isNull("data")}, pending=${frame.optBoolean("framePending")}"
            }
            android.util.Log.i("GuestTest", "${label(id)} guest verified $title and JPEG")
        }
        try {
            for (id in listOf(first, second, third)) {
                android.util.Log.i("GuestTest", "Opening ${label(id)} guest")
                send(id, "open", JSONObject().put("url", site).put("height", 360).put("fps", 1)
                    .put("view", JSONObject().put("width", 360).put("height", 640)))
                picture(id, "fresh")
            }
            val tap = JSONObject().put("op", "game").put("type", "tap").put("x", 0.5).put("y", 0.5)
            val response = send(second, "control", JSONObject().put("seq", 1).put("commands", JSONArray().put(tap)))
            assertTrue(response.getJSONArray("results").getJSONObject(0).getBoolean("ok"))
            picture(second, "tapped")
            send(second, "frame", JSONObject().put("metadataOnly", true).put("suspend", true))
            picture(first, "fresh")
            if (Build.HARDWARE in listOf("ranchu", "goldfish")) {
                val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
                try {
                    device.sleep()
                    assertFalse(device.isScreenOn)
                } finally {
                    device.wakeUp()
                    device.executeShellCommand("wm dismiss-keyguard")
                }
                assertTrue(device.isScreenOn)
                withContext(Dispatchers.Main) { tabs.wakeDisplay() }
            }
            picture(second, "tapped")
            picture(first, "fresh")
            send(second, "reload")
            picture(second, "seen")
            send(second, "close")
            val replacement = "d".repeat(64)
            send(replacement, "open", JSONObject().put("url", site).put("height", 360).put("fps", 1))
            picture(replacement, "fresh")
            picture(third, "fresh")
            picture(first, "fresh")
        } finally { withContext(Dispatchers.Main) { tabs.close() } }
    }

    @Test fun changingHostFramesSurviveActivityBackgroundAndReturn() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val editor = context.assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
        val session = "e".repeat(64)
        val loads = AtomicInteger()
        val site = "https://owned.example.test/"
        val html = """<!doctype html><body><script>
            let i = 0
            setInterval(() => { document.body.style.background = 'hsl('+(++i*47%360)+' 90% 50%)' }, 90)
            document.title = 'moving'
        </script>"""
        val tabs = HostSessions(SystemClock::elapsedRealtime) { profile, height, url ->
            HostedWebView(context, profile, height, url, editor) { target ->
                check(target == site)
                loads.incrementAndGet()
                WebResourceResponse("text/html", "utf-8", html.byteInputStream())
            }
        }
        suspend fun request(op: String, body: JSONObject) = withContext(Dispatchers.Main) {
            tabs.execute(body.put("session", session).put("op", op))
        }
        val result = JSONObject().put("scope", "owned virtual display JPEG, no transport")
        val catalog = withContext(Dispatchers.Default) { HostVideoCapabilities.discover() }
        val mode = catalog.best(HostViewport(640, 360))
        result.put("declaredHardware640x360", mode?.let { "${it.format} at ${it.fps}" } ?: "unconfirmed")
        assertTrue(mode == null || (mode.fps in listOf(15, 30) && mode.format in listOf("H.264", "VP8")))
        var known = ""
        suspend fun measure(name: String, duration: Long) {
            val started = SystemClock.elapsedRealtime()
            var frames = 0
            var attempts = 0
            while (SystemClock.elapsedRealtime() - started < duration) {
                val at = SystemClock.elapsedRealtime()
                val capture = JSONObject().put("fps", 10).put("jpeg", 62).put("height", 360)
                val frame = request("frame", JSONObject().put("known", known).put("capture", capture))
                attempts++
                if (!frame.isNull("data") && frame.optString("title") == "moving") {
                    assertNotEquals(known, frame.getString("hash"))
                    known = frame.getString("hash")
                    frames++
                }
                delay((100 - (SystemClock.elapsedRealtime() - at)).coerceAtLeast(1))
            }
            val elapsed = SystemClock.elapsedRealtime() - started
            result.put(name, JSONObject().put("elapsedMs", elapsed).put("attempts", attempts)
                .put("changed", frames).put("fps", frames * 1000.0 / elapsed))
            context.filesDir.resolve("host-frames.json").writeText(result.toString())
            assertTrue("Expected changing frames: $result", frames >= 2)
        }
        ActivityScenario.launch(MainActivity::class.java).use { activity ->
            activity.awaitSystemEngine()
            try {
                withTimeout(30000) {
                    request("open", JSONObject().put("url", site).put("height", 360).put("fps", 1)
                        .put("view", JSONObject().put("width", 390).put("height", 780)))
                    while (request("frame", JSONObject().put("metadataOnly", true)).optString("title") != "moving") delay(100)
                    measure("foreground", 2000)
                    activity.moveToState(Lifecycle.State.CREATED)
                    assertEquals(Lifecycle.State.CREATED, activity.state)
                    measure("background", 4000)
                    activity.moveToState(Lifecycle.State.RESUMED)
                    measure("returned", 2000)
                    assertEquals(1, loads.get())
                }
            } finally {
                withContext(Dispatchers.Main) { tabs.close() }
            }
        }
    }

    /** Real MediaCodec + private display + WebView on capable devices. Software-only
     * emulators must decline video and still return an image from the same document. */
    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    @Test fun pairedTabVideoOrSameDocumentSnapshot() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val editor = context.assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
        val site = "https://owned.example.test/"
        val loads = AtomicInteger()
        val tabs = HostSessions(SystemClock::elapsedRealtime) { profile, height, url ->
            HostedWebView(context, profile, height, url, editor) { target ->
                check(target == site)
                loads.incrementAndGet()
                val html = """<!doctype html><body><script>
                    let n=0
                    setInterval(()=>document.body.style.background='hsl('+(++n*29%360)+' 90% 50%)',32)
                    document.title = typeof RTCPeerConnection==='undefined' ? 'guarded' : 'unsafe'
                </script>"""
                WebResourceResponse("text/html", "utf-8", html.byteInputStream())
            }
        }
        tabs.videoCapabilities = HostVideoCapabilities.discover()
        val grants = PeerGrants()
        val invite = PeerWire.decode(grants.invite(listOf("192.168.1.5"), false))
        fun packet(key: String, body: JSONObject) = PeerWire.seal(grants.id,key,
            JSONObject().put("at",System.currentTimeMillis()).put("body",body))
        val device = grants.accept(packet(invite.getString("token"),JSONObject().put("op","pair"))).device
        val token = PeerWire.token()
        val id = UUID.randomUUID().toString()
        suspend fun send(op: String, body: JSONObject = JSONObject()) = withContext(Dispatchers.Main) {
            body.put("host",grants.id).put("op",op).put("token",token).put("id",id)
            tabs.executePeer(grants.accept(packet(device.key,body)),grants) {}
        }
        fun settings() = JSONObject().put("fps",1).put("height",360)
            .put("view",JSONObject().put("width",640).put("height",360))
        suspend fun picture() = withTimeout(10_000) {
            var frame: JSONObject
            do {
                delay(80)
                frame = send("frame")
            } while (frame.isNull("data") || frame.optString("title") != "guarded")
            assertEquals(0,frame.getInt("seq"))
        }
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            var receiver: WebView? = null
            try {
                val rates = send("open",settings().put("url",site)).getJSONArray("videoRates")
                picture()
                for (fps in listOf(15,30)) {
                    val allowed = (0 until rates.length()).any { rates.getInt(it) == fps }
                    val prepared = runCatching { send("quality",settings().put("prepareVideo",fps)) }
                    if (!allowed) {
                        assertEquals("unsupported",(prepared.exceptionOrNull() as? HostRejection)?.code)
                        continue
                    }
                    val ticket = prepared.getOrThrow().getString("videoId")
                    scenario.onActivity { activity ->
                        receiver = WebView(activity).also { view ->
                            view.settings.javaScriptEnabled = true
                            view.settings.mediaPlaybackRequiresUserGesture = false
                            activity.addContentView(view,android.widget.FrameLayout.LayoutParams(320,180))
                            view.loadDataWithBaseURL("https://receiver.example.test/", """
                                <!doctype html><video autoplay muted playsinline width="300"></video><script>
                                const v=document.querySelector('video')
                                const pc=new RTCPeerConnection({iceServers:[]})
                                pc.addTransceiver('video',{direction:'recvonly'})
                                pc.ontrack=e=>{v.srcObject=new MediaStream([e.track])}
                                window.count=0
                                function shown(){window.count++;v.requestVideoFrameCallback(shown)}
                                v.requestVideoFrameCallback(shown)
                                pc.setLocalDescription().then(()=>window.offer=pc.localDescription.toJSON())
                                window.answer=sdp=>pc.setRemoteDescription({type:'answer',sdp})
                                </script>""","text/html","utf-8",null)
                        }
                    }
                    suspend fun js(code: String): String = withTimeout(3000) {
                        val result = CompletableDeferred<String>()
                        withContext(Dispatchers.Main) { receiver!!.evaluateJavascript(code) { result.complete(it) } }
                        result.await()
                    }
                    val offer = withTimeout(7000) {
                        var value: String
                        do { delay(50); value = js("window.offer") } while (!value.startsWith("{"))
                        JSONObject(value)
                    }
                    val sdp = send("rtc",JSONObject().put("videoId",ticket).put("offer",offer))
                        .getJSONObject("answer").getString("sdp")
                    js("window.answer(" + JSONObject.quote(sdp) + ");true")
                    withTimeout(10_000) { while (js("window.count").toInt() < 2) delay(100) }
                    val before = js("window.count").toInt()
                    val start = SystemClock.elapsedRealtime()
                    delay(2100)
                    val frames = js("window.count").toInt() - before
                    val elapsed = SystemClock.elapsedRealtime() - start
                    android.util.Log.i("WutTabVideo","Loopback target=$fps frames=$frames elapsedMs=$elapsed")
                    assertTrue(frames >= 3)
                    val stopped = send("frame",JSONObject().put("metadataOnly",true)
                        .put("suspend",true).put("videoId",ticket))
                    assertFalse(stopped.getBoolean("videoActive"))
                    scenario.onActivity {
                        receiver?.let { (it.parent as? ViewGroup)?.removeView(it); it.destroy() }
                        receiver = null
                    }
                    picture()
                }
                picture()
                assertEquals(1,loads.get())
                assertEquals(1,tabs.count)
            } finally {
                withContext(Dispatchers.Main) {
                    receiver?.let { (it.parent as? ViewGroup)?.removeView(it); it.destroy() }
                    tabs.close()
                }
            }
        }
    }

    @Test fun signedAgentControlsTwoPrivateDisplaysAndStopsOnlyTheSelectedSession() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val identity = HostIdentity()
        assertEquals(identity.id, HostIdentity().id)
        val editor = context.assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
        val connected = CompletableDeferred<WebSocket>()
        val messages = Channel<JSONObject>(16)
        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { connected.complete(webSocket) }
            override fun onMessage(webSocket: WebSocket, text: String) { messages.trySend(JSONObject(text)) }
        }
        val profiles = mutableSetOf<String>()
        val documents = AtomicInteger()
        val owned = "https://owned.example.test/"
        val html = """<!doctype html><html><head><meta charset="UTF-8"><title>loading</title></head>
            <body><input id="box"><script>
              (() => {
                const field = document.getElementById('box')
                field.oninput = () => { document.title = field.value }
                const previous = localStorage.getItem('marker')
                localStorage.setItem('marker', 'occupied')
                field.focus()
                document.title = previous || 'fresh'
              })()
            </script></body></html>"""
        val tabs = HostSessions(SystemClock::elapsedRealtime) { profile, height, url ->
            profiles.add(profile)
            HostedWebView(context, profile, height, url, editor) { target ->
                check(target == owned)
                documents.incrementAndGet()
                WebResourceResponse("text/html", "utf-8", 200, "OK", mapOf("Cache-Control" to "no-store"),
                    html.byteInputStream())
            }
        }
        LocalNetworkFixture(agent = listener).use { server ->
            val agent = HostGateway(context, identity, tabs) {}
            val job = launch(Dispatchers.Main) { agent.serve(server.baseUrl) }
            try {
                withTimeout(60_000) {
                    val socket = connected.await()
                    val nonce = UUID.randomUUID().toString().replace("-", "").repeat(2)
                    fun send(data: JSONObject) { check(socket.send(data.toString())) }
                    send(JSONObject().put("op", "challenge").put("nonce", nonce))
                    val hello = messages.receive()
                    assertEquals("hello", hello.getString("op"))
                    assertEquals(identity.publicKey, hello.getString("key"))
                    val key = X509EncodedKeySpec(identity.publicKey.decodeHex().toByteArray())
                    val verifier = Signature.getInstance("Ed25519")
                    verifier.initVerify(KeyFactory.getInstance("Ed25519").generatePublic(key))
                    verifier.update("wut-host-v1:${server.baseUrl}:$nonce".toByteArray())
                    assertTrue(verifier.verify(hello.getString("signature").decodeHex().toByteArray()))
                    send(JSONObject().put("op", "registered").put("id", identity.id))
                    val a = "a".repeat(64)
                    val b = "b".repeat(64)
                    suspend fun request(id: String, op: String, extra: JSONObject = JSONObject()): JSONObject {
                        val request = UUID.randomUUID().toString()
                        send(extra.put("op", op).put("request", request).put("session", id))
                        while (true) {
                            val reply = messages.receive()
                            if (reply.getString("op") == "heartbeat") {
                                send(JSONObject().put("op", "heartbeat"))
                                continue
                            }
                            assertEquals(request, reply.getString("request"))
                            return reply
                        }
                    }
                    suspend fun title(id: String, expected: String) {
                        var last = ""
                        val ready = withTimeoutOrNull(10_000) {
                            do {
                                val response = request(id, "frame", JSONObject().put("metadataOnly", true))
                                assertTrue(response.getBoolean("ok"))
                                last = response.getJSONObject("value").getString("title")
                                if (last != expected) delay(100)
                            } while (last != expected)
                            true
                        }
                        assertTrue("Tab ${id.first()}, documents ${documents.get()}, expected $expected, last $last",
                            ready == true)
                    }
                    for (id in listOf(a, b)) {
                        val open = JSONObject().put("url", owned).put("height", 360).put("fps", 1)
                        assertTrue(request(id, "open", open).getBoolean("ok"))
                        title(id, "fresh")
                    }
                    assertEquals(2, profiles.size)
                    assertEquals(2, documents.get())
                    val text = "ไทย 123"
                    repeat(2) {
                        val commands = JSONArray().put(JSONObject().put("op", "insert").put("text", text))
                        val edit = JSONObject().put("seq", 1).put("commands", commands)
                        assertTrue(request(a, "control", edit).getJSONObject("value")
                            .getJSONArray("results").getJSONObject(0).getBoolean("ok"))
                    }
                    title(a, text)
                    title(b, "fresh")
                    val bytes = Base64.decode(request(a, "frame").getJSONObject("value").getString("data"), Base64.DEFAULT)
                    val image = checkNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
                    assertEquals(360, image.height)
                    image.recycle()
                    val portrait = JSONObject().put("width", 540).put("height", 1080)
                    val fit = JSONObject().put("height", 360).put("fps", 1).put("view", portrait)
                    assertTrue(request(a, "quality", fit).getJSONObject("value").getBoolean("autoFit"))
                    val capture = JSONObject().put("height", 240).put("jpeg", 65).put("fps", 5)
                    val frame = request(a, "frame", JSONObject().put("capture", capture)).getJSONObject("value")
                    val portraitBytes = Base64.decode(frame.getString("data"), Base64.DEFAULT)
                    val screenshot = checkNotNull(BitmapFactory.decodeByteArray(portraitBytes, 0, portraitBytes.size))
                    assertEquals(120, screenshot.width)
                    assertEquals(240, screenshot.height)
                    screenshot.recycle()
                    // Only A sent an image. Wait for the initial sample window and
                    // read both tabs through the authenticated WebSocket fixture.
                    delay(1100)
                    suspend fun metrics(id: String) = request(id, "frame",
                        JSONObject().put("metadataOnly", true)).getJSONObject("value")
                    val rate = metrics(a)
                    assertTrue(rate.getDouble("sentFps") > 0.0)
                    assertEquals(0.0, metrics(b).getDouble("sentFps"), 0.0)
                    assertEquals(0, rate.getInt("snapshotLoad"))
                    title(a, text)
                    assertEquals(2, documents.get())
                    assertFalse(request(a, "navigate", JSONObject().put("url", "https://127.0.0.1/")).getBoolean("ok"))
                    assertTrue(request(a, "close").getBoolean("ok"))
                    assertEquals("gone", request(a, "frame").getString("error"))
                    title(b, "fresh")
                }
            } finally {
                job.cancelAndJoin()
                agent.close()
                withContext(Dispatchers.Main) { tabs.close() }
            }
        }
    }
}
