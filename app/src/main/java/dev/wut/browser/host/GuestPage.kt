package dev.wut.browser.host

import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.ParcelFileDescriptor
import android.os.Process
import android.system.Os
import android.system.OsConstants
import android.system.StructTimeval
import android.webkit.WebResourceResponse
import androidx.core.os.BundleCompat
import dev.wut.browser.BuildConfig
import java.io.DataInputStream
import java.io.DataOutputStream
import kotlinx.coroutines.*
import org.json.JSONObject

/**
 * A second guest needs its own WebView process on providers without isolated profiles.
 * Only page operations cross this binding. Authorization, tab identity and replay
 * protection stay in HostSessions. Never rebind a lost page to a fresh directory.
 */
internal class GuestPage(
    private val context: Context, profile: String, height: Int, initial: String,
) : HostPage, ServiceConnection {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val connected = CompletableDeferred<Messenger>()
    private var closed = false
    private var revision = 0L
    override val supportsVideo = false
    override var title = ""
        private set
    override var url = initial
        private set

    init {
        if (!context.bindService(Intent(context, GuestPageService::class.java), this, Context.BIND_AUTO_CREATE))
            throw HostRejection("gone")
    }

    private val startup = scope.async {
        withTimeoutOrNull(15_000) {
            call("open", JSONObject().put("profile", profile).put("height", height).put("url", initial))
        } ?: throw HostRejection("gone")
    }

    override fun onServiceConnected(name: ComponentName, binder: IBinder) {
        if (!connected.complete(Messenger(binder))) close()
    }
    override fun onServiceDisconnected(name: ComponentName) = close()
    override fun onBindingDied(name: ComponentName) = close()
    override fun onNullBinding(name: ComponentName) = close()

    override suspend fun ready() {
        if (closed) throw HostRejection("gone")
        try { startup.await() }
        catch (e: CancellationException) {
            currentCoroutineContext().ensureActive()
            throw HostRejection("gone")
        }
    }

    private suspend fun call(op: String, args: JSONObject = JSONObject()): JSONObject {
        if (closed) throw HostRejection("gone")
        val target = connected.await()
        val request = args.put("op", op).toString().toByteArray()
        require(request.size <= PeerWire.REQUEST)
        // A JPEG can exceed Binder's transaction buffer. Each reply has its own
        // bounded socket so a slow frame never holds the input queue or UI thread.
        val reply = try {
            withContext(Dispatchers.IO) {
                val (read, write) = ParcelFileDescriptor.createSocketPair()
                DataInputStream(ParcelFileDescriptor.AutoCloseInputStream(read)).use { input ->
                    write.use {
                        Os.setsockoptTimeval(read.fileDescriptor, OsConstants.SOL_SOCKET,
                            OsConstants.SO_RCVTIMEO, StructTimeval.fromMillis(15_000))
                        target.send(Message.obtain().apply {
                            data.putByteArray("request", request)
                            data.putParcelable("reply", write)
                        })
                    }
                    val size = input.readInt()
                    require(size in 1..PeerWire.RESPONSE)
                    JSONObject(ByteArray(size).also(input::readFully).decodeToString())
                }
            }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { throw HostRejection("gone") }
        if (closed) throw HostRejection("gone")
        if (reply.has("error")) throw HostRejection(reply.getString("error"))
        if (reply.getLong("revision") > revision) {
            revision = reply.getLong("revision")
            title = reply.getString("title")
            url = reply.getString("url")
        }
        return reply.getJSONObject("result")
    }

    override suspend fun navigate(url: String) { call("navigate", JSONObject().put("url", url)) }
    override suspend fun history(op: String) { call(op) }
    override suspend fun resize(height: Int, viewport: HostViewport?) {
        call("resize", JSONObject().put("height", height).put("width", viewport?.width).put("rows", viewport?.height))
    }
    override suspend fun input(command: JSONObject) = call("input", JSONObject().put("command", command))
    override suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int) =
        call("snapshot", JSONObject().put("known", known).put("limit", limit).put("jpeg", jpeg).put("fps", fps))
    override suspend fun thumbnail(): String? {
        ready()
        return call("thumbnail").optString("data").ifEmpty { null }
    }
    override fun wakeDisplay() {
        scope.launch { runCatching { ready(); call("wake") } }
    }
    override fun close() {
        if (closed) return
        closed = true
        scope.cancel()
        context.unbindService(this)
    }
}

