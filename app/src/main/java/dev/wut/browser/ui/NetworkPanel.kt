package dev.wut.browser.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.wut.browser.MainActivity
import dev.wut.browser.core.*
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.engine.WebRequestWindow
import dev.wut.browser.network.NetworkApplyStatus

/** Event-driven status and an explicit, bounded probe. Opening this panel sends no network probe. */
@Composable
internal fun NetworkPanel(activity: MainActivity, engine: BrowserEngine, th: Boolean) {
    fun t(en: String, thai: String) = if (th) thai else en
    val saved = engine.settings.network
    val snapshot = activity.networkSnapshot
    val applied = engine.networkState
    val result = activity.networkDiagnosticState
    var mode by remember(saved) { mutableStateOf(saved.mode) }
    var host by remember(saved) { mutableStateOf(saved.proxyHost) }
    var port by remember(saved) { mutableStateOf(saved.proxyPort.toString()) }
    var authorized by remember(saved) { mutableStateOf(false) }
    val draft = NetworkSettings(mode, host, port.toIntOrNull() ?: 0)
    val invalid = NetworkPolicy.validate(draft)
    val applying = applied.status == NetworkApplyStatus.APPLYING
    val currentUrl = engine.tab(engine.selectedId)?.url
    val currentOrigin = currentUrl?.let(HttpsOrigin::fromUrl)

    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(t("Connection", "สถานะการเชื่อมต่อ"), fontWeight = FontWeight.SemiBold)
        NetworkMetric(t("Android network", "เครือข่าย Android"), when {
            snapshot.blocked == true -> t("Blocked by Android", "Android จำกัดการเชื่อมต่อ")
            !snapshot.available -> t("Unavailable", "ยังไม่พบเครือข่าย")
            snapshot.captivePortal == true -> t("Network sign-in required", "เครือข่ายต้องเข้าสู่ระบบ")
            snapshot.validated == true -> t("Internet validated by Android", "Android ตรวจพบอินเทอร์เน็ต")
            else -> t("Connected · internet unconfirmed", "เชื่อมต่อแล้ว · ยังไม่ยืนยันอินเทอร์เน็ต")
        })
        NetworkMetric(t("Transport", "ช่องทาง"), snapshot.transports.joinToString(" · ") { transport ->
            when (transport) {
                NetworkTransport.WIFI -> "Wi-Fi"
                NetworkTransport.CELLULAR -> t("Mobile data", "ข้อมูลมือถือ")
                NetworkTransport.ETHERNET -> "Ethernet"
                NetworkTransport.VPN -> "VPN"
                NetworkTransport.OTHER -> t("Other", "ช่องทางอื่น")
            }
        }.ifEmpty { "—" })
        NetworkMetric(t("Android VPN", "VPN ของ Android"), when {
            !snapshot.available -> "—"
            NetworkTransport.VPN in snapshot.transports -> t("Detected on this app's network", "พบในเครือข่ายที่แอปใช้อยู่")
            else -> t("Not reported on this app's network", "ไม่พบในสถานะเครือข่ายของแอป")
        })
        NetworkMetric(t("System proxy", "Proxy ของระบบ"), when (snapshot.systemProxyKind) {
            SystemProxyKind.NONE -> t("None", "ไม่ได้ตั้งค่า")
            SystemProxyKind.HTTP -> "${snapshot.systemProxyHost}:${snapshot.systemProxyPort}"
            SystemProxyKind.PAC -> t("PAC · managed by Android", "PAC · Android เป็นผู้จัดการ")
            SystemProxyKind.UNKNOWN -> t("Unavailable", "ตรวจไม่ได้")
        })
        if (snapshot.metered == true) Text(t("Android reports a metered connection.", "Android ระบุว่าเครือข่ายนี้มีการคิดปริมาณข้อมูล"), fontSize = 12.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = { activity.openNetworkSettings(true) }) { Text(t("Android VPN settings", "ตั้งค่า VPN ของ Android")) }
            TextButton(onClick = { activity.openNetworkSettings(false) }) { Text(t("Network settings", "ตั้งค่าเครือข่าย")) }
        }
        Text(t("Wut uses the network Android assigns to this app. Internet validation does not prove that a particular game is reachable.",
            "Wut ใช้เส้นทางที่ Android กำหนดให้แอป การตรวจพบอินเทอร์เน็ตยังไม่ยืนยันว่าเข้าเกมแต่ละบริการได้"), fontSize = 12.sp)

        HorizontalDivider(Modifier.padding(vertical = 8.dp))
        VisibleLocalTraffic(engine, th)
        Text(t("Connection mode", "โหมดการเชื่อมต่อ"), fontWeight = FontWeight.SemiBold)
        NetworkOption(mode == NetworkMode.SYSTEM, t("Follow Android · default", "ตามการตั้งค่า Android · ค่าเริ่มต้น"), !applying) { mode = NetworkMode.SYSTEM }
        Text(t("Connect directly when no system proxy is configured; use Android's assigned VPN/proxy when present.",
            "เชื่อมต่อโดยตรงเมื่อระบบไม่ได้ตั้ง Proxy และใช้ VPN/Proxy ตามที่ Android กำหนดเมื่อมีการตั้งค่า"), fontSize = 12.sp)
        NetworkOption(mode == NetworkMode.MANUAL_PROXY, t("Administrator-approved HTTP proxy", "HTTP Proxy ที่ผู้ดูแลอนุญาต"), !applying && engine.proxyOverrideSupported) { mode = NetworkMode.MANUAL_PROXY }
        if (!engine.proxyOverrideSupported) Text(t("This WebView does not support app proxy overrides. System networking remains available.",
            "WebView รุ่นนี้ไม่รองรับการตั้ง Proxy ภายในแอป ยังใช้เครือข่ายตามระบบ Android ได้"), color = MaterialTheme.colorScheme.error, fontSize = 12.sp)
        if (mode == NetworkMode.MANUAL_PROXY) {
            WutTextField(th, host, { host = it.take(254); authorized = false }, label = { Text(t("Proxy host or IP", "ชื่อโฮสต์หรือ IP ของ Proxy")) },
                singleLine = true, modifier = Modifier.fillMaxWidth(), enabled = !applying,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
            WutTextField(th, port, { port = it.filter(Char::isDigit).take(5); authorized = false }, label = { Text(t("Port", "พอร์ต")) },
                singleLine = true, modifier = Modifier.fillMaxWidth(), enabled = !applying,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            Text(t("HTTPS and secure WebSockets use an HTTP CONNECT tunnel. This version has no proxy password, SOCKS or PAC editor, and no direct fallback if the selected proxy fails.",
                "HTTPS และ WebSocket แบบปลอดภัยใช้ HTTP CONNECT รุ่นนี้ยังไม่รองรับรหัสผ่าน Proxy, SOCKS หรือการกรอก PAC และไม่สลับไปต่อโดยตรงเมื่อ Proxy ที่เลือกใช้ไม่ได้"), fontSize = 12.sp)
            Row(Modifier.fillMaxWidth().clickable(enabled = !applying) { authorized = !authorized }, verticalAlignment = Alignment.CenterVertically) {
                Checkbox(authorized, { authorized = it }, enabled = !applying)
                Text(t("My network administrator permits this proxy.", "ผู้ดูแลเครือข่ายอนุญาตให้ใช้ Proxy นี้"), fontSize = 13.sp)
            }
        }
        if (invalid != null) Text(networkReason(invalid, th), color = MaterialTheme.colorScheme.error, fontSize = 12.sp)
        Text(t("The chosen proxy applies to every Wut tab and profile, and to Wut's update downloads. External apps keep their own Android network settings. Existing game pages are not reloaded; route changes can still affect their next requests or reconnects.",
            "Proxy ที่เลือกใช้กับทุกแท็บ ทุกโปรไฟล์ และการดาวน์โหลดอัปเดตของ Wut ส่วนแอปภายนอกใช้การตั้งค่าของตนเอง แอปจะไม่รีโหลดหน้าเกม แต่การเปลี่ยนเส้นทางยังอาจมีผลกับคำขอครั้งถัดไปหรือการเชื่อมต่อใหม่"), fontSize = 12.sp)
        Button(onClick = {
            activity.networkDiagnostics.cancel("route_changed")
            engine.applyNetworkSettings(NetworkPolicy.normalize(draft))
        }, enabled = !applying && invalid == null && (mode != NetworkMode.MANUAL_PROXY || (authorized && engine.proxyOverrideSupported))) {
            Text(if (applying) t("Applying…", "กำลังตั้งค่า…") else t("Apply connection mode", "ใช้โหมดการเชื่อมต่อนี้"))
        }
        Text(networkMessage(applied.message, th), fontSize = 12.sp, color = if (engine.networkReady) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error)
        if (applied.status == NetworkApplyStatus.BLOCKED) TextButton(onClick = { engine.retryNetworkSettings() }) { Text(t("Retry saved configuration", "ลองใช้ค่าที่บันทึกอีกครั้ง")) }

        HorizontalDivider(Modifier.padding(vertical = 8.dp))
        Text(t("Check the selected website", "ตรวจการเชื่อมต่อเว็บไซต์ที่เลือก"), fontWeight = FontWeight.SemiBold)
        Text(currentOrigin?.displayOrigin ?: t("Select an HTTPS website first.", "เลือกแท็บเว็บไซต์ HTTPS ก่อน"), fontSize = 13.sp)
        Text(t("One bounded DNS/TCP/TLS check when you tap the button. No game page, cookies or credentials are sent. Times are this probe's elapsed time, not game ping, FPS or a bandwidth test.",
            "ตรวจ DNS/TCP/TLS แบบจำกัดเวลาเมื่อกดปุ่ม ไม่ส่งหน้าเกม คุกกี้ หรือรหัสผ่าน ตัวเลขเป็นเวลาที่ใช้ตรวจครั้งนี้ ไม่ใช่ค่า ping, FPS หรือการทดสอบความเร็วอินเทอร์เน็ตของเกม"), fontSize = 12.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { currentUrl?.let { activity.networkDiagnostics.start(it) } }, enabled = engine.networkReady && currentOrigin != null && !result.running) {
                Text(t("Check connection", "ตรวจการเชื่อมต่อ"))
            }
            if (result.running) TextButton(onClick = { activity.networkDiagnostics.cancel() }) { Text(t("Cancel", "ยกเลิก")) }
        }
        if (result.status != DiagnosticStatus.IDLE) {
            Text(result.origin?.displayOrigin.orEmpty(), fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
            result.route?.let { route -> NetworkMetric(t("Probe route", "เส้นทางที่ตรวจ"), when (route.kind) {
                DiagnosticRouteKind.SYSTEM_DIRECT -> t("Android · direct", "Android · โดยตรง")
                DiagnosticRouteKind.SYSTEM_HTTP_PROXY -> t("Android system proxy", "Proxy ของ Android")
                DiagnosticRouteKind.MANUAL_HTTP_PROXY -> t("Selected proxy", "Proxy ที่เลือก")
            }) }
            result.stages.forEach { stage ->
                val label = when (stage.kind) {
                    DiagnosticStageKind.TARGET_DNS -> t("Website DNS", "DNS เว็บไซต์")
                    DiagnosticStageKind.PROXY_DNS -> t("Proxy DNS", "DNS ของ Proxy")
                    DiagnosticStageKind.TCP -> "TCP"
                    DiagnosticStageKind.PROXY_CONNECT -> "Proxy CONNECT"
                    DiagnosticStageKind.TLS -> "TLS"
                }
                val value = when (stage.status) {
                    DiagnosticStageStatus.WAITING -> t("Waiting", "รอ")
                    DiagnosticStageStatus.RUNNING -> t("Checking…", "กำลังตรวจ…")
                    DiagnosticStageStatus.SUCCEEDED -> t("Passed", "ผ่าน")
                    DiagnosticStageStatus.FAILED -> t("Failed", "ไม่ผ่าน")
                    DiagnosticStageStatus.UNAVAILABLE -> t("Unavailable", "ตรวจไม่ได้")
                    DiagnosticStageStatus.SKIPPED -> t("Not measured", "ไม่ได้วัด")
                    DiagnosticStageStatus.CANCELLED -> t("Cancelled", "ยกเลิก")
                } + (stage.elapsedMillis?.let { " · $it ms" } ?: "")
                NetworkMetric(label, value)
                stage.detail?.let { Text(networkReason(it, th), fontSize = 11.sp) }
            }
            result.elapsedMillis?.let { NetworkMetric(t("Total elapsed", "เวลารวมในการตรวจ"), "$it ms") }
            result.message?.let { Text(networkReason(it, th), fontSize = 12.sp) }
            Text(t("TLS success proves only the checked connection at that moment. The game's login, CDN and WebSocket endpoints may differ.",
                "TLS ผ่านยืนยันเฉพาะการเชื่อมต่อที่ตรวจ ณ เวลานั้น ระบบล็อกอิน CDN และ WebSocket ของเกมอาจใช้คนละปลายทาง"), fontSize = 11.sp)
        }
        NetworkIssues(engine, th)
    }
}

