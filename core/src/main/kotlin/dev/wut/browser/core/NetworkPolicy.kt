package dev.wut.browser.core

import java.net.IDN
import java.net.URI
import java.util.Locale

/** Pure validation and conservative route resolution; never performs DNS or opens a socket. */
object NetworkPolicy {
    fun validate(settings: NetworkSettings): String? = when {
        settings.mode == NetworkMode.UNAVAILABLE -> "network_mode_unavailable"
        settings.mode == NetworkMode.SYSTEM -> null
        normalizedHost(settings.proxyHost) == null -> "proxy_host_invalid"
        settings.proxyPort !in 1..65535 -> "proxy_port_invalid"
        else -> null
    }

    /** Invalid values remain invalid so the caller can show a correction instead of changing route. */
    fun normalize(settings: NetworkSettings): NetworkSettings = settings.copy(
        proxyHost = normalizedHost(settings.proxyHost) ?: settings.proxyHost,
    )

    fun proxyAuthority(settings: NetworkSettings): String? =
        if (settings.mode != NetworkMode.MANUAL_PROXY || validate(settings) != null) null
        else authority(normalizedHost(settings.proxyHost)!!, settings.proxyPort)

    fun authority(host: String, port: Int): String =
        (if (':' in host) "[$host]" else host) + ":$port"

    fun normalizedHost(input: String): String? {
        val value = input.trim()
        if (value.isEmpty() || value.any { it.isWhitespace() || it.isISOControl() } ||
            value.any { it in "/\\@?#%" }) return null
        val host = if (value.startsWith('[') && value.endsWith(']')) value.drop(1).dropLast(1) else value
        if (':' in host) {
            if (host.any { it !in "0123456789abcdefABCDEF:." }) return null
            return runCatching {
                val parsed = URI("http://[$host]:443")
                if (parsed.host == null || parsed.rawUserInfo != null || parsed.port != 443) null
                else host.lowercase(Locale.ROOT)
            }.getOrNull()
        }
        if (host.any { it in "[]:" }) return null
        if (host.all { it.isDigit() || it == '.' }) {
            val parts = host.split('.')
            if (parts.size != 4 || parts.any {
                    it.isEmpty() || it.length > 3 || (it.length > 1 && it.startsWith('0')) ||
                        (it.toIntOrNull() ?: -1) !in 0..255
                }) return null
            return host
        }
        return runCatching {
            val ascii = IDN.toASCII(host, IDN.USE_STD3_ASCII_RULES).lowercase(Locale.ROOT)
            val labels = ascii.removeSuffix(".").split('.')
            if (ascii.length > 254 || labels.any {
                    it.isEmpty() || it.length > 63 || it.startsWith('-') || it.endsWith('-') ||
                        it.any { c -> !(c in 'a'..'z' || c in '0'..'9' || c == '-') }
                }) null else ascii
        }.getOrNull()
    }

    fun isIpLiteral(host: String): Boolean = normalizedHost(host)?.let {
        ':' in it || it.all { c -> c.isDigit() || c == '.' }
    } == true

    fun httpsOrigin(url: String): HttpsOrigin? = runCatching {
        if (url.any { it.isISOControl() } || url.length > 16384) return@runCatching null
        val uri = URI(url)
        if (!uri.scheme.equals("https", ignoreCase = true) || uri.rawUserInfo != null) return@runCatching null
        val host = normalizedHost(uri.host ?: return@runCatching null) ?: return@runCatching null
        val port = if (uri.port == -1) 443 else uri.port
        if (port !in 1..65535 || host == "appassets.androidplatform.net") return@runCatching null
        HttpsOrigin(host, port)
    }.getOrNull()

    /**
     * SYSTEM must agree with BOTH Android's effective proxy and ProxySelector for this origin.
     * PAC, multiple choices, SOCKS, and unverified bypasses are unavailable, never DIRECT fallbacks.
     */
    fun resolveDiagnosticRoute(
        settings: NetworkSettings,
        systemProxyKind: SystemProxyKind,
        systemProxyHost: String?,
        systemProxyPort: Int?,
        selectedProxies: List<SelectedProxy>?,
        processBoundToNetwork: Boolean = false,
    ): DiagnosticRouteResolution {
        fun unavailable(reason: String) = DiagnosticRouteResolution(unavailableReason = reason)
        validate(settings)?.let { return unavailable(it) }
        if (processBoundToNetwork) return unavailable("process_network_binding_unverified")
        if (settings.mode == NetworkMode.MANUAL_PROXY) return DiagnosticRouteResolution(
            route = DiagnosticRoute(DiagnosticRouteKind.MANUAL_HTTP_PROXY,
                normalizedHost(settings.proxyHost), settings.proxyPort),
        )
        if (systemProxyKind == SystemProxyKind.PAC) return unavailable("system_pac_diagnostics_unavailable")
        if (systemProxyKind == SystemProxyKind.UNKNOWN) return unavailable("system_proxy_unknown")
        if (selectedProxies == null) return unavailable("proxy_selector_unavailable")
        if (selectedProxies.size != 1) return unavailable("proxy_selection_ambiguous")
        val selected = selectedProxies.single()
        if (systemProxyKind == SystemProxyKind.NONE && selected.kind == SelectedProxyKind.DIRECT) {
            return DiagnosticRouteResolution(route = DiagnosticRoute(DiagnosticRouteKind.SYSTEM_DIRECT))
        }
        if (systemProxyKind == SystemProxyKind.HTTP && selected.kind == SelectedProxyKind.HTTP) {
            val expectedHost = systemProxyHost?.let(::normalizedHost)
            val chosenHost = selected.host?.let(::normalizedHost)
            if (expectedHost != null && expectedHost == chosenHost &&
                systemProxyPort != null && systemProxyPort in 1..65535 && systemProxyPort == selected.port) {
                return DiagnosticRouteResolution(route = DiagnosticRoute(
                    DiagnosticRouteKind.SYSTEM_HTTP_PROXY, expectedHost, systemProxyPort,
                ))
            }
        }
        return unavailable("system_proxy_selection_disagrees")
    }
}
