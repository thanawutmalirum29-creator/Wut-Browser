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
import android.net.LinkProperties
import android.net.Network
import dev.wut.browser.data.SessionStore
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import android.webkit.WebView
import androidx.core.content.ContextCompat
import androidx.webkit.ProfileStore
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import dev.wut.browser.MainActivity
import dev.wut.browser.R
import kotlinx.coroutines.*

/** Private, owner-initiated foreground work. Only a local stop action can end the service. */
class CloudHostService : Service() {
    companion object {
        const val QUERY = "dev.wut.browser.host.QUERY"
        const val PREVIEW = "dev.wut.browser.host.PREVIEW"
        const val STATUS = "dev.wut.browser.host.STATUS"
        const val START = "dev.wut.browser.host.START"
        const val BOOT = "dev.wut.browser.host.BOOT"
        const val STOP = "dev.wut.browser.host.STOP"
        private const val CHANNEL = "wut-host"
        private const val NOTICE = 1701
        private var dataDirectoryReady = false
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var tunnel: HostTunnel? = null
    private var sessions: HostSessions? = null
    private var peer: PrivateHost? = null
    private var state = "off"
    private val owner by lazy { HostOwner(this) }
    private val store by lazy { SessionStore(applicationContext) }
    private val power by lazy { getSystemService(PowerManager::class.java) }
    private val network by lazy { getSystemService(ConnectivityManager::class.java) }
    private val writeLock = Mutex()
    private var grants = PeerGrants()
    private var wake: PowerManager.WakeLock? = null
    private var terminating = false
    private var lastSaved: String? = null
    private var lastNotice: String? = null
    private var observingNetwork = false
    private var renewAt = 0L
    private val connectivity = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = changed()
        override fun onLost(network: Network) = changed()
        private var addresses = emptySet<String>()
        override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
            val next = linkProperties.linkAddresses.map { it.toString() }.toSet()
            if (next != addresses) {
                addresses = next
                changed()
            }
        }
        private fun changed() { scope.launch { peer?.networkChanged() } }
    }
    private val observer = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val op = intent.getStringExtra("op").takeIf { intent.action == QUERY }
            val value = intent.getStringExtra("value").orEmpty()
            if (terminating) return
            if (!owner.notifications) {
                stopByOwner()
                return
            }
            when (op) {
                "boot", "wake" -> owner.option(op, value == "true")
                "stopTab", "pauseTab", "resumeTab" -> {
                    sessions?.manage(op,value)
                    scope.launch { runCatching { checkpoint() } }
                }
                "preview" -> {
                    val generation = intent.getStringExtra("generation") ?: return
                    scope.launch {
                        val image = runCatching { withTimeout(2000) { sessions?.preview(value) } }.getOrNull()
                        if (!terminating && image != null) sendBroadcast(Intent(PREVIEW).setPackage(packageName)
                            .putExtra("generation",generation)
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
            // Acquire at screen-off. A sleeping CPU can't run the next timer.
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED)
            if (Build.VERSION.SDK_INT >= 28) {
                addAction(NotificationManager.ACTION_APP_BLOCK_STATE_CHANGED)
                addAction(NotificationManager.ACTION_NOTIFICATION_CHANNEL_BLOCK_STATE_CHANGED)
            }
        }, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP || Build.VERSION.SDK_INT < 33 || !owner.notifications) {
            stopByOwner()
            return START_NOT_STICKY
        }
        if (terminating) return START_NOT_STICKY
        if (state != "off") return START_STICKY
        when (intent?.action) {
            START -> runCatching { owner.start() }.getOrElse { stopSelf(); return START_NOT_STICKY }
            BOOT, null -> if (!owner.automatic(intent?.action == BOOT)) {
                stopSelf()
                return START_NOT_STICKY
            }
            else -> { stopSelf(); return START_NOT_STICKY }
        }
        state = "connecting"
        try {
            val notice = notification()
            if (Build.VERSION.SDK_INT >= 34) startForeground(NOTICE, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            else startForeground(NOTICE, notice)
        } catch (_: RuntimeException) {
            // Background starts may be refused even after the boot broadcast.
            // Leave the saved profiles for a manual foreground start.
            owner.option("boot", false)
            state = "failed"
            stopSelf()
            return START_NOT_STICKY
        }
        report()
        try {
            if (!dataDirectoryReady) {
                WebView.setDataDirectorySuffix("wut_cloud_host")
                dataDirectoryReady = true
            }
            require(HostedWebView.supported())
            network.registerDefaultNetworkCallback(connectivity)
            observingNetwork = true
            scope.launch {
                // Check independently of listener startup and network backoff.
                while (isActive && !terminating) {
                    if (!owner.notifications) { stopByOwner(); break }
                    updatePower()
                    delay(3000)
                }
            }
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
        return START_STICKY
    }

    private fun stopByOwner() {
        terminating = true
        updatePower()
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
        val open = PendingIntent.getActivity(this, 2, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), immutable)
        val count = sessions?.count ?: 0
        val message = when (state) {
            "ready" -> if (th) "พร้อม · $count แท็บ" else "Ready · $count tabs"
            "failed" -> if (th) "เริ่มไม่ได้" else "Unavailable"
            else -> if (th) "กำลังเชื่อมต่อ · $count แท็บ" else "Connecting · $count tabs"
        }
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher).setContentTitle("Wut Cloud Host")
            .setOnlyAlertOnce(true).setContentText(message)
            .addAction(Notification.Action.Builder(null, if (th) "หยุด" else "Stop", stop).build())
            .setContentIntent(open).setOngoing(true).build()
    }

    private fun updatePower() {
        if (Build.VERSION.SDK_INT < 33) return
        val requested = HostBackoff.keepAwake(!terminating && owner.wake, power.isInteractive, power.isPowerSaveMode,
            power.currentThermalStatus >= PowerManager.THERMAL_STATUS_SEVERE, sessions?.count ?: 0)
        if (!requested) {
            wake?.let { if (it.isHeld) it.release() }
            return
        }
        val now = SystemClock.elapsedRealtime()
        if (wake?.isHeld == true && now < renewAt) return
        val lock = wake ?: power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"Wut:HostTabs")
            .also { it.setReferenceCounted(false); wake = it }
        lock.acquire(30_000)
        renewAt = now + 15_000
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
        val filter = HostTunnel().also { tunnel = it }
        val config = ProxyConfig.Builder().addProxyRule(filter.proxy).removeImplicitRules().build()
        val applied = CompletableDeferred<Unit>()
        ProxyController.getInstance().setProxyOverride(config, ContextCompat.getMainExecutor(this)) { applied.complete(Unit) }
        withTimeout(10_000) { applied.await() }
        val activation = requireNotNull(owner.activation)
        val saved = withContext(Dispatchers.IO) { store.hostCheckpoint(activation) }
        if (terminating || !owner.notifications || owner.activation != activation) { stopByOwner(); return }
        val interrupted = owner.interrupted
        if (saved != null) grants.restore(saved.getJSONObject("authority"), interrupted)
        val editor = assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
        val tabs = HostSessions(SystemClock::elapsedRealtime) { profile, height, url ->
            HostedWebView(this, profile, height, url, editor)
        }
        val retained = if (saved == null) emptySet() else tabs.restore(saved.getJSONArray("tabs"),
            grants.devices.filterValues { !it.paused }.keys)
        // A corrupt vault aborts startup before this point. Never recycle a
        // partition, or erase the partition of a known authorized session.
        val profiles = ProfileStore.getInstance()
        profiles.allProfileNames.filter { it.startsWith("host-") && it !in retained }
            .forEach { runCatching { profiles.deleteProfile(it) } }
        sessions = tabs
        tabs.allowRecovery = true
        tabs.retireProfile = { HostedWebView.retireProfile(it) }
        tabs.persist = { checkpoint() }
        checkpoint()
        interrupted.forEach { (id, op) -> owner.recorded(id, op) }
        var failures = 0
        while (currentCoroutineContext().isActive && !terminating) {
            if (!owner.notifications || owner.activation != activation) { stopByOwner(); return }
            if (peer?.healthy != true) {
                peer?.releaseForRestart()
                peer = null
                state = "connecting"
                report()
                var pending: PrivateHost? = null
                try {
                    val host = withContext(Dispatchers.IO) {
                        PrivateHost(this@CloudHostService, tabs, grants) { checkpoint() }.also { pending = it }
                    }
                    if (terminating || !owner.notifications || owner.activation != activation) { stopByOwner(); return }
                    host.start()
                    if (terminating || !owner.notifications || owner.activation != activation) { stopByOwner(); return }
                    peer = host
                    pending = null
                    state = "ready"
                    failures = 0
                } catch (e: CancellationException) { throw e }
                catch (_: Exception) {
                    pending?.releaseForRestart()
                    pending = null
                    delay(HostBackoff.delayMs(failures++))
                    continue
                } finally { pending?.releaseForRestart() }
            }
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
        val label = state + (sessions?.count ?: 0)
        if (!terminating && state != "off" && lastNotice != label && Build.VERSION.SDK_INT >= 33 && owner.notifications) {
            getSystemService(NotificationManager::class.java).notify(NOTICE,notification())
            lastNotice = label
        }
        sendBroadcast(Intent(STATUS).setPackage(packageName).putExtra("state", state)
            .putExtra("sessions", sessions?.count ?: 0)
            .putExtra("details", peer?.report()?.put("boot",owner.boot)?.put("wake",owner.wake)
                ?.put("batteryRestricted", !power.isIgnoringBatteryOptimizations(packageName))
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
        if (owner.activation != null) sessions?.releaseForRestart() else sessions?.close()
        sessions = null
        tunnel?.close()
        if (state != "failed") state = "off"
        report()
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
