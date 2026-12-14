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
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.webkit.WebViewCompat
import dev.wut.browser.core.*
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.fixtures.swipePanel
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import javax.xml.parsers.DocumentBuilderFactory
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.w3c.dom.Element

/** Actual localized profile controls; all destructive confirmations are cancelled. */
@RunWith(AndroidJUnit4::class)
class ProfileLocalizationDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val store get() = SessionStore(context)
    private val suffix = UUID.randomUUID().toString()
    private val anchor = "profile-ui-anchor-$suffix"
    private val ownedProfile = "profile-ui-$suffix"
    private val ownedName = "Owned profile " + suffix.take(8)
    private val marker = "owned-ui-marker-$suffix"
    private val ownedTabs = linkedSetOf(anchor)
    private val observerRetries = JSONArray()
    // Diagnostic only: bounded observations; selectors, actions and their deadlines are unchanged.
    private val panelDiagnostics = JSONArray()
    private val profileFindDiagnostics = JSONArray()
    private var latestPanelHierarchy = byteArrayOf()
    private var latestPanelDumpElapsedMs = 0L
    private var observationLanguage: String? = null
    private var markerSeeded = false
    private lateinit var engine: BrowserEngine

    @Test fun englishAndThaiExplainProfilesAndCancelDestructiveActions() {
        assertTrue("Existing metadata writes completed", store.awaitIdle())
        val original = store.load()
        assertTrue("Original metadata is readable", store.snapshotReadable)
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val configuration = Configurator.getInstance()
        val previousIdleTimeout = configuration.waitForIdleTimeout
        val required = InstrumentationRegistry.getArguments().getString("wutRequireProfileOperations") == "true"
        val languages = JSONArray()
        val evidence = JSONObject().put("status", "running").put("languages", languages)
            .put("fixtureUrl", FIXTURE).put("sdk", Build.VERSION.SDK_INT).put("device", Build.MODEL)
            .put("requiredByRun", required).put("externalNavigation", false).put("destructiveActionsConfirmed", false)
            .put("visualReviewRequired", true).put("ownedProfileId", ownedProfile)
            .put("observerRetries", observerRetries)
            .put("panelDiagnostics", panelDiagnostics).put("profileFindDiagnostics", profileFindDiagnostics)
            .put("diagnosticOnly", true).put("qualification", false)
            .put("diagnosticCaptureLimit", 64).put("diagnosticFindLimit", 512)
            .put("diagnosticTimingScope", "Additional read-only screenshots and file writes can affect timing; original assertions, gestures and deadlines remain unchanged")
            .put("diagnosticInitialState", JSONObject()
                .put("phase", "before_original_profile_test_setup")
                .put("profiles", JSONArray(original.profiles.map { profile -> JSONObject()
                    .put("id", profile.id).put("name", profile.name) }))
                .put("tabs", JSONArray(original.tabs.map { tab -> JSONObject()
                    .put("id", tab.id).put("profileId", tab.profileId) }))
                .put("retiredProfileIds", JSONArray(original.retiredProfileIds.toList()))
                .put("profileOperations", JSONArray(original.profileOperations.map { operation -> JSONObject()
                    .put("profileId", operation.profileId).put("profileName", operation.profileName)
                    .put("kind", operation.kind.name).put("status", operation.status.name)
                    .put("nativeComplete", operation.nativeComplete)
                    .put("affectedTabIds", JSONArray(operation.affectedTabIds)) })))
            .put("observerRetryPolicy", JSONObject().put("maxAttempts", OBSERVER_ATTEMPTS)
                .put("retryWindowMs", OBSERVER_RETRY_WINDOW_MS)
                .put("retryWindowStartsAt", "first_stale_observation")
                .put("retryWindowAppliesTo", "starting_new_attempts").put("retriedActions", false))
            .put("scope", "Actual English/Thai controls, retained-profile reopening and confirmation cancellation; no native clear/delete is requested")
        var scenario: ActivityScenario<MainActivity>? = null
        var failure: Throwable? = null
        var currentLanguage: String? = null
        try {
            configuration.setWaitForIdleTimeout(1_000)
            evidence.put("uiAutomatorIdleTimeoutMs", 1_000)
            for (language in listOf("en", "th")) for (capture in listOf("new-tab", "profiles", "clear", "delete", "failure")) {
                for (extension in listOf("png", "xml")) File(context.filesDir, "profile-localization-$language-$capture.$extension").delete()
            }
            record(evidence)
            val default = (original.profiles.firstOrNull { it.id == DEFAULT_PROFILE } ?: BrowserProfile())
                .copy(name = "Default", lastUrl = FIXTURE, lastTitle = "Owned profile fixture", lastUserTitle = null)
            val retained = BrowserProfile(id = ownedProfile, name = ownedName, lastUrl = FIXTURE,
                lastTitle = "Owned profile fixture", lastUserTitle = "Owned retained tab")
            store.save(original.copy(
                tabs = listOf(BrowserTab(id = anchor, url = FIXTURE, title = "Owned anchor", profileId = DEFAULT_PROFILE, isGame = false)),
                profiles = listOf(retained, default) + original.profiles.filter { it.id != DEFAULT_PROFILE },
                selectedTabId = anchor,
                settings = original.settings.copy(language = "en", theme = "light", orientation = "portrait",
                    performanceMode = PerformanceMode.CUSTOM, customResidentCap = 4,
                    reduceBrowserEffects = true, network = NetworkSettings()),
            ))
            assertTrue("Controlled metadata and the existing operation journal were saved", store.awaitIdle())
            scenario = ActivityScenario.launch(MainActivity::class.java)
            scenario.onActivity { engine = it.engine }
            ready(anchor)
            val multi = main { engine.multiProfileSupported }
            val clear = main { engine.clearDataSupported }
            evidence.put("multiProfileSupported", multi).put("clearDataSupported", clear)
                .put("webViewVersion", main { engine.webViewVersion })
            if (required) assertTrue("Canonical profile UI lane requires actual Multi-Profile and scoped-clear support", multi && clear)
            for (language in listOf("en", "th")) {
                currentLanguage = language
                observationLanguage = language
                val row = JSONObject().put("language", language).put("status", "running")
                    .put("multiProfileSupported", multi).put("clearDataSupported", clear)
                languages.put(row)
                main { engine.updateSettings(engine.settings.copy(language = language)); engine.persistNow() }
                assertTrue("Language setting reached encrypted storage", store.awaitIdle())
                assertEquals(language, store.load().settings.language)
                scenario.recreate()
                scenario.onActivity { engine = it.engine }
                ready(anchor)
                assertEquals(language, main { engine.settings.language })
                row.put("persistedLanguage", language).put("restoredLanguage", language)
                val closedTab = if (multi) prepareRetainedProfile() else null
                verifyLanguage(device, language, closedTab, row)
                assertEquals("UI inspection does not change the persisted language", language, store.load().settings.language)
                row.put("status", "passed")
                record(evidence)
            }
            evidence.put("status", "passed")
        } catch (error: Throwable) {
            failure = error
            evidence.put("status", "failed").put("failedLanguage", currentLanguage ?: JSONObject.NULL)
                .put("failure", "${error.javaClass.simpleName}: ${error.message}")
            currentLanguage?.let { language ->
                runCatching { capture(device, "profile-localization-$language-failure") }
                    .onSuccess { evidence.put("failureCapture", it) }
            }
        } finally {
            try {
                scenario?.close()
                assertTrue("Controlled Activity finished its metadata writes", store.awaitIdle())
                val settled = store.load()
                assertTrue("Final operation journal remains readable", store.snapshotReadable)
                ownedTabs.forEach(store::deleteWebViewState)
                // Startup may finish an older authorized operation. Preserve its current durable
                // journal, rather than resurrecting a token copied before this Activity ran.
                val restoredSnapshot = original.copy(profileOperations = settled.profileOperations)
                store.save(restoredSnapshot)
                assertTrue("Original metadata restoration completed", store.awaitIdle())
                val restored = store.load()
                assertTrue(store.snapshotReadable)
                assertEquals("Every original tab and setting is restored", restoredSnapshot, restored)
                evidence.put("originalSessionRestored", true).put("finalDurableJournalPreserved", true)
                    .put("restoredOriginalTabCount", restored.tabs.size).put("restoredOriginalProfileCount", restored.profiles.size)
            } catch (cleanup: Throwable) {
                evidence.put("status", "failed").put("originalSessionRestored", false)
                    .put("cleanupFailure", "${cleanup.javaClass.simpleName}: ${cleanup.message}")
                if (failure == null) failure = cleanup else failure.addSuppressed(cleanup)
            }
            configuration.setWaitForIdleTimeout(previousIdleTimeout)
            evidence.put("timestampEpochMs", System.currentTimeMillis())
            record(evidence)
        }
        failure?.let { throw it }
    }

    private fun prepareRetainedProfile(): String {
        val id = main { requireNotNull(engine.reopenProfile(ownedProfile)) }
        ownedTabs += id
        ready(id)
        assertEquals(ownedProfile, main { WebViewCompat.getProfile(requireNotNull(engine.webView(id))).name })
        val saved = javascript(id, "localStorage.getItem('wut-profile-localization-owned')")
        if (!markerSeeded) {
            assertEquals("Fresh owned profile starts without this test marker", "null", saved)
            assertEquals(JSONObject.quote(marker), javascript(id,
                "localStorage.setItem('wut-profile-localization-owned', ${JSONObject.quote(marker)}); localStorage.getItem('wut-profile-localization-owned')"))
            markerSeeded = true
        } else assertEquals("Previous owned marker survives Activity recreation", JSONObject.quote(marker), saved)
        main { engine.selectTab(anchor); assertTrue(engine.closeTab(id, confirmed = true)) }
        assertTrue(store.awaitIdle())
        val savedProfile = store.load().profiles.single { it.id == ownedProfile }
        assertEquals(ownedName, savedProfile.name)
        assertEquals(FIXTURE, savedProfile.lastUrl)
        assertTrue(main { engine.tabs.none { it.profileId == ownedProfile } })
        return id
    }

    private fun verifyLanguage(device: UiDevice, language: String, closedTab: String?, row: JSONObject) {
        fun t(en: String, th: String) = if (language == "th") th else en
        val gestures = JSONArray()
        val newTabLabels = JSONArray()
        val profileLabels = JSONArray()
        val captures = JSONObject()
        row.put("scrollGestures", gestures).put("renderedNewTabLabels", newTabLabels)
            .put("renderedProfileLabels", profileLabels).put("captures", captures)
        val multi = main { engine.multiProfileSupported }
        val clear = main { engine.clearDataSupported }
        val newTabState = beforeCancellation(anchor)
        visibleDescription(device, t("New tab", "แท็บใหม่")).click()
        visibleText(device, t("New tab", "แท็บใหม่"))
        visibleText(device, "HTTPS URL")
        val newTabScroll = scrollParentClass(device, "HTTPS URL")
        newTabLabels.put(revealText(device, t("New independent profile", "โปรไฟล์อิสระใหม่"), newTabScroll, gestures).text)
        val explanation = if (multi)
            t("Each tab starts with separate website data and its own session.", "ทุกแท็บมีข้อมูลเว็บไซต์และเซสชันของตัวเอง")
        else t("Update Android System WebView to create new independent tabs.", "อัปเดต Android System WebView เพื่อสร้างแท็บใหม่ที่มีโปรไฟล์อิสระ")
        newTabLabels.put(revealText(device, explanation, newTabScroll, gestures).text)
        newTabLabels.put(revealText(device, t("Local · This device", "Local · เครื่องนี้"), newTabScroll, gestures).text)
        newTabLabels.put(revealText(device, "Auto Cloud", newTabScroll, gestures).text)
        captures.put("newTab", capture(device, "profile-localization-$language-new-tab"))
        visibleText(device, t("Cancel", "ยกเลิก")).click()
        waitFor("New-tab dialog dismissed") { findVisibleText(device, "Auto Cloud") == null }
        assertCancellationUnchanged(newTabState)
        row.put("newTabCancelledWithoutChanges", true)
            .put("newTabCapabilityExplanation", if (multi) "independent_supported" else "independent_unavailable_update_required")

        var profileScroll = openProfiles(device, language, gestures)
        val profileExplanation = if (multi)
            t("Each new tab has an independent profile. Existing shared tabs and sign-in popups keep their original session.", "ทุกแท็บใหม่มีโปรไฟล์อิสระ แท็บเก่าที่เคยใช้โปรไฟล์ร่วมกันและป๊อปอัปล็อกอินยังใช้เซสชันเดิม")
        else t("Update Android System WebView to create isolated tabs. Saved profiles are retained.", "อัปเดต Android System WebView เพื่อสร้างแท็บแยกโปรไฟล์ ระบบเก็บโปรไฟล์เดิมไว้")
        profileLabels.put(revealText(device, profileExplanation, profileScroll, gestures).text)
        profileLabels.put(revealText(device,
            t("Closing a tab keeps its local profile and website address. Reopening a cloud profile starts a new remote session.", "ปิดแท็บแล้วโปรไฟล์ในเครื่องและที่อยู่เว็บไซต์ยังคงอยู่ การเปิดโปรไฟล์คลาวด์คืนจะเริ่มเซสชันคลาวด์ใหม่"),
            profileScroll, gestures).text)
        val openLabel = t("Open profile", "เปิดโปรไฟล์")
        val open = revealProfileAction(device, openLabel, profileScroll, gestures)
        profileLabels.put(open.text)
        assertEquals("Retained profile action reflects actual capability", multi, open.isEnabled)
        val observedTab = if (multi) {
            clickProfileAction(device, openLabel, profileScroll, gestures)
            var reopened: String? = null
            waitFor("Actual profile button creates its retained tab") {
                reopened = main { engine.tabs.singleOrNull { it.profileId == ownedProfile }?.id }
                reopened != null
            }
            val id = requireNotNull(reopened)
            ownedTabs += id
            assertNotEquals("Closed tab identity is not reused", closedTab, id)
            ready(id)
            assertEquals(ownedProfile, main { WebViewCompat.getProfile(requireNotNull(engine.webView(id))).name })
            assertEquals(JSONObject.quote(marker), javascript(id, "localStorage.getItem('wut-profile-localization-owned')"))
            profileLabels.put(revealProfileAction(device, t("Go to tab", "ไปยังแท็บ"), profileScroll, gestures).text)
            row.put("retainedProfileReopen", JSONObject().put("status", "passed").put("profileId", ownedProfile)
                .put("actualNativeProfileId", ownedProfile).put("closedTabId", closedTab).put("reopenedTabId", id)
                .put("retainedMarkerUnchanged", true))
            id
        } else {
            row.put("retainedProfileReopen", JSONObject().put("status", "unsupported").put("profileId", ownedProfile)
                .put("buttonEnabled", false).put("reason", "MULTI_PROFILE unavailable; retained metadata is not substituted"))
            anchor
        }
        captures.put("profiles", capture(device, "profile-localization-$language-profiles"))

        val clearControl = revealProfileAction(device, t("Clear data", "ล้างข้อมูล"), profileScroll, gestures)
        assertEquals("Scoped-clear button reflects both required capabilities", multi && clear, clearControl.isEnabled)
        if (multi && clear) {
            val message = t("Clear $ownedName? This closes its live pages and erases this profile's cookies, logins, website storage, caches and service workers. All tabs using this profile are affected.",
                "ล้างข้อมูล $ownedName หรือไม่? หน้าเว็บที่กำลังทำงานจะปิด และลบคุกกี้ บัญชีล็อกอิน ข้อมูลเว็บไซต์ แคช และ Service Worker ของโปรไฟล์นี้ ทุกแท็บที่ใช้โปรไฟล์นี้ได้รับผลด้วย")
            val before = beforeCancellation(observedTab)
            clickProfileAction(device, t("Clear data", "ล้างข้อมูล"), profileScroll, gestures)
            row.put("clearCancellation", cancelConfirmation(device, language, "clear", message, before, captures))
        } else {
            val unsupported = assertDisabledActionDoesNothing(device, language, "clear",
                t("Clear data", "ล้างข้อมูล"), profileScroll, gestures, observedTab, captures)
                .put("reason", if (!clear) "DELETE_BROWSING_DATA unavailable" else "MULTI_PROFILE unavailable")
            if (!clear) {
                val explanation = revealText(device,
                    t("Complete profile clearing is unavailable on this WebView; the Clear data button is disabled.", "WebView รุ่นนี้ยังไม่มี API ล้างข้อมูลโปรไฟล์อย่างครบถ้วน จึงปิดปุ่มล้างข้อมูลไว้"),
                    profileScroll, gestures).text
                profileLabels.put(explanation)
                unsupported.put("renderedCapabilityExplanation", explanation)
            }
            row.put("clearCancellation", unsupported)
            // Reopening starts at the top even when many pre-existing profiles put the
            // unsupported-clear explanation near the bottom of the retained-profile list.
            closeProfiles(device, language)
            profileScroll = openProfiles(device, language, gestures)
        }

        val deleteControl = revealProfileAction(device, t("Delete profile", "ลบโปรไฟล์"), profileScroll, gestures)
        assertEquals("Profile-delete button reflects actual Multi-Profile support", multi, deleteControl.isEnabled)
        if (multi) {
            val message = t("Permanently delete $ownedName, its website data and all of its tabs? If WebView keeps the profile loaded, final removal waits for the next app process start.",
                "ลบ $ownedName ข้อมูลเว็บไซต์ และแท็บทั้งหมดของโปรไฟล์นี้อย่างถาวรหรือไม่? หาก WebView ยังเก็บโปรไฟล์ไว้ การลบขั้นสุดท้ายจะรอเมื่อเริ่มโปรเซสแอปใหม่")
            val before = beforeCancellation(observedTab)
            clickProfileAction(device, t("Delete profile", "ลบโปรไฟล์"), profileScroll, gestures)
            row.put("deleteCancellation", cancelConfirmation(device, language, "delete", message, before, captures))
        } else {
            row.put("deleteCancellation", assertDisabledActionDoesNothing(device, language, "delete",
                t("Delete profile", "ลบโปรไฟล์"), profileScroll, gestures, observedTab, captures)
                .put("reason", "MULTI_PROFILE unavailable"))
        }
        closeProfiles(device, language)
        assertTrue("Only owned fixture addresses were opened", main { engine.tabs.all { it.url == FIXTURE } })
        assertTrue("No operation was requested for the controlled profile", main { ownedProfile !in engine.profileOperationStates })
        row.put("profileId", ownedProfile).put("ownedFixtureOnly", true).put("noDestructiveOperationRequested", true)
    }

    private fun cancelConfirmation(device: UiDevice, language: String, action: String, message: String,
                                   before: CancellationState, captures: JSONObject): JSONObject {
        fun t(en: String, th: String) = if (language == "th") th else en
        visibleText(device, t("Please confirm", "ยืนยันการดำเนินการ"))
        val rendered = visibleText(device, message).text
        visibleText(device, t("Continue", "ดำเนินการ"))
        visibleText(device, t("Cancel", "ยกเลิก"))
        captures.put(action, capture(device, "profile-localization-$language-$action"))
        visibleText(device, t("Cancel", "ยกเลิก")).click()
        waitFor("$action confirmation dismissed") { findVisibleText(device, t("Please confirm", "ยืนยันการดำเนินการ")) == null }
        assertCancellationUnchanged(before)
        assertEquals(JSONObject.quote(marker), javascript(before.tabId, "localStorage.getItem('wut-profile-localization-owned')"))
        return JSONObject().put("status", "cancelled").put("renderedMessage", rendered)
            .put("profileIdsUnchanged", true).put("tabProfileIdsUnchanged", true).put("sameWebViewAndDocument", true)
            .put("noTargetOperation", true).put("storedMarkerUnchanged", true)
    }

    private fun assertDisabledActionDoesNothing(device: UiDevice, language: String, action: String,
        label: String, scrollClass: String?, gestures: JSONArray, tabId: String, captures: JSONObject): JSONObject {
        val before = beforeCancellation(tabId)
        val observed = revealProfileAction(device, label, scrollClass, gestures)
        assertFalse("The actual $action action, not its text child, is disabled", observed.isEnabled)
        val bounds = observed.controlBounds
        assertFalse("The disabled action is actually visible", bounds.isEmpty)
        val result = JSONObject().put("status", "unsupported").put("buttonEnabled", observed.isEnabled)
            .put("controlClass", observed.controlClass).put("controlClickable", observed.controlClickable)
            .put("controlBounds", bounds.toShortString()).put("labelEnabled", observed.labelEnabled)
        // A real tap at fresh accessibility bounds proves disabled input has no effect;
        // this is not an invocation of the engine's clear/delete implementation.
        assertTrue("Disabled control tap was injected", device.click(bounds.centerX(), bounds.centerY()))
        assertCancellationUnchanged(before)
        assertNull("A disabled action must not open a confirmation",
            findVisibleText(device, if (language == "th") "ยืนยันการดำเนินการ" else "Please confirm"))
        if (main { engine.tab(tabId)?.profileId == ownedProfile }) {
            assertEquals(JSONObject.quote(marker), javascript(tabId, "localStorage.getItem('wut-profile-localization-owned')"))
            result.put("storedMarkerUnchanged", true)
        }
        captures.put(action, capture(device, "profile-localization-$language-$action"))
        return result.put("disabledTapHadNoEffect", true).put("profileIdsUnchanged", true)
            .put("tabProfileIdsUnchanged", true).put("sameWebViewAndDocument", true).put("noTargetOperation", true)
    }

    private data class CancellationState(val tabId: String, val view: WebView, val document: String,
        val selected: String?, val mappings: Map<String, String>, val profiles: Set<String>)

    private fun beforeCancellation(id: String): CancellationState {
        main { engine.persistNow() }
        assertTrue(store.awaitIdle())
        assertTrue(main { ownedProfile !in engine.profileOperationStates })
        return CancellationState(id, main { requireNotNull(engine.webView(id)) }, javascript(id, "window.profileDocumentId"),
            main { engine.selectedId }, main { engine.tabs.associate { it.id to it.profileId } }, main { engine.profiles.map { it.id }.toSet() })
    }

    private fun assertCancellationUnchanged(before: CancellationState) {
        InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        assertEquals(before.mappings, main { engine.tabs.associate { it.id to it.profileId } })
        assertEquals(before.profiles, main { engine.profiles.map { it.id }.toSet() })
        assertEquals(before.selected, main { engine.selectedId })
        assertSame(before.view, main { engine.webView(before.tabId) })
        assertEquals(before.document, javascript(before.tabId, "window.profileDocumentId"))
        assertTrue(main { ownedProfile !in engine.profileOperationStates })
        assertTrue(store.awaitIdle())
        val saved = store.load()
        assertEquals(before.mappings, saved.tabs.associate { it.id to it.profileId })
        assertEquals(before.profiles, saved.profiles.map { it.id }.toSet())
        assertTrue(saved.profileOperations.none { it.profileId == ownedProfile })
    }

    private fun openProfiles(device: UiDevice, language: String, gestures: JSONArray): String? {
        fun t(en: String, th: String) = if (language == "th") th else en
        visibleDescription(device, t("Menu", "เมนู")).click()
        val menuTitle = t("Space for your next game.", "พื้นที่สำหรับเกมถัดไปของคุณ")
        visibleText(device, menuTitle)
        revealText(device, t("Browser profiles", "โปรไฟล์เบราว์เซอร์"), scrollParentClass(device, menuTitle), gestures).click()
        visibleText(device, t("Profiles", "โปรไฟล์"))
        val explanation = if (main { engine.multiProfileSupported })
            t("Each new tab has an independent profile. Existing shared tabs and sign-in popups keep their original session.", "ทุกแท็บใหม่มีโปรไฟล์อิสระ แท็บเก่าที่เคยใช้โปรไฟล์ร่วมกันและป๊อปอัปล็อกอินยังใช้เซสชันเดิม")
        else t("Update Android System WebView to create isolated tabs. Saved profiles are retained.", "อัปเดต Android System WebView เพื่อสร้างแท็บแยกโปรไฟล์ ระบบเก็บโปรไฟล์เดิมไว้")
        visibleText(device, explanation)
        return scrollParentClass(device, explanation)
    }

    private fun closeProfiles(device: UiDevice, language: String) {
        val close = if (language == "th") "ปิด" else "Close"
        visibleDescription(device, close).click()
        waitFor("Profile sheet dismissed") { device.findObject(By.desc(close)) == null }
    }

    private fun visibleDescription(device: UiDevice, text: String): UiObject2 {
        waitFor("Rendered control: $text") { device.findObject(By.pkg(context.packageName).desc(text)) != null }
        return requireNotNull(device.findObject(By.pkg(context.packageName).desc(text)))
    }

    private fun visibleText(device: UiDevice, text: String): UiObject2 {
        waitFor("Rendered text: $text") { findVisibleText(device, text) != null }
        return requireNotNull(findVisibleText(device, text))
    }

    private fun findVisibleText(device: UiDevice, text: String): UiObject2? = observeFresh("Visible text: $text") {
        device.findObject(By.pkg(context.packageName).text(text))?.takeIf { !it.visibleBounds.isEmpty }
    }

    private fun findProfileAction(device: UiDevice, label: String): ProfileAction? = observeFresh("$ownedName / $label") {
        val owners = device.findObjects(By.pkg(context.packageName).text(ownedName))
        recordProfileFind(label, owners.size, null)
        assertTrue("The owned profile label must be unambiguous", owners.size <= 1)
        var node = owners.singleOrNull()
        while (node != null && !node.isScrollable) {
            val actions = node.findObjects(By.text(label)).filter { !it.visibleBounds.isEmpty }
            recordProfileFind(label, owners.size, actions.size)
            assertTrue("The owned profile action must be unambiguous: $label", actions.size <= 1)
            if (actions.size == 1) return@observeFresh profileActionSnapshot(actions.single(), label)
            node = node.parent
        }
        null
    }

    private data class ProfileAction(val text: String, val isEnabled: Boolean, val labelEnabled: Boolean,
        val controlClass: String, val controlClickable: Boolean, val controlBounds: Rect)

    private fun profileActionSnapshot(rendered: UiObject2, label: String): ProfileAction? {
        var control: UiObject2? = rendered
        while (control != null && !control.isScrollable) {
            // Compose exposes an enabled TextView child inside a disabled clickable View.
            // Materialize every field inside the fresh observation, so no handle survives it.
            val clickable = control.isClickable
            val className = control.className
            if (clickable || className == "android.widget.Button") {
                val bounds = Rect(control.visibleBounds)
                if (bounds.isEmpty) return null
                val text = requireNotNull(rendered.text)
                assertEquals("The observed action still has the exact requested label", label, text)
                return ProfileAction(text, control.isEnabled, rendered.isEnabled, className, clickable, bounds)
            }
            control = control.parent
        }
        throw AssertionError("Rendered profile label has no actual action control: $label")
    }

    private fun revealProfileAction(device: UiDevice, label: String, scrollClass: String?, gestures: JSONArray): ProfileAction =
        reveal(device, "$ownedName / $label", scrollClass, gestures) { findProfileAction(device, label) }

    private fun clickProfileAction(device: UiDevice, label: String, scrollClass: String?, gestures: JSONArray) {
        // Reacquire after any prior lookup, screenshot or model update; inject exactly one tap.
        val fresh = revealProfileAction(device, label, scrollClass, gestures)
        assertTrue("The actual profile action is enabled before tapping: $label", fresh.isEnabled)
        assertTrue("Profile action tap was injected: $label",
            device.click(fresh.controlBounds.centerX(), fresh.controlBounds.centerY()))
    }

    private fun revealText(device: UiDevice, text: String, scrollClass: String?, gestures: JSONArray): UiObject2 =
        reveal(device, text, scrollClass, gestures) { findVisibleText(device, text) }

    private fun scrollParentClass(device: UiDevice, anchorText: String): String? = observeFresh("Scroll parent: $anchorText") {
        var node = device.findObject(By.pkg(context.packageName).text(anchorText))
        while (node != null) {
            if (node.isScrollable) return@observeFresh node.className
            node = node.parent
        }
        null
    }

    private fun <T> observeFresh(target: String, read: () -> T): T {
        val started = SystemClock.elapsedRealtime()
        var firstStaleAt: Long? = null
        var recovery: JSONObject? = null
        val staleAttempts = JSONArray()
        for (attempt in 1..OBSERVER_ATTEMPTS) {
            val retryStarted = firstStaleAt
            val attemptStarted = SystemClock.elapsedRealtime()
            if (retryStarted != null && attemptStarted - retryStarted >= OBSERVER_RETRY_WINDOW_MS) {
                recovery?.put("status", "exhausted")?.put("attempts", attempt - 1)
                    ?.put("elapsedMs", attemptStarted - started)
                throw AssertionError("Accessibility observation retry window expired: $target")
            }
            try {
                val value = read()
                recovery?.put("status", "reacquired")?.put("attempts", attempt)
                    ?.put("result", if (value == null) "absent" else "found")
                    ?.put("elapsedMs", SystemClock.elapsedRealtime() - started)
                return value
            } catch (stale: StaleObjectException) {
                val now = SystemClock.elapsedRealtime()
                val elapsed = now - started
                val staleStarted = firstStaleAt ?: now.also { firstStaleAt = it }
                if (recovery == null) {
                    recovery = JSONObject().put("target", target).put("language", observationLanguage ?: JSONObject.NULL)
                        .put("status", "retrying").put("staleAttempts", staleAttempts)
                    observerRetries.put(recovery)
                }
                staleAttempts.put(JSONObject().put("attempt", attempt).put("elapsedMs", elapsed)
                    .put("retryElapsedMs", now - staleStarted))
                if (attempt == OBSERVER_ATTEMPTS || now - staleStarted >= OBSERVER_RETRY_WINDOW_MS) {
                    recovery.put("status", "exhausted").put("attempts", attempt).put("elapsedMs", elapsed)
                    throw AssertionError("Accessibility observation remained stale: $target", stale)
                }
                // Rerun the entire selector from UiDevice; its existing idle wait is bounded.
                // Add no sleep or unbounded idle wait, and never replay a tap or assertion.
            }
        }
        throw AssertionError("Accessibility observation exhausted its attempt bound: $target")
    }

    private fun <T : Any> reveal(device: UiDevice, target: String, scrollClass: String?, gestures: JSONArray,
                       find: () -> T?): T {
        find()?.let { return it }
        val panelClass = scrollClass ?: throw AssertionError("Text/control absent from the visible panel: $target")
        val limit = main { (engine.profiles.size * 3 + 12).coerceIn(12, 120) }
        for (direction in listOf(Direction.DOWN, Direction.UP)) {
            var unchanged = 0
            for (step in 0 until limit) {
                val before = panelViewport(device, panelClass)
                val bounds = before.bounds
                val upper = bounds.top + bounds.height() / 4
                val lower = bounds.bottom - bounds.height() / 4
                val from = if (direction == Direction.DOWN) lower else upper
                val to = if (direction == Direction.DOWN) upper else lower
                val gesture = JSONObject().put("target", target).put("direction", direction.name)
                    .put("before", before.evidence()).put("status", "started")
                gestures.put(gesture)
                capturePanelDiagnostic(device, target, direction.name, "before", before)
                try {
                assertTrue("Swipe stays inside the freshly observed panel", swipePanel(bounds.centerX(), from, to, gesture))
                val after = settledPanelViewport(device, panelClass)
                capturePanelDiagnostic(device, target, direction.name, "after", after)
                val moved = after.signature != before.signature
                gesture.put("after", after.evidence()).put("contentMoved", moved).put("status", "observed")
                find()?.let { return it }
                unchanged = if (moved) 0 else unchanged + 1
                if (unchanged >= 2) break
                } catch (error: Throwable) {
                    capturePanelDiagnostic(device, target, direction.name, "failed-after", null)
                    throw error
                }
            }
        }
        throw AssertionError("Localized control was not rendered in its panel: $target")
    }

    private data class PanelViewport(val bounds: Rect, val signature: String, val texts: List<String>) {
        fun evidence() = JSONObject().put("bounds", bounds.toShortString())
            .put("firstVisibleText", texts.firstOrNull()?.take(160) ?: JSONObject.NULL)
            .put("lastVisibleText", texts.lastOrNull()?.take(160) ?: JSONObject.NULL)
    }

    private fun panelViewport(device: UiDevice, className: String): PanelViewport {
        val output = ByteArrayOutputStream()
        device.dumpWindowHierarchy(output)
        latestPanelHierarchy = output.toByteArray()
        latestPanelDumpElapsedMs = SystemClock.elapsedRealtime()
        val nodes = DocumentBuilderFactory.newInstance().newDocumentBuilder()
            .parse(output.toByteArray().inputStream()).getElementsByTagName("node")
        val panels = (0 until nodes.length).map { nodes.item(it) as Element }.filter {
            it.getAttribute("package") == context.packageName && it.getAttribute("class") == className &&
                it.getAttribute("scrollable") == "true" && !nodeBounds(it).isEmpty
        }
        assertEquals("Exactly one visible scroll container owns the open panel", 1, panels.size)
        val panel = panels.single()
        val bounds = nodeBounds(panel)
        val descendants = panel.getElementsByTagName("node")
        val markers = (0 until descendants.length).map { descendants.item(it) as Element }.mapNotNull {
            val text = it.getAttribute("text")
            val visible = nodeBounds(it)
            if (text.isBlank() || !visible.intersect(bounds)) null else text to visible.toShortString()
        }
        return PanelViewport(bounds, markers.joinToString("\n") { (text, rect) -> "$text@$rect" }, markers.map { it.first })
    }

    private fun nodeBounds(node: Element): Rect {
        val match = Regex("\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]").matchEntire(node.getAttribute("bounds")) ?: return Rect()
        val values = match.groupValues.drop(1).map(String::toInt)
        return Rect(values[0], values[1], values[2], values[3])
    }

    private fun recordProfileFind(label: String, owners: Int, actions: Int?) {
        if (profileFindDiagnostics.length() >= 512) return
        profileFindDiagnostics.put(JSONObject().put("language", observationLanguage)
            .put("elapsedRealtimeMs", SystemClock.elapsedRealtime()).put("label", label)
            .put("ownerCount", owners).put("actionCount", actions ?: JSONObject.NULL))
    }

    private fun capturePanelDiagnostic(device: UiDevice, target: String, direction: String,
                                       phase: String, viewport: PanelViewport?) {
        if (panelDiagnostics.length() >= 64) return
        val index = panelDiagnostics.length()
        val row = JSONObject().put("index", index).put("language", observationLanguage)
            .put("target", target).put("direction", direction).put("phase", phase)
            .put("elapsedRealtimeMs", SystemClock.elapsedRealtime())
            .put("hierarchyObservedElapsedRealtimeMs", latestPanelDumpElapsedMs)
            .put("profileFindCount", profileFindDiagnostics.length())
            .put("viewport", viewport?.evidence() ?: JSONObject.NULL)
        panelDiagnostics.put(row)
        // Diagnostic I/O must not replace an original assertion or manufacture a test pass.
        runCatching {
            val directory = File(context.filesDir, "profile-panel-diagnostic").apply { mkdirs() }
            val name = "%02d-%s-%s".format(index, observationLanguage, phase)
            val xml = File(directory, "$name.xml")
            val png = File(directory, "$name.png")
            xml.writeBytes(latestPanelHierarchy)
            row.put("hierarchy", "files/profile-panel-diagnostic/${xml.name}")
                .put("screenshot", "files/profile-panel-diagnostic/${png.name}")
                .put("screenshotCaptured", device.takeScreenshot(png))
            val nodes = DocumentBuilderFactory.newInstance().newDocumentBuilder()
                .parse(latestPanelHierarchy.inputStream()).getElementsByTagName("node")
            val observations = JSONArray()
            val label = target.substringAfter(" / ", target)
            for (n in 0 until nodes.length) {
                val node = nodes.item(n) as Element
                val text = node.getAttribute("text")
                if (text != ownedName && text != label) continue
                observations.put(JSONObject().put("text", text).put("package", node.getAttribute("package"))
                    .put("class", node.getAttribute("class")).put("bounds", node.getAttribute("bounds"))
                    .put("enabled", node.getAttribute("enabled")).put("clickable", node.getAttribute("clickable")))
            }
            row.put("ownerAndActionXmlNodes", observations).put("status", "observed")
        }.onFailure { row.put("status", "capture-error").put("error", "${it.javaClass.simpleName}: ${it.message}") }
        row.put("finishedElapsedRealtimeMs", SystemClock.elapsedRealtime())
    }

    private fun settledPanelViewport(device: UiDevice, className: String): PanelViewport {
        val deadline = SystemClock.elapsedRealtime() + 5_000
        var previous: PanelViewport? = null
        while (SystemClock.elapsedRealtime() < deadline) {
            val current = panelViewport(device, className)
            if (current.signature == previous?.signature && current.bounds == previous?.bounds) return current
            previous = current
            SystemClock.sleep(100)
        }
        throw AssertionError("Panel text and bounds did not settle")
    }

    private fun capture(device: UiDevice, name: String): JSONObject {
        InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        val xml = File(context.filesDir, "$name.xml")
        val png = File(context.filesDir, "$name.png")
        device.dumpWindowHierarchy(xml)
        assertTrue("Actual hierarchy captured", xml.length() > 0)
        assertTrue("Actual rendered screenshot captured", device.takeScreenshot(png) && png.length() > 0)
        return JSONObject().put("hierarchy", "files/${xml.name}").put("screenshot", "files/${png.name}")
    }

    private fun ready(id: String) {
        waitFor("Controlled session and system route ready") {
            main { engine.startupFailureReason?.let { fail(it) }; engine.sessionReady && engine.networkReady }
        }
        main { engine.selectTab(id) }
        waitFor("Owned fixture view and profile checkpoint ready") {
            main { id !in engine.pendingTabIds && id !in engine.restoringTabIds && engine.webView(id) != null } &&
                javascript(id, "document.readyState === 'complete' && window.profileFixtureReady === true && typeof window.profileDocumentId === 'string'") == "true"
        }
        assertEquals(FIXTURE, main { engine.webView(id)?.url })
    }

    private fun javascript(id: String, expression: String): String {
        val value = AtomicReference<String>()
        val complete = CountDownLatch(1)
        main { requireNotNull(engine.webView(id)).evaluateJavascript(expression) { value.set(it); complete.countDown() } }
        assertTrue("Owned fixture JavaScript completed", complete.await(10, TimeUnit.SECONDS))
        return value.get()
    }

    private fun waitFor(description: String, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 30_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (predicate()) return
            SystemClock.sleep(100)
        }
        throw AssertionError(description)
    }

    private fun <T> main(block: () -> T): T {
        val value = AtomicReference<T>()
        val failure = AtomicReference<Throwable?>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            try { value.set(block()) } catch (error: Throwable) { failure.set(error) }
        }
        failure.get()?.let { throw it }
        return value.get()
    }

    private fun record(evidence: JSONObject) {
        File(context.filesDir, "profile-localization-evidence.json").writeText(evidence.toString(2))
    }

    companion object {
        private const val FIXTURE = "https://appassets.androidplatform.net/test/profiles/index.html"
        private const val OBSERVER_ATTEMPTS = 5
        private const val OBSERVER_RETRY_WINDOW_MS = 5_000L
    }
}