@Composable private fun NetworkOption(selected: Boolean, label: String, enabled: Boolean, select: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = select), verticalAlignment = Alignment.CenterVertically) {
        RadioButton(selected, onClick = select, enabled = enabled)
        Text(label, fontSize = 13.sp)
    }
}

@Composable private fun NetworkMetric(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f), fontSize = 12.sp)
        Text(value, Modifier.weight(1.15f), fontSize = 12.sp, color = MaterialTheme.colorScheme.secondary)
    }
}

internal fun networkReason(reason: String, th: Boolean): String {
    if (!th) return when (reason) {
        "proxy_host_invalid" -> "Enter a hostname or IP address only, without https://, a username, password, or path."
        "proxy_port_invalid" -> "Enter a port number from 1 to 65535."
        "network_mode_unavailable" -> "The saved network mode is unavailable. Choose the connection mode you want to use."
        else -> reason.replace('_', ' ')
    }
    return when (reason) {
        "network_mode_unavailable" -> "รูปแบบเครือข่ายที่บันทึกยังใช้ไม่ได้ กรุณาเลือกค่าที่ต้องการใหม่"
        "proxy_host_invalid" -> "กรอกชื่อโฮสต์หรือ IP เท่านั้น ไม่ใส่ https:// ชื่อผู้ใช้ รหัสผ่าน หรือเส้นทาง"
        "proxy_port_invalid" -> "พอร์ตต้องเป็นตัวเลขตั้งแต่ 1 ถึง 65535"
        "system_pac_diagnostics_unavailable" -> "เครือข่ายใช้ PAC: ให้ WebView ทำตามระบบตามปกติ แต่เครื่องมือตรวจนี้ยังยืนยันเส้นทาง PAC ไม่ได้"
        "system_proxy_unknown", "proxy_selector_unavailable", "proxy_selection_ambiguous", "system_proxy_selection_disagrees" -> "ยังยืนยันเส้นทาง Proxy สำหรับการตรวจไม่ได้ จึงไม่ได้ลองต่อโดยตรงแทน"
        "process_network_binding_unverified" -> "โปรเซสถูกกำหนดเครือข่ายเฉพาะ เครื่องมือตรวจยังยืนยันเส้นทางนี้ไม่ได้"
        "network_unavailable", "network_service_unavailable" -> "ยังไม่พบเครือข่ายที่แอปใช้ได้"
        "network_permission_unavailable", "network_monitor_unavailable" -> "Android ไม่ได้ให้ข้อมูลเครือข่ายที่จำเป็น"
        "monitor_stopped", "app_backgrounded", "background" -> "หยุดตรวจเมื่อแอปอยู่เบื้องหลัง"
        "cancelled", "panel_closed", "disposed" -> "ยกเลิกการตรวจแล้ว"
        "network_changed", "route_changed" -> "ยกเลิกการตรวจเพราะเส้นทางเครือข่ายเปลี่ยน"
        "target_dns_delegated_to_proxy" -> "Proxy เป็นผู้หา DNS ของเว็บไซต์ จึงไม่มีเวลา DNS ปลายทางที่วัดในเครื่อง"
        "dns_timeout" -> "หา DNS ไม่สำเร็จภายในเวลาที่กำหนด"
        "dns_failed", "dns_resolution_failed" -> "หา DNS ไม่สำเร็จ อาจเกิดจาก DNS หรือข้อจำกัดเครือข่าย ยังระบุผู้บล็อกไม่ได้"
        "tcp_timeout" -> "เชื่อมต่อ TCP ไม่สำเร็จภายในเวลาที่กำหนด"
        "tcp_failed" -> "เชื่อมต่อ TCP ไม่สำเร็จ ตรวจเครือข่ายและปลายทางที่ตั้งไว้"
        "tls_failed", "tls_certificate_rejected", "tls_handshake_or_validation_failed" -> "ตรวจสอบ TLS หรือใบรับรอง/ชื่อโฮสต์ไม่ผ่าน ไม่อนุญาตให้ข้ามการตรวจ"
        "tls_connection_failed" -> "สร้างการเชื่อมต่อ TLS ไม่สำเร็จ ยังระบุสาเหตุเฉพาะของเครือข่ายหรือเซิร์ฟเวอร์ไม่ได้"
        "tls_timeout" -> "ตรวจ TLS ไม่สำเร็จภายในเวลาที่กำหนด"
        "proxy_authentication_required" -> "Proxy ขอการยืนยันตัวตน รุ่นนี้ยังไม่รองรับรหัสผ่าน Proxy"
        "proxy_connect_rejected" -> "Proxy ไม่ยอมเปิดการเชื่อมต่อไปยังเว็บไซต์นี้ ให้ตรวจสอบกับผู้ดูแลเครือข่าย"
        "dns_timeout_api_unavailable", "cancellable_dns_unavailable", "bounded_dns_requires_android_10" -> "Android รุ่นนี้ไม่มี API หา DNS ที่ยกเลิกได้ เครื่องมือตรวจจึงไม่เริ่มงานที่อาจค้าง แต่ยังเปิดเว็บตามปกติได้"
        "tls_verified", "tls_certificate_and_hostname_verified" -> "ตรวจใบรับรองและชื่อโฮสต์ TLS ผ่าน"
        "network_route_not_ready", "webview_route_not_ready" -> "รอการยืนยันเส้นทางจาก WebView ก่อนตรวจ"
        "invalid_https_origin", "diagnostic_https_origin_required" -> "ต้องเลือกเว็บไซต์ HTTPS ที่มีปลายทางเครือข่ายจริง"
        "checking_effective_route" -> "กำลังตรวจสอบเส้นทางที่ใช้อยู่"
        "connection_diagnostic_only" -> "กำลังวัดการเชื่อมต่อทดสอบครั้งนี้"
        "numeric_endpoint_no_dns" -> "ปลายทางเป็น IP อยู่แล้ว จึงไม่มีขั้นตอน DNS และไม่มีค่า DNS ที่วัด"
        "diagnostic_timeout" -> "การตรวจเกินเวลา 15 วินาที ยุติการตรวจแล้วโดยไม่ลองเปลี่ยนเส้นทาง"
        "connection_stage_timeout" -> "ขั้นตอนนี้ไม่สำเร็จภายในเวลาที่กำหนด"
        "connection_failed" -> "เชื่อมต่อปลายทางตามเส้นทางที่เลือกไม่สำเร็จ ไม่มีการลองออกทางอื่น"
        "proxy_connect_timeout" -> "Proxy ไม่ตอบคำขอ CONNECT ภายในเวลาที่กำหนด"
        "proxy_connect_incomplete" -> "Proxy ปิดการเชื่อมต่อก่อนส่งคำตอบ CONNECT ครบ"
        "proxy_response_invalid", "proxy_response_too_large" -> "คำตอบจาก Proxy ไม่ตรงรูปแบบหรือเกินขนาดที่รับได้"
        "route_unavailable", "diagnostic_unavailable" -> "ยังตรวจเส้นทางนี้ไม่ได้ด้วยเครื่องมือรุ่นนี้"
        else -> reason.replace('_', ' ')
    }
}

