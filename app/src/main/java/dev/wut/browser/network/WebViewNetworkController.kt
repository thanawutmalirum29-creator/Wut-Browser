package dev.wut.browser.network

import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import dev.wut.browser.core.NetworkMode
import dev.wut.browser.core.NetworkPolicy
import dev.wut.browser.core.NetworkSettings
import java.util.concurrent.Executor

enum class NetworkApplyStatus { UNINITIALIZED, APPLYING, READY, BLOCKED }

data class WebViewNetworkState(
    val status: NetworkApplyStatus = NetworkApplyStatus.UNINITIALIZED,
    val requested: NetworkSettings? = null,
    val applied: NetworkSettings? = null,
    val revision: Long = 0,
    val message: String = "Waiting for saved network settings. / กำลังรอการตั้งค่าเครือข่ายที่บันทึกไว้",
)

enum class NetworkIssueKind { CERTIFICATE, TLS_HANDSHAKE, DNS, CONNECTION, TIMEOUT, PROXY_AUTHENTICATION, HTTP_STATUS, SAFE_BROWSING, OTHER }
enum class NetworkFrameScope { MAIN_FRAME, LIKELY_MAIN_FRAME, RESOURCE_OR_UNKNOWN }

/** Volatile diagnostics: only a sanitized origin is retained, never a URL path/query or credentials. */
data class WebViewNetworkIssue(
    val timestamp: Long,
    val tabId: String,
    val origin: String,
    val kind: NetworkIssueKind,
    val errorCode: Int?,
    val frameScope: NetworkFrameScope,
    val message: String,
)

/**
 * ProxyController is process-wide, so one coordinator serializes changes across Activity instances.
 * No DIRECT entry, bypass destination, PAC script, authentication or VPN binding is introduced.
 * A confirmed configuration is not a reachability test and cannot migrate an existing WebSocket.
 */
