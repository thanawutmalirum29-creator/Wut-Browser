package dev.wut.browser.core

import org.junit.Assert.*
import org.junit.Test

/** Pure policy tests; they do not claim Android routing, VPN, DNS, or TLS has executed. */
class NetworkPolicyTest {
    private val direct = listOf(SelectedProxy(SelectedProxyKind.DIRECT))

    @Test fun defaultUsesOnlyAnAgreedSystemRoute() {
        val settings = NetworkSettings()
        assertEquals(NetworkMode.SYSTEM, settings.mode)
        assertNull(NetworkPolicy.validate(settings))
        assertEquals(DiagnosticRouteKind.SYSTEM_DIRECT,
            resolve(settings, SystemProxyKind.NONE, selected = direct).route?.kind)
        assertNull(resolve(settings, SystemProxyKind.UNKNOWN, selected = direct).route)
        assertNull(resolve(settings, SystemProxyKind.NONE, selected = null).route)
    }

    @Test fun administratorProxyAcceptsOnlyHostAndValidPort() {
        val safe = NetworkSettings(NetworkMode.MANUAL_PROXY, " Proxy.Example ", 3128)
        assertNull(NetworkPolicy.validate(safe))
        assertEquals("proxy.example:3128", NetworkPolicy.proxyAuthority(safe))
        assertEquals("proxy.example", NetworkPolicy.normalize(safe).proxyHost)
        for (host in listOf("https://proxy.example", "user:password@proxy.example", "proxy/path",
            "proxy?token=secret", "proxy#fragment", "proxy\r\nHost:other", "127.1", "999.1.1.1",
            "127.00.0.1", "[fe80::1%wlan0]", "proxy|other", "")) {
            assertNotNull(host, NetworkPolicy.validate(safe.copy(proxyHost = host)))
            assertNull(host, NetworkPolicy.proxyAuthority(safe.copy(proxyHost = host)))
        }
        for (port in listOf(-1, 0, 65536, Int.MAX_VALUE)) {
            assertEquals("proxy_port_invalid", NetworkPolicy.validate(safe.copy(proxyPort = port)))
        }
    }

    @Test fun literalAndInternationalHostsAreCanonicalWithoutDns() {
        assertEquals("[2001:db8::1]:8080", NetworkPolicy.proxyAuthority(
            NetworkSettings(NetworkMode.MANUAL_PROXY, "[2001:DB8::1]", 8080)))
        assertEquals("xn--bcher-kva.example", NetworkPolicy.normalizedHost("BÜCHER.example"))
        assertTrue(NetworkPolicy.isIpLiteral("2001:db8::1"))
        assertTrue(NetworkPolicy.isIpLiteral("127.0.0.1"))
        assertFalse(NetworkPolicy.isIpLiteral("proxy.example"))
        assertNull(NetworkPolicy.normalizedHost("2001:::bad"))
    }

    @Test fun invalidSavedModeDoesNotBecomeSystemOrDirect() {
        val settings = NetworkSettings(NetworkMode.UNAVAILABLE, "saved.example", 8080)
        assertEquals("network_mode_unavailable", NetworkPolicy.validate(settings))
        assertEquals(NetworkMode.UNAVAILABLE, NetworkPolicy.normalize(settings).mode)
        assertNull(resolve(settings, SystemProxyKind.NONE, selected = direct).route)
        val invalidManual = NetworkSettings(NetworkMode.MANUAL_PROXY, "", 8080)
        assertEquals(NetworkMode.MANUAL_PROXY, NetworkPolicy.normalize(invalidManual).mode)
        assertNull(resolve(invalidManual, SystemProxyKind.NONE, selected = direct).route)
    }

