package dev.wut.browser.host

import android.app.ActivityManager
import android.content.Context
import android.os.PowerManager
import android.os.SystemClock
import dev.wut.browser.engine.DirectHosts
import dev.wut.browser.engine.DirectIssue
import dev.wut.browser.engine.directIssue
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.*
import okhttp3.*
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONArray
import org.json.JSONObject

internal fun relayEndpoint(context: Context): String? = runCatching {
    val value = context.assets.open("cloud/network.json").bufferedReader().use { JSONObject(it.readText()).optString("relay") }
    value.takeIf { DirectHosts.publicOrigin(it) }
}.getOrNull()

/** No public directory dispatch. Both paths end at the same capability check. */
internal class PrivateHost(
    private val context: Context,
    private val tabs: HostSessions,
    private val grants: PeerGrants = PeerGrants(),
    private val onScreenRequest: () -> Unit = {},
    private val persist: suspend () -> Unit = {},
) : AutoCloseable {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var accepting: Job? = null
    private var registration: Job? = null
    private var refresh: Job? = null
    val healthy get() = accepting?.isActive == true && !listener.isClosed
    private val startedAt = SystemClock.elapsedRealtime()
    private val frames = AtomicLong()
    private var frameSampleAt = startedAt
    private var frameSample = 0L
    private var fps: Double? = null
    private val settings = context.getSharedPreferences("host-owner", Context.MODE_PRIVATE)
    private var name = settings.getString("name", null) ?: "Android · " + grants.id.take(6)
    private val listener = ServerSocket(PeerWire.PORT)
    private val clients = ConcurrentHashMap.newKeySet<Socket>()
    // Bound concurrent untrusted handshakes independently of open games.
    private val handshakes = Semaphore(32)
    private val received = AtomicLong()
    private val sent = AtomicLong()
    private val installedRelay = relayEndpoint(context)
    private var relay = settings.getString("relay",installedRelay)?.takeIf { DirectHosts.publicOrigin(it) }
    private var filteredSocket: WebSocket? = null
    private fun syncRelay() {
        filteredSocket?.let { if (!it.send(grants.relayHandles())) it.cancel() }
    }
    private var routeChange: Job? = null
    private var relayReady = false
    private var invitation: String? = null
    private var checks = 0
    private var lastProblem: DirectIssue? = null
    private val sharing = mutableMapOf<String, AppShare>()
    private val wpLab=WpHostLab(context)
    val shares get() = sharing.values.filter { it.active }
    private var screens: PeerScreens? = null
    fun stopScreens() {
        screens?.stop()
        screens = null
    }

    fun allowScreens(handle: String, endpoint: android.os.Messenger) {
        if (grants.devices[handle]?.paused != false) return
        stopScreens()
        screens = PeerScreens(handle, endpoint)
    }

    fun stopApps(handle: String? = null) {
        wpLab.ownerChanged(handle)
        if (handle != null) sharing.remove(handle)?.stop()
        else {
            sharing.values.forEach { it.stop() }
            sharing.clear()
        }
    }

    /** Temporary full display sharing is only created after the local UI
     * obtains a fresh OS projection grant. It never becomes appApprovals. */
    fun canShareFullDisplay(handle:String)=handle.isNotEmpty()&&grants.devices[handle]?.paused==false
    fun attachFullDisplay(handle:String,windows:AppWindows,feed:AppScreenVideo?,control:Boolean):Boolean {
        if(!canShareFullDisplay(handle)||!windows.fullDisplay||!windows.ready)return false
        stopApps(handle)
        val th=context.resources.configuration.locales[0].language=="th"
        val label=if(th)"หน้าจอโทรศัพท์" else "Phone display"
        val share=AppShare(handle,mapOf(FULL_DISPLAY_KEY to label),control,windows,false,SystemClock::elapsedRealtime,
            tabs=mapOf(FULL_DISPLAY_KEY to PeerWire.token()))
        if(feed!=null&&!share.attachFullVideo(feed)){share.stop();return false}
        sharing[handle]=share
        return true
    }
    fun stopFullDisplay(handle:String?=null) {
        sharing.filter{(k,v)->v.fullDisplay&&(handle==null||handle==k)}.keys.toList().forEach{stopApps(it)}
    }

    fun videoTarget(handle:String):String? =
        sharing[handle]?.takeIf { it.active && grants.devices[handle]?.paused==false }?.videoTarget

    fun attachVideo(handle:String,pkg:String,feed:AppScreenVideo):Boolean {
        if(videoTarget(handle)!=pkg)return false
        return sharing[handle]?.attachVideo(pkg,feed)==true
    }

    fun noteVideoStatus(handle:String,reason:String){sharing[handle]?.noteVideoStatus(reason)}

    fun stopVideo(handle:String?=null){
        if(handle==null)sharing.values.forEach { it.stopVideo() }
        else sharing[handle]?.stopVideo()
    }

    fun stopNative() {
        sharing.filterValues { it.native }.keys.forEach { stopApps(it) }
    }

    fun declineScreen(handle: String) { sharing[handle]?.declineScreen() }

    fun allowNative(handle: String, labels: List<String>, sources: List<android.os.Messenger>, control: Boolean,
                    packages: List<String>, profiles: List<String>, replace: Boolean, revoke: () -> Unit) {
        if (grants.devices[handle]?.paused != false || labels.size !in 1..24 ||
            labels.size != sources.size || labels.size != packages.size || labels.size != profiles.size) return
        // Keep the owner's original tab when switching from a single window.
        // A separate profile always has its own ID. Routing IDs grant no access.
        val routes = packages.indices.map { i ->
            PeerWire.hash("wut-app|${grants.routeKey}|$handle|${packages[i]}|${profiles[i]}")
        }
        if (routes.distinct().size != routes.size) return
        val keys = labels.map { PeerWire.token() }
        val windows = NativeWindow(context, keys.zip(sources).toMap())
        if (!windows.ready) return
        if (handle in grants.appApprovals || sharing[handle]?.active == true) {
            if (!replace) return
            if (handle in grants.appApprovals) revoke()
            if (handle in grants.appApprovals || grants.devices[handle]?.paused != false) return
        }
        stopApps(handle)
        sharing[handle] = AppShare(handle, keys.zip(labels.map { it.take(64) }).toMap(),
            control, windows, false, SystemClock::elapsedRealtime, tabs = keys.zip(routes).toMap(),
            packages = keys.zip(packages).toMap())
    }

    /** Only the private owner receiver can choose apps and grant access. */
    fun allowApps(handle: String, selection: String, control: Boolean, remember: Boolean = false, typing: Boolean = false, wpLab: Boolean = false) {
        if (android.os.Build.VERSION.SDK_INT < 34) return
        if (handle.isEmpty()) {
            if (!remember || !grants.reusable) return
        } else if (grants.devices[handle]?.paused != false) return
        val approved = bindApps(handle,selection,control,remember,control && typing,wpLab=control && wpLab, wpApprovalId=if(control&&wpLab)PeerWire.token()else null) ?: return
        stopApps(handle)
        if (handle.isNotEmpty()) sharing[handle] = approved
        if (remember) grants.appApprovals[handle] = PeerGrants.AppApproval(handle,selection,control,control && typing,approved.wpLabOwnerApproved,approved.wpApprovalId)
        else grants.appApprovals.remove(handle)
        scope.launch { runCatching { persist() } }
    }

    private fun bindApps(handle: String, selection: String, control: Boolean, remembered: Boolean, typing: Boolean, restoring: Boolean = false, wpLab:Boolean=false, wpApprovalId:String?=null): AppShare? {
        if (android.os.Build.VERSION.SDK_INT < 34) return null
        val service = AppWindowService.current ?: return null
        return runCatching {
            val packages = JSONObject(selection)
            require(packages.length() in 1..24)
            val approved = launchableApps(context).filter { (pkg,app) ->
                packages.has(pkg) && packages.getLong(pkg) == app.installed
            }
            require(approved.isNotEmpty() && (restoring || approved.size == packages.length()))
            val windows = service.bindApps(approved, control && typing)
            require(windows.ready)
            AppShare(handle, approved.mapValues { it.value.label },control,windows,remembered,SystemClock::elapsedRealtime,selection,
                // Stable, opaque tab IDs survive a new lease. Never expose a package name or use this ID as authority.
                approved.mapValues { (pkg, app) ->
                    PeerWire.hash("wut-app|${grants.routeKey}|$handle|$pkg|${app.installed}")
                }, typing = control && typing, wpLabApproved=wpLab && control && POOL_PACKAGE in approved && WUT_FLOW_PACKAGE in approved, wpApprovalId=wpApprovalId)
        }.getOrNull()
    }

    private fun listedApps(handle: String): AppShare? {
        sharing[handle]?.takeIf { it.active }?.let { return it }
        if(sharing[handle]?.fullDisplay==true)stopApps(handle)
        val grant = grants.appApprovals[handle] ?: return null
        return bindApps(handle,grant.packages,grant.control,true,grant.typing,restoring = true,wpLab=grant.wpLab,wpApprovalId=grant.wpApprovalId)?.also { sharing[handle] = it }
    }
    private var addresses = emptyList<String>()
    private var lastCpu = android.os.Process.getElapsedCpuTime()
    private var lastSample = SystemClock.elapsedRealtime()
    private var cpu: Long? = null

    suspend fun start() {
        addresses = withContext(Dispatchers.IO) { runCatching { PeerWire.candidates() }.getOrDefault(emptyList()) }
        accepting = scope.launch(Dispatchers.IO) {
            while (isActive) {
                val client = try { listener.accept() } catch (_: Exception) { break }
                if (!handshakes.tryAcquire()) { client.close(); continue }
                clients.add(client)
                launch {
                    val deadline = launch { delay(45_000); runCatching { client.close() } }
                    try {
                        client.use {
                            it.tcpNoDelay = true
                            it.soTimeout = 5000
                            val input = PeerWire.receive(it, PeerWire.REQUEST)
                            val output = handle(input) ?: return@use
                            PeerWire.send(it, output.bytes)
                            sent(output)
                        }
                    } catch (_: Exception) {
                        // Malformed requests receive no session information.
                    } finally { deadline.cancel(); clients.remove(client); handshakes.release() }
                }
            }
        }
        relay?.let { origin -> registration = scope.launch { serveRelay(origin) } }
        if (addresses.isNotEmpty() || relay != null) issue()
    }

    // Android need not change its default data network when tethering starts.
    suspend fun refreshAddresses() {
        val updated = withContext(Dispatchers.IO) { runCatching { PeerWire.candidates() }.getOrNull() } ?: return
        if (updated != addresses) {
            addresses = updated
            invitation = runCatching { grants.refreshInvite(updated, relay != null, relay?.let(PeerWire::hash)) }.getOrNull()
        }
    }

    fun networkChanged() {
        refresh?.cancel()
        refresh = scope.launch {
            delay(750)
            refreshAddresses()
            // Keep current capabilities and live tabs. Never reissue a ticket silently.
            if (relay != null) {
                registration?.cancelAndJoin()
                relay?.let { origin -> registration = scope.launch { serveRelay(origin) } }
            }
        }
    }

    private suspend fun serveRelay(origin: String) {
        val client = OkHttpClient.Builder().dns(DirectHosts.publicDns).retryOnConnectionFailure(false).followRedirects(false).followSslRedirects(false)
            .pingInterval(15, TimeUnit.SECONDS).build()
        var failed = 0
        while (currentCoroutineContext().isActive) {
            val connection = currentCoroutineContext().job
            val started = SystemClock.elapsedRealtime()
            val ended = CompletableDeferred<Unit>()
            val req = Request.Builder().url("$origin/host/" + grants.id)
                .header("Authorization", "Bearer " + grants.routeKey).build()
            val ws = client.newWebSocket(req, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    scope.launch { if (connection.isActive && !ended.isCompleted && relay == origin) relayReady = true }
                }
                override fun onMessage(webSocket: WebSocket, text: String) {
                    if (text != "WUT2/handles" || origin != installedRelay) return
                    scope.launch {
                        if (connection.isActive && !ended.isCompleted && relay == origin) {
                            filteredSocket = webSocket
                            syncRelay()
                        }
                    }
                }
                override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                    if (!connection.isActive || ended.isCompleted || bytes.size !in 76..(PeerWire.REQUEST + 16) || !handshakes.tryAcquire()) return
                    scope.launch(Dispatchers.IO) {
                        try {
                            val answer = handle(bytes.substring(16).toByteArray()) ?: return@launch
                            if (webSocket.send((bytes.substring(0, 16).toByteArray() + answer.bytes).toByteString())) sent(answer)
                        } finally { handshakes.release() }
                    }
                }
                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { ended.complete(Unit) }
                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { ended.complete(Unit) }
            })
            try { ended.await() } finally { filteredSocket = null; relayReady = false; ws.cancel() }
            if (SystemClock.elapsedRealtime() - started >= 60000) failed = 0
            delay(HostBackoff.delayMs(failed++))
        }
    }

    private fun info(handle: String) = tabs.availability().put("id", grants.id).put("name", name).put("status", "Online")
        .put("appShare", sharing[handle]?.takeIf { it.active }?.mode ?:
            grants.appApprovals[handle]?.let { if (it.control) "control" else "view" }
            ?: "off")
        .put("rtc", false).put("gameScreens", true)
        .put("platform", "Android").put("cores", Runtime.getRuntime().availableProcessors())

    private class Reply(val bytes: ByteArray, val receipt: FrameReceipt?)
    private fun sent(reply: Reply) {
        sent.addAndGet(reply.bytes.size.toLong())
        if (reply.receipt?.sent() == true) frames.incrementAndGet()
    }

    private suspend fun handle(input: ByteArray): Reply? {
        received.addAndGet(input.size.toLong())
        val req = try { withContext(Dispatchers.Main) { grants.accept(input) } }
        catch (e: PeerGrants.ClockRejected) {
            withContext(Dispatchers.Main) { lastProblem = DirectIssue.CLOCK }
            val error = JSONObject().put("ok", false).put("error", "clock")
            return Reply(PeerWire.seal(grants.id, e.replyKey, error, input), null)
        } catch (_: Exception) { return null }
        val result = JSONObject()
        val receipt = if (req.body.optString("op") == "frame") FrameReceipt() else null
        try {
            val value = withContext(Dispatchers.Main) {
                val device = req.device
                require(!device.paused && grants.devices[device.handle] === device)
                val body = req.body
                when {
                    req.paired -> {
                        if (!grants.reusable) invitation = null
                        syncRelay()
                        persist()
                        require(grants.devices[device.handle] === device && !device.paused)
                        info(device.handle).put("grant", device.key)
                    }
                    body.getString("op") == "info" -> info(device.handle)
                    body.getString("op") == "gameScreens" -> withTimeout(5000) {
                        (screens ?: throw HostRejection("denied")).execute(req, grants, persist)
                    }
                    body.getString("op") == "sharedApp" -> withTimeout(6000) {
                        val apps = if (body.optString("action") == "list") listedApps(device.handle) else sharing[device.handle]
                        val share=apps ?: throw HostRejection("denied")
                        if(body.optString("action")=="wpLab"){
                            val control=share.wpLabRequest(req,grants)
                            val app=body.getString("app");val lease=body.getString("lease")
                            if(body.optString("labAction")!="status"&& !(body.optString("labAction")=="command"&&body.optString("command") in setOf("getBoard","getPracticeAction","getRecordingStatus"))){
                                grants.protect(req);persist();share.wpLabRequest(req,grants)
                            }
                            wpLab.execute(device.handle,app,body,control,share.wpApprovalId.takeIf{share.wpLabOwnerApproved}){
                                grants.devices[device.handle]===device&&!device.paused&&
                                    sharing[device.handle]===share&&share.wpLabLeaseValid(app,lease)
                            }
                        } else {
                            val result=share.execute(req,grants,persist)
                            if(body.optString("action")=="requestScreen")onScreenRequest()
                            result
                        }
                    }
                    else -> withTimeout(16000) { tabs.executePeer(req, grants, receipt, persist) }
                }
            }
            result.put("ok", true).put("value", value)
        } catch (e: Exception) {
            val code = (e as? HostRejection)?.code ?: when (req.body.optString("op")) {
                "open" -> "open"
                "frame" -> "capture"
                else -> "denied"
            }
            // An unapproved receiver polling for its first game is an expected state.
            if (req.body.optString("op") != "sharedApp" || req.body.optString("action") != "list") {
                withContext(Dispatchers.Main) { lastProblem = HostRejection(code).directIssue() }
            }
            result.put("ok", false).put("error", code)
        }
        return Reply(PeerWire.seal(grants.id, req.key, result, input), receipt.takeIf { result.optBoolean("ok") })
    }

    private fun issue() {
        invitation = runCatching {
            if (grants.reusable) grants.refreshInvite(addresses, relay != null, relay?.let(PeerWire::hash))
            else grants.invite(addresses, relay != null, relay?.let(PeerWire::hash))
        }.getOrNull()
        syncRelay()
    }

    fun manage(action: String?, value: String, done: () -> Unit) {
        when (action) {
            "check" -> scope.launch {
                refreshAddresses()
                checks++
                done()
            }
            "invite" -> scope.launch {
                if (grants.reusable) {
                    stopApps()
                    stopScreens()
                    grants.devices.keys.toList().forEach(tabs::disconnect)
                }
                grants.replaceInvitation()
                issue()
                persist()
                done()
            }
            "relay" -> {
                val approved = value.trim()
                if (approved.isNotEmpty() && !DirectHosts.publicOrigin(approved)) return
                if (!settings.edit().putString("relay",approved).commit()) return
                refresh?.cancel()
                routeChange?.cancel()
                relay = approved.ifEmpty { null }
                relayReady = false
                grants.forgetInvite()
                grants.appApprovals.clear()
                stopApps()
                invitation = null
                routeChange = scope.launch {
                    persist()
                    registration?.cancelAndJoin()
                    ensureActive()
                    relay?.let { origin -> registration = scope.launch { serveRelay(origin) } }
                    done()
                }
            }
            "name" -> value.filterNot { it.isISOControl() || it.category == CharCategory.FORMAT }.trim().take(48).takeIf { it.isNotEmpty() }?.let {
                name = it
                settings.edit().putString("name", it).apply()
            }
            "disconnect", "resume", "revoke" -> grants.devices[value]?.let { device ->
                if (screens?.owner == value) stopScreens()
                stopApps(value)
                device.paused = action != "resume"
                if (device.paused) tabs.disconnect(value)
                if (action == "revoke") {
                    grants.revoke(value)
                    if (grants.reusable) issue()
                }
                syncRelay()
                scope.launch { runCatching { persist() }.onSuccess { done() } }
            }
        }
    }

    fun report(): JSONObject {
        val now = System.currentTimeMillis()
        val elapsed = SystemClock.elapsedRealtime()
        val totalFrames = frames.get()
        if (elapsed - frameSampleAt >= 1500L) {
            fps = (totalFrames - frameSample) * 1000.0 / (elapsed - frameSampleAt)
            frameSampleAt = elapsed
            frameSample = totalFrames
        }
        if (elapsed - lastSample >= 1000L) {
            val current = android.os.Process.getElapsedCpuTime()
            cpu = (current - lastCpu) * 100 / (elapsed - lastSample)
            lastCpu = current
            lastSample = elapsed
        }
        val memory = ActivityManager.MemoryInfo().also { context.getSystemService(ActivityManager::class.java).getMemoryInfo(it) }
        val thermal = if (android.os.Build.VERSION.SDK_INT >= 29) context.getSystemService(PowerManager::class.java).currentThermalStatus else 0
        tabs.load.update(elapsed, cpu, memory.availMem, memory.totalMem, memory.lowMemory, thermal)
        tabs.checkVideo()
        sharing.values.toList().forEach { it.expireVideo() }
        sharing.filterValues{it.fullDisplay&&!it.active}.keys.toList().forEach{stopApps(it)}
        val devices = JSONArray()
        grants.devices.values.forEach { device ->
            devices.put(JSONObject().put("id", device.handle).put("name", device.name)
                .put("paused", device.paused).put("active", !device.paused && now - device.seen in 0..35_000))
        }
        val battery = context.getSystemService(android.os.BatteryManager::class.java)
            .getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY).takeIf { it in 0..100 }
        return tabs.availability().put("name", name).put("devices", devices).put("tabs", tabs.describe())
            .put("appService", android.os.Build.VERSION.SDK_INT >= 34 && AppWindowService.current != null)
            .put("appAccess", JSONObject().apply {
                for (handle in grants.appApprovals.keys + sharing.keys) {
                    val grant = grants.appApprovals[handle]
                    val live = sharing[handle]?.takeIf { it.active }
                    if (live == null && grant == null) continue
                    put(handle, JSONObject().put("ownerSelection", live?.ownerSelection ?: grant?.packages)
                        .put("native", live?.native == true)
                        .put("fullDisplay",live?.fullDisplay==true).put("fullMode",live?.fullMode)
                        .put("screenRequest", live?.screenRequest)
                        .put("typing", live?.typing ?: grant?.typing ?: false)
                        .put("wpLab",live?.wpLabOwnerApproved ?: grant?.wpLab ?: false)
                        .put("requestedApp", live?.requestedApp)
                        .put("videoTarget",live?.videoTarget)
                        .put("videoActive",live?.videoActive==true)
                        .put("videoStatus",live?.videoStatus)
                        .put("appMode", live?.mode ?: if (grant?.control == true) "control" else "view")
                        .put("rememberApps", grant != null))
                }
            })
            .put("battery", battery).put("displays", tabs.count).put("dormant", tabs.resting)
            .put("frames", totalFrames).put("fps", fps).put("upMs", elapsed-startedAt)
            .put("dashboard", tabs.dashboard())
            .put("code", invitation.takeIf { grants.reusable || now < grants.expires }).put("expires", grants.expires)
            .put("reusable",grants.reusable)
            .put("peerId", grants.id).put("relayOrigin",relay.orEmpty())
            .put("checks", checks).put("listening", healthy).put("problem", lastProblem?.name)
            .put("ipv4", addresses.count { ':' !in it }).put("ipv6", addresses.count { ':' in it })
            .put("lan", addresses.isNotEmpty()).put("relay", relayReady)
            .put("public", addresses.any { !PeerWire.address(it).isSiteLocalAddress && !it.startsWith("fc") && !it.startsWith("fd") })
            .put("sent", sent.get()).put("received", received.get()).put("cpu", cpu)
            .put("free", memory.availMem / 1048576).put("total", memory.totalMem / 1048576)
            .put("thermal", thermal)
    }

    fun releaseForRestart() {
        stopScreens()
        stopApps()
        scope.cancel()
        listener.close()
        clients.forEach { runCatching { it.close() } }
        if (!grants.reusable) grants.forgetInvite()
        invitation = null
    }

    override fun close() {
        releaseForRestart()
        grants.forgetInvite()
        grants.appApprovals.clear()
        grants.devices.clear()
    }
}
