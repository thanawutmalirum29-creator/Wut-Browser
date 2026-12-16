package dev.wut.browser.engine

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import java.net.InetAddress
import java.net.Socket
import dev.wut.browser.host.relayEndpoint

/** Receiver preferences are only opened in the browser process. Never import a QR URL. */
internal class PeerSettings(context: Context) {
    private val prefs = context.getSharedPreferences("cloud-receiver", Context.MODE_PRIVATE)
    private val network = context.getSystemService(ConnectivityManager::class.java)
    private val installed = relayEndpoint(context)
    val relay get() = prefs.getString("approved", installed)?.takeIf { DirectHosts.publicOrigin(it) }

    // Some phones keep cellular as default on a hotspot with no internet. Use
    // Wi-Fi only for a directly connected LAN prefix, never to escape a VPN.
    @Suppress("DEPRECATION")
    fun socketFor(target: InetAddress): Socket {
        val ula = target.address.size == 16 && (target.address[0].toInt() and 254) == 252
        if (!target.isSiteLocalAddress && !ula) return Socket()
        return runCatching {
            val active = network.getNetworkCapabilities(network.activeNetwork) ?: return Socket()
            if (!active.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) ||
                !active.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return Socket()
            val wifi = network.allNetworks.firstOrNull { net ->
                val caps = network.getNetworkCapabilities(net) ?: return@firstOrNull false
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                    caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) &&
                    network.getLinkProperties(net)?.routes?.any {
                        !it.isDefaultRoute && it.gateway?.isAnyLocalAddress != false && it.matches(target)
                    } == true
            }
            wifi?.socketFactory?.createSocket()
        }.getOrNull() ?: Socket()
    }

    fun approve(value: String) {
        require(value.isEmpty() || DirectHosts.publicOrigin(value))
        if (!prefs.edit().putString("approved", value).commit()) throw DirectFailure(DirectIssue.STORAGE)
    }
}
