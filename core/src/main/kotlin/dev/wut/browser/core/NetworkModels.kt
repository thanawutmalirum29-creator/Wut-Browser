package dev.wut.browser.core

/** UNAVAILABLE preserves unknown/corrupt saved configuration without silently selecting SYSTEM. */
enum class NetworkMode { SYSTEM, MANUAL_PROXY, UNAVAILABLE }

data class NetworkSettings(
    val mode: NetworkMode = NetworkMode.SYSTEM,
    val proxyHost: String = "",
    val proxyPort: Int = 8080,
)

/** Exists only after the WebView proxy controller acknowledges this exact configuration. */
data class AppliedNetworkRoute(val settings: NetworkSettings, val revision: Long)

enum class NetworkTransport { WIFI, CELLULAR, ETHERNET, VPN, OTHER }
enum class SystemProxyKind { NONE, HTTP, PAC, UNKNOWN }

/** No SSID, local address, PAC URL, credentials, or browsing URL is retained here. */
data class NetworkSnapshot(
    val available: Boolean = false,
    val internetCapability: Boolean? = null,
    val validated: Boolean? = null,
    val captivePortal: Boolean? = null,
    val metered: Boolean? = null,
    val blocked: Boolean? = null,
    val transports: Set<NetworkTransport> = emptySet(),
    val systemProxyKind: SystemProxyKind = SystemProxyKind.UNKNOWN,
    val systemProxyHost: String? = null,
    val systemProxyPort: Int? = null,
    val routeVersion: Long = 0L,
    val observedAtElapsedRealtimeMs: Long = 0L,
    val unavailableReason: String? = "monitor_stopped",
)

/** Construct with fromUrl; the input URL itself is deliberately not retained. */
@ConsistentCopyVisibility
data class HttpsOrigin internal constructor(val host: String, val port: Int) {
    val authority: String get() = NetworkPolicy.authority(host, port)
    val displayOrigin: String get() = "https://" +
        (if (':' in host) "[$host]" else host) + (if (port == 443) "" else ":$port")

    companion object {
        fun fromUrl(url: String): HttpsOrigin? = NetworkPolicy.httpsOrigin(url)
    }
}

enum class SelectedProxyKind { DIRECT, HTTP, SOCKS, UNKNOWN }
data class SelectedProxy(val kind: SelectedProxyKind, val host: String? = null, val port: Int? = null)
enum class DiagnosticRouteKind { SYSTEM_DIRECT, SYSTEM_HTTP_PROXY, MANUAL_HTTP_PROXY }
data class DiagnosticRoute(
    val kind: DiagnosticRouteKind,
    val proxyHost: String? = null,
    val proxyPort: Int? = null,
)
data class DiagnosticRouteResolution(
    val route: DiagnosticRoute? = null,
    val unavailableReason: String? = null,
)

enum class DiagnosticStatus { IDLE, RUNNING, SUCCEEDED, FAILED, UNAVAILABLE, CANCELLED }
enum class DiagnosticStageKind { TARGET_DNS, PROXY_DNS, TCP, PROXY_CONNECT, TLS }
enum class DiagnosticStageStatus { WAITING, RUNNING, SUCCEEDED, FAILED, UNAVAILABLE, SKIPPED, CANCELLED }

data class DiagnosticStageResult(
    val kind: DiagnosticStageKind,
    val status: DiagnosticStageStatus = DiagnosticStageStatus.WAITING,
    val elapsedMillis: Long? = null,
    val detail: String? = null,
)

/** Volatile UI evidence only. Times describe this probe, never a game's ping or packet loss. */
data class NetworkDiagnosticState(
    val status: DiagnosticStatus = DiagnosticStatus.IDLE,
    val origin: HttpsOrigin? = null,
    val route: DiagnosticRoute? = null,
    val stages: List<DiagnosticStageResult> = emptyList(),
    val elapsedMillis: Long? = null,
    val message: String? = null,
) {
    val running: Boolean get() = status == DiagnosticStatus.RUNNING
}
