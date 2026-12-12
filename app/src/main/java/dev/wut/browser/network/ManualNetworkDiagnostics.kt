package dev.wut.browser.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.DnsResolver
import android.net.LinkProperties
import android.net.Network
import android.net.ProxyInfo
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.RequiresApi
import dev.wut.browser.core.AppliedNetworkRoute
import dev.wut.browser.core.DiagnosticRoute
import dev.wut.browser.core.DiagnosticRouteKind
import dev.wut.browser.core.DiagnosticStageKind
import dev.wut.browser.core.DiagnosticStageResult
import dev.wut.browser.core.DiagnosticStageStatus
import dev.wut.browser.core.DiagnosticStatus
import dev.wut.browser.core.HttpsOrigin
import dev.wut.browser.core.NetworkDiagnosticState
import dev.wut.browser.core.NetworkMode
import dev.wut.browser.core.NetworkPolicy
import dev.wut.browser.core.SelectedProxy
import dev.wut.browser.core.SelectedProxyKind
import dev.wut.browser.core.SystemProxyKind
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URI
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import javax.net.ssl.SNIHostName
import javax.net.ssl.SSLException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * One manual probe at a time, no HTTP request for game content and no diagnostic service.
 * The owner calls cancel on every applied-route revision, network change, and foreground exit.
 * currentRoute and onChanged are main-thread APIs; the worker never reads Compose/Activity state.
 */