object WebViewNetworkController {
    private val main = Handler(Looper.getMainLooper())
    private val callbackExecutor = Executor { task -> main.post(task) }
    val proxyOverrideSupported: Boolean = runCatching {
        WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)
    }.getOrDefault(false)

    var state by mutableStateOf(WebViewNetworkState())
        private set

    private data class Request(
        val settings: NetworkSettings,
        val callbacks: MutableList<(Boolean) -> Unit>,
        var timedOut: Boolean = false,
        var timeout: Runnable? = null,
    )

    private var inFlight: Request? = null
    private var queued: Request? = null
    private val observers = linkedMapOf<Long, (WebViewNetworkState) -> Unit>()
    private var nextObserverId = 0L

    /** Removal never clears the process proxy or changes a running game's connections. */
    fun observe(observer: (WebViewNetworkState) -> Unit): () -> Unit {
        checkMain()
        val id = ++nextObserverId
        observers[id] = observer
        observer(state)
        return { checkMain(); observers.remove(id); Unit }
    }

    /** True means accepted for asynchronous application, not that the endpoint is reachable. */
    fun apply(settings: NetworkSettings, onComplete: (Boolean) -> Unit): Boolean {
        checkMain()
        val normalized = NetworkPolicy.normalize(settings)
        val validation = NetworkPolicy.validate(normalized)
        if (validation != null) {
            publish(NetworkApplyStatus.BLOCKED, normalized, null, validationMessage(validation))
            onComplete(false)
            return false
        }
        if (normalized.mode == NetworkMode.MANUAL_PROXY && !proxyOverrideSupported) {
            publish(NetworkApplyStatus.BLOCKED, normalized, null,
                "This WebView does not support PROXY_OVERRIDE. Manual mode is blocked; no automatic system/direct fallback was selected. / WebView นี้ไม่รองรับ PROXY_OVERRIDE จึงบล็อกโหมดพร็อกซี โดยไม่สลับไปเชื่อมต่อตรงอัตโนมัติ")
            onComplete(false)
            return false
        }
        val pending = inFlight
        if (pending != null) {
            if (pending.timedOut) {
                onComplete(false)
                return false // Native work has no cancellation API; never race a second override.
            }
            if (pending.settings == normalized && queued == null) {
                pending.callbacks.add(onComplete)
            } else if (queued?.settings == normalized) {
                queued!!.callbacks.add(onComplete)
            } else {
                queued?.let { deliver(it, false) }
                queued = Request(normalized, mutableListOf(onComplete))
                publish(NetworkApplyStatus.APPLYING, normalized, null,
                    "Waiting for the previous process-wide network change. New navigations remain blocked. / รอการเปลี่ยนเครือข่ายทั้งแอปครั้งก่อน โดยยังไม่เปิดหน้าใหม่")
            }
            return true
        }
        if (state.status == NetworkApplyStatus.READY && state.applied == normalized) {
            onComplete(true)
            return true
        }
        begin(Request(normalized, mutableListOf(onComplete)))
        return true
    }

    private fun begin(request: Request) {
        inFlight = request
        publish(NetworkApplyStatus.APPLYING, request.settings, null,
            "Applying network settings to all WebViews and profiles. Existing connections may retain their previous route. / กำลังตั้งค่าเครือข่ายให้ WebView และโปรไฟล์ทั้งหมด การเชื่อมต่อเดิมอาจยังใช้เส้นทางก่อนหน้า")
        if (!proxyOverrideSupported && request.settings.mode == NetworkMode.SYSTEM) {
            complete(request)
            return
        }
        val timeout = Runnable {
            if (inFlight !== request) return@Runnable
            request.timedOut = true
            publish(NetworkApplyStatus.BLOCKED, queued?.settings ?: request.settings, null,
                "WebView did not confirm the network change within 10 seconds. New navigations are blocked. A late callback or app-process restart is required before retrying. / WebView ยังไม่ยืนยันการตั้งค่าภายใน 10 วินาที จึงบล็อกหน้าใหม่ ต้องรอการยืนยันหรือเริ่มโปรเซสแอปใหม่ก่อนลองอีกครั้ง")
            deliver(request, false)
            queued?.let { deliver(it, false) }
            queued = null
        }
        request.timeout = timeout
        main.postDelayed(timeout, 10_000)
        runCatching {
            val controller = ProxyController.getInstance()
            if (request.settings.mode == NetworkMode.SYSTEM) {
                // Clearing restores Android's effective system proxy. An empty ProxyConfig would
                // force direct connections and is deliberately never used for SYSTEM.
                controller.clearProxyOverride(callbackExecutor) { complete(request) }
            } else {
                val authority = requireNotNull(NetworkPolicy.proxyAuthority(request.settings))
                val config = ProxyConfig.Builder()
                    .addProxyRule("http://$authority")
                    .removeImplicitRules()
                    .build()
                controller.setProxyOverride(config, callbackExecutor) { complete(request) }
            }
        }.onFailure {
            main.removeCallbacks(timeout)
            if (inFlight !== request) return@onFailure
            inFlight = null
            publish(NetworkApplyStatus.BLOCKED, request.settings, null,
                "WebView rejected the network configuration (${it.javaClass.simpleName}). No automatic fallback was applied. / WebView ไม่รับการตั้งค่าเครือข่าย และไม่มีการสลับเส้นทางอัตโนมัติ")
            deliver(request, false)
            queued?.let { deliver(it, false) }
            queued = null
        }
    }

    private fun complete(request: Request) {
        checkMain()
        if (inFlight !== request) return
        request.timeout?.let(main::removeCallbacks)
        inFlight = null
        if (request.timedOut) {
            // The route now has an acknowledgement, but the original caller was told it failed.
            // Require an explicit retry instead of silently enabling pages after a timeout.
            publish(NetworkApplyStatus.BLOCKED, state.requested, null,
                "A late network acknowledgement arrived. Retry the desired configuration explicitly. / WebView ยืนยันการตั้งค่าล่าช้า กรุณากดใช้การตั้งค่าที่ต้องการอีกครั้ง")
            return
        }
        val next = queued
        queued = null
        if (next != null) {
            deliver(request, false)
            begin(next)
            return
        }
        val detail = if (request.settings.mode == NetworkMode.SYSTEM)
            "System network settings are active. Android manages the VPN and system proxy. / ใช้การตั้งค่าเครือข่ายระบบ โดย Android จัดการ VPN และพร็อกซีระบบ"
        else "Manual HTTP proxy acknowledged for future WebView connections, without direct fallback. Reachability is not yet tested; existing sockets may retain their old route. / ยืนยันพร็อกซี HTTP สำหรับการเชื่อมต่อ WebView ใหม่แล้ว โดยไม่เชื่อมต่อตรงสำรอง ยังไม่ได้ทดสอบการเข้าถึง และซ็อกเก็ตเดิมอาจยังใช้เส้นทางเก่า"
        publish(NetworkApplyStatus.READY, request.settings, request.settings, detail)
        deliver(request, true)
    }

    private fun deliver(request: Request, success: Boolean) {
        val callbacks = request.callbacks.toList()
        request.callbacks.clear()
        callbacks.forEach { it(success) }
    }

    private fun publish(status: NetworkApplyStatus, requested: NetworkSettings?, applied: NetworkSettings?, message: String) {
        state = WebViewNetworkState(status, requested, applied, state.revision + 1, message)
        observers.values.toList().forEach { it(state) }
    }

    fun validationMessage(code: String): String = when (code) {
        "proxy_host_invalid" -> "Enter only the administrator's proxy hostname or IP address, without scheme, credentials, path or PAC URL. / ระบุเฉพาะชื่อโฮสต์หรือ IP พร็อกซีจากผู้ดูแล โดยไม่ใส่สคีม ข้อมูลเข้าสู่ระบบ พาธ หรือ PAC URL"
        "proxy_port_invalid" -> "Proxy port must be between 1 and 65535. / พอร์ตพร็อกซีต้องอยู่ระหว่าง 1 ถึง 65535"
        else -> "The saved network mode is unavailable. Choose an explicit supported mode before opening pages. / ไม่รองรับโหมดเครือข่ายที่บันทึกไว้ กรุณาเลือกโหมดที่รองรับก่อนเปิดหน้าเว็บ"
    }

    private fun checkMain() = check(Looper.myLooper() == Looper.getMainLooper()) { "Network configuration must be coordinated on the main thread" }
}
