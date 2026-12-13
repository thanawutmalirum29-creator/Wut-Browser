package dev.wut.browser.engine

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DirectHostsTest {
    @Test fun onlyCanonicalPublicHttpsOriginsCanReceiveTheGrant() {
        assertTrue(DirectHosts.publicOrigin("https://8.8.8.8"))
        assertTrue(DirectHosts.publicOrigin("https://host.example.com"))
        for (host in listOf("localhost", "server.internal", "127.0.0.1", "127.1", "0177.0.0.1",
            "10.0.0.1", "100.64.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
            "168.63.129.16", "192.0.2.2", "203.0.113.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
            "[::1]", "1.2.3.400", "8.8.8.8:443", "user@host.com", "host.com/secret", "host.com#abc")) {
            assertFalse(host, DirectHosts.publicOrigin("https://$host"))
        }
        assertFalse(DirectHosts.publicOrigin("http://host.example.com"))
    }
}
