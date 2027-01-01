package dev.wut.browser.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.SystemClock
import android.os.PowerManager
import android.net.ConnectivityManager
import android.net.Network
import dev.wut.browser.data.SessionStore
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import androidx.core.content.ContextCompat
import androidx.webkit.ProfileStore
import dev.wut.browser.host.HostOwner.Companion.CHANNEL
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import dev.wut.browser.MainActivity
import dev.wut.browser.R
import kotlinx.coroutines.*

internal suspend fun HostTunnel.install(context: Context) {
    val config = ProxyConfig.Builder().addProxyRule(proxy).removeImplicitRules().build()
    val applied = CompletableDeferred<Unit>()
    ProxyController.getInstance().setProxyOverride(config, ContextCompat.getMainExecutor(context)) { applied.complete(Unit) }
    withTimeout(10_000) { applied.await() }
}

/** Private, owner-initiated foreground work. Only a local stop action can end the service. */
class CloudHostService : Service() {
    companion object {
        const val QUERY = "dev.wut.browser.host.QUERY"

        // A package-scoped ordered request reaches only an already running
        // service. Never start a host or pass credentials to the UI process.
        internal suspend fun saveBeforeInstall(context: Context): Boolean {
            val result = CompletableDeferred<Boolean>()
            val request = Intent(QUERY).setPackage(context.packageName).putExtra("op", "saveForUpdate")
            context.sendOrderedBroadcast(request, null, object : BroadcastReceiver() {
                override fun onReceive(context: Context, intent: Intent) {
                    result.complete(resultCode == android.app.Activity.RESULT_OK)
                }
            }, null, android.app.Activity.RESULT_OK, null, null)
            return withTimeoutOrNull(8_000) { result.await() } == true
        }
        const val PREVIEW = "dev.wut.browser.host.PREVIEW"
        const val STATUS = "dev.wut.browser.host.STATUS"
        const val START = "dev.wut.browser.host.START"
        const val BOOT = "dev.wut.browser.host.BOOT"
        const val STOP = "dev.wut.browser.host.STOP"
        private const val STOP_APPS = "dev.wut.browser.host.STOP_APPS"
        private const val NOTICE = 1701
        const val MODE = "hostMode"
    }