class ManualNetworkDiagnostics(
    context: Context,
    private val currentRoute: () -> AppliedNetworkRoute?,
    private val onChanged: (NetworkDiagnosticState) -> Unit,
) {
    private val manager = context.applicationContext.getSystemService(ConnectivityManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor { task ->
        Thread(task, "Wut-network-diagnostic").apply { isDaemon = true }
    }
    private val deadlines = ScheduledThreadPoolExecutor(1) { task ->
        Thread(task, "Wut-network-deadline").apply { isDaemon = true }
    }.apply { removeOnCancelPolicy = true }
    private var disposed = false
    private var flight: Flight? = null

    var state: NetworkDiagnosticState = NetworkDiagnosticState()
        private set

    /** Returns false without queuing a second probe; invalid targets/configurations are unavailable. */
    fun start(targetUrl: String): Boolean {
        checkMain()
        if (disposed || flight != null) return false
        val origin = HttpsOrigin.fromUrl(targetUrl)
        if (origin == null) {
            update(NetworkDiagnosticState(status = DiagnosticStatus.UNAVAILABLE,
                message = "diagnostic_https_origin_required"))
            return false
        }
        val applied = currentRoute()
        if (applied == null || NetworkPolicy.validate(applied.settings) != null) {
            update(NetworkDiagnosticState(status = DiagnosticStatus.UNAVAILABLE, origin = origin,
                message = "webview_route_not_ready"))
            return false
        }
        val active = Flight(origin, applied, SystemClock.elapsedRealtime())
        flight = active
        update(NetworkDiagnosticState(status = DiagnosticStatus.RUNNING, origin = origin,
            message = "checking_effective_route"))
        active.deadline = deadlines.schedule({
            abort(active, DiagnosticStatus.FAILED, "diagnostic_timeout")
        }, TOTAL_TIMEOUT_MS, TimeUnit.MILLISECONDS)
        worker.execute { execute(active) }
        return true
    }

    fun cancel(reason: String = "cancelled") {
        checkMain()
        flight?.let { abort(it, DiagnosticStatus.CANCELLED, safeCancellationReason(reason)) }
    }

    fun dispose() {
        checkMain()
        if (disposed) return
        cancel("disposed")
        disposed = true
        worker.shutdownNow()
        deadlines.shutdownNow()
    }

    private fun execute(active: Flight) {
        var tls: SSLSocket? = null
        try {
            ensureActive(active)
            val observed = capturePlatformRoute()
            if (observed.network == null) throw ProbeFailure("network_unavailable", unavailable = true)
            val proxy = observeSystemProxy(manager)
            val selected = if (active.applied.settings.mode == NetworkMode.SYSTEM &&
                proxy.kind !in setOf(SystemProxyKind.PAC, SystemProxyKind.UNKNOWN)) {
                selectSystemProxy(active.origin)
            } else null
            val resolution = NetworkPolicy.resolveDiagnosticRoute(active.applied.settings,
                proxy.kind, proxy.host, proxy.port, selected, observed.boundNetwork != null)
            val route = resolution.route ?: throw ProbeFailure(
                resolution.unavailableReason ?: "route_unavailable", unavailable = true)
            // The platform may have changed between its individual reads. Do not start DNS then.
            ensureSamePlatformRoute(active, observed)
            val proxied = route.kind != DiagnosticRouteKind.SYSTEM_DIRECT
            val endpointHost = if (proxied) route.proxyHost!! else active.origin.host
            val endpointPort = if (proxied) route.proxyPort!! else active.origin.port
            val dnsKind = if (proxied) DiagnosticStageKind.PROXY_DNS else DiagnosticStageKind.TARGET_DNS
            val kinds = if (proxied) listOf(DiagnosticStageKind.TARGET_DNS,
                DiagnosticStageKind.PROXY_DNS, DiagnosticStageKind.TCP,
                DiagnosticStageKind.PROXY_CONNECT, DiagnosticStageKind.TLS)
            else listOf(DiagnosticStageKind.TARGET_DNS, DiagnosticStageKind.TCP, DiagnosticStageKind.TLS)
            post(active) { it.copy(route = route, stages = kinds.map { kind ->
                if (proxied && kind == DiagnosticStageKind.TARGET_DNS) DiagnosticStageResult(
                    kind, DiagnosticStageStatus.UNAVAILABLE, detail = "target_dns_delegated_to_proxy")
                else DiagnosticStageResult(kind)
            }, message = "connection_diagnostic_only") }
            val address = if (NetworkPolicy.isIpLiteral(endpointHost)) {
                // A validated numeric literal cannot initiate a DNS query. No fabricated DNS time.
                stage(active, dnsKind, DiagnosticStageStatus.SKIPPED, detail = "numeric_endpoint_no_dns")
                InetAddress.getByName(endpointHost)
            } else {
                if (Build.VERSION.SDK_INT < 29) {
                    stage(active, dnsKind, DiagnosticStageStatus.UNAVAILABLE,
                        detail = "bounded_dns_requires_android_10")
                    throw ProbeFailure("bounded_dns_requires_android_10", unavailable = true)
                }
                measured(active, dnsKind) {
                    resolveCancellable(active, endpointHost)
                }
            }
            ensureSamePlatformRoute(active, observed)
            // Proxy selection is already explicit. This socket is ONLY to that selected endpoint
            // (the proxy when configured), over Android's default route, including its VPN.
            // NO_PROXY prevents a second Java SOCKS selector from changing this transport.
            // It is never used to retry a target directly after a proxy failure.
            val transport = Socket(Proxy.NO_PROXY)
            active.socket.set(transport)
            ensureSamePlatformRoute(active, observed)
            measured(active, DiagnosticStageKind.TCP) {
                transport.connect(InetSocketAddress(address, endpointPort), timeout(active, TCP_TIMEOUT_MS))
            }
            ensureSamePlatformRoute(active, observed)
            if (proxied) measured(active, DiagnosticStageKind.PROXY_CONNECT) {
                connectTunnel(active, transport)
            }
            ensureSamePlatformRoute(active, observed)
            measured(active, DiagnosticStageKind.TLS) {
                val secure = (SSLSocketFactory.getDefault() as SSLSocketFactory)
                    .createSocket(transport, active.origin.host, active.origin.port, true) as SSLSocket
                tls = secure
                secure.soTimeout = timeout(active, TLS_TIMEOUT_MS)
                secure.sslParameters = secure.sslParameters.apply {
                    endpointIdentificationAlgorithm = "HTTPS"
                    if (!NetworkPolicy.isIpLiteral(active.origin.host)) {
                        serverNames = listOf(SNIHostName(active.origin.host.removeSuffix(".")))
                    }
                }
                // Android's normal trust manager AND endpoint identity check remain enabled.
                secure.startHandshake()
            }
            ensureSamePlatformRoute(active, observed)
            active.finishedAt.compareAndSet(0L, SystemClock.elapsedRealtime())
            post(active) { it.copy(status = DiagnosticStatus.SUCCEEDED,
                elapsedMillis = (active.finishedAt.get() - active.startedAt).coerceAtLeast(0),
                message = "tls_certificate_and_hostname_verified") }
        } catch (error: Exception) {
            if (!active.cancelled.get()) {
                val reason = when (error) {
                    is ProbeFailure -> error.reason
                    is SSLHandshakeException, is SSLPeerUnverifiedException -> "tls_handshake_or_validation_failed"
                    is SSLException -> "tls_connection_failed"
                    is SocketTimeoutException -> "connection_stage_timeout"
                    is SecurityException -> "network_permission_unavailable"
                    is IOException -> "connection_failed"
                    else -> "diagnostic_unavailable"
                }
                val unavailable = (error as? ProbeFailure)?.unavailable == true || error is SecurityException
                val status = if (unavailable) DiagnosticStatus.UNAVAILABLE else DiagnosticStatus.FAILED
                active.finishedAt.compareAndSet(0L, SystemClock.elapsedRealtime())
                post(active) { value -> terminal(value, active, status, reason) }
            }
        } finally {
            active.deadline?.cancel(false)
            active.dnsSignal.getAndSet(null)?.cancel()
            runCatching { active.socket.getAndSet(null)?.close() }
            runCatching { tls?.close() }
            main.post {
                if (flight === active) {
                    // A cancellation can wake the worker before its terminal UI callback is queued.
                    // Preserve that terminal result before releasing the single-flight slot.
                    val aborted = active.abortOutcome.get()
                    if (!disposed && aborted != null && state.running) {
                        update(terminal(state, active, aborted.first, aborted.second))
                    }
                    flight = null
                }
            }
        }
    }

    private fun selectSystemProxy(origin: HttpsOrigin): List<SelectedProxy>? {
        val selector = ProxySelector.getDefault() ?: return null
        // Android's ordinary selector reads local proxy settings. PAC and unknown replacements
        // can perform unbounded IPC/network work, so this optional probe does not invoke them.
        if (selector.javaClass.name != "sun.net.spi.DefaultProxySelector") return null
        return selector.select(URI(origin.displayOrigin))?.map { selected ->
            val endpoint = selected.address() as? InetSocketAddress
            val kind = when (selected.type()) {
                Proxy.Type.DIRECT -> SelectedProxyKind.DIRECT
                Proxy.Type.HTTP -> SelectedProxyKind.HTTP
                Proxy.Type.SOCKS -> SelectedProxyKind.SOCKS
                else -> SelectedProxyKind.UNKNOWN
            }
            SelectedProxy(kind, endpoint?.hostString, endpoint?.port)
        }
    }

    @RequiresApi(29)
    private fun resolveCancellable(active: Flight, host: String): InetAddress {
        val signal = CancellationSignal()
        val completion = CountDownLatch(1)
        val answer = AtomicReference<List<InetAddress>?>(null)
        active.dnsSignal.set(signal)
        active.dnsCompletion.set(completion)
        ensureActive(active)
        try {
            DnsResolver.getInstance().query(null, host, DnsResolver.FLAG_EMPTY,
                Executor { it.run() }, signal, object : DnsResolver.Callback<List<InetAddress>> {
                    override fun onAnswer(addresses: List<InetAddress>, rcode: Int) {
                        if (rcode == 0) answer.set(addresses)
                        completion.countDown()
                    }
                    override fun onError(error: DnsResolver.DnsException) { completion.countDown() }
                })
            if (!completion.await(timeout(active, DNS_TIMEOUT_MS).toLong(), TimeUnit.MILLISECONDS)) {
                throw ProbeFailure("dns_timeout")
            }
            ensureActive(active)
            // One bounded sample of the first platform-ordered address, not browser Happy Eyeballs.
            // Failure here does not establish that another address/family would also fail.
            return answer.get()?.firstOrNull() ?: throw ProbeFailure("dns_resolution_failed")
        } finally {
            signal.cancel()
            active.dnsSignal.compareAndSet(signal, null)
            active.dnsCompletion.compareAndSet(completion, null)
        }
    }

    private fun connectTunnel(active: Flight, transport: Socket) {
        val started = SystemClock.elapsedRealtime()
        transport.soTimeout = timeout(active, CONNECT_TIMEOUT_MS)
        val authority = active.origin.authority
        val request = "CONNECT $authority HTTP/1.1\r\nHost: $authority\r\n\r\n"
        transport.getOutputStream().write(request.toByteArray(Charsets.US_ASCII))
        transport.getOutputStream().flush()
        val response = ByteArrayOutputStream()
        var end = 0
        while (response.size() < MAX_PROXY_HEADER_BYTES) {
            ensureActive(active)
            val stageRemaining = CONNECT_TIMEOUT_MS - elapsed(started)
            if (stageRemaining <= 0) throw ProbeFailure("proxy_connect_timeout")
            transport.soTimeout = timeout(active, stageRemaining)
            val next = transport.getInputStream().read()
            if (next < 0) throw ProbeFailure("proxy_connect_incomplete")
            response.write(next)
            end = ((end shl 8) or next)
            if (end == 0x0d0a0d0a) break
        }
        if (end != 0x0d0a0d0a) throw ProbeFailure("proxy_response_too_large")
        // Only the status code is used. No proxy headers, credentials, or response body are logged.
        val firstLine = response.toString(Charsets.US_ASCII.name()).substringBefore("\r\n")
        val status = Regex("^HTTP/1\\.[01] ([0-9]{3})(?: .*)?$").matchEntire(firstLine)
            ?.groupValues?.get(1)?.toIntOrNull() ?: throw ProbeFailure("proxy_response_invalid")
        if (status == 407) throw ProbeFailure("proxy_authentication_required")
        if (status !in 200..299) throw ProbeFailure("proxy_connect_rejected")
    }

    private data class PlatformRoute(
        val network: Network?, val boundNetwork: Network?, val proxy: ProxyInfo?, val links: LinkProperties?,
    )

    private fun capturePlatformRoute(): PlatformRoute {
        val connectivity = manager ?: throw ProbeFailure("network_service_unavailable", unavailable = true)
        val network = connectivity.activeNetwork
        return PlatformRoute(network, connectivity.boundNetworkForProcess,
            connectivity.defaultProxy, network?.let(connectivity::getLinkProperties))
    }

    private fun ensureSamePlatformRoute(active: Flight, expected: PlatformRoute) {
        ensureActive(active)
        if (capturePlatformRoute() != expected) throw ProbeFailure("network_changed", unavailable = true)
    }

    private fun ensureActive(active: Flight) {
        if (active.cancelled.get() || Thread.currentThread().isInterrupted) throw ProbeFailure("cancelled")
        if (elapsed(active.startedAt) >= TOTAL_TIMEOUT_MS) throw ProbeFailure("diagnostic_timeout")
    }

    private fun timeout(active: Flight, stageLimit: Long): Int {
        ensureActive(active)
        return minOf(stageLimit, TOTAL_TIMEOUT_MS - elapsed(active.startedAt)).coerceAtLeast(1).toInt()
    }

    private fun <T> measured(active: Flight, kind: DiagnosticStageKind, action: () -> T): T {
        ensureActive(active)
        val start = SystemClock.elapsedRealtime()
        active.stageKind.set(kind)
        active.stageStartedAt.set(start)
        stage(active, kind, DiagnosticStageStatus.RUNNING)
        val result = action()
        ensureActive(active)
        stage(active, kind, DiagnosticStageStatus.SUCCEEDED, elapsed(start))
        active.stageKind.set(null)
        return result
    }

    private fun stage(active: Flight, kind: DiagnosticStageKind, status: DiagnosticStageStatus,
        elapsedMillis: Long? = null, detail: String? = null) {
        post(active) { value -> value.copy(stages = value.stages.map {
            if (it.kind == kind) DiagnosticStageResult(kind, status, elapsedMillis, detail) else it
        }) }
    }

    private fun terminal(value: NetworkDiagnosticState, active: Flight, status: DiagnosticStatus,
        reason: String): NetworkDiagnosticState = value.copy(status = status,
        elapsedMillis = (active.finishedAt.get() - active.startedAt).coerceAtLeast(0), message = reason,
        stages = value.stages.map {
            if (it.status == DiagnosticStageStatus.RUNNING) it.copy(
                status = if (status == DiagnosticStatus.CANCELLED) DiagnosticStageStatus.CANCELLED
                    else if (status == DiagnosticStatus.UNAVAILABLE) DiagnosticStageStatus.UNAVAILABLE
                    else DiagnosticStageStatus.FAILED,
                elapsedMillis = (active.finishedAt.get() - active.stageStartedAt.get()).coerceAtLeast(0),
                detail = reason,
            ) else it
        })

    private fun abort(active: Flight, status: DiagnosticStatus, reason: String) {
        active.finishedAt.compareAndSet(0L, SystemClock.elapsedRealtime())
        if (!active.abortOutcome.compareAndSet(null, status to reason)) return
        active.cancelled.set(true)
        active.deadline?.cancel(false)
        active.dnsSignal.getAndSet(null)?.cancel()
        active.dnsCompletion.getAndSet(null)?.countDown()
        // Close the raw transport, not an SSL close_notify operation, so cancellation cannot wait on TLS.
        runCatching { active.socket.getAndSet(null)?.close() }
        dispatchMain {
            if (flight === active && !disposed) update(terminal(state, active, status, reason))
        }
    }

    private fun post(active: Flight, transform: (NetworkDiagnosticState) -> NetworkDiagnosticState) {
        main.post { if (flight === active && !active.cancelled.get() && !disposed) update(transform(state)) }
    }

    private fun update(value: NetworkDiagnosticState) { state = value; onChanged(value) }
    private fun dispatchMain(action: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) action() else main.post(action)
    }
    private fun checkMain() = check(Looper.myLooper() == Looper.getMainLooper()) {
        "Network diagnostic lifecycle must run on the main thread"
    }
    private fun elapsed(start: Long): Long = (SystemClock.elapsedRealtime() - start).coerceAtLeast(0)
    private fun safeCancellationReason(reason: String): String = when (reason) {
        "network_changed", "route_changed", "background", "app_backgrounded", "panel_closed",
        "disposed", "cancelled" -> reason
        else -> "cancelled"
    }

    private class ProbeFailure(val reason: String, val unavailable: Boolean = false) : IOException()
    private class Flight(val origin: HttpsOrigin, val applied: AppliedNetworkRoute, val startedAt: Long) {
        val cancelled = AtomicBoolean(false)
        val abortOutcome = AtomicReference<Pair<DiagnosticStatus, String>?>(null)
        val socket = AtomicReference<Socket?>(null)
        val dnsSignal = AtomicReference<CancellationSignal?>(null)
        val dnsCompletion = AtomicReference<CountDownLatch?>(null)
        val stageKind = AtomicReference<DiagnosticStageKind?>(null)
        val stageStartedAt = AtomicLong(startedAt)
        val finishedAt = AtomicLong(0L)
        @Volatile var deadline: ScheduledFuture<*>? = null
    }

    companion object {
        const val TOTAL_TIMEOUT_MS = 15_000L
        private const val DNS_TIMEOUT_MS = 4_000L
        private const val TCP_TIMEOUT_MS = 4_000L
        private const val CONNECT_TIMEOUT_MS = 4_000L
        private const val TLS_TIMEOUT_MS = 5_000L
        private const val MAX_PROXY_HEADER_BYTES = 8_192
    }
}
