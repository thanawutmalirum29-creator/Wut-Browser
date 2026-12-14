package dev.wut.browser

import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.webkit.WebViewCompat
import dev.wut.browser.core.BrowserProfile
import dev.wut.browser.core.BrowserSettings
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.DEFAULT_PROFILE
import dev.wut.browser.core.FullscreenMode
import dev.wut.browser.core.NetworkSettings
import dev.wut.browser.core.PerformanceMode
import dev.wut.browser.core.TEST_URL
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.fixtures.LocalProfileFixture
import dev.wut.browser.fixtures.SystemFullscreenNotice
import java.io.File
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Rendered controls on owned pages. No external browser, account, or public game is opened. */
@RunWith(AndroidJUnit4::class)
class GamingControlsDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val store get() = SessionStore(context)
    private val seed = "gaming-controls-${UUID.randomUUID()}"
    private val ownedTabs = linkedSetOf(seed)
    private lateinit var scenario: ActivityScenario<MainActivity>
    private lateinit var engine: BrowserEngine
    private lateinit var device: UiDevice
    private lateinit var current: JSONObject
    private lateinit var caseKey: String
    private val observerRetries = JSONArray()
    private val actions = JSONArray()
    private val captures = JSONObject()
    private val systemFullscreenNotices = JSONArray()

    @Test fun fullscreenPickerRepeatsUntilRememberedAndSurvivesActivityRecreation() = controlled("fullscreen_choice") {
        val view = main { requireNotNull(engine.webView(seed)) }
        val document = document(seed)
        val before = observation(seed)
        assertEquals(FullscreenMode.ASK, main { engine.settings.fullscreenMode })

        tap(By.desc("Gaming mode"), "enter fullscreen for first choice")
        picker()
        capture("picker-cancel")
        tap(By.text("Cancel"), "cancel fullscreen choice")
        waitFor("Cancelled picker leaves normal browser controls") { !activity { it.gaming || it.fullscreenPicker } }
        requireControl(By.desc("Gaming mode"), "normal browser control after cancellation")
        assertSame(view, main { engine.webView(seed) })
        assertEquals(document, document(seed))

        tap(By.desc("Gaming mode"), "enter fullscreen for unremembered choice")
        picker()
        tap(By.text("Full screen with tabs"), "choose fullscreen with tabs without remembering")
        waitFor("With-tabs mode is active") { activity { it.gaming && it.fullscreenTabs && !it.fullscreenPicker } }
        systemFullscreenNotices.put(SystemFullscreenNotice.awaitAcknowledged(device, "gaming-unremembered-tabs"))
        requireControl(By.desc("Exit full screen"), "top-strip fullscreen exit")
        requireControl(By.text("Controls A"), "selected tab remains in fullscreen strip")
        assertEquals(FullscreenMode.ASK, main { engine.settings.fullscreenMode })
        capture("unremembered-tabs")
        tap(By.desc("Exit full screen"), "exit unremembered fullscreen")
        waitFor("With-tabs mode exits") { !activity { it.gaming } }

        tap(By.desc("Gaming mode"), "enter fullscreen and ask again")
        picker()
        val remember = requireControl(By.checkable(true), "Remember my choice switch")
        assertFalse("Remember begins unchecked on a new entry", remember.checked)
        tap(By.checkable(true), "remember this fullscreen choice")
        waitFor("Remember switch is checked") { requireControl(By.checkable(true), "Remember my choice switch").checked }
        capture("picker-remember")
        tap(By.text("Full screen"), "choose and remember plain fullscreen")
        waitFor("Plain fullscreen is active") { activity { it.gaming && !it.fullscreenTabs && !it.fullscreenPicker } }
        systemFullscreenNotices.put(SystemFullscreenNotice.awaitAcknowledged(device, "gaming-remembered-plain"))
        requireControl(By.text("W"), "plain fullscreen return control")
        assertNull("Plain mode hides the tab strip", observed(By.desc("New tab"), "plain mode has no tab strip"))
        assertEquals(FullscreenMode.PLAIN, main { engine.settings.fullscreenMode })
        tap(By.text("W"), "exit remembered plain fullscreen")
        waitFor("Plain fullscreen exits") { !activity { it.gaming } }
        waitFor("Remembered choice reaches encrypted storage") {
            store.awaitIdle() && store.load().settings.fullscreenMode == FullscreenMode.PLAIN
        }

        tap(By.desc("Gaming mode"), "enter using remembered choice")
        waitFor("Remembered entry bypasses the picker") { activity { it.gaming && !it.fullscreenPicker && !it.fullscreenTabs } }
        systemFullscreenNotices.put(SystemFullscreenNotice.awaitAcknowledged(device, "gaming-remembered-entry"))
        requireControl(By.text("W"), "remembered plain fullscreen return control")
        assertNull(observed(By.text("Choose full screen mode"), "remembered entry has no picker"))
        assertSame("Mode entries and exits preserve the native view", view, main { engine.webView(seed) })
        assertEquals("Mode entries and exits preserve the live document", document, document(seed))
        val beforeRecreation = observation(seed)
        tap(By.text("W"), "leave fullscreen before Activity recreation")
        waitFor("Normal mode before Activity recreation") { !activity { it.gaming } }

        scenario.recreate()
        scenario.onActivity { engine = it.engine }
        ready(seed)
        assertEquals("Encrypted preference survives Activity recreation", FullscreenMode.PLAIN, main { engine.settings.fullscreenMode })
        val afterRecreation = observation(seed)
        tap(By.desc("Gaming mode"), "enter remembered mode after Activity recreation")
        waitFor("Restored preference selects plain fullscreen") { activity { it.gaming && !it.fullscreenTabs && !it.fullscreenPicker } }
        systemFullscreenNotices.put(SystemFullscreenNotice.awaitAcknowledged(device, "gaming-restored-entry"))
        requireControl(By.text("W"), "plain fullscreen control after recreation")
        assertNull(observed(By.text("Choose full screen mode"), "restored entry has no picker"))
        capture("remembered-after-recreate")
        assertTrue("Android Back was delivered once", device.pressBack())
        actions.put(JSONObject().put("action", "pressBack").put("purpose", "leave wrapper fullscreen").put("replayed", false))
        waitFor("Android Back returns to the browser controls") { !activity { it.gaming || it.fullscreenPicker } }
        requireControl(By.desc("Gaming mode"), "normal browser control after Back")
        assertEquals(afterRecreation.getString("documentId"), document(seed))

        current.put("before", before).put("beforeRecreation", beforeRecreation).put("afterRecreation", afterRecreation)
            .put("pickerEntriesObserved", 3).put("cancelledEntryPreservedDocument", true)
            .put("unrememberedMode", "WITH_TABS").put("unrememberedPreference", "ASK")
            .put("rememberedMode", "PLAIN").put("persistedMode", "PLAIN").put("restoredMode", "PLAIN")
            .put("rememberedEntryBypassedPicker", true).put("restoredEntryBypassedPicker", true)
            .put("sameViewAndDocumentBeforeRecreation", true).put("backExitedFullscreen", true)
            .put("recreationScope", "The setting and tab metadata are restored; live JavaScript state is only compared within each Activity lifetime")
    }

    @Test fun resourceWarningCancellationAndAcceptanceUseTheVisibleControls() = controlled("resource_warning") {
        val originalView = main { requireNotNull(engine.webView(seed)) }
        val originalDocument = document(seed)
        val before = observation(seed)
        // Trigger an ordinary warning without corrupting the session or navigating.
        // The phone toolbar used to disappear from accessibility behind the snackbar.
        assertNull("No earlier session write may leave a hidden storage error", store.storageError)
        assertFalse("A visible tab cannot be suspended", main { engine.suspendTab(seed) })
        val notice = requireControl(By.pkg(context.packageName).textContains("Visible tabs cannot be suspended."),
            "rendered suspension notice", actionable = false)
        val visiblePage = main {
            val origin = IntArray(2).also(originalView::getLocationOnScreen)
            Rect(origin[0], origin[1], origin[0] + originalView.width, origin[1] + originalView.height)
        }
        assertTrue("The notice stays inside the page, away from the toolbar", visiblePage.contains(notice.bounds))
        val gaming = requireControl(By.desc("Gaming mode"), "gaming control after suspension refusal")
        val menu = requireControl(By.desc("Menu"), "menu after suspension refusal")
        assertFalse(Rect.intersects(notice.bounds, gaming.bounds))
        assertFalse(Rect.intersects(notice.bounds, menu.bounds))
        current.put("suspensionNotice", notice.json()).put("noticePage", visiblePage.flattenToString())
            .put("gamingControl", gaming.json()).put("menuControl", menu.json())
        val extra = main { engine.addTab(TEST_URL, profileId = DEFAULT_PROFILE, isGame = true, select = false) }
        assertTrue("Owned metadata tab was accepted", extra.isNotEmpty())
        ownedTabs += extra
        waitFor("Owned extra tab mapping is durably saved") { main { engine.tab(extra) != null && extra !in engine.pendingTabIds } }
        main {
            assertTrue(engine.renameTab(extra, "Controls B"))
            engine.updateSettings(engine.settings.copy(performanceMode = PerformanceMode.CUSTOM, customResidentCap = 1))
        }
        waitFor("Resident recommendation is one") { main { engine.resourceGuidance.residentCap == 1 } }
        assertEquals(1, main { engine.webViewCount })
        assertNull("Metadata creation does not allocate a view", main { engine.webView(extra) })

        tap(By.text("Controls B"), "request the deferred tab through the tab strip")
        warning()
        assertEquals(seed, main { engine.selectedId })
        assertNull(main { engine.webView(extra) })
        capture("warning-cancel")
        tap(By.text("Cancel"), "decline the resource risk")
        waitFor("Declined warning is dismissed") { main { engine.tabWarning == null } }
        assertEquals(seed, main { engine.selectedId })
        assertEquals(1, main { engine.webViewCount })
        assertNull(main { engine.webView(extra) })
        assertSame(originalView, main { engine.webView(seed) })
        assertEquals(originalDocument, document(seed))
        val afterCancel = observation(seed)

        tap(By.text("Controls B"), "request the same deferred tab again")
        warning()
        capture("warning-accept")
        tap(By.text("Accept risk and open"), "accept this resource risk")
        ready(extra)
        waitFor("Approved tab is selected and warning dismissed") { main { engine.selectedId == extra && engine.tabWarning == null } }
        assertEquals(2, main { engine.webViewCount })
        assertEquals("Consent does not rewrite the chosen recommendation", 1, main { engine.settings.customResidentCap })
        assertSame(originalView, main { engine.webView(seed) })
        assertEquals(originalDocument, document(seed))
        capture("warning-accepted")
        current.put("before", before).put("afterCancel", afterCancel).put("afterAcceptOriginal", observation(seed))
            .put("acceptedTab", observation(extra)).put("requestedResidents", 2).put("recommendedResidents", 1)
            .put("renderedPrompts", 2).put("cancelPreservedSelection", true).put("cancelAllocatedNoView", true)
            .put("acceptedResidentCount", 2).put("configuredRecommendationUnchanged", true)
            .put("protectedOriginalViewAndDocumentPreserved", true)
            .put("scope", "Actual UI consent with a custom resident recommendation; no simulated or actual OS memory-pressure claim")
    }

    @Test fun popupReturnControlAndExternalSignInExplanationPreserveTheOpener() = controlled("popup_return") {
        assertTrue("Owned HTTPS fixture trust must be enabled in this test APK", BuildConfig.WUT_NETWORK_FIXTURES)
        LocalProfileFixture().use { fixture ->
            // Navigate the sole owned tab. Closing another Default tab here would legitimately
            // replace Default's retained location and invalidate the popup-specific precondition.
            val opener = seed
            main {
                assertTrue(engine.navigate(opener, fixture.pageUrl))
                assertTrue(engine.renameTab(opener, "Owned opener"))
            }
            ready(opener, profileFixture = true)
            assertEquals(1, main { engine.webViewCount })
            val openerView = main { requireNotNull(engine.webView(opener)) }
            val openerDocument = document(opener, profileFixture = true)
            val before = observation(opener, profileFixture = true)
            assertEquals(fixture.pageUrl, before.getString("url"))
            val retainedBefore = main { engine.profiles.single { it.id == DEFAULT_PROFILE }.lastUrl }
            assertEquals("The owned opener establishes the retained site before its popup", fixture.pageUrl, retainedBefore)
            tapOwnedPopup(opener, fixture.pageUrl, openerDocument)
            waitFor("Popup is selected with the exact opener") {
                main { engine.tabs.count { it.openerTabId == opener } == 1 && engine.tab(engine.selectedId)?.openerTabId == opener }
            }
            val popup = main { engine.tabs.single { it.openerTabId == opener }.id }
            ownedTabs += popup
            ready(popup, profileFixture = true)
            val gesture = JSONObject(js(opener, "window.__wutOwnedPopupGesture"))
            assertTrue("The popup button receives a trusted physical click", gesture.getBoolean("isTrusted"))
            assertTrue("The physical click supplies browser user activation", gesture.getBoolean("userActivation"))
            assertEquals("Exactly one popup click was delivered", 1, gesture.getInt("count"))
            assertEquals(openerDocument, gesture.getString("documentId"))
            assertEquals(fixture.pageUrl, gesture.getString("url"))
            current.put("popupGesture", gesture)
            assertTrue(main { engine.isPopup(popup) })
            assertEquals(DEFAULT_PROFILE, main { requireNotNull(engine.tab(popup)).profileId })
            val opened = observation(popup, profileFixture = true)
            requireControl(By.text("Back to site"), "native popup return banner")
            capture("popup-return-banner")
            tap(By.text("Back to site"), "return through the native popup banner")
            waitFor("Popup closes and selects its exact opener") { main { engine.tab(popup) == null && engine.selectedId == opener } }
            assertSame(openerView, main { engine.webView(opener) })
            assertEquals(openerDocument, document(opener, profileFixture = true))
            assertEquals(fixture.pageUrl, main { requireNotNull(engine.tab(opener)).url })
            assertEquals("Popup does not replace the profile's retained site", fixture.pageUrl,
                main { engine.profiles.single { it.id == DEFAULT_PROFILE }.lastUrl })
            val afterReturn = observation(opener, profileFixture = true)
            capture("popup-returned")

            assertEquals("Only the public origin is offered to the external browser", "${fixture.baseUrl}/", main { engine.signInStart(opener) })
            tap(By.desc("Menu"), "open the native menu")
            tap(By.text("Open game for Google sign-in"), "request the external sign-in explanation")
            requireControl(By.text("Sign in with Google"), "external sign-in explanation title", actionable = false)
            val explanation = "Open the game in your browser, then tap Google there and continue playing in that window. Close it to return to the original tab. Browser sign-in stays separate from Wut profiles. Your browser uses its own network settings; Wut's proxy setting does not apply there. To play inside Wut, use another sign-in method supported by the game."
            requireControl(By.textContains(explanation), "separate external-browser session explanation", actionable = false)
            val negative = requireControl(By.res("android:id/button2"), "cancel external navigation")
            val positive = requireControl(By.res("android:id/button1"), "explicit external navigation confirmation")
            assertTrue("Negative action is Back to game", negative.label.equals("Back to game", ignoreCase = true))
            assertTrue("Positive action is Open game", positive.label.equals("Open game", ignoreCase = true))
            capture("external-explanation")
            tap(By.res("android:id/button2"), "cancel external browser navigation", expectedLabel = "Back to game")
            waitFor("External explanation is dismissed") { observed(By.text("Sign in with Google"), "dismissed sign-in title") == null }
            assertEquals("The owned browser remains foreground", context.packageName, device.currentPackageName)
            assertEquals(opener, main { engine.selectedId })
            assertFalse(main { engine.savingForExternal })
            assertSame(openerView, main { engine.webView(opener) })
            assertEquals(openerDocument, document(opener, profileFixture = true))
            assertEquals(fixture.pageUrl, main { requireNotNull(engine.tab(opener)).url })
            current.put("fixtureUrl", fixture.pageUrl).put("before", before).put("popup", opened)
                .put("afterReturn", afterReturn).put("afterExternalCancellation", observation(opener, profileFixture = true))
                .put("popupOpenerId", opener).put("popupProfileId", DEFAULT_PROFILE)
                .put("nativeReturnControl", "Back to site").put("returnedToExactOpener", true)
                .put("sameOpenerViewAndDocument", true).put("retainedProfileUrl", fixture.pageUrl)
                .put("retainedProfileUrlBeforePopup", retainedBefore)
                .put("externalStartUrl", "${fixture.baseUrl}/").put("renderedExplanation", explanation)
                .put("externalNegativeLabel", negative.label).put("externalPositiveLabel", positive.label)
                .put("externalConfirmationCancelled", true).put("ownedServer", fixture.evidence())
                .put("scope", "Native popup return and rendered external sign-in explanation/cancellation; no Google request, external browser launch, or account-transfer claim")
        }
    }

    private fun controlled(key: String, body: () -> Unit) {
        caseKey = key
        assertTrue("Existing metadata writes completed", store.awaitIdle())
        val original = store.load()
        assertTrue("Original session is readable", store.snapshotReadable)
        device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val configuration = Configurator.getInstance()
        val originalIdleTimeout = configuration.waitForIdleTimeout
        current = JSONObject().put("status", "running").put("fixtureUrl", TEST_URL)
            .put("externalBrowserLaunched", false).put("sdk", Build.VERSION.SDK_INT).put("device", Build.MODEL)
            .put("captures", captures).put("actions", actions).put("observerRetries", observerRetries)
            .put("systemFullscreenNotices", systemFullscreenNotices)
            .put("observerRetryPolicy", JSONObject().put("maxStaleObservations", 5).put("retryWindowMs", 5_000)
                .put("retryWindowStartsAt", "first_stale_observation").put("retryWindowAppliesTo", "starting_new_attempts")
                .put("retriedActions", false)).put("uiAutomatorIdleTimeoutMs", 1_000)
        var failure: Throwable? = null
        try {
            configuration.setWaitForIdleTimeout(1_000)
            val output = File(context.filesDir, "gaming-controls").apply { mkdirs() }
            CAPTURE_NAMES.getValue(key).plus("failure").forEach { name ->
                for (extension in listOf("xml", "png")) File(output, "$key-$name.$extension").delete()
            }
            record()
            val default = (original.profiles.firstOrNull { it.id == DEFAULT_PROFILE } ?: BrowserProfile())
                .copy(lastUrl = TEST_URL, lastTitle = "Owned controls", lastUserTitle = "Controls A")
            store.save(original.copy(
                tabs = listOf(BrowserTab(id = seed, url = TEST_URL, title = "Owned controls", userTitle = "Controls A", isGame = true)),
                profiles = listOf(default) + original.profiles.filter { it.id != DEFAULT_PROFILE },
                selectedTabId = seed,
                settings = BrowserSettings(language = "en", theme = "light", orientation = "portrait",
                    performanceMode = PerformanceMode.CUSTOM, customResidentCap = 8, reduceBrowserEffects = true,
                    network = NetworkSettings(), fullscreenMode = FullscreenMode.ASK),
            ))
            assertTrue("Controlled metadata preserves the existing operation journal", store.awaitIdle())
            scenario = ActivityScenario.launch(MainActivity::class.java)
            scenario.onActivity { engine = it.engine }
            ready(seed)
            current.put("webViewVersion", main { engine.webViewVersion }).put("multiProfileSupported", main { engine.multiProfileSupported })
            body()
            current.put("status", "passed")
        } catch (error: Throwable) {
            failure = error
            current.put("status", "failed").put("failure", "${error.javaClass.simpleName}: ${error.message}")
            runCatching { capture("failure") }.onFailure { current.put("failureCaptureError", "${it.javaClass.simpleName}: ${it.message}") }
            if (caseKey == "resource_warning" && ::engine.isInitialized) {
                runCatching { diagnoseDeferredTabObserver() }.onFailure {
                    current.put("observerDiagnosticError", "${it.javaClass.simpleName}: ${it.message}")
                }
            }
        } finally {
            try {
                if (::scenario.isInitialized) scenario.close()
                assertTrue("Controlled Activity finishes its metadata writes", store.awaitIdle())
                val settled = store.load()
                assertTrue("Settled session and operation journal are readable", store.snapshotReadable)
                ownedTabs.forEach(store::deleteWebViewState)
                val restoredSnapshot = original.copy(profileOperations = settled.profileOperations)
                store.save(restoredSnapshot)
                assertTrue("Original session restoration completed", store.awaitIdle())
                assertEquals("Restore original metadata without resurrecting completed operation tokens", restoredSnapshot, store.load())
                assertTrue(store.snapshotReadable)
                current.put("originalSessionRestored", true).put("finalDurableJournalPreserved", true)
            } catch (cleanup: Throwable) {
                current.put("status", "failed").put("originalSessionRestored", false)
                    .put("cleanupFailure", "${cleanup.javaClass.simpleName}: ${cleanup.message}")
                if (failure == null) failure = cleanup else failure.addSuppressed(cleanup)
            }
            configuration.setWaitForIdleTimeout(originalIdleTimeout)
            current.put("timestampEpochMs", System.currentTimeMillis())
            record()
        }
        failure?.let { throw it }
    }

    /**
     * A failed 48af8cd control lookup retained pixels with both tabs, but its accessibility
     * dump still had only the original tab and an earlier owned-page counter. Compare the
     * public automation cache with a fresh native read after preserving that failure.
     * This probe does not tap, scroll, change the app, retry the test, or convert it to a pass.
     */
    private fun diagnoseDeferredTabObserver() {
        val probe = JSONObject().put("diagnosticOnly", true).put("originalFailurePreserved", true)
            .put("startedAtElapsedMs", SystemClock.elapsedRealtime()).put("sdk", Build.VERSION.SDK_INT)
        current.put("observerDiagnostic", probe)
        if (Build.VERSION.SDK_INT < 34) {
            probe.put("status", "public_cache_api_unavailable")
            return
        }
        fun metadata() = main {
            JSONObject().put("selectedTabId", engine.selectedId).put("residentViews", engine.webViewCount)
                .put("pendingTabIds", JSONArray(engine.pendingTabIds.toList()))
                .put("tabs", JSONArray(engine.tabs.map { tab ->
                    JSONObject().put("id", tab.id).put("title", tab.displayTitle)
                        .put("resident", engine.webView(tab.id) != null)
                }))
        }
        fun snapshot(phase: String) {
            val relative = "gaming-controls/resource_warning-cache-$phase"
            val xml = File(context.filesDir, "$relative.xml")
            val png = File(context.filesDir, "$relative.png")
            device.dumpWindowHierarchy(xml)
            check(xml.isFile && xml.length() > 0)
            check(device.takeScreenshot(png) && png.isFile && png.length() > 0)
            probe.put(phase + "Capture", JSONObject().put("hierarchy", "files/$relative.xml")
                .put("screenshot", "files/$relative.png"))
        }
        val selector = By.text("Controls B")
        val before = metadata()
        probe.put("beforeMetadata", before).put("beforeControl",
            observed(selector, "diagnostic cached deferred tab", actionable = true)?.json() ?: JSONObject.NULL)
        snapshot("before")
        probe.put("cacheClearSucceeded", InstrumentationRegistry.getInstrumentation().uiAutomation.clearCache())
        probe.put("afterControl",
            observed(selector, "diagnostic refreshed deferred tab", actionable = true)?.json() ?: JSONObject.NULL)
        snapshot("after")
        val after = metadata()
        probe.put("afterMetadata", after).put("metadataUnchanged", before.toString() == after.toString())
            .put("completedAtElapsedMs", SystemClock.elapsedRealtime()).put("status", "recorded")
    }

    private fun picker() {
        waitFor("Fullscreen picker state is active") { activity { it.fullscreenPicker && !it.gaming } }
        requireControl(By.text("Choose full screen mode"), "fullscreen choice title", actionable = false)
        requireControl(By.text("Full screen"), "plain fullscreen option")
        requireControl(By.text("Full screen with tabs"), "fullscreen with tabs option")
        requireControl(By.text("Remember my choice"), "remember choice label", actionable = false)
        requireControl(By.text("Cancel"), "fullscreen choice cancellation")
    }

    private fun warning() {
        waitFor("Current request has a resource warning") { main { engine.tabWarning?.let { it.requested == 2 && it.recommended == 1 } == true } }
        requireControl(By.text("Above the recommended limit"), "resource warning title", actionable = false)
        requireControl(By.textContains("This will load 2 tabs. The current recommendation is 1."), "actual request and recommendation", actionable = false)
        requireControl(By.textContains("Android may close tabs or disconnect your game."), "resource risk explanation", actionable = false)
        requireControl(By.text("Cancel"), "resource warning cancellation")
        requireControl(By.text("Accept risk and open"), "resource warning acceptance")
    }

    private data class Control(val bounds: Rect, val label: String, val className: String, val enabled: Boolean,
        val clickable: Boolean, val checked: Boolean) {
        fun json() = JSONObject().put("label", label).put("className", className).put("enabled", enabled)
            .put("clickable", clickable).put("checked", checked)
            .put("bounds", JSONArray(listOf(bounds.left, bounds.top, bounds.right, bounds.bottom)))
    }

    /** Retry stale observations only. No UiObject2 survives this method or a physical input. */
    private fun observed(selector: BySelector, description: String, actionable: Boolean = false): Control? {
        var staleCount = 0
        var firstStaleAt: Long? = null
        while (true) {
            firstStaleAt?.let { assertTrue("Stale observation window expired: $description", SystemClock.elapsedRealtime() - it < 5_000) }
            try {
                val matches = device.findObjects(selector).mapNotNull { label ->
                    val bounds = Rect(label.visibleBounds)
                    if (bounds.isEmpty) return@mapNotNull null
                    var control: UiObject2 = label
                    if (actionable) {
                        var depth = 0
                        while (!control.isClickable && depth++ < 12) control = control.parent ?: break
                        assertTrue("Rendered action has an actual clickable ancestor: $description", control.isClickable)
                    }
                    val actionableBounds = Rect(control.visibleBounds)
                    if (actionableBounds.isEmpty) return@mapNotNull null
                    assertTrue("Control belongs to this app: $description", control.applicationPackage == context.packageName)
                    Control(actionableBounds, label.text ?: label.contentDescription ?: description,
                        control.className.orEmpty(), control.isEnabled, control.isClickable, control.isChecked)
                }
                assertTrue("Ambiguous rendered control: $description", matches.size <= 1)
                return matches.singleOrNull()
            } catch (stale: StaleObjectException) {
                if (firstStaleAt == null) firstStaleAt = SystemClock.elapsedRealtime()
                staleCount += 1
                observerRetries.put(JSONObject().put("description", description).put("staleObservation", staleCount)
                    .put("elapsedSinceFirstStaleMs", SystemClock.elapsedRealtime() - requireNotNull(firstStaleAt)))
                if (staleCount >= 5 || SystemClock.elapsedRealtime() - requireNotNull(firstStaleAt) >= 5_000) throw stale
            }
        }
    }

    private fun requireControl(selector: BySelector, description: String, actionable: Boolean = true): Control {
        var result: Control? = null
        waitFor("Rendered control: $description") {
            result = observed(selector, description, actionable)
            result?.enabled == true
        }
        return requireNotNull(result)
    }

    private fun tap(selector: BySelector, description: String, expectedLabel: String? = null) {
        val control = requireControl(selector, description)
        if (expectedLabel != null) assertTrue("Reacquired control has its intended label: $description",
            control.label.equals(expectedLabel, ignoreCase = true))
        actions.put(control.json().put("action", "tap").put("purpose", description).put("replayed", false))
        assertTrue("Physical tap delivered: $description", device.click(control.bounds.centerX(), control.bounds.centerY()))
    }

    /**
     * WebView 124 can render the new document while its accessibility root omits every HTML
     * descendant. The main CI failure retained both the actual pixels and that empty tree.
     * Locate only this owned HTML button from its live layout, then send one native input.
     * This does not invoke click()/window.open(), change zoom, scroll, reload, or retry input.
     * Wut's native return controls continue to require their real accessibility nodes.
     */
    private fun tapOwnedPopup(id: String, expectedUrl: String, expectedDocument: String) {
        val view = main { requireNotNull(engine.webView(id)) }
        val visualReady = CountDownLatch(1)
        main {
            assertTrue("Owned WebView is attached and visible", view.isAttachedToWindow && view.isShown)
            view.postVisualStateCallback(1, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) { visualReady.countDown() }
            })
        }
        assertTrue("Owned document reached WebView's visual-state checkpoint", visualReady.await(10, TimeUnit.SECONDS))
        assertEquals(expectedDocument, document(id, profileFixture = true))
        assertEquals("null", js(id, """
            (() => {
              const button = document.getElementById('open-popup');
              window.__wutOwnedPopupGesture = {count: 0};
              button.addEventListener('click', event => {
                window.__wutOwnedPopupGesture = {
                  count: window.__wutOwnedPopupGesture.count + 1,
                  isTrusted: event.isTrusted,
                  userActivation: navigator.userActivation.isActive,
                  documentId: window.profileDocumentId, url: location.href,
                  clientX: event.clientX, clientY: event.clientY
                };
              }, {capture: true});
              return null;
            })()
        """.trimIndent()))
        capture("popup-before-gesture")
        val dom = JSONObject(js(id, """
            (() => {
              const button = document.getElementById('open-popup');
              const box = button.getBoundingClientRect(), viewport = visualViewport;
              const style = getComputedStyle(button);
              return {documentId: window.profileDocumentId, url: location.href,
                tagName: button.tagName, className: button.constructor.name, id: button.id, text: button.textContent,
                disabled: button.disabled, display: style.display, visibility: style.visibility,
                opacity: Number(style.opacity), pointerEvents: style.pointerEvents,
                rect: [box.left, box.top, box.right, box.bottom],
                viewport: [viewport.offsetLeft, viewport.offsetTop, viewport.width, viewport.height],
                hitTarget: document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === button};
            })()
        """.trimIndent()))
        assertEquals(expectedUrl, dom.getString("url"))
        assertEquals(expectedDocument, dom.getString("documentId"))
        assertEquals("BUTTON", dom.getString("tagName"))
        assertEquals("HTMLButtonElement", dom.getString("className"))
        assertEquals("open-popup", dom.getString("id"))
        assertEquals("Open owned popup", dom.getString("text"))
        assertFalse(dom.getBoolean("disabled"))
        assertTrue(dom.getBoolean("hitTarget"))
        assertEquals("visible", dom.getString("visibility"))
        assertTrue(dom.getString("display") != "none" && dom.getString("pointerEvents") != "none" && dom.getDouble("opacity") > 0)
        val native = main {
            assertSame(view, engine.webView(id))
            assertEquals(expectedUrl, view.url)
            assertTrue(view.isAttachedToWindow && view.isShown && view.hasWindowFocus())
            val location = IntArray(2).also(view::getLocationOnScreen)
            val rootLocation = IntArray(2).also(view.rootView::getLocationOnScreen)
            val rootVisible = Rect()
            assertTrue(view.getGlobalVisibleRect(rootVisible))
            // getGlobalVisibleRect uses the root's coordinates, not the screen's.
            val visible = Rect(rootVisible).apply { offset(rootLocation[0], rootLocation[1]) }
            JSONObject().put("x", location[0]).put("y", location[1]).put("width", view.width).put("height", view.height)
                .put("rootLocationOnScreen", JSONArray(rootLocation.toList()))
                .put("rootVisible", JSONArray(listOf(rootVisible.left, rootVisible.top, rootVisible.right, rootVisible.bottom)))
                .put("visible", JSONArray(listOf(visible.left, visible.top, visible.right, visible.bottom)))
                .put("className", view.javaClass.name)
        }
        val rect = dom.getJSONArray("rect")
        val viewport = dom.getJSONArray("viewport")
        assertTrue((0..3).all { rect.getDouble(it).isFinite() && viewport.getDouble(it).isFinite() })
        assertTrue(viewport.getDouble(2) > 0 && viewport.getDouble(3) > 0)
        val scaleX = native.getInt("width") / viewport.getDouble(2)
        val scaleY = native.getInt("height") / viewport.getDouble(3)
        val bounds = Rect(
            kotlin.math.ceil(native.getInt("x") + (rect.getDouble(0) - viewport.getDouble(0)) * scaleX).toInt(),
            kotlin.math.ceil(native.getInt("y") + (rect.getDouble(1) - viewport.getDouble(1)) * scaleY).toInt(),
            kotlin.math.floor(native.getInt("x") + (rect.getDouble(2) - viewport.getDouble(0)) * scaleX).toInt(),
            kotlin.math.floor(native.getInt("y") + (rect.getDouble(3) - viewport.getDouble(1)) * scaleY).toInt(),
        )
        val visible = native.getJSONArray("visible").let { Rect(it.getInt(0), it.getInt(1), it.getInt(2), it.getInt(3)) }
        assertTrue("The actual owned button is fully inside the visible WebView", !bounds.isEmpty && visible.contains(bounds))
        assertEquals(context.packageName, device.currentPackageName)
        current.put("popupButtonGeometry", JSONObject().put("dom", dom).put("native", native)
            .put("scaleX", scaleX).put("scaleY", scaleY).put("visualStateCallbackCompleted", true))
        actions.put(JSONObject().put("label", dom.getString("text")).put("className", dom.getString("className"))
            .put("enabled", !dom.getBoolean("disabled")).put("clickable", dom.getBoolean("hitTarget"))
            .put("checked", false).put("bounds", JSONArray(listOf(bounds.left, bounds.top, bounds.right, bounds.bottom)))
            .put("observer", "owned_document_layout_and_hit_test").put("action", "tap")
            .put("purpose", "open a popup with a real user gesture").put("replayed", false))
        assertTrue("A single physical popup-button tap was delivered", device.click(bounds.centerX(), bounds.centerY()))
    }

    private fun capture(name: String) {
        require(name == "failure" || name in CAPTURE_NAMES.getValue(caseKey))
        val relative = "gaming-controls/$caseKey-$name"
        val xml = File(context.filesDir, "$relative.xml")
        val png = File(context.filesDir, "$relative.png")
        device.dumpWindowHierarchy(xml)
        assertTrue("Fresh nonempty hierarchy captured", xml.isFile && xml.length() > 0)
        assertTrue("Fresh screenshot captured", device.takeScreenshot(png))
        assertTrue(png.isFile && png.length() > 0)
        captures.put(name, JSONObject().put("hierarchy", "files/$relative.xml").put("screenshot", "files/$relative.png"))
    }

    private fun ready(id: String, profileFixture: Boolean = false) {
        waitFor("Session and network configuration ready") { main { engine.sessionReady && engine.networkReady } }
        waitFor("Tab mapping is durable: $id") { main { engine.tab(id) != null && id !in engine.pendingTabIds } }
        waitFor("Owned view admitted and restored: $id") { main { engine.webView(id) != null && id !in engine.restoringTabIds } }
        waitFor("Owned document ready: $id") {
            js(id, if (profileFixture) "window.profileFixtureReady === true" else "typeof window.fixtureInstanceId === 'string'") == "true"
        }
    }

    private fun document(id: String, profileFixture: Boolean = false): String =
        JSONArray("[${js(id, if (profileFixture) "window.profileDocumentId" else "window.fixtureInstanceId")}]").getString(0)

    private fun observation(id: String, profileFixture: Boolean = false): JSONObject {
        val result = main {
            val tab = requireNotNull(engine.tab(id))
            val view = requireNotNull(engine.webView(id))
            val native = if (engine.multiProfileSupported) WebViewCompat.getProfile(view).name else null
            if (native != null) assertEquals("Exact native profile for $id", tab.profileId, native)
            JSONObject().put("tabId", id).put("profileId", tab.profileId).put("nativeProfileName", native ?: JSONObject.NULL)
                .put("nativeProfileObserved", native != null).put("viewIdentity", System.identityHashCode(view))
                .put("url", tab.url).put("openerTabId", tab.openerTabId ?: JSONObject.NULL)
        }
        return result.put("documentId", document(id, profileFixture))
    }

    private fun js(id: String, expression: String): String {
        val result = AtomicReference<String>()
        val done = CountDownLatch(1)
        main { requireNotNull(engine.webView(id)).evaluateJavascript(expression) { result.set(it); done.countDown() } }
        assertTrue("JavaScript callback timed out for $id", done.await(10, TimeUnit.SECONDS))
        return result.get()
    }

    private fun <T> activity(block: (MainActivity) -> T): T {
        val result = AtomicReference<T>()
        val failure = AtomicReference<Throwable?>()
        scenario.onActivity { try { result.set(block(it)) } catch (error: Throwable) { failure.set(error) } }
        failure.get()?.let { throw it }
        return result.get()
    }

    private fun <T> main(block: () -> T): T {
        val result = AtomicReference<T>()
        val failure = AtomicReference<Throwable?>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            try { result.set(block()) } catch (error: Throwable) { failure.set(error) }
        }
        failure.get()?.let { throw it }
        return result.get()
    }

    private fun waitFor(description: String, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 45_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (predicate()) return
            SystemClock.sleep(100)
        }
        fail(description)
    }

    private fun record() {
        val output = File(context.filesDir, "gaming-controls-evidence.json")
        val all = if (output.isFile) JSONObject(output.readText()) else JSONObject()
        val cases = all.optJSONObject("cases") ?: JSONObject()
        cases.put(caseKey, current)
        val complete = CAPTURE_NAMES.keys.all { cases.optJSONObject(it)?.optString("status") == "passed" }
        val failed = CAPTURE_NAMES.keys.any { cases.optJSONObject(it)?.optString("status") == "failed" }
        all.put("outputVersion", 1).put("status", if (failed) "failed" else if (complete) "passed" else "running")
            .put("cases", cases).put("fixtureUrl", TEST_URL).put("externalBrowserLaunched", false)
            .put("originalSessionRestored", CAPTURE_NAMES.keys.all { cases.optJSONObject(it)?.optBoolean("originalSessionRestored") == true })
            .put("visualReviewRequired", true).put("timestampEpochMs", System.currentTimeMillis())
        output.writeText(all.toString(2))
    }

    companion object {
        private val CAPTURE_NAMES = linkedMapOf(
            "fullscreen_choice" to listOf("picker-cancel", "unremembered-tabs", "picker-remember", "remembered-after-recreate"),
            "resource_warning" to listOf("warning-cancel", "warning-accept", "warning-accepted"),
            "popup_return" to listOf("popup-before-gesture", "popup-return-banner", "popup-returned", "external-explanation"),
        )
    }
}