    private var mode = HostMode.FULL
    private val recoverable get() = Build.VERSION.SDK_INT >= 33 && mode == HostMode.FULL
    private val restart get() = if (recoverable) START_STICKY else START_NOT_STICKY
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var tunnel: HostTunnel? = null
    private var sessions: HostSessions? = null
    private var peer: PrivateHost? = null
    private var state = "off"
    private var listenFailed = false
    private val owner by lazy { HostOwner(this) }
    private val store by lazy { SessionStore(applicationContext) }
    private val power by lazy { getSystemService(PowerManager::class.java) }
    private val network by lazy { getSystemService(ConnectivityManager::class.java) }
    private val writeLock = Mutex()
    private var grants = PeerGrants()
    private var reusableStart = false
    private var wake: PowerManager.WakeLock? = null
    private var terminating = false
    private var videoRun=0
    private var videoOn=false
    private var lastSaved: String? = null
    private var lastNotice: String? = null
    private var observingNetwork = false
    private val connectivity = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = changed()
        override fun onLost(network: Network) = changed()
        private fun changed() { scope.launch { peer?.networkChanged() } }
    }
    private val observer = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) {
                peer?.stopScreens()
                peer?.stopApps()
                report()
                return
            }
            if (intent.action == Intent.ACTION_SCREEN_ON || intent.action == Intent.ACTION_USER_PRESENT) {
                if (!terminating) sessions?.wakeDisplay()
                return
            }
            val op = intent.getStringExtra("op")
            val value = intent.getStringExtra("value").orEmpty()
            if (terminating) return
            when (op) {
                "saveForUpdate" -> {
                    if (!isOrderedBroadcast || !recoverable) return
                    val pending = goAsync()
                    scope.launch {
                        var saved = false
                        try {
                            val tabs = sessions ?: return@launch
                            val snapshot = tabs.snapshot()
                            val profiles = ProfileStore.getInstance()
                            val cookies = (0 until snapshot.length()).mapNotNull { i ->
                                profiles.getProfile(snapshot.getJSONObject(i).getString("profile"))?.cookieManager
                            }
                            withContext(Dispatchers.IO) { cookies.forEach { it.flush() } }
                            checkpoint()
                            saved = !terminating && sessions === tabs && owner.activation != null
                        } catch (e: CancellationException) { throw e }
                        catch (_: Exception) { /* Leave the current installation in place. */ }
                        finally {
                            pending.resultCode = if (saved) android.app.Activity.RESULT_OK else android.app.Activity.RESULT_CANCELED
                            pending.finish()
                        }
                    }
                    return
                }
                "stopNative" -> peer?.stopNative()
                "declineScreen" -> peer?.declineScreen(value)
                "nativeView" -> {
                    @Suppress("DEPRECATION")
                    val sources = intent.getParcelableArrayListExtra<android.os.Messenger>("views")
                    if (sources != null) peer?.allowNative(value, intent.getStringArrayListExtra("labels").orEmpty(),
                        sources, intent.getBooleanExtra("control", false),
                        intent.getStringArrayListExtra("packages").orEmpty(),
                        intent.getStringArrayListExtra("profiles").orEmpty(),
                        intent.getBooleanExtra("replace", false)) { revokeApps(value) }
                }
                "shareGames" -> {
                    @Suppress("DEPRECATION")
                    val endpoint = intent.getParcelableExtra<android.os.Messenger>("games")
                    if (endpoint != null) peer?.allowScreens(value, endpoint)
                }
                "stopGames" -> peer?.stopScreens()
                "shareApps" -> peer?.allowApps(value,intent.getStringExtra("apps").orEmpty(),
                    intent.getBooleanExtra("control",false), intent.getBooleanExtra("remember",false),
                    intent.getBooleanExtra("typing",false), intent.getBooleanExtra("wpLab",false))
                "stopApps" -> revokeApps(value)
                "stopAppVideo" -> peer?.stopVideo(value)
                "startAppVideo" -> startAppVideo(value,intent)
                "startFullDisplay" -> startFullDisplay(value,intent)
                "stopFullDisplay" -> peer?.stopFullDisplay(value)
                "invite" -> {
                    val host = peer ?: return
                    if (runCatching { owner.resetPending = true }.isFailure) { stopByOwner(); return }
                    host.manage(op,value) { owner.resetPending = false; report() }
                }
                "boot" -> if (recoverable) owner.option(op, value == "true")
                "wake" -> owner.option(op, value == "true")
                "stopTab", "pauseTab", "resumeTab" -> {
                    sessions?.manage(op,value)
                    scope.launch { runCatching { checkpoint() } }
                }
                "preview" -> {
                    scope.launch {
                        val image = runCatching { withTimeout(2000) { sessions?.preview(value) } }.getOrNull()
                        if (!terminating && image != null) sendBroadcast(Intent(PREVIEW).setPackage(packageName)
                            .putExtra("key",value).putExtra("jpeg",image))
                    }
                    return
                }
                "revoke", "disconnect" -> {
                    if (grants.devices.containsKey(value)) {
                        if (!owner.recordRestriction(value, op)) { stopByOwner(); return }
                        peer?.manage(op,value) { owner.recorded(value,op); report() }
                    }
                }
                else -> peer?.manage(op,value,::report)
            }
            updatePower()
            report()
        }
    }

    override fun onCreate() {
        super.onCreate()
        ContextCompat.registerReceiver(this, observer, IntentFilter(QUERY).apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_USER_PRESENT)
        }, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP_APPS) {
            revokeApps()
            if (state == "off") { stopSelf(); return START_NOT_STICKY }
            report()
            return restart
        }
        if (intent?.action == STOP || !owner.notifications) {
            stopByOwner()
            return START_NOT_STICKY
        }
        // Older hosts start only with the owner's switch. Do not re-arm after eviction.
        if (state != "off") return restart
        when (intent?.action) {
            START -> {
                reusableStart = intent.getBooleanExtra("reusable",false)
                mode = HostMode.entries.firstOrNull { it.name == intent.getStringExtra(MODE) } ?: HostMode.FULL
                runCatching { owner.start(recoverable) }.getOrElse { stopSelf(); return START_NOT_STICKY }
            }
            BOOT, null -> if (!owner.automatic(intent?.action == BOOT)) {
                stopSelf()
                return START_NOT_STICKY
            }
            else -> { stopSelf(); return START_NOT_STICKY }
        }
        state = "connecting"
        val notice = notification()
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTICE, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(NOTICE, notice)
        report()
        try {
            if (mode != HostMode.TEXT) {
                HostDirectory.prepare(this, mode)
                check(HostMode.detect(this) == mode)
            }
            network.registerDefaultNetworkCallback(connectivity)
            observingNetwork = true
            scope.launch {
                try { startHost() }
                catch (e: CancellationException) {
                    if (e is TimeoutCancellationException) failed() else throw e
                } catch (_: Exception) { failed() }
            }
        } catch (_: Exception) {
            failed()
            return START_NOT_STICKY
        }
        return restart
    }

    /** A fresh Android OS consent returned to our local owner Activity.
     * Never accept projection grants through peer RPC or restore them from disk.
     */
    private fun startAppVideo(handle:String,request:Intent){
        if(Build.VERSION.SDK_INT<34 || terminating || state!="ready" || !owner.notifications)return
        val host=peer?:return
        val pkg=host.videoTarget(handle)?:return
        // Match the locally confirmed game/receiver; reject stale UI choices.
        if(pkg!=request.getStringExtra("videoPackage"))return
        @Suppress("DEPRECATION")
        val consent=request.getParcelableExtra<Intent>("projectionGrant")?:return
        val edge=request.getIntExtra("videoEdge",1280)
        val fps=request.getIntExtra("videoFps",60)
        if(edge !in listOf(640,960,1280,1920)||fps !in listOf(15,30,60))return
        host.stopFullDisplay()
        host.stopVideo()
        val run=++videoRun
        try{
            startForeground(NOTICE,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            videoOn=true
            val projection=checkNotNull(getSystemService(android.media.projection.MediaProjectionManager::class.java)
                .getMediaProjection(android.app.Activity.RESULT_OK,consent))
            try{
                val metrics=android.util.DisplayMetrics()
                @Suppress("DEPRECATION")
                getSystemService(android.hardware.display.DisplayManager::class.java)
                    .getDisplay(android.view.Display.DEFAULT_DISPLAY).getRealMetrics(metrics)
                val feed=AppScreenVideo(projection,metrics.widthPixels,metrics.heightPixels,metrics.densityDpi,edge,fps){reason->
                    if(videoRun==run){
                        host.noteVideoStatus(handle,reason)
                        videoOn=false
                        if(!terminating&&state!="off")runCatching{
                            startForeground(NOTICE,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
                        }
                        report()
                    }
                }
                if(!host.attachVideo(handle,pkg,feed)){feed.close();host.noteVideoStatus(handle,"receiver-reopened")}
            }catch(e:Exception){runCatching{projection.stop()};throw e}
        }catch(_:Exception){
            videoOn=false
            host.noteVideoStatus(handle,"encoder-start")
            if(!terminating)runCatching{startForeground(NOTICE,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)}
        }
        report()
    }

    /** Owner-only command following a local MediaProjection consent. Never
     * persist the grant or accept a peer-provided projection intent. */
    private fun startFullDisplay(handle:String,request:Intent){
        if(Build.VERSION.SDK_INT<34||terminating||state!="ready"||!owner.notifications)return
        val host=peer?:return
        if(!host.canShareFullDisplay(handle))return
        val service=AppWindowService.current?:return
        @Suppress("DEPRECATION")
        val consent=request.getParcelableExtra<Intent>("projectionGrant")?:return
        val mode=request.getStringExtra("fullMode")?:return
        val edge=request.getIntExtra("videoEdge",960)
        val fps=request.getIntExtra("videoFps",30)
        val control=request.getBooleanExtra("control",false)
        if(mode !in listOf("snapshot","video")||edge !in (if(mode=="snapshot")listOf(720,960) else listOf(640,960,1280,1920))||fps !in listOf(15,30,60))return
        host.stopFullDisplay();host.stopVideo()
        val run=++videoRun
        fun ended(reason:String){
            if(videoRun!=run)return
            host.noteVideoStatus(handle,reason)
            videoOn=false
            if(!terminating&&state!="off")runCatching{startForeground(NOTICE,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)}
            // Do not recursively stop a share from its resource callback.
            scope.launch { if(videoRun==run){host.stopFullDisplay(handle);report()} }
        }
        try{
            startForeground(NOTICE,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            videoOn=true
            val projection=checkNotNull(getSystemService(android.media.projection.MediaProjectionManager::class.java)
                .getMediaProjection(android.app.Activity.RESULT_OK,consent))
            try{
                val metrics=android.util.DisplayMetrics()
                @Suppress("DEPRECATION")
                getSystemService(android.hardware.display.DisplayManager::class.java).getDisplay(android.view.Display.DEFAULT_DISPLAY).getRealMetrics(metrics)
                val video=if(mode=="video")AppScreenVideo(projection,metrics.widthPixels,metrics.heightPixels,metrics.densityDpi,edge,fps,::ended) else null
                val snap=if(mode=="snapshot")FullDisplaySnapshot(projection,metrics.widthPixels,metrics.heightPixels,metrics.densityDpi,edge,::ended) else null
                val windows=service.bindFullDisplay(snap,video,edge)
                if(!host.attachFullDisplay(handle,windows,video,control))windows.end()
            }catch(e:Exception){runCatching{projection.stop()};throw e}
        }catch(_:Exception){ended("encoder-start")}
        report()
    }

    private fun revokeApps(handle: String? = null) {
        if (runCatching { owner.stopAppsPending = true }.isFailure) { stopByOwner(); return }
        peer?.stopApps(handle)
        if (handle == null) grants.appApprovals.clear() else grants.appApprovals.remove(handle)
        if (sessions != null) scope.launch {
            runCatching { checkpoint() }.onSuccess { owner.stopAppsPending = false }
        }
    }

    private fun stopByOwner() {
        terminating = true
        owner.stop()
        peer?.close()
        peer = null
        sessions?.close()
        sessions = null
        // Invalidating the persisted activation above makes even a stale
        // ciphertext unusable after a process death during cleanup.
        runCatching { store.saveHostCheckpoint(null) }
        stopSelf()
    }

    private fun notification(): Notification {
        val th = resources.configuration.locales[0].language == "th"
        val channel = NotificationChannel(CHANNEL, "Wut Cloud Host", NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        val immutable = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val stop = PendingIntent.getService(this, 1, Intent(this, javaClass).setAction(STOP), immutable)
        val apps = peer?.shares.orEmpty()
        val request = apps.firstOrNull { it.screenRequest != null }
        val open = PendingIntent.getActivity(this, 2, Intent(this, MainActivity::class.java)
            .apply { if (request != null) action = MainActivity.GAME_REQUESTS }
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), immutable)
        val count = sessions?.count ?: 0
        val message = when (state) {
            "ready" -> if (th) "พร้อม · $count แท็บ" else "Ready · $count tabs"
            "failed" -> if (th) "เริ่มไม่ได้" else "Unavailable"
            else -> if (th) "กำลังเชื่อมต่อ · $count แท็บ" else "Connecting · $count tabs"
        }
        val label = if(videoOn) (if(th) "กำลังแชร์หน้าจอโทรศัพท์ · แตะหยุดได้" else "Sharing phone display · Stop anytime")
        else if (request != null) request.owner.take(10) + if (th) " ขอเพิ่มจอเกม · แตะเพื่อจัดการ" else " requests a game screen · Review"
        else if (apps.isEmpty()) message else {
            val mode = if (apps.any { it.mode == "control" }) (if (th) "ควบคุมแอป" else "Controlling apps")
                else (if (th) "ดูแอป" else "Viewing apps")
            mode + " · " + apps.joinToString { it.owner.take(10) }
        }
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher).setContentTitle("Wut Cloud Host")
            .setOnlyAlertOnce(true).setContentText(label)
            .apply {
                if (apps.isNotEmpty() || grants.appApprovals.isNotEmpty()) {
                    val end = PendingIntent.getService(this@CloudHostService, 3,
                        Intent(this@CloudHostService, CloudHostService::class.java).setAction(STOP_APPS),immutable)
                    addAction(Notification.Action.Builder(null, if (th) "หยุดแชร์แอป" else "Stop sharing apps", end).build())
                }
            }
            .addAction(Notification.Action.Builder(null, if (th) "หยุดและตัดสิทธิ์ทั้งหมด" else "Stop and revoke all", stop).build())
            .setContentIntent(open).setOngoing(true).build()
    }

    private fun updatePower() {
        if (Build.VERSION.SDK_INT < 29) return
        val requested = !terminating && owner.wake && !power.isInteractive && !power.isPowerSaveMode &&
            power.currentThermalStatus < PowerManager.THERMAL_STATUS_SEVERE && (sessions?.count ?: 0)>0
        if (!requested) {
            wake?.let { if (it.isHeld) it.release() }
            return
        }
        val lock = wake ?: power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"Wut:HostTabs")
            .also { it.setReferenceCounted(false); wake = it }
        lock.acquire(30_000)
    }

    private suspend fun checkpoint() {
        writeLock.withLock {
            val token = owner.activation ?: return
            val tabs = sessions ?: return
            if (terminating) return
            val blob = JSONObject().put("schema",1).put("activation",token)
                .put("authority",grants.checkpoint()).put("tabs",tabs.snapshot()).toString()
            if (blob == lastSaved) return
            try {
                withContext(Dispatchers.IO) { store.saveHostCheckpoint(blob) }
                lastSaved = blob
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                // Durable revocation and control sequencing must fail closed.
                stopByOwner()
                throw HostRejection("storage")
            }
        }
    }

    private suspend fun startHost() {
        if (mode != HostMode.TEXT) HostTunnel().also { tunnel = it }.install(this)
        val activation = requireNotNull(owner.activation)
        val saved = if (!recoverable) null else withContext(Dispatchers.IO) { store.hostCheckpoint(activation) }
        val interrupted = owner.interrupted
        if (saved != null) grants.restore(saved.getJSONObject("authority"), interrupted)
        if (owner.resetPending) {
            grants.devices.clear()
            grants.appApprovals.clear()
            grants.rotateInvitation()
        } else if (saved == null && reusableStart) grants.rotateInvitation()
        if (owner.stopAppsPending) grants.appApprovals.clear()
        val editor = if (mode == HostMode.TEXT) "" else assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
        val tabs = HostSessions(SystemClock::elapsedRealtime, mode) { profile, height, url, viewport, blockAds ->
            if (mode == HostMode.TEXT) TextHostPage(height, url)
            else HostedWebView(this, profile, height, url, editor, mode, viewport, blockAds)
        }
        val retained = if (saved == null) emptySet() else tabs.restore(saved.getJSONArray("tabs"),
            grants.devices.filterValues { !it.paused }.keys)
        // A corrupt vault aborts startup before this point. Never recycle a
        // partition, or erase the partition of a known authorized session.
        if (mode == HostMode.FULL) {
            val profiles = ProfileStore.getInstance()
            profiles.allProfileNames.filter { it.startsWith("host-") && it !in retained }
                .forEach { runCatching { profiles.deleteProfile(it) } }
        }
        sessions = tabs
        if (mode != HostMode.TEXT) scope.launch {
            val capabilities = withContext(Dispatchers.Default) { HostVideoCapabilities.discover() }
            if (sessions === tabs) tabs.videoCapabilities = capabilities
        }
        tabs.retireDormant = { HostedWebView.retireProfile(it, mode) }
        tabs.persist = { checkpoint() }
        checkpoint()
        if (owner.resetPending) owner.resetPending = false
        if (owner.stopAppsPending) owner.stopAppsPending = false
        interrupted.forEach { (id, op) -> owner.recorded(id, op) }
        var failures = 0
        while (currentCoroutineContext().isActive && !terminating) {
            if (!owner.notifications || owner.activation != activation) { stopByOwner(); return }
            if (peer?.healthy != true) {
                peer?.releaseForRestart()
                peer = null
                state = "connecting"
                report()
                try {
                    val host = withContext(Dispatchers.IO) {
                        PrivateHost(this@CloudHostService, tabs, grants, ::report) { checkpoint() }
                    }
                    peer = host
                    host.start()
                    state = "ready"
                    failures = 0
                    listenFailed = false
                } catch (e: CancellationException) { throw e }
                catch (_: Exception) {
                    listenFailed = true
                    report()
                    delay(HostBackoff.delayMs(failures++))
                    continue
                }
            }
            peer?.refreshAddresses()
            tabs.health()
            tabs.sweep()
            checkpoint()
            updatePower()
            report()
            delay(10_000)
        }
    }

    private fun failed() {
        state = "failed"
        report()
        stopSelf()
    }

    private fun report() {
        val label = state + videoOn + (sessions?.count ?: 0) + peer?.shares?.map { Triple(it.owner, it.mode, it.screenRequest != null) } + grants.appApprovals.size
        if (!terminating && state != "off" && lastNotice != label && owner.notifications) {
            getSystemService(NotificationManager::class.java).notify(NOTICE,notification())
            lastNotice = label
        }
        sendBroadcast(Intent(STATUS).setPackage(packageName).putExtra("state", state)
            .putExtra(MODE, mode.name)
            .putExtra("listenFailed", listenFailed)
            .putExtra("sessions", sessions?.count ?: 0)
            .putExtra("paths", tunnel?.active ?: 0)
            .putExtra("busyPaths", tunnel?.busy ?: 0)
            .putExtra("failedPaths", tunnel?.failures ?: 0)
            .putExtra("dnsFailures", tunnel?.dnsFailures ?: 0)
            .putExtra("rejectedPaths", tunnel?.rejected ?: 0)
            .putExtra("abandonedPaths", tunnel?.abandoned ?: 0)
            .putExtra("details", peer?.report()?.put("boot",owner.boot)?.put("wake",owner.wake)
                ?.put("saving",power.isPowerSaveMode)?.put("locked",wake?.isHeld == true)?.toString()))
    }

    override fun onDestroy() {
        unregisterReceiver(observer)
        terminating = true
        if (observingNetwork) runCatching { network.unregisterNetworkCallback(connectivity) }
        wake?.let { if (it.isHeld) it.release() }
        scope.cancel()
        peer?.releaseForRestart()
        peer = null
        if (!recoverable && owner.activation != null) {
            owner.stop()
            runCatching { store.saveHostCheckpoint(null) }
        }
        if (owner.activation != null) sessions?.releaseForRestart() else sessions?.close()
        sessions = null
        tunnel?.close()
        if (state != "failed") state = "off"
        report()
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
        if (mode.temporary) HostDirectory.finishGuest(this)
    }
}
