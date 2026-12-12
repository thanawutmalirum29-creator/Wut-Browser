package dev.wut.browser

import android.content.Context
import android.graphics.Rect
import android.os.Process
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.UiDevice
import androidx.webkit.WebViewCompat
import dev.wut.browser.core.*
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.engine.BrowserHost
import dev.wut.browser.fixtures.LocalProfileFixture
import dev.wut.browser.fixtures.ProfileProcessMetrics
import java.io.File
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Canonical capable-provider tests. Unsupported independent sessions fail instead of becoming a skipped pass. */
@RunWith(AndroidJUnit4::class)
class IndependentSessionDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val seed = "independent-fixture-${UUID.randomUUID()}"
    private lateinit var scenario: ActivityScenario<MainActivity>
    private lateinit var engine: BrowserEngine
    private val challenges = mutableSetOf<String>()

    @Before fun prepare() {
        val store = SessionStore(context)
        assertTrue("Previous metadata checkpoint completed", store.awaitIdle())
        val previous = store.load()
        store.save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = seed, url = FIXTURE, title = "Owned profile fixture", isGame = true)),
            profiles = previous.profiles,
            profileOperations = previous.profileOperations,
            selectedTabId = seed,
            settings = BrowserSettings(performanceMode = PerformanceMode.CUSTOM, customResidentCap = 8),
        ))
        assertTrue("Controlled snapshot and any pending retirement intents saved", store.awaitIdle())
        scenario = ActivityScenario.launch(MainActivity::class.java)
        scenario.onActivity { engine = it.engine }
        waitFor("Session and acknowledged system route ready") { main { engine.sessionReady && engine.networkReady } }
        assertTrue("Canonical independent-session lane requires MULTI_PROFILE", main { engine.multiProfileSupported })
        main { engine.selectTab(seed) }
        ready(seed)
    }

    @After fun finish() {
        if (::scenario.isInitialized) scenario.close()
        assertTrue("Final encrypted metadata checkpoint completed", SessionStore(context).awaitIdle())
    }

    @Test fun matchedTwoFourEightMatricesRetainAllStoresWorkersAndDocuments() {
        val samples = JSONArray()
        record("matched_profile_matrix", JSONObject().put("status", "running").put("samples", samples))
        var ids = mutableListOf(seed)
        for (mode in listOf("sharedDefault", "independent")) {
            if (mode == "independent") {
                val anchor = ids.last()
                main { ids.dropLast(1).forEach { assertTrue(engine.closeTab(it, confirmed = true)) } }
                val first = open()
                main { assertTrue(engine.closeTab(anchor, confirmed = true)) }
                ids = mutableListOf(first)
            }
            val markers = mutableMapOf<String, String>()
            val sessions = mutableMapOf<String, String>()
            val sharedMarker = "owned-shared-${UUID.randomUUID()}"
            for (count in listOf(2, 4, 8)) {
                while (ids.size < count) ids += open(profileId = if (mode == "sharedDefault") DEFAULT_PROFILE else null)
                ids.forEach { id ->
                    if (id !in markers) {
                        if (mode == "independent") assertEmpty(read(id))
                        val marker = if (mode == "sharedDefault") sharedMarker else "owned-independent-${UUID.randomUUID()}"
                        markers[id] = marker
                        sessions[id] = "tab-session-${UUID.randomUUID()}"
                        assertStored(call(id, "window.profileFixture.seed(${JSONObject.quote(marker)})"), marker)
                        js(id, "window.profileFixture.setSession(${JSONObject.quote(sessions.getValue(id))})")
                    }
                }
                val profileIds = ids.associateWith(::profile)
                if (mode == "independent") {
                    assertEquals(count, profileIds.values.toSet().size)
                    assertTrue(profileIds.values.none { it == DEFAULT_PROFILE })
                } else assertEquals(setOf(DEFAULT_PROFILE), profileIds.values.toSet())
                assertEquals("Requested population is actually resident", count, main { engine.webViewCount })
                val views = main { ids.associateWith { requireNotNull(engine.webView(it)) } }
                val documents = ids.associateWith { js(it, "window.profileDocumentId") }
                val cpuStart = Process.getElapsedCpuTime()
                val wallStart = SystemClock.elapsedRealtime()
                repeat(100) { index -> main { engine.selectTab(ids[index % count]) } }
                InstrumentationRegistry.getInstrumentation().waitForIdleSync()
                SystemClock.sleep(500)
                val elapsed = SystemClock.elapsedRealtime() - wallStart
                val cpu = Process.getElapsedCpuTime() - cpuStart
                val panes = JSONArray()
                for (requested in listOf(1, 2, minOf(4, count), 1)) {
                    main {
                        val before = engine.visibleIds.toSet()
                        val budget = engine.resourceGuidance.maxVisiblePanes
                        engine.setVisibleTabs(ids.take(requested))
                        val gated = requested > before.size && requested > budget
                        if (gated) {
                            assertEquals(before, engine.visibleIds)
                            assertEquals(requested, engine.tabWarning?.panes)
                            engine.respondToTabWarning(false)
                            assertEquals(before, engine.visibleIds)
                        }
                        else assertEquals(ids.take(requested).toSet(), engine.visibleIds)
                        panes.put(JSONObject().put("requested", requested).put("observed", engine.visibleIds.size)
                            .put("measuredPaneBudget", budget).put("expansionGated", gated))
                    }
                }
                val readings = JSONArray()
                ids.forEach { id ->
                    assertSame(views[id], main { engine.webView(id) })
                    assertEquals(documents[id], js(id, "window.profileDocumentId"))
                    val snapshot = read(id)
                    assertStored(snapshot, markers.getValue(id))
                    assertEquals(sessions.getValue(id), snapshot.getString("session"))
                    readings.put(JSONObject().put("tabId", id).put("profileId", profileIds.getValue(id)).put("snapshot", snapshot))
                }
                val memory = ProfileProcessMetrics(context).capture("${mode.lowercase()}-$count")
                samples.put(JSONObject().put("mode", mode).put("tabCount", count).put("actualResidentViews", count)
                    .put("profileCount", profileIds.values.toSet().size).put("switches", 100).put("sameViewsAndDocuments", true)
                    .put("paneRequests", panes).put("readbacks", readings).put("memory", memory)
                    .put("switchIntervalMs", elapsed).put("appProcessCpuMs", cpu)
                    .put("appProcessCpuPercentOneCore", 100.0 * cpu / elapsed.coerceAtLeast(1))
                    .put("requestedResidentCap", 8).put("effectiveResidentCap", main { engine.resourceGuidance.residentCap })
                    .put("measuredPressure", main { engine.adaptiveState.pressure.name }))
                record("matched_profile_matrix", JSONObject().put("status", "running").put("samples", samples))
            }
        }
        record("matched_profile_matrix", JSONObject().put("status", "passed").put("samples", samples)
            .put("stores", JSONArray(STORES)).put("tabLocalSessionStorage", true)
            .put("scope", "Same fixture, cap, counts and switch workload in one process; shared Default then independent. Warm caches, retained profile metadata and process ordering remain, so this is measured scenario evidence rather than a universal memory multiplier. CPU excludes renderer processes. Gated panes are reported, not counted as opened."))
    }

    @Test fun syntheticServerLoginAndLogoutRespectIndependentAndExplicitSharedSessions() {
        assertTrue("Owned HTTPS fixture trust must be explicitly opted in for this lane", BuildConfig.WUT_NETWORK_FIXTURES)
        record("synthetic_auth_isolation", JSONObject().put("status", "running"))
        LocalProfileFixture().use { server ->
            val a = open(server.pageUrl)
            val b = open(server.pageUrl)
            val sharedA = open(server.pageUrl, profile(a))
            val default = open(server.pageUrl, DEFAULT_PROFILE)
            val sharedDefault = open(server.pageUrl, DEFAULT_PROFILE)
            val identities = mapOf(a to "owned-A-${UUID.randomUUID()}", b to "owned-B-${UUID.randomUUID()}",
                default to "owned-Default-${UUID.randomUUID()}")
            listOf(a, b, default).forEach { assertAuth(call(it, "window.profileFixture.whoami()"), null) }
            val markers = identities.mapValues { (_, name) -> "marker-$name" }
            identities.forEach { (id, account) ->
                assertStored(call(id, "window.profileFixture.seed(${JSONObject.quote(markers.getValue(id))})"), markers.getValue(id))
                assertAuth(call(id, "window.profileFixture.login(${JSONObject.quote(account)})"), account)
                js(id, "window.profileFixture.setSession(${JSONObject.quote("session-$account")})")
            }
            assertAuth(call(sharedA, "window.profileFixture.whoami()"), identities.getValue(a))
            assertAuth(call(sharedDefault, "window.profileFixture.whoami()"), identities.getValue(default))
            assertStored(read(sharedA), markers.getValue(a))
            assertStored(read(sharedDefault), markers.getValue(default))
            assertTrue("Same-profile new tab has its own sessionStorage", read(sharedA).isNull("session"))
            assertTrue(read(sharedDefault).isNull("session"))
            val protectedIds = listOf(b, default, sharedDefault)
            val documents = protectedIds.associateWith { js(it, "window.profileDocumentId") }
            val views = main { protectedIds.associateWith { engine.webView(it) } }
            val logout = call(a, "window.profileFixture.logout()")
            assertTrue("Logout revokes the actual server-side session", logout.getBoolean("serverSessionRevoked"))
            listOf(a, sharedA).forEach { assertAuth(call(it, "window.profileFixture.whoami()"), null) }
            assertAuth(call(b, "window.profileFixture.whoami()"), identities.getValue(b))
            listOf(default, sharedDefault).forEach { assertAuth(call(it, "window.profileFixture.whoami()"), identities.getValue(default)) }
            protectedIds.forEach { id ->
                assertSame(views[id], main { engine.webView(id) })
                assertEquals(documents[id], js(id, "window.profileDocumentId"))
            }
            assertStored(read(a), markers.getValue(a))
            assertStored(read(b), markers.getValue(b))
            assertStored(read(default), markers.getValue(default))
            val defaultLogout = call(sharedDefault, "window.profileFixture.logout()")
            assertTrue(defaultLogout.getBoolean("serverSessionRevoked"))
            listOf(default, sharedDefault).forEach { assertAuth(call(it, "window.profileFixture.whoami()"), null) }
            assertAuth(call(b, "window.profileFixture.whoami()"), identities.getValue(b))
            assertEquals("Only B's synthetic server session remains", 1, server.evidence().getInt("activeServerSessions"))
            record("synthetic_auth_isolation", JSONObject().put("status", "passed")
                .put("independentProfiles", JSONArray(listOf(profile(a), profile(b))))
                .put("explicitSharedA", profile(sharedA)).put("explicitDefault", profile(default))
                .put("sharedPositiveControls", 2).put("separateTabSessionStorage", true)
                .put("aLogoutPreservesBAndDefault", true).put("defaultLogoutPreservesB", true)
                .put("unaffectedViewsAndDocumentsRetained", true).put("server", server.evidence()))
        }
    }

    private fun verifyGoogleReturnWithManyTabs(opener: String, server: LocalProfileFixture, device: UiDevice): JSONObject {
        val document = js(opener, "window.profileDocumentId")
        val original = main { engine.webView(opener) }
        val expectedProfile = profile(opener)
        val saved = main {
            engine.updateSettings(engine.settings.copy(customResidentCap = 8))
            List(30) { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE, select = false) }
        }
        waitFor("32 saved tabs, only two live views") {
            main { engine.tabs.size == 32 && engine.pendingTabIds.isEmpty() && engine.webViewCount == 2 }
        }
        assertTrue(main { saved.all { engine.webView(it) == null } })
        val durable = SessionStore(context).load()
        assertTrue(saved.all { id -> durable.tabs.any { it.id == id && it.profileId == DEFAULT_PROFILE } })
        tapOwnedPopup(device)
        waitFor("Popup allowed despite 32 tab records") { main { engine.tabs.any { it.openerTabId == opener } } }
        val popup = main { engine.tabs.single { it.openerTabId == opener }.id }
        waitFor("Large tab-list popup reached mapping and resource decision") {
            main { popup !in engine.pendingTabIds && (engine.tabWarning != null || engine.webView(popup) != null) }
        }
        val additionalWarning = main { engine.tabWarning?.let {
            assertTrue(it.popup)
            JSONObject().put("requested", it.requested).put("recommended", it.recommended)
                .also { engine.respondToTabWarning(true) }
        } }
        ready(popup)
        assertEquals(expectedProfile, profile(popup))
        assertEquals(33, main { engine.tabs.size })
        assertEquals(3, main { engine.webViewCount })
        val before = read(opener)
        // Follow an actual owned HTTPS 302. Production WebViewClient must intercept the Google
        // destination and return to the opener. No Google account or external browser is used.
        val previousHost = main { engine.host }
        val handoff = AtomicReference<Pair<String, String>>()
        val handoffCount = AtomicInteger()
        val unexpectedExternal = AtomicReference<String?>()
        try {
            main {
                engine.host = object : BrowserHost {
                    override fun onBrowserSignIn(tabId: String, startUrl: String) {
                        handoffCount.incrementAndGet()
                        handoff.set(tabId to startUrl)
                    }
                    override fun onExternalNavigation(url: String) { unexpectedExternal.set(url) }
                }
                assertTrue(engine.navigate(popup, server.googleRedirectUrl))
            }
            waitFor("Only the original site's public start URL is offered") { handoff.get() != null }
            assertEquals(opener to server.baseUrl + "/", handoff.get())
            assertEquals(1, handoffCount.get())
            assertNull("Never detach an authorization URL from its original browsing context", unexpectedExternal.get())
            assertEquals(1, server.evidence().getInt("googleRedirectResponses"))
            assertEquals(opener, main { engine.selectedId })
            assertNull(main { engine.tab(popup) })
            assertSame(original, main { engine.webView(opener) })
            assertEquals(document, js(opener, "window.profileDocumentId"))
            assertEquals(expectedProfile, profile(opener))
            val after = read(opener)
            assertStored(after, before.getString("cookie"))
            assertEquals(before.getString("session"), after.getString("session"))
            capture(device, "independent-popup-google-return")
            return JSONObject().put("manySavedTabs", JSONObject()
                .put("savedTabCountBefore", 32).put("savedTabCountWithPopup", 33)
                .put("residentViewsBefore", 2).put("residentViewsWithPopup", 3)
                .put("metadataOnlyTabs", saved.size).put("allMetadataMappingsDurable", true)
                .put("popupNativeProfileId", expectedProfile).put("additionalWarning", additionalWarning ?: JSONObject.NULL))
                .put("externalGoogleFallback", JSONObject().put("trigger", "owned_https_302")
                    .put("redirectUrl", server.googleRedirectUrl).put("authorizationDestination", server.googleAuthorizationUrl)
                    .put("redirectResponses", 1).put("handoffCount", handoffCount.get())
                    .put("handoffTabId", handoff.get().first).put("handoffStartUrl", handoff.get().second)
                    .put("detachedAuthorizationUrlOffered", false).put("sameOpenerViewAndDocument", true)
                    .put("openerNativeProfileId", expectedProfile).put("readback", after)
                    .put("realGoogleLoginTested", false).put("externalBrowserLaunched", false)
                    .put("cookieTransferClaimed", false))
        } finally { main { engine.host = previousHost } }
    }

    @Test fun userGesturePopupSharesItsOpenerProfileAndKeepsTheRetainedLocation() {
        assertTrue("Owned HTTPS fixture trust must be explicitly opted in", BuildConfig.WUT_NETWORK_FIXTURES)
        record("popup_profile_sharing", JSONObject().put("status", "running"))
        val configuration = Configurator.getInstance()
        val originalIdleTimeout = configuration.waitForIdleTimeout
        configuration.waitForIdleTimeout = 1000
        try {
            LocalProfileFixture().use { server ->
                val opener = open(server.pageUrl)
                val profileId = profile(opener)
                val marker = "popup-marker-${UUID.randomUUID()}"
                val account = "owned-popup-${UUID.randomUUID()}"
                val initial = call(opener, "window.profileFixture.seed(${JSONObject.quote(marker)})")
                assertStored(initial, marker)
                assertAuth(call(opener, "window.profileFixture.login(${JSONObject.quote(account)})"), account)
                js(opener, "window.profileFixture.setSession('opener-tab-local')")
                main { assertTrue(engine.renameTab(opener, "Owned opener label")); engine.selectTab(opener) }
                waitFor("Owned opener has completed loading and published its title") {
                    main { engine.tab(opener)?.progress == 100 && engine.tab(opener)?.title == "Owned independent-session fixture" }
                }
                val openerView = main { requireNotNull(engine.webView(opener)) }
                val openerDocument = js(opener, "window.profileDocumentId")
                // Simulate a single-view phone without allocating dozens of live renderers.
                main { engine.updateSettings(engine.settings.copy(customResidentCap = 1)) }
                val messageNonce = "owned-popup-message-${UUID.randomUUID()}"
                js(opener, """
                    window.receivedPopupMessages = [];
                    window.addEventListener('message', event => {
                        if (event.data && event.data.kind === 'owned-popup-complete') {
                            window.receivedPopupMessages.push({nonce:event.data.nonce, origin:event.origin,
                                sourceMatches:event.source === window.__ownedPopup});
                        }
                    })
                """.trimIndent())
                val retainedBefore = main { engine.profiles.single { it.id == profileId } }
                assertEquals(server.pageUrl, retainedBefore.lastUrl)
                val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
                capture(device, "independent-popup-before")
                val residentBefore = main { engine.webViewCount }
                val bounds = tapOwnedPopup(device)
                waitFor("Canceled request is durably recorded before the warning") {
                    main { engine.tabs.any { it.openerTabId == opener && it.id !in engine.pendingTabIds } && engine.tabWarning?.popup == true }
                }
                val canceled = main { engine.tabs.single { it.openerTabId == opener }.id }
                val risk = main {
                    val warning = requireNotNull(engine.tabWarning)
                    assertEquals(opener, engine.selectedId)
                    assertNull(engine.webView(canceled))
                    assertEquals(residentBefore + 1, warning.requested)
                    JSONObject().put("requested", warning.requested).put("recommended", warning.recommended)
                        .put("residentViewsBefore", residentBefore).put("noNativeChildBeforeDecision", true)
                }
                capture(device, "independent-popup-warning")
                main { engine.respondToTabWarning(false) }
                waitFor("Cancel removes only the unadmitted popup") { main { engine.tab(canceled) == null && engine.tabWarning == null } }
                assertSame(openerView, main { engine.webView(opener) })
                assertEquals(openerDocument, js(opener, "window.profileDocumentId"))
                assertEquals(residentBefore, main { engine.webViewCount })
                assertEquals(opener, main { engine.selectedId })
                risk.put("cancelPreservedOpener", true).put("canceledPopupTabId", canceled)

                tapOwnedPopup(device) // A new native user gesture must work after rejecting transport.
                waitFor("Browser accepted one owned popup linked to the opener") {
                    main { engine.tabs.count { it.openerTabId == opener } == 1 }
                }
                val popup = main { engine.tabs.single { it.openerTabId == opener }.id }
                waitFor("Prompt before exceeding the resident budget") { main { engine.tabWarning?.popup == true } }
                val mappingBeforeAccept = SessionStore(context).load().tabs.single { it.id == popup }
                assertEquals(profileId, mappingBeforeAccept.profileId)
                assertEquals(opener, mappingBeforeAccept.openerTabId)
                main {
                    assertEquals(opener, engine.selectedId)
                    assertNull(engine.webView(popup))
                    engine.respondToTabWarning(true)
                }
                ready(popup)
                main {
                    assertEquals(popup, engine.selectedId)
                    assertFalse(requireNotNull(engine.webView(popup)).settings.supportZoom())
                }
                assertEquals(residentBefore + 1, main { engine.webViewCount })
                risk.put("acceptedPopupTabId", popup).put("residentViewsAfterAccept", main { engine.webViewCount })
                    .put("acceptAdmittedAfterDurableMapping", true).put("mappingObservedBeforeAccept", true)
                    .put("separateRequestAfterCancel", true)
                val popupUrl = server.pageUrl + "?popup=owned"
                waitFor("Popup navigation and distinct page title completed") {
                    main { engine.tab(popup)?.url == popupUrl && engine.tab(popup)?.title == "Owned independent-session popup" }
                }
                val popupNativeProfileId = profile(popup)
                assertEquals(profileId, popupNativeProfileId)
                assertEquals(opener, main { engine.tab(popup)?.openerTabId })
                assertNotEquals(openerDocument, js(popup, "window.profileDocumentId"))
                val popupRead = read(popup)
                assertStored(popupRead, marker)
                assertAuth(call(popup, "window.profileFixture.whoami()"), account)
                js(popup, "window.profileFixture.setSession('popup-tab-local')")
                assertEquals(JSONObject.quote("opener-tab-local"), js(opener, "sessionStorage.getItem('wut-profile-tab-session')"))
                val retainedDuring = main { engine.profiles.single { it.id == profileId } }
                assertEquals(retainedBefore.lastUrl, retainedDuring.lastUrl)
                assertEquals(retainedBefore.lastTitle, retainedDuring.lastTitle)
                assertEquals(retainedBefore.lastUserTitle, retainedDuring.lastUserTitle)
                main { engine.persistNow() }
                assertTrue(SessionStore(context).awaitIdle())
                val savedPopup = SessionStore(context).load().tabs.single { it.id == popup }
                assertEquals(profileId, savedPopup.profileId)
                assertEquals(opener, savedPopup.openerTabId)
                capture(device, "independent-popup-open")
                assertEquals("true", js(popup, "window.opener !== null && !window.opener.closed"))
                js(popup, "window.opener.postMessage({kind:'owned-popup-complete',nonce:${JSONObject.quote(messageNonce)}}, location.origin)")
                waitFor("The original opener received the actual window message") { js(opener, "window.receivedPopupMessages.length === 1") == "true" }
                val receipt = JSONObject(js(opener, "window.receivedPopupMessages[0]"))
                assertEquals(messageNonce, receipt.getString("nonce"))
                assertEquals(server.baseUrl, receipt.getString("origin"))
                assertTrue(receipt.getBoolean("sourceMatches"))
                main { requireNotNull(engine.webView(popup)).evaluateJavascript("window.close()", null) }
                waitFor("Owned popup close restored the original tab") {
                    main { engine.tab(popup) == null && engine.selectedId == opener && engine.visibleIds == setOf(opener) }
                }
                assertSame(openerView, main { engine.webView(opener) })
                assertEquals(openerDocument, js(opener, "window.profileDocumentId"))
                val openerAfter = read(opener)
                assertStored(openerAfter, marker)
                assertAuth(call(opener, "window.profileFixture.whoami()"), account)
                val retainedAfter = main { engine.profiles.single { it.id == profileId } }
                assertEquals(retainedBefore.lastUrl, retainedAfter.lastUrl)
                assertEquals(retainedBefore.lastTitle, retainedAfter.lastTitle)
                assertEquals(retainedBefore.lastUserTitle, retainedAfter.lastUserTitle)
                main { engine.updateSettings(engine.settings.copy(customResidentCap = 8)) }
                tapOwnedPopup(device)
                waitFor("A separate popup is available for the UI Back path") { main { engine.tabs.any { it.openerTabId == opener } } }
                val backPopup = main { engine.tabs.single { it.openerTabId == opener }.id }
                ready(backPopup)
                assertEquals(profileId, profile(backPopup))
                val backLabel = main { if (engine.settings.language == "th") "กลับเว็บเดิม" else "Back to site" }
                waitFor("Popup is attached and its Back controls are rendered") {
                    main { engine.selectedId == backPopup && engine.webView(backPopup)?.isShown == true } &&
                        device.hasObject(By.pkg(context.packageName).text(backLabel))
                }
                assertFalse("First popup document has no previous page", main { requireNotNull(engine.webView(backPopup)).canGoBack() })
                assertTrue("Real Android Back key accepted", device.pressBack())
                waitFor("UI Back closes the popup and selects its original opener") {
                    main { engine.tab(backPopup) == null && engine.selectedId == opener && engine.visibleIds == setOf(opener) }
                }
                assertSame(openerView, main { engine.webView(opener) })
                assertEquals(openerDocument, js(opener, "window.profileDocumentId"))
                assertEquals(profileId, profile(opener))
                val backRead = read(opener)
                assertStored(backRead, marker)
                assertAuth(call(opener, "window.profileFixture.whoami()"), account)
                capture(device, "independent-popup-back")
                val extra = verifyGoogleReturnWithManyTabs(opener, server, device)
                assertAuth(call(opener, "window.profileFixture.whoami()"), account)
                extra.getJSONObject("externalGoogleFallback").put("existingHttpOnlyAccountRetained", true)
                record("popup_profile_sharing", JSONObject().put("status", "passed").put("openerTabId", opener)
                    .put("openerReceivedMessage", true).put("syntheticGoogleReturnWith32SavedTabs", true)
                    .put("riskWarning", risk).put("messageExchange", receipt.put("deliveryCount", 1).put("windowCloseReturnedToOpener", true))
                    .put("uiBack", JSONObject().put("popupTabId", backPopup).put("gesture", "UiDevice.pressBack")
                        .put("nativeProfileId", profileId).put("sameOpenerViewAndDocument", true).put("selectedOpener", true).put("readback", backRead))
                    .put("manySavedTabs", extra.getJSONObject("manySavedTabs"))
                    .put("externalGoogleFallback", extra.getJSONObject("externalGoogleFallback"))
                    .put("popupTabId", popup).put("openerProfileId", profileId).put("popupNativeProfileId", popupNativeProfileId)
                    .put("realUserGesture", true).put("gestureMethod", "UiAutomator visible HTML button tap")
                    .put("tapBounds", JSONArray(listOf(bounds.left, bounds.top, bounds.right, bounds.bottom)))
                    .put("durableOpenerLink", true).put("popupReadback", popupRead).put("openerReadbackAfterClose", openerAfter)
                    .put("popupRequestedUrl", popupUrl).put("retainedUrlBefore", retainedBefore.lastUrl)
                    .put("retainedUrlDuringPopup", retainedDuring.lastUrl).put("retainedUrlAfterClose", retainedAfter.lastUrl)
                    .put("retainedTitleAndLabelUnchanged", true).put("popupAuthShared", true)
                    .put("tabLocalSessionChangesSeparate", true).put("popupClosedOpenerViewAndDocumentRetained", true)
                    .put("captures", JSONArray(listOf("before", "open", "warning", "back", "google-return")
                        .flatMap { name -> listOf("files/independent-popup-$name.xml", "files/independent-popup-$name.png") }))
                    .put("server", server.evidence()))
            }
        } finally { configuration.waitForIdleTimeout = originalIdleTimeout }
    }

    @Test fun disabledWebViewZoomPreservesTwoPointerGameInput() {
        val evidence = JSONObject().put("status", "running").put("phase", "setup")
        record("zoom_multitouch", evidence)
        try {
            val id = open()
            val expectedProfile = profile(id)
            val marker = "owned-zoom-${UUID.randomUUID()}"
            assertStored(call(id, "window.profileFixture.seed(${JSONObject.quote(marker)})"), marker)
            val original = main { engine.webView(id) }
            val document = js(id, "window.profileDocumentId")
            val settings = main {
                val observed = requireNotNull(engine.webView(id)).settings
                assertFalse(observed.supportZoom())
                assertFalse(observed.builtInZoomControls)
                assertFalse(observed.displayZoomControls)
                JSONObject().put("supportZoom", observed.supportZoom()).put("builtInZoomControls", observed.builtInZoomControls)
                    .put("displayZoomControls", observed.displayZoomControls)
            }
            js(id, "document.getElementById('touch-surface').scrollIntoView({block:'center'}); window.profileInputFixture.reset()")
            val frame = inputFrame(id)
            val area = inputSurface(id)
            val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
            capture(device, "independent-zoom-before")
            val before = JSONObject(js(id, "window.profileInputFixture.read()"))
            evidence.put("phase", "before").put("tabId", id).put("nativeProfileId", expectedProfile)
                .put("settings", settings).put("before", before).put("gestureBounds", rectJson(area))
                .put("geometryBefore", inputGeometry(id)).put("frameCheckpoint", frame)
                .put("inputSource", "UiAutomation.injectInputEvent SOURCE_TOUCHSCREEN")
                .put("pagePreventedDefault", false)
            record("zoom_multitouch", evidence)
            assertEquals("Fixture must leave native default gestures enabled", "auto", before.getString("touchAction"))
            assertFalse(before.getBoolean("defaultPreventedByFixture"))
            val initialScale = before.getDouble("viewportScale")
            assertTrue("Actual visual viewport scale is observable", initialScale.isFinite() && initialScale > 0)
            injectPinch(area)
            waitFor("Trusted two-finger movement reached page JavaScript") {
                js(id, "window.profileInputFixture.read().events.some(e=>e.type==='touchmove' && e.touches===2 && e.trusted)") == "true"
            }
            val pinch = JSONObject(js(id, "window.profileInputFixture.read()"))
            val pointerDowns = pinch.getJSONArray("events").let { events -> (0 until events.length())
                .map(events::getJSONObject).filter { it.getString("type") == "pointerdown" && it.getBoolean("trusted") }
                .map { it.getInt("pointerId") }.toSet() }
            // Preserve the actual delivered events before asserting, including a failing viewport scale.
            evidence.put("phase", "pinch").put("pinch", pinch).put("pointerIds", JSONArray(pointerDowns.toList()))
                .put("geometryAfterPinch", inputGeometry(id))
            record("zoom_multitouch", evidence)
            assertEquals("Both native touch pointers are delivered independently", 2, pointerDowns.size)
            assertEquals("Native pinch must not zoom the page", initialScale, pinch.getDouble("viewportScale"), 0.01)
            pinch.getJSONArray("events").let { events -> repeat(events.length()) { index ->
                assertEquals("No captured input event observed a transient viewport zoom", initialScale,
                    events.getJSONObject(index).getDouble("scale"), 0.01)
            } }

            js(id, "window.profileInputFixture.reset()")
            injectTap(area.centerX().toFloat(), area.centerY().toFloat())
            SystemClock.sleep(80) // Deliberate inter-tap interval, within Android's double-tap window.
            injectTap(area.centerX().toFloat(), area.centerY().toFloat())
            waitFor("Both native taps reached page input handlers") {
                js(id, "window.profileInputFixture.read().events.filter(e=>e.type==='touchstart' && e.trusted).length===2") == "true"
            }
            val doubleTap = JSONObject(js(id, "window.profileInputFixture.read()"))
            evidence.put("phase", "doubleTap").put("doubleTap", doubleTap)
                .put("geometryAfterDoubleTap", inputGeometry(id))
            record("zoom_multitouch", evidence)
            assertEquals("Double tap must not zoom the page", initialScale, doubleTap.getDouble("viewportScale"), 0.01)
            assertSame(original, main { engine.webView(id) })
            assertEquals(document, js(id, "window.profileDocumentId"))
            assertEquals(expectedProfile, profile(id))
            val readback = read(id)
            assertStored(readback, marker)
            capture(device, "independent-zoom-after")
            record("zoom_multitouch", evidence.put("status", "passed").put("phase", "complete").put("tabId", id)
                .put("nativeProfileId", expectedProfile).put("settings", settings).put("before", before)
                .put("pinch", pinch).put("doubleTap", doubleTap).put("pointerIds", JSONArray(pointerDowns.toList()))
                .put("gestureBounds", rectJson(area)).put("inputSource", "UiAutomation.injectInputEvent SOURCE_TOUCHSCREEN")
                .put("pagePreventedDefault", false).put("sameNativeProfileViewAndDocument", true).put("readback", readback)
                .put("captures", JSONArray(listOf("before", "after").flatMap { name ->
                    listOf("files/independent-zoom-$name.xml", "files/independent-zoom-$name.png") }))
                .put("scope", "Actual browser pinch and double-tap gestures disabled; trusted two-pointer DOM input retained. Website-defined camera/canvas scaling and Android accessibility magnification are outside this setting."))
        } catch (failure: Throwable) {
            evidence.put("status", "failed").put("failure", failure.toString())
            runCatching { record("zoom_multitouch", evidence) }
            // The existing after-file collector also preserves the live failing page before teardown.
            runCatching { capture(UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()), "independent-zoom-after") }
            throw failure
        }
    }

    @Test fun renameDuplicateCloseAndReopenPreserveTheExactRetainedProfile() {
        record("retained_profile_lifecycle", JSONObject().put("status", "running"))
        val a = open()
        val b = open()
        val profileA = profile(a)
        val profileB = profile(b)
        val markerA = "retained-A-${UUID.randomUUID()}"
        val markerB = "retained-B-${UUID.randomUUID()}"
        assertStored(call(a, "window.profileFixture.seed(${JSONObject.quote(markerA)})"), markerA)
        assertStored(call(b, "window.profileFixture.seed(${JSONObject.quote(markerB)})"), markerB)
        js(a, "window.profileFixture.setSession('original-tab-only')")
        val originalView = main { engine.webView(a) }
        val originalDocument = js(a, "window.profileDocumentId")
        val bView = main { engine.webView(b) }
        val bDocument = js(b, "window.profileDocumentId")
        main { engine.renameProfile(profileA, "Owned retained A"); assertTrue(engine.renameTab(a, "Owned manual label")) }
        js(a, "document.title='Updated owned page title'; true")
        waitFor("Website title callback arrived") { main { engine.tab(a)?.title == "Updated owned page title" } }
        assertEquals("Owned manual label", main { engine.tab(a)?.displayTitle })
        assertEquals(a, main { engine.reopenProfile(profileA) })
        assertSame(originalView, main { engine.webView(a) })
        assertEquals(originalDocument, js(a, "window.profileDocumentId"))
        main { assertTrue(engine.renameTab(a, "   ")) }
        assertNull(main { engine.tab(a)?.userTitle })
        assertEquals("Updated owned page title", main { engine.tab(a)?.displayTitle })
        main { assertTrue(engine.renameTab(a, "Owned manual label")) }
        val duplicate = main { requireNotNull(engine.duplicateTab(a)) }
        ready(duplicate)
        assertNotEquals(profileA, profile(duplicate))
        assertNotEquals(profileB, profile(duplicate))
        assertEquals("Owned manual label", main { engine.tab(duplicate)?.userTitle })
        assertEmpty(read(duplicate))
        main { assertTrue(engine.closeTab(duplicate, confirmed = true)); assertTrue(engine.closeTab(a, confirmed = true)) }
        assertTrue(SessionStore(context).awaitIdle())
        val closed = SessionStore(context).load()
        assertFalse(closed.tabs.any { it.id == a })
        val retained = closed.profiles.first { it.id == profileA }
        assertEquals("Owned retained A", retained.name)
        assertEquals(FIXTURE, retained.lastUrl)
        assertEquals("Owned manual label", retained.lastUserTitle)
        val reopened = main { requireNotNull(engine.reopenProfile(profileA)) }
        assertNotEquals(a, reopened)
        ready(reopened)
        assertEquals(profileA, profile(reopened))
        assertEquals("Owned manual label", main { engine.tab(reopened)?.userTitle })
        assertNotEquals(originalDocument, js(reopened, "window.profileDocumentId"))
        val reopenedRead = read(reopened)
        assertStored(reopenedRead, markerA)
        assertTrue("Closing and opening a new tab does not copy tab-local sessionStorage", reopenedRead.isNull("session"))
        assertSame(bView, main { engine.webView(b) })
        assertEquals(bDocument, js(b, "window.profileDocumentId"))
        assertStored(read(b), markerB)
        main { engine.persistNow() }
        assertTrue(SessionStore(context).awaitIdle())
        scenario.recreate()
        scenario.onActivity { engine = it.engine }
        waitFor("Recreated engine ready") { main { engine.sessionReady && engine.networkReady } }
        main { engine.selectTab(reopened) }
        ready(reopened)
        assertEquals(profileA, profile(reopened))
        assertEquals("Owned manual label", main { engine.tab(reopened)?.userTitle })
        assertEquals("Owned retained A", main { engine.profiles.first { it.id == profileA }.name })
        assertStored(read(reopened), markerA)
        record("retained_profile_lifecycle", JSONObject().put("status", "passed").put("profileId", profileA)
            .put("originalTabId", a).put("reopenedTabId", reopened).put("newTabLocalSessionEmpty", true)
            .put("duplicateProfileFresh", true).put("manualLabelOverridesWebsiteTitle", true)
            .put("blankRenameRestoresWebsiteTitle", true).put("activityRecreationPreservedExactProfile", true)
            .put("unaffectedProfileId", profileB).put("unaffectedDocumentRetainedDuringCloseReopen", true)
            .put("scope", "Real WebView close/reopen and Activity recreation; separate host phases establish fresh-process and install-r behavior"))
    }

    @Test fun independentGameDocumentsSurviveCriticalPolicyAndOrdinaryReloadKeepsItsProfile() {
        record("independent_game_protection", JSONObject().put("status", "running"))
        val visible = open()
        main { assertTrue(engine.closeTab(seed, confirmed = true)) }
        val backgroundGame = open()
        val ordinary = open(isGame = false)
        val ids = listOf(visible, backgroundGame, ordinary)
        val markers = ids.associateWith { "protected-${UUID.randomUUID()}" }
        ids.forEach { assertStored(call(it, "window.profileFixture.seed(${JSONObject.quote(markers.getValue(it))})"), markers.getValue(it)) }
        val profiles = ids.associateWith(::profile)
        val views = main { ids.associateWith { engine.webView(it) } }
        val documents = ids.associateWith { js(it, "window.profileDocumentId") }
        val beforeMemory = ProfileProcessMetrics(context).capture("game-protection-before")
        main {
            engine.togglePin(ordinary)
            engine.toggleKeepAlive(ordinary)
            engine.selectTab(visible)
            val past = System.currentTimeMillis() - 120_000
            engine.tabs.indices.forEach { index ->
                val tab = engine.tabs[index]
                if (tab.id !in engine.visibleIds) engine.tabs[index] = tab.copy(lastSelectedAt = past)
            }
            val measured = engine.adaptiveState
            engine.applyAdaptivePolicyForTesting(measured.copy(pressure = PressureLevel.CRITICAL,
                recommendedResidentCap = 1, suggestedMaxVisiblePanes = 1))
            assertSame("Injected policy must not replace measured UI state", measured, engine.adaptiveState)
            assertNull(engine.webView(ordinary))
            assertEquals(TabLifecycle.Unloaded, engine.tab(ordinary)?.state)
            assertEquals(profiles.getValue(ordinary), engine.tab(ordinary)?.profileId)
            assertTrue(ordinary in engine.deferredTabs)
            listOf(visible, backgroundGame).forEach { assertSame(views[it], engine.webView(it)) }
            repeat(3) {
                engine.applyAdaptivePolicyForTesting(measured.copy(pressure = PressureLevel.NORMAL,
                    recommendedResidentCap = 8, suggestedMaxVisiblePanes = 4))
            }
            assertEquals(2, engine.webViewCount)
            assertNull(engine.webView(ordinary))
        }
        listOf(visible, backgroundGame).forEach { id ->
            assertEquals(documents[id], js(id, "window.profileDocumentId"))
            assertStored(read(id), markers.getValue(id))
        }
        val afterMemory = ProfileProcessMetrics(context).capture("game-protection-after")
        main { assertTrue("Ordinary tab requires an explicit admitted reload", engine.loadDeferredTab(ordinary)) }
        ready(ordinary)
        assertEquals(profiles.getValue(ordinary), profile(ordinary))
        assertStored(read(ordinary), markers.getValue(ordinary))
        record("independent_game_protection", JSONObject().put("status", "passed")
            .put("protectedProfiles", JSONArray(listOf(profiles.getValue(visible), profiles.getValue(backgroundGame))))
            .put("ordinaryProfile", profiles.getValue(ordinary)).put("protectedViewsAndDocumentsRetained", 2)
            .put("ordinaryPinnedKeepAliveReclaimed", true).put("automaticReloadsAfterRecovery", 0)
            .put("ordinaryExplicitReloadRetainedAllStores", true).put("beforeMemory", beforeMemory).put("afterMemory", afterMemory)
            .put("scope", "Injected critical policy with actual native lifecycle and five-store readbacks; no actual OS low-memory-kill or real game performance claim"))
    }

    private fun open(url: String = FIXTURE, profileId: String? = null, isGame: Boolean = true): String {
        val id = main { engine.addTab(url, profileId, isGame = isGame) }
        assertTrue("Tab creation accepted", id.isNotEmpty())
        ready(id)
        return id
    }

    private fun tapOwnedPopup(device: UiDevice): Rect {
        val selector = By.pkg(context.packageName).text("Open owned popup")
        waitFor("Actual owned HTML button is visible") {
            device.findObject(selector)?.visibleBounds?.let { it.width() > 0 && it.height() > 0 } == true
        }
        val bounds = requireNotNull(device.findObject(selector)).visibleBounds
        assertTrue("Native tap supplies a real browser user gesture", device.click(bounds.centerX(), bounds.centerY()))
        return bounds
    }

    private fun capture(device: UiDevice, name: String) {
        device.dumpWindowHierarchy(File(context.filesDir, "$name.xml"))
        assertTrue(device.takeScreenshot(File(context.filesDir, "$name.png")))
    }

    private fun rectJson(bounds: Rect) = JSONArray(listOf(bounds.left, bounds.top, bounds.right, bounds.bottom))

    private fun inputFrame(id: String): JSONObject {
        val frame = CountDownLatch(1)
        val requested = SystemClock.uptimeMillis()
        val completed = AtomicReference<Long>()
        val view = main {
            val current = requireNotNull(engine.webView(id))
            assertEquals(id, engine.selectedId)
            assertTrue("Input target is the actual attached foreground WebView", current.isShown && current.hasWindowFocus())
            current.postVisualStateCallback(requested, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    completed.set(requestId)
                    frame.countDown()
                }
            })
            current
        }
        assertTrue("Rendered fixture frame was acknowledged before native input", frame.await(10, TimeUnit.SECONDS))
        assertEquals(requested, completed.get())
        assertSame("Frame checkpoint belongs to the input target", view, main { engine.webView(id) })
        return JSONObject().put("requestedId", requested).put("completedId", completed.get())
            .put("method", "WebView.postVisualStateCallback").put("selectedAttachedView", true)
    }

    private fun inputGeometry(id: String): JSONObject {
        val geometry = JSONObject(js(id, """(()=>{
            const viewport=window.visualViewport, surface=document.getElementById('touch-surface').getBoundingClientRect();
            return {documentId:window.profileDocumentId,href:location.href,innerWidth,innerHeight,
                devicePixelRatio,viewport:{scale:viewport?.scale,width:viewport?.width,height:viewport?.height,
                    offsetLeft:viewport?.offsetLeft,offsetTop:viewport?.offsetTop},
                surface:{left:surface.left,top:surface.top,right:surface.right,bottom:surface.bottom}};
        })()""".trimIndent()))
        return main {
            val view = requireNotNull(engine.webView(id))
            val screen = IntArray(2)
            view.getLocationOnScreen(screen)
            geometry.put("nativeView", JSONObject().put("width", view.width).put("height", view.height)
                .put("left", screen[0]).put("top", screen[1]).put("shown", view.isShown)
                .put("windowFocus", view.hasWindowFocus()).put("selectedTab", engine.selectedId)
                .put("supportZoom", view.settings.supportZoom()).put("builtInZoomControls", view.settings.builtInZoomControls)
                .put("displayZoomControls", view.settings.displayZoomControls))
        }
    }

    private fun inputSurface(id: String): Rect {
        waitFor("Owned input surface is inside the rendered viewport") {
            js(id, "(()=>{const r=document.getElementById('touch-surface').getBoundingClientRect();return r.width>100 && r.height>100 && r.top>=0 && r.bottom<=innerHeight})()") == "true"
        }
        val css = JSONObject(js(id, "(()=>{const r=document.getElementById('touch-surface').getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,viewportWidth:innerWidth}})()"))
        return main {
            val view = requireNotNull(engine.webView(id))
            val screen = IntArray(2)
            view.getLocationOnScreen(screen)
            val scale = view.width / css.getDouble("viewportWidth")
            val bounds = Rect((screen[0] + css.getDouble("left") * scale).toInt(),
                (screen[1] + css.getDouble("top") * scale).toInt(),
                (screen[0] + css.getDouble("right") * scale).toInt(),
                (screen[1] + css.getDouble("bottom") * scale).toInt())
            val visible = Rect()
            assertTrue(view.getGlobalVisibleRect(visible))
            assertTrue("Touch target is clipped to the actual visible WebView", bounds.intersect(visible))
            assertTrue(bounds.width() > 100 && bounds.height() > 100)
            bounds
        }
    }

    private fun injectMotion(downTime: Long, action: Int, points: List<Pair<Float, Float>>) {
        val properties = Array(points.size) { index -> MotionEvent.PointerProperties().apply {
            id = index; toolType = MotionEvent.TOOL_TYPE_FINGER
        } }
        val coordinates = Array(points.size) { index -> MotionEvent.PointerCoords().apply {
            x = points[index].first; y = points[index].second; pressure = 1f; size = 1f
        } }
        val event = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), action, points.size,
            properties, coordinates, 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
        try { assertTrue("Android accepted the native touch event",
            InstrumentationRegistry.getInstrumentation().uiAutomation.injectInputEvent(event, true)) }
        finally { event.recycle() }
    }

    private fun injectPinch(bounds: Rect) {
        val downTime = SystemClock.uptimeMillis()
        val y = bounds.exactCenterY()
        fun coordinatesAt(fraction: Float) = listOf(
            bounds.left + bounds.width() * fraction to y,
            bounds.right - bounds.width() * fraction to y)
        var points = coordinatesAt(0.4f)
        injectMotion(downTime, MotionEvent.ACTION_DOWN, points.take(1))
        injectMotion(downTime, MotionEvent.ACTION_POINTER_DOWN or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), points)
        repeat(12) { index ->
            SystemClock.sleep(16) // Input sampling cadence, not a storage/page-settle delay.
            points = coordinatesAt(0.4f - (index + 1) * 0.25f / 12)
            injectMotion(downTime, MotionEvent.ACTION_MOVE, points)
        }
        injectMotion(downTime, MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), points)
        injectMotion(downTime, MotionEvent.ACTION_UP, points.take(1))
    }

    private fun injectTap(x: Float, y: Float) {
        val downTime = SystemClock.uptimeMillis()
        val point = listOf(x to y)
        injectMotion(downTime, MotionEvent.ACTION_DOWN, point)
        SystemClock.sleep(35) // A physical tap duration; no JavaScript click or synthetic DOM event.
        injectMotion(downTime, MotionEvent.ACTION_UP, point)
    }

    private fun profile(id: String): String = main {
        val expected = requireNotNull(engine.tab(id)).profileId
        assertEquals("Native WebView must use its exact durable profile", expected,
            WebViewCompat.getProfile(requireNotNull(engine.webView(id))).name)
        expected
    }

    private fun ready(id: String) {
        waitFor("Tab $id reached its durable mapping checkpoint") { main { engine.tab(id) != null && id !in engine.pendingTabIds } }
        waitFor("View $id admitted and restored") { main { engine.webView(id) != null && id !in engine.restoringTabIds } }
        waitFor("Owned profile fixture ready in $id") { js(id, "window.profileFixtureReady === true") == "true" }
    }

    private fun read(id: String) = call(id, "window.profileFixture.read()")

    private fun assertStored(data: JSONObject, marker: String) {
        STORES.forEach { key -> assertEquals("Exact owned value in $key", marker, data.getString(key)) }
        val worker = data.getJSONObject("worker")
        assertTrue(worker.getBoolean("registered"))
        assertTrue(worker.getBoolean("controlling"))
        assertTrue(worker.getBoolean("fetchHandled"))
        val challenge = worker.getString("challenge")
        assertEquals(challenge, worker.getString("replyChallenge"))
        assertTrue("Every asserted SW fetch uses a fresh challenge", challenges.add(challenge))
        assertEquals(marker, worker.getString("indexedMarker"))
        assertEquals(marker, worker.getString("cacheMarker"))
        assertTrue(worker.getString("scope").endsWith("/test/profiles/"))
        assertTrue(worker.getString("scriptUrl").endsWith("/test/profiles/sw.js"))
    }

    private fun assertEmpty(data: JSONObject) {
        STORES.forEach { key -> assertTrue("Fresh profile has explicit null $key", data.has(key) && data.isNull(key)) }
        assertFalse(data.getJSONObject("worker").getBoolean("registered"))
        assertFalse(data.getJSONObject("worker").getBoolean("fetchHandled"))
    }

    private fun assertAuth(data: JSONObject, account: String?) {
        assertEquals(account != null, data.getBoolean("authenticated"))
        assertEquals(if (account == null) 401 else 200, data.getInt("httpStatus"))
        if (account == null) assertTrue(data.has("account") && data.isNull("account")) else assertEquals(account, data.getString("account"))
        assertTrue("HttpOnly synthetic session cookie is unavailable to page script", data.getBoolean("httpOnlyCookieHiddenFromDocument"))
    }

    private fun call(id: String, expression: String): JSONObject {
        js(id, "window.__profileTestCall={done:false}; Promise.resolve().then(()=>$expression).then(value=>window.__profileTestCall={done:true,value},error=>window.__profileTestCall={done:true,error:String(error)}); 'started'")
        waitFor("Owned asynchronous fixture result in $id") { js(id, "window.__profileTestCall.done") == "true" }
        val result = JSONObject(js(id, "window.__profileTestCall"))
        assertFalse(result.toString(), result.has("error"))
        return result.getJSONObject("value")
    }

    private fun js(id: String, expression: String): String {
        val result = AtomicReference<String>()
        val done = CountDownLatch(1)
        main { requireNotNull(engine.webView(id)).evaluateJavascript(expression) { result.set(it); done.countDown() } }
        assertTrue("JavaScript callback timed out for $id", done.await(10, TimeUnit.SECONDS))
        return result.get()
    }

    private fun waitFor(description: String, check: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 45_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (check()) return
            SystemClock.sleep(100)
        }
        fail(description)
    }

    private fun <T> main(block: () -> T): T {
        val result = AtomicReference<T>()
        val error = AtomicReference<Throwable?>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            try { result.set(block()) } catch (failure: Throwable) { error.set(failure) }
        }
        error.get()?.let { throw it }
        return result.get()
    }

    private fun record(name: String, data: JSONObject) {
        val file = File(context.filesDir, "independent-session-evidence.json")
        val all = runCatching { JSONObject(file.readText()) }.getOrDefault(JSONObject())
        data.put("timestampEpochMs", System.currentTimeMillis()).put("sdk", android.os.Build.VERSION.SDK_INT)
            .put("device", android.os.Build.MODEL).put("webViewVersion", main { engine.webViewVersion })
            .put("fixtureUrl", FIXTURE).put("requiredMultiProfileObserved", main { engine.multiProfileSupported })
        all.put(name, data)
        file.writeText(all.toString(2))
    }

    companion object {
        const val FIXTURE = "https://appassets.androidplatform.net/test/profiles/index.html"
        private val STORES = listOf("cookie", "local", "indexed", "cache", "serviceWorker")
    }
}
