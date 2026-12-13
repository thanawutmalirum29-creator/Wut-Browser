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
import android.webkit.WebView
import androidx.core.content.ContextCompat
import androidx.webkit.ProfileStore
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import dev.wut.browser.MainActivity
import dev.wut.browser.R
import dev.wut.browser.engine.CloudDirectory
import kotlinx.coroutines.*

/** Private, owner-initiated foreground work. Only a local stop action can end the service. */
class CloudHostService : Service() {
    companion object {
        const val QUERY = "dev.wut.browser.host.QUERY"
        const val STATUS = "dev.wut.browser.host.STATUS"
        private const val STOP = "dev.wut.browser.host.STOP"
        private const val CHANNEL = "wut-host"
        private const val NOTICE = 1701
        private var dataDirectoryReady = false
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var tunnel: HostTunnel? = null
    private var sessions: HostSessions? = null
    private var gateway: HostGateway? = null
    private var state = "off"
    private val observer = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = report()
    }

    override fun onCreate() {
        super.onCreate()
        ContextCompat.registerReceiver(this, observer, IntentFilter(QUERY), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP || Build.VERSION.SDK_INT < 33) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (state != "off") return START_STICKY
        state = "connecting"
        val th = resources.configuration.locales[0].language == "th"
        val channel = NotificationChannel(CHANNEL, "Wut Cloud Host", NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        val immutable = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val stop = PendingIntent.getService(this, 1, Intent(this, javaClass).setAction(STOP), immutable)
        val open = PendingIntent.getActivity(this, 2, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), immutable)
        val notice = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher).setContentTitle("Wut Cloud Host")
            .setContentText(if (th) "เปิดให้ใช้แท็บแยกบนเครื่องนี้" else "Hosting separate browser tabs on this device")
            .addAction(Notification.Action.Builder(null, if (th) "หยุด" else "Stop", stop).build())
            .setContentIntent(open).setOngoing(true).build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTICE, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(NOTICE, notice)
        report()
        try {
            if (!dataDirectoryReady) {
                WebView.setDataDirectorySuffix("wut_cloud_host")
                dataDirectoryReady = true
            }
            val origins = CloudDirectory(this).origins
            require(origins.isNotEmpty() && HostedWebView.supported())
            scope.launch {
                try { startHost(origins) }
                catch (e: CancellationException) {
                    if (e is TimeoutCancellationException) failed() else throw e
                } catch (_: Exception) { failed() }
            }
        } catch (_: Exception) {
            failed()
            return START_NOT_STICKY
        }
        // Android may recreate a previously running service. Owner Stop cancels that request.
        return START_STICKY
    }

    private suspend fun startHost(origins: List<String>) {
        val identity = withContext(Dispatchers.IO) { HostIdentity() }
        val filter = HostTunnel().also { tunnel = it }
        val config = ProxyConfig.Builder().addProxyRule(filter.proxy).removeImplicitRules().build()
        val applied = CompletableDeferred<Unit>()
        ProxyController.getInstance().setProxyOverride(config, ContextCompat.getMainExecutor(this)) { applied.complete(Unit) }
        withTimeout(10_000) { applied.await() }
        // A crashed process may leave a partition awaiting deletion. Never attach it to a new tab.
        val store = ProfileStore.getInstance()
        store.allProfileNames.filter { it.startsWith("host-") }.forEach { runCatching { store.deleteProfile(it) } }
        val editor = assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
        val tabs = HostSessions(2, SystemClock::elapsedRealtime) { profile, height, url ->
            HostedWebView(this, profile, height, url, editor)
        }
        sessions = tabs
        val agent = HostGateway(this, identity, tabs) { online ->
            if (scope.isActive) {
                state = if (online) "online" else "connecting"
                report()
            }
        }
        gateway = agent
        origins.forEach { origin -> scope.launch { agent.serve(origin) } }
        while (scope.isActive) {
            delay(10_000)
            tabs.sweep()
        }
    }

    private fun failed() {
        state = "failed"
        report()
        stopSelf()
    }

    private fun report() {
        sendBroadcast(Intent(STATUS).setPackage(packageName).putExtra("state", state)
            .putExtra("sessions", sessions?.count ?: 0))
    }

    override fun onDestroy() {
        unregisterReceiver(observer)
        scope.cancel()
        gateway?.close()
        sessions?.close()
        tunnel?.close()
        if (state != "failed") state = "off"
        report()
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