/** Bound only while the owner service holds the second tab. No listener or pairing keys. */
class GuestPageService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var tunnel: HostTunnel? = null
    private var page: HostedWebView? = null
    private var revision = 0L
    private var used = false
    private val endpoint = Messenger(Handler(Looper.getMainLooper()) { message ->
        val fd = BundleCompat.getParcelable(message.data, "reply", ParcelFileDescriptor::class.java)
            ?: return@Handler true
        val request = message.data.getByteArray("request")
        if (message.sendingUid != Process.myUid() || request == null || request.size !in 1..PeerWire.REQUEST) {
            fd.close()
            return@Handler true
        }
        scope.launch {
            try {
                DataOutputStream(ParcelFileDescriptor.AutoCloseOutputStream(fd)).use { out ->
                    val response = try {
                        val result = dispatch(JSONObject(request.decodeToString()))
                        val current = checkNotNull(page)
                        JSONObject().put("result", result).put("url", current.url).put("title", current.title.take(160))
                            .put("revision", ++revision)
                    } catch (e: Exception) {
                        JSONObject().put("error", (e as? HostRejection)?.code ?: if (page == null) "gone" else "invalid")
                    }
                    withContext(Dispatchers.IO) {
                        val bytes = response.toString().toByteArray()
                        require(bytes.size <= PeerWire.RESPONSE)
                        out.writeInt(bytes.size)
                        out.write(bytes)
                    }
                }
            } catch (_: Exception) { /* Receiver closed its socket. Never replay an input. */ }
        }.invokeOnCompletion { fd.close() }
        true
    })

    override fun onBind(intent: Intent): IBinder = endpoint.binder

    private suspend fun dispatch(args: JSONObject): JSONObject {
        val op = args.getString("op")
        if (op == "open") {
            check(!used)
            used = true
            HostDirectory.prepare(this, HostMode.GUEST)
            check(HostMode.detect(this) != HostMode.TEXT)
            HostTunnel().also { tunnel = it }.install(this)
            val editor = assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
            page = HostedWebView(this, args.getString("profile"), args.getInt("height"),
                args.getString("url"), editor, guest = true) { target ->
                // Only the opt-in disposable test APK contains this fixed, offline document.
                if (BuildConfig.WUT_NETWORK_FIXTURES && target.startsWith("https://guest.example.test/?"))
                    WebResourceResponse("text/html", "utf-8", assets.open("guest-tab.html"))
                else null
            }
            return JSONObject()
        }
        val current = page ?: throw HostRejection("gone")
        when (op) {
            "navigate" -> current.navigate(args.getString("url"))
            "back", "forward", "reload" -> current.history(op)
            "resize" -> current.resize(args.getInt("height"), if (args.has("width"))
                HostViewport(args.getInt("width"), args.getInt("rows")) else null)
            "input" -> return current.input(args.getJSONObject("command"))
            "snapshot" -> return current.snapshot(args.getString("known"),
                if (args.has("limit")) args.getInt("limit") else null, args.getInt("jpeg"), args.getInt("fps"))
            "thumbnail" -> return JSONObject().put("data", current.thumbnail())
            "wake" -> current.wakeDisplay()
            else -> throw HostRejection("invalid")
        }
        return JSONObject()
    }

    override fun onDestroy() {
        scope.cancel()
        page?.close()
        tunnel?.close()
        super.onDestroy()
        HostDirectory.finishGuest(this)
    }
}
