package dev.wut.browser.host

import android.app.ActivityManager
import android.content.Context
import android.os.SystemClock
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.TimeUnit
import kotlin.math.min
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONObject

/** Private material stays in Android Keystore. Never issue a replacement identity on sign failure. */
internal class HostIdentity {
    private val alias = "dev.wut.browser.host.ed25519"
    private val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    init {
        if (!store.containsAlias(alias)) {
            KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").apply {
                initialize(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
                    .setAlgorithmParameterSpec(ECGenParameterSpec("ed25519"))
                    .setDigests(KeyProperties.DIGEST_NONE).build())
                generateKeyPair()
            }
        }
    }

    val publicKey: String = store.getCertificate(alias).publicKey.encoded.toByteString().hex().also {
        require(it.matches(Regex("302a300506032b6570032100[0-9a-f]{64}")))
    }
    val id: String = MessageDigest.getInstance("SHA-256").digest(publicKey.toByteArray()).toByteString().hex()

    fun sign(origin: String, nonce: String): String {
        require(nonce.matches(Regex("[0-9a-f]{64}")))
        val key = store.getKey(alias, null) as java.security.PrivateKey
        return Signature.getInstance("Ed25519").run {
            initSign(key)
            update("wut-host-v1:$origin:$nonce".toByteArray())
            sign().toByteString().hex()
        }
    }
}

internal class HostGateway(
    context: Context,
    private val identity: HostIdentity,
    private val sessions: HostSessions,
    private val status: (Boolean) -> Unit,
) : AutoCloseable {
    private val activity = context.getSystemService(ActivityManager::class.java)
    private val client = OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false)
        .connectTimeout(8, TimeUnit.SECONDS).pingInterval(12, TimeUnit.SECONDS).build()
    private val registered = mutableSetOf<String>()

    private fun metrics(op: String): JSONObject {
        val memory = ActivityManager.MemoryInfo().also { activity.getMemoryInfo(it) }
        return JSONObject().put("op", op).put("name", "Android · ${identity.id.take(6)}")
            .put("capacity", JSONObject.NULL).put("unbounded", true).put("sessions", sessions.count)
            .put("platform", "Android").put("rtc", false)
            .put("cores", Runtime.getRuntime().availableProcessors())
            .put("totalMiB", memory.totalMem / 1048576).put("freeMiB", memory.availMem / 1048576)
    }

    private class SocketQueue : WebSocketListener() {
        val messages = Channel<String>(32)
        override fun onMessage(webSocket: WebSocket, text: String) {
            if (text.length > 128 * 1024 || !messages.trySend(text).isSuccess) webSocket.cancel()
        }
        override fun onMessage(webSocket: WebSocket, bytes: ByteString) = webSocket.cancel()
        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { messages.close() }
        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { messages.close() }
        suspend fun receive() = JSONObject(messages.receive())
    }

    suspend fun serve(origin: String) = coroutineScope {
        var failures = 0
        while (isActive) {
            try {
                connection(origin) { failures = 0 }
            } catch (e: CancellationException) {
                if (e !is TimeoutCancellationException) throw e
            } catch (_: Exception) {
                // No request bodies, session handles, URLs or socket errors enter device logs.
            } finally {
                registered.remove(origin)
                status(registered.isNotEmpty())
            }
            delay(min(30_000L, 1_000L shl min(5, failures++)))
        }
    }

    private suspend fun connection(origin: String, ready: () -> Unit) = coroutineScope {
        val events = SocketQueue()
        val socket = client.newWebSocket(Request.Builder().url("$origin/v1/agent").build(), events)
        try {
            val registeredMessage = withTimeout(15_000) {
                val challenge = events.receive()
                require(challenge.getString("op") == "challenge")
                val signature = withContext(Dispatchers.IO) { identity.sign(origin, challenge.getString("nonce")) }
                check(socket.send(metrics("hello").put("key", identity.publicKey).put("signature", signature).toString()))
                events.receive()
            }
            require(registeredMessage.getString("op") == "registered" && registeredMessage.getString("id") == identity.id)
            ready()
            registered.add(origin)
            status(true)
            val key = registeredMessage.optString("mediaKey")
            if (key.isNotBlank()) launch {
                try { media(origin, key) } catch (_: Exception) {
                    // Gateway falls back to the authenticated control stream if media closes.
                }
            }
            var acknowledged = SystemClock.elapsedRealtime()
            val heartbeat = launch {
                while (isActive) {
                    delay(10_000L)
                    check(SystemClock.elapsedRealtime() - acknowledged < 30_000)
                    check(socket.send(metrics("heartbeat").toString()))
                }
            }
            try {
                while (isActive) {
                    val task = events.receive()
                    if (task.optString("op") == "heartbeat") acknowledged = SystemClock.elapsedRealtime()
                    else launch { respond(socket, task) }
                }
            } finally { heartbeat.cancel() }
        } finally { socket.cancel() }
    }

    private suspend fun media(origin: String, key: String) = coroutineScope {
        val events = SocketQueue()
        val socket = client.newWebSocket(Request.Builder().url("$origin/v1/media").build(), events)
        try {
            check(socket.send(JSONObject().put("op", "bind").put("id", identity.id).put("mediaKey", key).toString()))
            require(withTimeout(10_000) { events.receive() }.getString("op") == "bound")
            while (isActive) {
                val task = events.receive()
                require(task.optString("op") == "frame")
                launch { respond(socket, task) }
            }
        } finally { socket.cancel() }
    }

    private suspend fun respond(socket: WebSocket, task: JSONObject) {
        val reply = JSONObject().put("op", "result").put("request", task.optString("request").take(64))
        val receipt = if (task.optString("op") == "frame") FrameReceipt() else null
        try {
            val data = withTimeout(15_000) { sessions.execute(task, receipt = receipt) }
            reply.put("ok", true).put("value", data)
        } catch (e: HostRejection) {
            reply.put("ok", false).put("error", e.code)
        } catch (_: TimeoutCancellationException) {
            reply.put("ok", false).put("error", "recovering")
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { reply.put("ok", false).put("error", "invalid") }
        val text = withContext(Dispatchers.Default) { reply.toString() }
        if (socket.queueSize() > 4L * 1024 * 1024 || !socket.send(text)) socket.cancel()
        else if (reply.optBoolean("ok")) receipt?.sent()
    }

    override fun close() {
        client.dispatcher.cancelAll()
        client.connectionPool.evictAll()
    }
}
