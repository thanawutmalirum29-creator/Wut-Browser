package dev.wut.browser.fixtures

import androidx.test.platform.app.InstrumentationRegistry
import java.io.Closeable
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.KeyFactory
import java.security.KeyStore
import java.security.SecureRandom
import java.security.cert.CertificateFactory
import java.security.spec.PKCS8EncodedKeySpec
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONArray
import org.json.JSONObject

/** Only the owned loopback server decrypts application data; the proxy below relays TLS bytes. */
class LocalNetworkFixture(
    private val trusted: Boolean = true,
    private val agent: WebSocketListener? = null,
) : Closeable {
    private val server = MockWebServer()
    val webSocketMessages = AtomicInteger()
    val httpsRequests = AtomicInteger()
    val requestCount: Int get() = server.requestCount
    val port: Int get() = server.port
    val baseUrl: String get() = "https://127.0.0.1:$port"
    val pageUrl: String get() = "$baseUrl/fixture"
    val socketUrl: String get() = "wss://127.0.0.1:$port/socket"

    init {
        server.protocols = listOf(Protocol.HTTP_1_1)
        server.useHttps(serverContext(if (trusted) "trusted" else "untrusted").socketFactory, false)
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (agent != null && request.path == "/v1/agent") {
                    return MockResponse().withWebSocketUpgrade(agent)
                }
                if (request.path?.substringBefore('?') == "/socket") {
                    return MockResponse().withWebSocketUpgrade(object : WebSocketListener() {
                        override fun onMessage(webSocket: WebSocket, text: String) {
                            webSocketMessages.incrementAndGet()
                            webSocket.send("echo:$text")
                        }
                        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                            webSocket.close(code, reason)
                        }
                    })
                }
                httpsRequests.incrementAndGet()
                val response = MockResponse().setHeader("Cache-Control", "no-store")
                    .setHeader("Connection", "close")
                    .setHeader("Access-Control-Allow-Origin", "*")
                return when (request.path?.substringBefore('?')) {
                    "/fixture" -> response.setHeader("Content-Type", "text/html; charset=utf-8").setBody(PAGE)
                    "/probe" -> response.setHeader("Content-Type", "text/plain").setBody("owned-https-response")
                    else -> response.setResponseCode(404).setBody("Owned missing resource")
                }
            }
        }
        server.start(InetAddress.getByName("127.0.0.1"), 0)
    }

    override fun close() { server.shutdown() }

    private fun serverContext(label: String): SSLContext {
        val assets = InstrumentationRegistry.getInstrumentation().context.assets
        val keyBytes = assets.open("network-fixtures/$label-key.der").use { it.readBytes() }
        val privateKey = KeyFactory.getInstance("RSA").generatePrivate(PKCS8EncodedKeySpec(keyBytes))
        val chain = assets.open("network-fixtures/$label-chain.pem").use {
            CertificateFactory.getInstance("X.509").generateCertificates(it).toTypedArray()
        }
        val password = "disposable-test-key".toCharArray()
        val store = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
            load(null, null)
            setKeyEntry("fixture", privateKey, password, chain)
        }
        val managers = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(store, password) }
        return SSLContext.getInstance("TLS").apply { init(managers.keyManagers, null, SecureRandom()) }
    }

    companion object {
        private val PAGE = """
            <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <title>Owned network fixture</title></head><body style="background:#101520;color:#eef;font:16px sans-serif">
            <h1>Owned HTTPS / WSS fixture</h1><p>Local connections only. No player data.</p><output id="result">ready</output>
            <script>
            window.networkDocumentId = crypto.randomUUID();
            window.networkResult = null;
            window.networkFixture = {
              fetch: async (url) => { const r = await fetch(url, {cache:'no-store'}); if (!r.ok) throw Error('http-'+r.status); return await r.text(); },
              socket: (url) => new Promise((resolve,reject) => {
                const ws = new WebSocket(url); const timer=setTimeout(()=>{ws.close();reject(Error('timeout'));},8000);
                ws.onopen=()=>ws.send('owned-wss-message');
                ws.onmessage=e=>{clearTimeout(timer);ws.close(1000,'fixture complete');resolve(e.data);};
                ws.onerror=()=>{clearTimeout(timer);reject(Error('websocket-failed'));};
              }),
              write: async (value) => {
                localStorage.setItem('network-marker',value);
                document.cookie='network-marker='+encodeURIComponent(value)+'; Path=/; Max-Age=86400; Secure; SameSite=Lax';
                const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('network-fixture',1);r.onupgradeneeded=()=>r.result.createObjectStore('markers');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
                await new Promise((resolve,reject)=>{const tx=db.transaction('markers','readwrite');tx.objectStore('markers').put(value,'marker');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();
                await (await caches.open('network-fixture')).put('/owned-marker',new Response(value));
                return await window.networkFixture.read();
              },
              read: async () => {
                const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('network-fixture',1);r.onupgradeneeded=()=>r.result.createObjectStore('markers');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
                const indexed=await new Promise((resolve,reject)=>{const r=db.transaction('markers').objectStore('markers').get('marker');r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error);});db.close();
                const cached=await (await caches.open('network-fixture')).match('/owned-marker');
                return {local:localStorage.getItem('network-marker'),cookie:decodeURIComponent(document.cookie.split('; ').find(v=>v.startsWith('network-marker='))?.split('=').slice(1).join('=')??''),indexed,cache:cached?await cached.text():null};
              },
              missing: () => new Promise(resolve=>{const img=new Image();img.onerror=()=>resolve('resource-error');img.onload=()=>resolve('unexpected-load');img.src='/missing?private-fixture-query=not-for-diagnostics';document.body.appendChild(img);})
            };
            </script></body></html>
        """.trimIndent()
    }
}

