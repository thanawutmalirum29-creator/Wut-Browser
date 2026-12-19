package dev.wut.browser.fixtures

import androidx.test.platform.app.InstrumentationRegistry
import java.io.Closeable
import java.net.InetAddress
import java.security.KeyFactory
import java.security.KeyStore
import java.security.SecureRandom
import java.security.cert.CertificateFactory
import java.security.spec.PKCS8EncodedKeySpec
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import okhttp3.Protocol
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONArray
import org.json.JSONObject

/** Owned HTTPS origin with actual server-side sessions; no real accounts or external requests. */
class LocalProfileFixture : Closeable {
    private val server = MockWebServer()
    private val sessions = ConcurrentHashMap<String, String>()
    private val observations = CopyOnWriteArrayList<JSONObject>()
    private val sequence = AtomicInteger()
    private val googleRedirects = AtomicInteger()
    val baseUrl: String get() = "https://127.0.0.1:${server.port}"
    val pageUrl: String get() = "$baseUrl/test/profiles/index.html"
    val googleRedirectUrl: String get() = "$baseUrl/test/profiles/google-redirect"
    val googleAuthorizationUrl = "https://accounts.google.com/o/oauth2/v2/auth?state=owned-fixture-only"

    init {
        val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
        val resources = listOf("index.html", "fixture.js", "sw.js", "probe.json").associateWith { name ->
            assets.open("test/profiles/$name").bufferedReader().use { it.readText() }
        }
        server.protocols = listOf(Protocol.HTTP_1_1)
        server.useHttps(tlsContext().socketFactory, false)
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty().substringBefore('?')
                if (path == "/test/profiles/cache-token") {
                    return response(200, UUID.randomUUID().toString()).setHeader("Cache-Control", "private, max-age=180")
                }
                if (path == "/test/profiles/shared.js") {
                    return response(200, """
                        let marker = null
                        onconnect = ({ports:[port]}) => {
                          port.onmessage = ({data}) => { if (data) marker = data; port.postMessage(marker) }
                        }
                    """.trimIndent()).setHeader("Content-Type", "application/javascript")
                }
                if (path == "/test/profiles/google-redirect") {
                    googleRedirects.incrementAndGet()
                    return response(302, "").setHeader("Location", googleAuthorizationUrl)
                }
                if (path.startsWith("/test/profiles/api/")) return auth(request, path.substringAfterLast('/'))
                val name = path.removePrefix("/test/profiles/")
                val body = resources[name]
                if (body == null || path != "/test/profiles/$name") return response(404, "Owned missing resource")
                val mime = when (name.substringAfterLast('.')) {
                    "html" -> "text/html; charset=utf-8"
                    "js" -> "application/javascript; charset=utf-8"
                    else -> "application/json"
                }
                return response(200, body).setHeader("Content-Type", mime)
                    .setHeader("Service-Worker-Allowed", "/test/profiles/")
            }
        }
        server.start(InetAddress.getByName("127.0.0.1"), 0)
    }

    private fun response(code: Int, body: String) = MockResponse().setResponseCode(code).setBody(body)
        .setHeader("Cache-Control", "no-store").setHeader("Content-Type", "application/json")

    private fun token(request: RecordedRequest): String? = request.getHeader("Cookie")
        ?.split(';')?.map(String::trim)?.firstOrNull { it.startsWith("$COOKIE=") }?.substringAfter('=')

    private fun auth(request: RecordedRequest, operation: String): MockResponse {
        val supplied = token(request)
        return when (operation) {
            "login" -> {
                if (request.method != "POST") return response(405, "{}")
                val account = runCatching { JSONObject(request.body.readUtf8()).getString("account") }.getOrNull()
                if (account == null || !Regex("owned-[A-Za-z0-9_-]{1,100}").matches(account)) {
                    return response(400, "{\"error\":\"owned_account_required\"}")
                }
                supplied?.let(sessions::remove)
                val fresh = UUID.randomUUID().toString()
                sessions[fresh] = account
                observe("login", account, true)
                response(200, JSONObject().put("authenticated", true).put("account", account).toString())
                    .setHeader("Set-Cookie", "$COOKIE=$fresh; Path=/test/profiles/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400")
            }
            "whoami" -> {
                if (request.method != "GET") return response(405, "{}")
                val account = supplied?.let(sessions::get)
                observe("whoami", account, account != null)
                response(if (account == null) 401 else 200, JSONObject().put("authenticated", account != null)
                    .put("account", account ?: JSONObject.NULL).toString())
            }
            "logout" -> {
                if (request.method != "POST") return response(405, "{}")
                val revoked = supplied?.let(sessions::remove)
                observe("logout", revoked, revoked != null)
                response(200, JSONObject().put("authenticated", false).put("account", JSONObject.NULL)
                    .put("serverSessionRevoked", revoked != null).toString())
                    .setHeader("Set-Cookie", "$COOKIE=; Path=/test/profiles/; Secure; HttpOnly; SameSite=Lax; Max-Age=0")
            }
            else -> response(404, "{}")
        }
    }

    private fun observe(operation: String, account: String?, accepted: Boolean) {
        observations.add(JSONObject().put("sequence", sequence.incrementAndGet()).put("operation", operation)
            .put("account", account ?: JSONObject.NULL).put("accepted", accepted))
    }

    fun evidence(): JSONObject = JSONObject().put("origin", baseUrl).put("httpsRequests", server.requestCount)
        .put("googleRedirectResponses", googleRedirects.get())
        .put("activeServerSessions", sessions.size).put("events", JSONArray(observations.toList()))
        .put("cookieAttributes", JSONArray(listOf("Secure", "HttpOnly", "SameSite=Lax", "Path=/test/profiles/")))
        .put("scope", "Disposable loopback HTTPS server and synthetic account names; session tokens and Cookie headers are not recorded")

    private fun tlsContext(): SSLContext {
        val assets = InstrumentationRegistry.getInstrumentation().context.assets
        val key = assets.open("network-fixtures/trusted-key.der").use { it.readBytes() }
        val privateKey = KeyFactory.getInstance("RSA").generatePrivate(PKCS8EncodedKeySpec(key))
        val chain = assets.open("network-fixtures/trusted-chain.pem").use {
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

    override fun close() { server.shutdown(); sessions.clear() }

    companion object { private const val COOKIE = "wut-synthetic-session" }
}
