package dev.wut.browser.network

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Proxy
import android.net.ProxyInfo
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.ContextCompat
import dev.wut.browser.core.NetworkPolicy
import dev.wut.browser.core.NetworkSnapshot
import dev.wut.browser.core.NetworkTransport
import dev.wut.browser.core.SystemProxyKind

/** Foreground-only callbacks. No ping, periodic job, network request, or network binding. */
class AndroidNetworkMonitor(
    context: Context,
    private val onChanged: (NetworkSnapshot) -> Unit,
) {
    private val app = context.applicationContext
    private val manager = app.getSystemService(ConnectivityManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var running = false
    private var disposed = false
    private var callbackRegistered = false
    private var receiverRegistered = false
    private var currentNetwork: Network? = null
    private var capabilities: NetworkCapabilities? = null
    private var links: LinkProperties? = null
    private var blocked: Boolean? = null

    var snapshot: NetworkSnapshot = NetworkSnapshot()
        private set

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            if (!running) return
            val changed = currentNetwork != network
            if (changed) {
                currentNetwork = network
                capabilities = null
                links = null
                blocked = null
            }
            // Capabilities/link properties arrive in their own ordered callbacks; do not race getters here.
            publish(forceRouteChange = changed)
        }

        override fun onCapabilitiesChanged(network: Network, value: NetworkCapabilities) {
            if (!running || network != currentNetwork) return
            capabilities = value
            publish()
        }

        override fun onLinkPropertiesChanged(network: Network, value: LinkProperties) {
            if (!running || network != currentNetwork) return
            val changed = links != value
            links = value
            publish(forceRouteChange = changed)
        }

        override fun onBlockedStatusChanged(network: Network, value: Boolean) {
            if (!running || network != currentNetwork) return
            blocked = value
            publish()
        }

        override fun onLost(network: Network) {
            if (!running || network != currentNetwork) return
            currentNetwork = null
            capabilities = null
            links = null
            blocked = null
            publish(forceRouteChange = true)
        }
    }

    private val proxyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (running && intent?.action == Proxy.PROXY_CHANGE_ACTION) {
                // Read the platform state; never trust proxy values supplied in a broadcast payload.
                publish(forceRouteChange = true)
            }
        }
    }

    fun start() {
        checkMain()
        if (disposed || running) return
        if (manager == null) {
            unavailable("network_service_unavailable")
            return
        }
        running = true
        try {
            ContextCompat.registerReceiver(app, proxyReceiver, IntentFilter(Proxy.PROXY_CHANGE_ACTION),
                ContextCompat.RECEIVER_NOT_EXPORTED)
            receiverRegistered = true
            manager.registerDefaultNetworkCallback(callback, main)
            callbackRegistered = true
            // One immediate snapshot is useful before the callbacks arrive; it is not a polling loop.
            currentNetwork = manager.activeNetwork
            capabilities = currentNetwork?.let(manager::getNetworkCapabilities)
            links = currentNetwork?.let(manager::getLinkProperties)
            blocked = null
            publish(forceRouteChange = true)
        } catch (_: SecurityException) {
            unregister()
            running = false
            unavailable("network_permission_unavailable")
        } catch (_: RuntimeException) {
            unregister()
            running = false
            unavailable("network_monitor_unavailable")
        }
    }

    fun stop() {
        checkMain()
        if (!running && !callbackRegistered && !receiverRegistered) return
        running = false
        unregister()
        currentNetwork = null
        capabilities = null
        links = null
        blocked = null
        unavailable("monitor_stopped")
    }

    fun dispose() {
        checkMain()
        stop()
        disposed = true
    }

    private fun unregister() {
        if (callbackRegistered) runCatching { manager?.unregisterNetworkCallback(callback) }
        if (receiverRegistered) runCatching { app.unregisterReceiver(proxyReceiver) }
        callbackRegistered = false
        receiverRegistered = false
    }

    private fun publish(forceRouteChange: Boolean = false) {
        val proxy = observeSystemProxy(manager)
        val caps = capabilities
        val transports = buildSet {
            if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true) add(NetworkTransport.WIFI)
            if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true) add(NetworkTransport.CELLULAR)
            if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true) add(NetworkTransport.ETHERNET)
            if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true) add(NetworkTransport.VPN)
            if (caps != null && isEmpty()) add(NetworkTransport.OTHER)
        }
        val value = NetworkSnapshot(
            available = currentNetwork != null,
            internetCapability = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
            validated = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED),
            captivePortal = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL),
            metered = caps?.let { !it.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) },
            blocked = blocked,
            transports = transports,
            systemProxyKind = proxy.kind,
            systemProxyHost = proxy.host,
            systemProxyPort = proxy.port,
            routeVersion = snapshot.routeVersion,
            observedAtElapsedRealtimeMs = snapshot.observedAtElapsedRealtimeMs,
            unavailableReason = if (currentNetwork == null) "network_unavailable" else null,
        )
        if (forceRouteChange || value != snapshot) {
            snapshot = value.copy(routeVersion = snapshot.routeVersion + 1,
                observedAtElapsedRealtimeMs = SystemClock.elapsedRealtime())
            onChanged(snapshot)
        }
    }

    private fun unavailable(reason: String) {
        snapshot = NetworkSnapshot(routeVersion = snapshot.routeVersion + 1,
            observedAtElapsedRealtimeMs = SystemClock.elapsedRealtime(), unavailableReason = reason)
        onChanged(snapshot)
    }

    private fun checkMain() = check(Looper.myLooper() == Looper.getMainLooper()) {
        "Network monitor lifecycle must run on the main thread"
    }
}

/** Original ProxyInfo is retained only transiently for route identity; its PAC URI is never displayed. */
internal data class SystemProxyObservation(
    val kind: SystemProxyKind,
    val host: String? = null,
    val port: Int? = null,
    val original: ProxyInfo? = null,
)

internal fun observeSystemProxy(manager: ConnectivityManager?): SystemProxyObservation = try {
    if (manager == null) SystemProxyObservation(SystemProxyKind.UNKNOWN)
    else {
        val value = manager.defaultProxy
        when {
            value == null -> SystemProxyObservation(SystemProxyKind.NONE)
            value.pacFileUrl != Uri.EMPTY -> SystemProxyObservation(SystemProxyKind.PAC, original = value)
            else -> {
                val host = NetworkPolicy.normalizedHost(value.host.orEmpty())
                if (host == null || value.port !in 1..65535) SystemProxyObservation(SystemProxyKind.UNKNOWN)
                else SystemProxyObservation(SystemProxyKind.HTTP, host, value.port, value)
            }
        }
    }
} catch (_: RuntimeException) {
    SystemProxyObservation(SystemProxyKind.UNKNOWN)
}
