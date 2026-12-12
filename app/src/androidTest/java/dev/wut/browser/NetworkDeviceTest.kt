package dev.wut.browser

import android.content.Context
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import dev.wut.browser.core.*
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.fixtures.ConnectBehavior
import dev.wut.browser.fixtures.LocalConnectProxy
import dev.wut.browser.fixtures.LocalNetworkFixture
import dev.wut.browser.network.ManualNetworkDiagnostics
import dev.wut.browser.network.NetworkApplyStatus
import dev.wut.browser.network.NetworkFrameScope
import dev.wut.browser.network.NetworkIssueKind
import dev.wut.browser.update.ReleaseUpdater
import java.io.Closeable
import java.io.File
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Actual owned HTTPS/WSS and CONNECT traffic, never a game account or public load test. */
@RunWith(AndroidJUnit4::class)
class NetworkDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val owned = mutableListOf<Closeable>()
    private lateinit var scenario: ActivityScenario<MainActivity>
    private lateinit var engine: BrowserEngine
    private val seed = "network-safe-seed"

    @Before fun prepare() {
        assumeTrue("Opt-in disposable build required: -PwutNetworkFixtures=true", BuildConfig.WUT_NETWORK_FIXTURES)
        val store = SessionStore(context)
        store.deleteWebViewState(seed)
        store.save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = seed, url = TEST_URL, title = "Owned network test", isGame = true)),
            selectedTabId = seed,
            settings = BrowserSettings(performanceMode = PerformanceMode.CUSTOM, customResidentCap = 4,
                network = NetworkSettings()),
        ))
        assertTrue("Network test seed saved", store.awaitIdle())
        launch()
        waitFor("Initial platform route acknowledged") { main { engine.sessionReady && engine.networkReady } }
        main { engine.selectTab(seed) }
        waitFor("Owned bundled page ready") { js(seed, "typeof window.fixtureInstanceId === 'string'") == "true" }
    }

    @After fun finish() {
        if (::engine.isInitialized && main { engine.sessionReady }) {
            runCatching { apply(NetworkSettings()) }
        }
        if (::scenario.isInitialized) scenario.close()
        owned.asReversed().forEach { runCatching { it.close() } }
        if (::engine.isInitialized) assertTrue("Final network metadata checkpoint", SessionStore(context).awaitIdle())
    }

    @Test fun systemAndManualProxyUseRealTlsAndKeepTheExistingDocument() {
        assumeTrue("PROXY_OVERRIDE is unsupported on this WebView", main { engine.proxyOverrideSupported })
        val origin = server()
        val proxiedDestination = server()
        val afterClearDestination = server()
        val proxy = proxy(setOf(origin.port, proxiedDestination.port, afterClearDestination.port))
        val id = open(origin.pageUrl)
        val original = main { engine.webView(id) }
        val document = js(id, "window.networkDocumentId")
        val marker = "route-${UUID.randomUUID()}"
        call(id, "window.networkFixture.write(${JSONObject.quote(marker)})")
        assertEquals("echo:owned-wss-message", call(id, "window.networkFixture.socket(${JSONObject.quote(origin.socketUrl)})"))
        assertTrue(origin.webSocketMessages.get() > 0)
        assertTrue(proxy.authorities.isEmpty())

        apply(manual(proxy))
        assertSame(original, main { engine.webView(id) })
        assertEquals(document, js(id, "window.networkDocumentId"))
        // New destinations force fresh connections; old sockets are not assumed to migrate.
        assertEquals("owned-https-response", call(id, "window.networkFixture.fetch(${JSONObject.quote(proxiedDestination.baseUrl + "/probe")})"))
        assertEquals("echo:owned-wss-message", call(id, "window.networkFixture.socket(${JSONObject.quote(proxiedDestination.socketUrl)})"))
        assertTrue(proxy.authorities.contains("127.0.0.1:${proxiedDestination.port}"))
        assertTrue("TLS handshake records traversed the opaque relay", proxy.clientTlsRecords.get() > 0)
        assertTrue(proxy.bytesToOrigin.get() > 0 && proxy.bytesFromOrigin.get() > 0)
        assertMarkers(call(id, "window.networkFixture.read()") as JSONObject, marker)
        val forwardedBeforeClear = proxy.authorities.size
        apply(NetworkSettings())
        assertEquals("owned-https-response", call(id, "window.networkFixture.fetch(${JSONObject.quote(afterClearDestination.baseUrl + "/probe")})"))
        assertEquals("echo:owned-wss-message", call(id, "window.networkFixture.socket(${JSONObject.quote(afterClearDestination.socketUrl)})"))
        assertEquals("SYSTEM cleared override for new connections", forwardedBeforeClear, proxy.authorities.size)
        assertSame(original, main { engine.webView(id) })
        assertEquals(document, js(id, "window.networkDocumentId"))
        assertMarkers(call(id, "window.networkFixture.read()") as JSONObject, marker)
        assertNull(main { engine.tab(id)?.error })
        record("https_wss_route_changes", JSONObject().put("status", "passed").put("sameWebView", true)
            .put("sameDocument", true).put("systemHttpsAndWss", true).put("manualHttpsAndWss", true)
            .put("systemClearVerifiedWithFreshDestination", true).put("relay", proxy.evidence()))
    }

    @Test fun isolatedProfileStoresAndWebViewsSurviveBothRouteChanges() {
        assumeTrue("MULTI_PROFILE unsupported; isolation is not simulated", main { engine.multiProfileSupported })
        assumeTrue("PROXY_OVERRIDE unsupported", main { engine.proxyOverrideSupported })
        val origin = server()
        val proxy = proxy(setOf(origin.port))
        val profileA = main { requireNotNull(engine.createProfile("Owned route A", 0xFF5688EE)) }
        val profileB = main { requireNotNull(engine.createProfile("Owned route B", 0xFFDA8C44)) }
        val a = open(origin.pageUrl, profileA)
        val b = open(origin.pageUrl, profileB)
        val aView = main { engine.webView(a) }; val bView = main { engine.webView(b) }
        val aDocument = js(a, "window.networkDocumentId"); val bDocument = js(b, "window.networkDocumentId")
        val markerA = "A-${UUID.randomUUID()}"; val markerB = "B-${UUID.randomUUID()}"
        call(a, "window.networkFixture.write(${JSONObject.quote(markerA)})")
        call(b, "window.networkFixture.write(${JSONObject.quote(markerB)})")
        for (route in listOf(manual(proxy), NetworkSettings())) {
            apply(route)
            assertSame(aView, main { engine.webView(a) }); assertSame(bView, main { engine.webView(b) })
            assertEquals(aDocument, js(a, "window.networkDocumentId")); assertEquals(bDocument, js(b, "window.networkDocumentId"))
            assertMarkers(call(a, "window.networkFixture.read()") as JSONObject, markerA)
            assertMarkers(call(b, "window.networkFixture.read()") as JSONObject, markerB)
        }
        record("profile_storage_route_changes", JSONObject().put("status", "passed").put("isolatedProfiles", 2)
            .put("stores", JSONArray(listOf("cookie", "localStorage", "IndexedDB", "CacheStorage")))
            .put("sameDocumentsAndViews", true))
    }

    @Test fun failedHttpSubresourceRetainsThePageAndSanitizesItsIssue() {
        val origin = server()
        val id = open(origin.pageUrl)
        val view = main { engine.webView(id) }
        val document = js(id, "window.networkDocumentId")
        main { engine.clearNetworkIssues() }
        assertEquals("resource-error", call(id, "window.networkFixture.missing()"))
        waitFor("Real HTTP 404 resource callback") { main {
            engine.networkIssues.any { it.tabId == id && it.kind == NetworkIssueKind.HTTP_STATUS && it.errorCode == 404 }
        } }
        val issue = main { engine.networkIssues.first { it.tabId == id && it.kind == NetworkIssueKind.HTTP_STATUS && it.errorCode == 404 } }
        assertEquals(NetworkFrameScope.RESOURCE_OR_UNKNOWN, issue.frameScope)
        assertEquals(origin.baseUrl, issue.origin)
        assertFalse(issue.toString().contains("private-fixture-query"))
        assertSame(view, main { engine.webView(id) })
        assertEquals(document, js(id, "window.networkDocumentId"))
        assertNull(main { engine.tab(id)?.error })
        assertEquals(TabLifecycle.Active, main { engine.tab(id)?.state })
        record("subresource_failure", JSONObject().put("status", "passed").put("httpStatus", 404)
            .put("scope", issue.frameScope.name).put("sameDocumentAndView", true).put("queryRetained", false))
    }

    @Test fun untrustedCertificateNeverLoadsOwnedHttpContent() {
        val bad = server(trusted = false)
        main { engine.clearNetworkIssues() }
        val id = main { engine.addTab(bad.pageUrl, profileId = DEFAULT_PROFILE, isGame = true) }
        assertTrue(id.isNotEmpty())
        waitFor("Platform rejected untrusted TLS certificate") { main {
            engine.networkIssues.any { it.tabId == id && it.kind in setOf(NetworkIssueKind.CERTIFICATE, NetworkIssueKind.TLS_HANDSHAKE) }
        } }
        val documentResult = js(id, "typeof window.networkDocumentId === 'string'")
        val observation = main {
            JSONObject().put("status", "observed_before_assertions").put("ownedHttpRequests", bad.requestCount)
                .put("documentPresenceResult", documentResult)
                .put("tabError", engine.tab(id)?.error ?: JSONObject.NULL)
                .put("tabState", engine.tab(id)?.state?.name ?: JSONObject.NULL)
                .put("issues", JSONArray(engine.networkIssues.filter { it.tabId == id }.map {
                    JSONObject().put("kind", it.kind.name).put("origin", it.origin)
                        .put("scope", it.frameScope.name).put("errorCode", it.errorCode ?: JSONObject.NULL)
                        .put("message", it.message)
                }))
        }
        // Preserve observed callback/frame state even if the following regression assertion fails.
        record("untrusted_tls", observation)
        assertEquals("TLS must be rejected before the server receives HTTP", 0, bad.requestCount)
        assertNotEquals("Untrusted document is never executed", "true", documentResult)
        assertNotNull(main { engine.tab(id)?.error })
        InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        observation.put("screenshotCaptured", runCatching {
            device.takeScreenshot(File(context.filesDir, "network-untrusted-main-error.png"))
        }.getOrDefault(false)).put("hierarchyCaptured", runCatching {
            device.dumpWindowHierarchy(File(context.filesDir, "network-untrusted-main-error.xml")); true
        }.getOrDefault(false)).put("visualReviewRequired", true)
        record("untrusted_tls", observation.put("status", "passed").put("certificateAccepted", false))
    }

    @Test fun untrustedTlsSubresourceDoesNotDisconnectTheHealthyDocument() {
        val origin = server()
        val bad = server(trusted = false)
        val id = open(origin.pageUrl)
        val view = main { engine.webView(id) }
        val document = js(id, "window.networkDocumentId")
        // The failing resource has a different exact URL from the successfully committed page.
        val resourceUrl = bad.baseUrl + "/rejected-resource?private-query=discard-this"
        main { engine.clearNetworkIssues() }
        assertEquals("resource-error", call(id,
            "new Promise(resolve=>{const img=new Image();img.onerror=()=>resolve('resource-error');img.onload=()=>resolve('unexpected-load');img.src=${JSONObject.quote(resourceUrl)};document.body.appendChild(img);})"))
        waitFor("TLS resource failure callback") { main {
            engine.networkIssues.any { it.tabId == id && it.kind in setOf(NetworkIssueKind.CERTIFICATE, NetworkIssueKind.TLS_HANDSHAKE) }
        } }
        val issues = main { engine.networkIssues.filter { it.tabId == id } }
        assertTrue(issues.all { it.frameScope == NetworkFrameScope.RESOURCE_OR_UNKNOWN })
        assertTrue(issues.none { it.origin.contains("private-query") || it.message.contains("discard-this") })
        assertSame(view, main { engine.webView(id) })
        assertEquals(document, js(id, "window.networkDocumentId"))
        assertEquals(TabLifecycle.Active, main { engine.tab(id)?.state })
        assertNull(main { engine.tab(id)?.error })
        assertEquals("Untrusted resource never reaches HTTP", 0, bad.requestCount)
        record("tls_subresource_failure", JSONObject().put("status", "passed").put("sameDocumentAndView", true)
            .put("resourceFrameOnly", true).put("untrustedHttpRequests", 0))
    }

    @Test fun rejectedManualTunnelNeverFallsBackToTheOrigin() {
        assumeTrue("PROXY_OVERRIDE unsupported", main { engine.proxyOverrideSupported })
        val origin = server()
        val rejecting = proxy(behavior = ConnectBehavior.REJECT)
        apply(manual(rejecting))
        main { engine.clearNetworkIssues() }
        val id = main { engine.addTab(origin.pageUrl, profileId = DEFAULT_PROFILE, isGame = true) }
        waitFor("Owned proxy observed requested CONNECT") { rejecting.authorities.contains("127.0.0.1:${origin.port}") }
        waitFor("Navigation reports the real proxy connection failure") { main { engine.tab(id)?.error != null } }
        assertEquals(0, origin.requestCount)
        assertEquals(0, rejecting.forwardedConnections.get())
        assertEquals(NetworkMode.MANUAL_PROXY, main { engine.settings.network.mode })
        assertNotEquals("true", js(id, "typeof window.networkDocumentId === 'string'"))
        record("manual_proxy_no_fallback", JSONObject().put("status", "passed").put("originHttpRequests", 0)
            .put("relay", rejecting.evidence()))
    }

    @Test fun nativeDiagnosticsCompletesRealConnectAndTlsWithoutFetchingContent() {
        assumeTrue("PROXY_OVERRIDE unsupported", main { engine.proxyOverrideSupported })
        val origin = server()
        val relay = proxy(setOf(origin.port))
        apply(manual(relay))
        val probe = main { ManualNetworkDiagnostics(context, { engine.appliedNetworkRoute }, {}) }
        try {
            assertTrue(main { probe.start(origin.pageUrl + "?not-retained") })
            waitFor("Native diagnostic TLS completion") { main { !probe.state.running } }
            val result = main { probe.state }
            assertEquals(result.toString(), DiagnosticStatus.SUCCEEDED, result.status)
            for (stage in listOf(DiagnosticStageKind.TCP, DiagnosticStageKind.PROXY_CONNECT, DiagnosticStageKind.TLS)) {
                assertEquals(stage.name, DiagnosticStageStatus.SUCCEEDED, result.stages.first { it.kind == stage }.status)
            }
            assertEquals(DiagnosticStageStatus.SKIPPED, result.stages.first { it.kind == DiagnosticStageKind.PROXY_DNS }.status)
            assertEquals(DiagnosticStageStatus.UNAVAILABLE, result.stages.first { it.kind == DiagnosticStageKind.TARGET_DNS }.status)
            assertEquals("Probe is TLS-only, no HTTP content request", 0, origin.requestCount)
            assertTrue(relay.clientTlsRecords.get() > 0)
            record("native_tls_diagnostic", JSONObject().put("status", "passed").put("elapsedMs", result.elapsedMillis)
                .put("stages", stages(result)).put("httpRequests", 0).put("relay", relay.evidence()))
        } finally { main { probe.dispose() } }
    }

    @Test fun nativeDiagnosticRejectsUntrustedTls() {
        assumeTrue("PROXY_OVERRIDE unsupported", main { engine.proxyOverrideSupported })
        val bad = server(trusted = false)
        val relay = proxy(setOf(bad.port))
        apply(manual(relay))
        val probe = main { ManualNetworkDiagnostics(context, { engine.appliedNetworkRoute }, {}) }
        try {
            assertTrue(main { probe.start(bad.pageUrl) })
            waitFor("Native TLS rejection") { main { !probe.state.running } }
            val result = main { probe.state }
            assertEquals(result.toString(), DiagnosticStatus.FAILED, result.status)
            assertEquals(DiagnosticStageStatus.FAILED, result.stages.first { it.kind == DiagnosticStageKind.TLS }.status)
            assertEquals(0, bad.requestCount)
            record("native_untrusted_tls", JSONObject().put("status", "passed").put("diagnosticStatus", result.status.name)
                .put("stages", stages(result)).put("httpRequests", 0))
        } finally { main { probe.dispose() } }
    }

    @Test fun cancellingTheNativeProbeClosesItsStalledTunnel() {
        assumeTrue("PROXY_OVERRIDE unsupported", main { engine.proxyOverrideSupported })
        val origin = server()
        val stalled = proxy(behavior = ConnectBehavior.STALL)
        apply(manual(stalled))
        val view = main { engine.webView(seed) }
        val document = js(seed, "window.fixtureInstanceId")
        val probe = main { ManualNetworkDiagnostics(context, { engine.appliedNetworkRoute }, {}) }
        try {
            assertTrue(main { probe.start(origin.pageUrl) })
            waitFor("CONNECT reached deliberately stalled owned proxy") { stalled.authorities.isNotEmpty() }
            main { probe.cancel() }
            waitFor("Cancellation closes native socket") { stalled.activeClients.get() == 0 }
            assertEquals(DiagnosticStatus.CANCELLED, main { probe.state.status })
            assertEquals(0, origin.requestCount)
            assertSame(view, main { engine.webView(seed) })
            assertEquals(document, js(seed, "window.fixtureInstanceId"))
            record("diagnostic_cancellation", JSONObject().put("status", "passed").put("remainingProxyClients", 0)
                .put("sameDocumentAndView", true))
        } finally { main { probe.dispose() } }
    }

    @Test fun updaterUsesTheSelectedProxyAndStopsOnItsRejection() {
        val rejecting = proxy(behavior = ConnectBehavior.REJECT)
        val failure = runCatching {
            runBlocking { withTimeout(20_000) { ReleaseUpdater(context, manual(rejecting)).checkForUpdate() } }
        }.exceptionOrNull()
        assertNotNull("Rejected proxy must fail the update check", failure)
        assertTrue("Native updater attempted GitHub through the selected proxy", rejecting.authorities.contains("api.github.com:443"))
        assertEquals("Fixture never connects to GitHub or any public address", 0, rejecting.forwardedConnections.get())
        record("updater_proxy_route", JSONObject().put("status", "passed").put("errorClass", failure!!.javaClass.simpleName)
            .put("relay", rejecting.evidence()).put("publicConnectionsFromFixture", 0))
    }

    @Test fun closingUpdaterCancelsItsStalledConnectionAndPreventsFutureRequests() {
        val stalled = proxy(behavior = ConnectBehavior.STALL)
        val updater = ReleaseUpdater(context, manual(stalled))
        val worker = Executors.newSingleThreadExecutor()
        val future = worker.submit<Throwable?> {
            runCatching { runBlocking { updater.checkForUpdate() } }.exceptionOrNull()
        }
        try {
            waitFor("Updater reached the owned stalled proxy") { stalled.authorities.contains("api.github.com:443") }
            val closeStart = SystemClock.elapsedRealtime()
            main { updater.close() }
            val closeCallMillis = SystemClock.elapsedRealtime() - closeStart
            waitFor("Updater cancellation closes CONNECT before fixture/read timeouts", 5_000) { stalled.activeClients.get() == 0 }
            assertNotNull("Cancelled request completes with an error", future.get(5, TimeUnit.SECONDS))
            val attempts = stalled.authorities.size
            val retry = runCatching { runBlocking { updater.checkForUpdate() } }.exceptionOrNull()
            assertNotNull("Closed updater refuses another check", retry)
            assertEquals("Closed updater cannot send a fresh request", attempts, stalled.authorities.size)
            assertEquals(0, stalled.forwardedConnections.get())
            record("updater_cancellation", JSONObject().put("status", "passed").put("closeCallElapsedMs", closeCallMillis)
                .put("connectionClosedWithinTestDeadlineMs", 5_000).put("noFutureRequests", true)
                .put("relay", stalled.evidence()))
        } finally {
            updater.close()
            stalled.close()
            worker.shutdownNow()
        }
    }

    @Test fun unavailableSavedModeBlocksInitialWebViewsUntilExplicitSystemSelection() {
        scenario.close()
        val store = SessionStore(context)
        store.save(BrowserSnapshot(tabs = listOf(BrowserTab(id = seed, url = TEST_URL, isGame = true)),
            selectedTabId = seed, settings = BrowserSettings(network = NetworkSettings(mode = NetworkMode.UNAVAILABLE))))
        assertTrue(store.awaitIdle())
        launch()
        waitFor("Unavailable route startup completed without navigating") { main {
            engine.sessionReady && engine.networkState.status == NetworkApplyStatus.BLOCKED
        } }
        assertFalse(main { engine.networkReady })
        assertEquals(0, main { engine.webViewCount })
        assertEquals(NetworkMode.UNAVAILABLE, main { engine.settings.network.mode })
        apply(NetworkSettings())
        main { engine.selectTab(seed) }
        waitFor("Explicit system choice permits owned fixture") { js(seed, "typeof window.fixtureInstanceId === 'string'") == "true" }
        record("saved_unavailable_route", JSONObject().put("status", "passed").put("viewsBeforeExplicitChoice", 0)
            .put("explicitSystemRecovery", true))
    }

    private fun launch() {
        scenario = ActivityScenario.launch(MainActivity::class.java)
        scenario.onActivity { engine = it.engine }
    }

    private fun server(trusted: Boolean = true) = LocalNetworkFixture(trusted).also(owned::add)
    private fun proxy(ports: Set<Int> = emptySet(), behavior: ConnectBehavior = ConnectBehavior.FORWARD_ALLOWED_LOOPBACK) =
        LocalConnectProxy(ports, behavior).also(owned::add)
    private fun manual(proxy: LocalConnectProxy) = NetworkSettings(NetworkMode.MANUAL_PROXY, "127.0.0.1", proxy.port)

    private fun open(url: String, profile: String = DEFAULT_PROFILE): String {
        val id = main { engine.addTab(url, profileId = profile, isGame = true) }
        assertTrue(id.isNotEmpty())
        waitFor("Tab mapping is durable and the owned WebView is ready") {
            main { id !in engine.pendingTabIds && engine.webView(id) != null && id !in engine.restoringTabIds }
        }
        waitFor("Owned HTTPS document loaded") { js(id, "typeof window.networkFixture === 'object'") == "true" }
        return id
    }

    private fun apply(settings: NetworkSettings) {
        val result = AtomicReference<Boolean>()
        val done = CountDownLatch(1)
        assertTrue("Route change accepted", main { engine.applyNetworkSettings(settings) { result.set(it); done.countDown() } })
        assertTrue("Route acknowledgement timed out", done.await(15, TimeUnit.SECONDS))
        assertEquals("Native listener and encrypted save both completed", true, result.get())
        assertTrue(main { engine.networkReady })
        assertEquals(settings, main { engine.settings.network })
    }

    private fun call(id: String, expression: String): Any {
        js(id, "window.__networkTest = {done:false}; Promise.resolve($expression).then(value=>window.__networkTest={done:true,value},error=>window.__networkTest={done:true,error:String(error)}); 'started'")
        waitFor("Owned asynchronous fixture result") { js(id, "window.__networkTest.done") == "true" }
        val result = JSONObject(js(id, "window.__networkTest"))
        assertFalse(result.toString(), result.has("error"))
        return result.get("value")
    }

    private fun assertMarkers(data: JSONObject, marker: String) {
        for (field in listOf("local", "cookie", "indexed", "cache")) assertEquals(field, marker, data.getString(field))
    }

    private fun stages(state: NetworkDiagnosticState) = JSONArray(state.stages.map {
        JSONObject().put("kind", it.kind.name).put("status", it.status.name)
            .put("elapsedMs", it.elapsedMillis ?: JSONObject.NULL).put("detail", it.detail ?: JSONObject.NULL)
    })

    private fun record(name: String, result: JSONObject) {
        val file = File(context.filesDir, "network-test-evidence.json")
        val all = runCatching { JSONObject(file.readText()) }.getOrDefault(JSONObject())
        result.put("timestampEpochMs", System.currentTimeMillis()).put("appVersion", BuildConfig.VERSION_NAME)
            .put("fixtureTrust", "Opted-in debug only; two-day generated CA scoped to loopback")
        all.put(name, result)
        file.writeText(all.toString(2))
    }

    private fun js(id: String, script: String): String {
        val value = AtomicReference<String>()
        val done = CountDownLatch(1)
        main { engine.webView(id)?.evaluateJavascript(script) { value.set(it); done.countDown() } ?: run { value.set("null"); done.countDown() } }
        assertTrue("JavaScript result timed out", done.await(10, TimeUnit.SECONDS))
        return value.get()
    }

    private fun waitFor(description: String, timeoutMillis: Long = 30_000, condition: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + timeoutMillis
        while (SystemClock.elapsedRealtime() < deadline) {
            if (condition()) return
            SystemClock.sleep(100)
        }
        fail(description)
    }

    private fun <T> main(block: () -> T): T {
        val value = AtomicReference<T>()
        val error = AtomicReference<Throwable?>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            try { value.set(block()) } catch (failure: Throwable) { error.set(failure) }
        }
        error.get()?.let { throw it }
        return value.get()
    }
}
