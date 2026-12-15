package dev.wut.browser

import android.content.Context
import android.graphics.BitmapFactory
import android.os.SystemClock
import android.util.Base64
import android.webkit.WebResourceResponse
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import dev.wut.browser.fixtures.LocalNetworkFixture
import dev.wut.browser.host.HostGateway
import dev.wut.browser.host.HostIdentity
import dev.wut.browser.host.HostSessions
import dev.wut.browser.host.HostedWebView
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
                    // No client snapshot yet. Owner-only PixelCopy must work
                    // independently without changing the client resolution.
                    withContext(Dispatchers.Main) {
                        tabs.manage("pauseTab", a)
                        val before = tabs.sentFrames
                        val preview = withTimeout(5_000) {
                            var jpeg: String? = null
                            while (jpeg == null) {
                                delay(50)
                                jpeg = runCatching { tabs.preview(a) }.getOrNull()
                            }
                            jpeg
                        }
                        val local = Base64.decode(preview, Base64.DEFAULT)
                        val thumb = checkNotNull(BitmapFactory.decodeByteArray(local, 0, local.size))
                        assertTrue(thumb.width in 1..240 && thumb.height in 1..160)
                        thumb.recycle()
                        assertEquals(before, tabs.sentFrames)
                        tabs.manage("resumeTab", a)
                    }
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