enum class ConnectBehavior { FORWARD_ALLOWED_LOOPBACK, REJECT, STALL }

/**
 * A bounded HTTP CONNECT relay. It never resolves or opens a non-loopback destination,
 * logs no headers/payload, and records only authorities, byte counts and a TLS record flag.
 */
class LocalConnectProxy(
    private val allowedPorts: Set<Int> = emptySet(),
    private val behavior: ConnectBehavior = ConnectBehavior.FORWARD_ALLOWED_LOOPBACK,
) : Closeable {
    private val listener = ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"))
    private val workers = Executors.newCachedThreadPool { task -> Thread(task, "Wut-owned-CONNECT-fixture").apply { isDaemon = true } }
    private val closed = AtomicBoolean(false)
    private val sockets = ConcurrentHashMap.newKeySet<Socket>()
    val authorities = CopyOnWriteArrayList<String>()
    val forwardedConnections = AtomicInteger()
    val clientTlsRecords = AtomicInteger()
    val bytesToOrigin = AtomicLong()
    val bytesFromOrigin = AtomicLong()
    val activeClients = AtomicInteger()
    val port: Int get() = listener.localPort

    init {
        workers.execute {
            while (!closed.get()) {
                val client = runCatching { listener.accept() }.getOrNull() ?: break
                sockets.add(client)
                activeClients.incrementAndGet()
                workers.execute { handle(client) }
            }
        }
    }

    private fun handle(client: Socket) {
        var upstream: Socket? = null
        try {
            client.soTimeout = 15_000
            val input = client.getInputStream().buffered()
            val header = java.io.ByteArrayOutputStream()
            var suffix = 0
            while (header.size() < 16_384) {
                val next = input.read()
                if (next < 0) return
                header.write(next)
                suffix = (suffix shl 8) or next
                if (suffix == 0x0d0a0d0a) break
            }
            if (suffix != 0x0d0a0d0a) return
            val first = header.toString(Charsets.US_ASCII.name()).substringBefore("\r\n")
            val authority = Regex("^CONNECT ([a-zA-Z0-9.:-]+) HTTP/1\\.[01]$").matchEntire(first)?.groupValues?.get(1)
                ?: return
            authorities.add(authority)
            if (behavior == ConnectBehavior.STALL) {
                // Read until the diagnostic cancels and closes its transport; never forward.
                // Longer than test deadlines, so a fixture timeout cannot masquerade as cancellation.
                client.soTimeout = 60_000
                while (input.read() >= 0) { }
                return
            }
            val originPort = authority.removePrefix("127.0.0.1:").toIntOrNull()
            if (behavior == ConnectBehavior.REJECT || !authority.startsWith("127.0.0.1:") || originPort !in allowedPorts) {
                client.getOutputStream().write("HTTP/1.1 502 Fixture deliberately rejected tunnel\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII))
                return
            }
            upstream = Socket()
            sockets.add(upstream)
            upstream.connect(java.net.InetSocketAddress(InetAddress.getByName("127.0.0.1"), requireNotNull(originPort)), 3_000)
            upstream.soTimeout = 15_000
            forwardedConnections.incrementAndGet()
            val origin = upstream
            client.getOutputStream().apply {
                write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray(Charsets.US_ASCII)); flush()
            }
            val reverse = workers.submit {
                runCatching { copy(origin.getInputStream(), client.getOutputStream(), bytesFromOrigin) }
                runCatching { client.shutdownOutput() }
            }
            var firstRecord = true
            val prefix = ArrayList<Int>(3)
            val buffer = ByteArray(8192)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                if (firstRecord) {
                    for (index in 0 until minOf(count, 3 - prefix.size)) prefix.add(buffer[index].toInt() and 255)
                    if (prefix.size == 3) {
                        if (prefix[0] == 22 && prefix[1] == 3) clientTlsRecords.incrementAndGet()
                        firstRecord = false
                    }
                }
                origin.getOutputStream().write(buffer, 0, count)
                origin.getOutputStream().flush()
                bytesToOrigin.addAndGet(count.toLong())
            }
            runCatching { origin.shutdownOutput() }
            runCatching { reverse.get(2, java.util.concurrent.TimeUnit.SECONDS) }
        } catch (_: java.io.IOException) {
            // Client cancellation, intentional rejected TLS, and test teardown are expected.
        } finally {
            upstream?.let { sockets.remove(it); runCatching { it.close() } }
            sockets.remove(client)
            runCatching { client.close() }
            activeClients.decrementAndGet()
        }
    }

    private fun copy(input: java.io.InputStream, output: java.io.OutputStream, counter: AtomicLong) {
        val buffer = ByteArray(8192)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) return
            output.write(buffer, 0, count)
            output.flush()
            counter.addAndGet(count.toLong())
        }
    }

    fun evidence(): JSONObject = JSONObject()
        .put("authorities", JSONArray(authorities.toList()))
        .put("forwardedLoopbackConnections", forwardedConnections.get())
        .put("tlsClientRecordPrefixesObserved", clientTlsRecords.get())
        .put("encryptedBytesToOrigin", bytesToOrigin.get()).put("encryptedBytesFromOrigin", bytesFromOrigin.get())
        .put("scope", "CONNECT authority and aggregate encrypted relay counts only; no payload decryption or logging")

    override fun close() {
        closed.set(true)
        runCatching { listener.close() }
        sockets.toList().forEach { runCatching { it.close() } }
        workers.shutdownNow()
    }
}
