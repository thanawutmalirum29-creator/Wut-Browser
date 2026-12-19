package dev.wut.browser.engine

import dev.wut.browser.network.NetworkIssueKind
import org.junit.Assert.assertEquals
import org.junit.Test

class WebRequestWindowTest {
    @Test fun separatesTransportErrorsFromHttpResponsesAndExpiresEachSecond() {
        var second = 100L
        val meters = List(7) { WebRequestWindow { second } }
        val game = meters[2]
        game.networkError(NetworkIssueKind.DNS)
        game.networkError(NetworkIssueKind.CONNECTION)
        game.networkError(NetworkIssueKind.TIMEOUT)
        game.networkError(NetworkIssueKind.CERTIFICATE)
        game.networkError(NetworkIssueKind.TLS_HANDSHAKE)
        game.networkError(NetworkIssueKind.HTTP_STATUS)
        second++
        game.error(429)
        game.error(503)
        game.error(404)
        val zero = WebRequestWindow.Totals(0,0,0,0,0,0,0,0)
        meters.filterNot { it === game }.forEach { assertEquals(zero, it.totals()) }
        second = 159
        assertEquals(zero.copy(limited=1, failures=1, dns=1, connection=1, timeouts=1, tls=2), game.totals())
        second = 160
        assertEquals(zero.copy(limited=1, failures=1), game.totals())
        game.error(500)
        second = 161
        assertEquals(zero.copy(failures=1), game.totals())
    }
}