private fun networkMessage(message: String, th: Boolean): String {
    val parts = message.split(" / ", limit = 2)
    return if (th) parts.last() else parts.first()
}

/** Read existing counters only. Never load, select or resume a tab for diagnostics. */
@Composable private fun VisibleLocalTraffic(engine: BrowserEngine, th: Boolean) {
    if (engine.visibleIds.size < 2) return
    val meters = engine.tabs.mapIndexedNotNull { index, tab ->
        if (tab.id !in engine.visibleIds) return@mapIndexedNotNull null
        val page = engine.roomResident(tab.id) as? WebsiteView ?: return@mapIndexedNotNull null
        (index + 1) to page.traffic
    }
    if (meters.isEmpty()) return
    fun read() = meters.map { (number, meter) -> number to meter.totals() }
    val screens by produceState(read(), meters) {
        while (true) {
            value = read()
            kotlinx.coroutines.delay(1000)
        }
    }
    SettingsGroup {
        Text(if (th) "จอ Local ที่แสดง · 60 วินาทีล่าสุด" else "Visible Local screens · last 60 seconds",
            color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
        for ((number, totals) in screens) {
            Text((if (th) "จอ " else "Screen ") + number.toString().padStart(2, '0') + " · " +
                totals.requests + if (th) " คำขอ" else " requests", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
            Text(totals.errors(th), fontSize = 12.sp)
        }
        if (screens.any { it.second.limited > 0 }) Text(
            if (th) "พบ HTTP 429 รอก่อน แล้วลองใหม่ทีละจอ" else "HTTP 429 detected. Wait before retrying one screen.",
            color = MaterialTheme.colorScheme.error)
        Text(if (th) "นับทั้งหน้าและทรัพยากรย่อย อาจรวมแคช ไม่ครอบคลุม WebSocket และ Service Worker ทั้งหมด แม้ไม่พบข้อผิดพลาด เกมก็อาจหลุดได้"
            else "Includes pages, resources and possibly cached loads. WebSocket and service worker failures may be missing even if a game disconnects.",
            fontSize = 12.sp)
    }
}

private fun WebRequestWindow.Totals.errors(th: Boolean): String = listOfNotNull(
    "DNS $dns".takeIf { dns > 0 },
    (if (th) "เชื่อมต่อไม่ได้ $connection" else "Connection $connection").takeIf { connection > 0 },
    (if (th) "หมดเวลา $timeouts" else "Timeout $timeouts").takeIf { timeouts > 0 },
    "TLS $tls".takeIf { tls > 0 },
    "HTTP 429 × $limited".takeIf { limited > 0 },
    "HTTP 5xx × $failures".takeIf { failures > 0 },
).joinToString(" · ").ifEmpty { if (th) "ไม่พบข้อผิดพลาดกลุ่มนี้" else "No errors in these categories" }

@Composable private fun NetworkIssues(engine: BrowserEngine, th: Boolean) {
    engine.selectedWebsite()?.traffic?.let { meter ->
        val totals by produceState(meter.totals(), meter) {
            while (true) {
                value = meter.totals()
                kotlinx.coroutines.delay(1000)
            }
        }
        SettingsGroup {
            Text(if (th) "แท็บ Local · 60 วินาทีล่าสุด" else "Local tab · last 60 seconds",
                color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
            NetworkMetric(if (th) "คำขอที่ WebView พบ" else "WebView requests", totals.requests.toString())
            NetworkMetric(if (th) "หน้าหลัก / รายการย่อย" else "Main frame / subresources", "${totals.documents} / ${totals.resources}")
            NetworkMetric("HTTP 429 / 5xx", "${totals.limited} / ${totals.failures}")
            if (engine.visibleIds.size == 1) Text(totals.errors(th), fontSize = 12.sp)
            Text(if (th) "อาจรวมแคชและไม่ครอบคลุม WebSocket หรือ Service Worker ตัวเลขนี้ใช้เทียบการโหลดของแต่ละแท็บ"
                else "May include cached loads. WebSockets and service workers may be missing. Compare one tab at a time.",
                fontSize = 12.sp)
            if (totals.limited > 0) Text(if (th) "เว็บจำกัดคำขอ พักก่อนลองใหม่ทีละจอ" else "Site rate limit. Wait before retrying a single screen.",
                color = MaterialTheme.colorScheme.error)
        }
    }
    val issues = engine.networkIssues.filter { it.tabId == engine.selectedId }
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    Text(if (th) "เหตุการณ์เครือข่ายของแท็บนี้" else "This tab's network events", fontWeight = FontWeight.SemiBold)
    if (issues.isEmpty()) Text(if (th) "ยังไม่มีข้อผิดพลาดที่ WebView แจ้งในรอบนี้" else "No errors reported by WebView in this app session.", fontSize = 12.sp)
    issues.take(8).forEach { issue ->
        Text(issue.origin, fontSize = 11.sp, color = MaterialTheme.colorScheme.secondary)
        Text(when (issue.frameScope) {
            dev.wut.browser.network.NetworkFrameScope.MAIN_FRAME -> if (th) "หน้าเว็บหลัก" else "Main page"
            dev.wut.browser.network.NetworkFrameScope.LIKELY_MAIN_FRAME -> if (th) "น่าจะเป็นหน้าเว็บหลัก · ประเมินจากการนำทาง" else "Likely main page · inferred from navigation"
            dev.wut.browser.network.NetworkFrameScope.RESOURCE_OR_UNKNOWN -> if (th) "ทรัพยากรย่อยหรือยังระบุขอบเขตไม่ได้" else "Subresource or uncertain frame"
        }, fontSize = 11.sp)
        // Error details contain several translated fields; do not split away certificate evidence.
        Text(issue.message, fontSize = 12.sp, modifier = Modifier.padding(vertical = 6.dp))
    }
    if (engine.networkIssues.isNotEmpty()) TextButton(onClick = { engine.clearNetworkIssues() }) { Text(if (th) "ล้างรายการเหตุการณ์" else "Clear event list") }
    Text(if (th) "ข้อผิดพลาดของไฟล์ย่อยจะบันทึกไว้โดยไม่สั่งปิดหรือรีโหลดทั้งแท็บ ใบรับรองที่ไม่ผ่านยังถูกปฏิเสธทุกครั้ง" else "Subresource failures are recorded without closing or reloading the whole tab. Invalid certificates are always rejected.", fontSize = 11.sp)
}