    @Test fun diagnosticOriginDropsAllPageDataAndRejectsCredentials() {
        val origin = HttpsOrigin.fromUrl("https://EXAMPLE.com:8443/private/account?token=secret#fragment")!!
        assertEquals("https://example.com:8443", origin.displayOrigin)
        assertEquals("example.com:8443", origin.authority)
        assertFalse(origin.toString().contains("secret"))
        assertFalse(origin.toString().contains("account"))
        assertEquals("https://example.com", HttpsOrigin.fromUrl("https://example.com/")?.displayOrigin)
        assertEquals("https://[::1]", HttpsOrigin.fromUrl("https://[::1]/x")?.displayOrigin)
        for (url in listOf("https://user:secret@example.com/", "http://example.com", "file:///secret",
            "javascript:alert(1)", "https://example.com:0/", "https://example.com:65536/",
            "https://example.com/\nsecret", TEST_URL)) {
            assertNull(url, HttpsOrigin.fromUrl(url))
        }
    }

    @Test fun staticSystemProxyMustMatchSelectorExactly() {
        val selected = listOf(SelectedProxy(SelectedProxyKind.HTTP, "PROXY.EXAMPLE", 3128))
        val result = resolve(NetworkSettings(), SystemProxyKind.HTTP, "proxy.example", 3128, selected)
        assertEquals(DiagnosticRoute(DiagnosticRouteKind.SYSTEM_HTTP_PROXY, "proxy.example", 3128), result.route)
        assertNull(resolve(NetworkSettings(), SystemProxyKind.HTTP, "other.example", 3128, selected).route)
        assertNull(resolve(NetworkSettings(), SystemProxyKind.HTTP, "proxy.example", 8080, selected).route)
        assertNull(resolve(NetworkSettings(), SystemProxyKind.NONE, selected = selected).route)
    }

    @Test fun noPacBypassSocksOrAmbiguousDirectFallback() {
        assertEquals("system_pac_diagnostics_unavailable",
            resolve(NetworkSettings(), SystemProxyKind.PAC, selected = direct).unavailableReason)
        assertNull(resolve(NetworkSettings(), SystemProxyKind.HTTP, "proxy.example", 8080, direct).route)
        assertNull(resolve(NetworkSettings(), SystemProxyKind.NONE,
            selected = listOf(SelectedProxy(SelectedProxyKind.SOCKS, "socks.example", 1080))).route)
        val fallback = listOf(SelectedProxy(SelectedProxyKind.HTTP, "proxy.example", 8080),
            SelectedProxy(SelectedProxyKind.DIRECT))
        assertEquals("proxy_selection_ambiguous",
            resolve(NetworkSettings(), SystemProxyKind.HTTP, "proxy.example", 8080, fallback).unavailableReason)
        assertNull(resolve(NetworkSettings(), SystemProxyKind.NONE, selected = emptyList()).route)
    }

    @Test fun manualProxyIsTheOnlyEndpointEvenWhenSystemWouldSelectDirect() {
        val settings = NetworkSettings(NetworkMode.MANUAL_PROXY, "admin.proxy", 8888)
        assertEquals(DiagnosticRoute(DiagnosticRouteKind.MANUAL_HTTP_PROXY, "admin.proxy", 8888),
            resolve(settings, SystemProxyKind.NONE, selected = direct).route)
        assertEquals(DiagnosticRouteKind.MANUAL_HTTP_PROXY,
            resolve(settings, SystemProxyKind.PAC, selected = null).route?.kind)
    }

    @Test fun unsupportedProcessBindingNeverSelectsAnotherNetwork() {
        for (settings in listOf(NetworkSettings(), NetworkSettings(NetworkMode.MANUAL_PROXY, "proxy", 8080))) {
            val result = NetworkPolicy.resolveDiagnosticRoute(settings, SystemProxyKind.NONE,
                null, null, direct, processBoundToNetwork = true)
            assertNull(result.route)
            assertEquals("process_network_binding_unverified", result.unavailableReason)
        }
    }

    private fun resolve(settings: NetworkSettings, kind: SystemProxyKind, host: String? = null,
        port: Int? = null, selected: List<SelectedProxy>?) =
        NetworkPolicy.resolveDiagnosticRoute(settings, kind, host, port, selected)
}
