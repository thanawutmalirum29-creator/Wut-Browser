package dev.wut.browser.engine

import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import dev.wut.browser.host.HostRejection
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DirectHostsTest {
    @Test fun unboundedPeerRemainsAvailableAndOlderHostsKeepTheirCapacity() {
        val row = JSONObject().put("token", "c".repeat(64))
        val info = JSONObject().put("id", "d".repeat(64)).put("name", "Owned").put("platform", "Android")
            .put("appShare", "view").put("sessions", 1)
        fun describe() = DirectHosts.peerMachine(row, info, "TCP")
        assertTrue(describe().available)
        info.put("unbounded", false).put("capacity", 2)
        assertTrue(describe().details.contains("1/2"))
        assertTrue(describe().available)
        info.put("sessions", 2)
        assertFalse(describe().available)
        info.put("sessions", 65).put("unbounded", true).put("capacity", JSONObject.NULL)
        val current = describe()
        assertTrue(current.available)
        assertTrue(current.details.contains("65/∞"))
        assertEquals("view", current.appShare)
        assertEquals(429, JSONObject().peerFailure(HostRejection("busy")).getInt("status"))
        assertFalse(JSONObject().peerFailure(Exception("busy")).has("error"))
    }

    @Test fun qrReaderAcceptsOnlyWutInvitationsBeforePairing() {
        fun scan(text: String): String {
            val size = 600
            val bitmap = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size)
            val pixels = IntArray(size * size) { if (bitmap[it % size, it / size]) 0xff000000.toInt() else -1 }
            return DirectInvitation.decode(size, size, pixels)
        }
        val code = "WUT1." + "aB0-_".repeat(80)
        assertEquals(code, scan(code))
        assertTrue(runCatching { scan("https://example.test/") }.exceptionOrNull() is IllegalArgumentException)
    }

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

    @Test fun onlyAnAuthenticatedRecoveryResultCanRequestReopen() {
        val response = JSONObject().put("request", "owned-request")
            .peerFailure(HostRejection("recovering"))
        assertEquals(503, response.getInt("status"))
        assertEquals("recovering", response.getString("error"))
        assertEquals("owned-request", response.getString("request"))
        // Network errors, supplied exception messages and other host failures
        // must never acquire the recovery authority from a previous response.
        for (cause in listOf(Exception("recovering"), java.io.IOException("recovering"),
            HostRejection("gone"), HostRejection("busy"), HostRejection("denied"), HostRejection("unknown"))) {
            response.peerFailure(cause)
            assertFalse(response.has("error"))
        }
        assertFalse(response.toString().contains("unknown"))
    }
}
