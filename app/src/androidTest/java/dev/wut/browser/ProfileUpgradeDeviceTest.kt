package dev.wut.browser

import android.content.Context
import android.os.Build
import android.os.Process
import android.os.SystemClock
import android.util.AtomicFile
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import dev.wut.browser.core.*
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Eight same-origin independent profiles across a real process stop and same-source install-r.
 * Run only through profile-upgrade-device-test.sh. Capability failures in a selected phase fail;
 * phase assumptions merely keep this separate protocol out of the ordinary instrumentation run.
 */
@RunWith(AndroidJUnit4::class)
class ProfileUpgradeDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val args get() = InstrumentationRegistry.getArguments()
    private val seedCode get() = requireNotNull(args.getString("profileUpgradeSeedCode")).toLong()
    private val store get() = SessionStore(context)
    private val checkpointFile get() = File(context.filesDir, "profile-upgrade-checkpoint.json")
    private val challenges = mutableSetOf<String>()
    private lateinit var evidence: JSONObject
    private lateinit var phase: String

    @Test fun seedIndependentProfiles() = runPhase("seed") {
        assertEquals("The disposable seed APK has the reviewed version", seedCode, installedVersionCode())
        val original = store.load()
        assertTrue("Existing metadata must be readable", store.snapshotReadable)
        val firstProfile = BrowserProfile(
            id = freshProfileId(), name = "Upgrade account 1", lastUrl = URL,
            lastTitle = "Profile upgrade fixture", lastUserTitle = "Owned tab 1")
        val firstTab = BrowserTab(url = URL, title = firstProfile.lastTitle, profileId = firstProfile.id,
            isGame = false, userTitle = firstProfile.lastUserTitle)
        store.save(original.copy(
            tabs = original.tabs + firstTab, profiles = original.profiles + firstProfile,
            selectedTabId = firstTab.id,
            settings = original.settings.copy(language = "en", theme = "light", orientation = "portrait",
                performanceMode = PerformanceMode.CUSTOM, customResidentCap = 3,
                reduceBrowserEffects = true, fullscreenMode = FullscreenMode.WITH_TABS,
                network = NetworkSettings())))
        assertTrue("Controlled first mapping is durable before launch", store.awaitIdle())
        val state = JSONObject().put("runToken", args.getString("profileUpgradeRun"))
            .put("seedPid", Process.myPid()).put("seedVersionCode", installedVersionCode())
            .put("seedApkSha256", evidence.getString("installedApkSha256"))
            .put("fixtureUrl", URL).put("ownedProfileCount", 8)
            .put("expectedFullscreenMode", FullscreenMode.WITH_TABS.name)
            .put("originalTabFingerprints", tabFingerprints(original.tabs))
            .put("originalProfileFingerprints", profileFingerprints(original.profiles))
        val rows = JSONArray()
        state.put("profiles", rows)
        evidence.put("profiles", rows)
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val engine = engine(scenario)
            requireCapabilities(engine)
            val earlierRetirements = original.profileOperations.filter { it.kind == ProfileOperationKind.DELETE }
                .map { it.profileId }.toSet()
            waitFor("Previously authorized retirements finish before the preservation inventory") {
                main { earlierRetirements.none { it in engine.profileOperationStates } }
            }
            assertTrue("Earlier deletion intents removed only their named native profiles", main {
                ProfileStore.getInstance().allProfileNames.none { it in earlierRetirements }
            })
            state.put("earlierAuthorizedRetirementsCompleted", JSONArray(earlierRetirements.toList()))
            evidence.put("earlierAuthorizedRetirementsCompleted", JSONArray(earlierRetirements.toList()))
            for (index in 0 until 8) {
                val id = if (index == 0) firstTab.id else main { engine.addTab(URL, isGame = false) }
                assertTrue("Independent tab creation accepted", id.isNotEmpty())
                ready(engine, id)
                val profileId = main { requireNotNull(engine.tab(id)).profileId }
                assertNotEquals("Owned upgrade profiles are independent", DEFAULT_PROFILE, profileId)
                val profileName = "Upgrade account " + (index + 1)
                val userTitle = "Owned tab " + (index + 1)
                main {
                    engine.renameProfile(profileId, profileName)
                    assertTrue(engine.renameTab(id, userTitle))
                }
                val marker = "profile-upgrade-" + UUID.randomUUID().toString()
                val session = "temporary-" + UUID.randomUUID().toString()
                assertEquals(session,
                    jsString(engine, id, "window.profileFixture.setSession(" + JSONObject.quote(session) + ")"))
                val row = JSONObject().put("index", index).put("tabId", id).put("profileId", profileId)
                    .put("profileName", profileName).put("userTitle", userTitle).put("url", URL)
                    .put("marker", marker).put("writtenSessionToken", session)
                rows.put(row)
                evidence.put("stage", "seed-profile-$index")
                val observed = operation(engine, id, "window.profileFixture.seed(" + JSONObject.quote(marker) + ")")
                assertMarkers(marker, observed)
                row.put("immediateSeedReadback", observed)
                record()
            }
            val ids = objects(rows).map { it.getString("profileId") }
            assertEquals("All eight allocated IDs differ", 8, ids.toSet().size)
            // The final pass catches accidental global storage sharing that immediate write/read
            // pairs would miss. Every profile uses exactly the same URL, cookie and storage keys.
            objects(rows).forEach { row ->
                val id = row.getString("tabId")
                ready(engine, id)
                evidence.put("stage", "all-profiles-readback-" + row.getInt("index"))
                val observed = operation(engine, id, "window.profileFixture.read()")
                assertMarkers(row.getString("marker"), observed)
                row.put("seedDocumentId", observed.getString("documentId"))
                    .put("sessionBeforeStop", observed.opt("session") ?: JSONObject.NULL)
                    .put("siteTitle", main { requireNotNull(engine.tab(id)).title })
                    .put("finalSeedReadback", observed)
                record()
            }
            val closed = rows.getJSONObject(7)
            main {
                engine.selectTab(firstTab.id)
                assertTrue(engine.closeTab(closed.getString("tabId"), confirmed = true))
            }
            closed.put("retainedClosed", true)
            assertRetainedProfile(engine, closed)
            state.put("closedProfileId", closed.getString("profileId"))

            // This loaded extra profile must retire on the next process start. It is separate
            // from the eight profiles whose persistent values must all survive.
            val retiredTab = main { engine.addTab(URL, isGame = false) }
            ready(engine, retiredTab)
            val retiredProfile = main { requireNotNull(engine.tab(retiredTab)).profileId }
            val retiredName = "Retire only this upgrade fixture"
            val retiredMarker = "retired-owned-" + UUID.randomUUID().toString()
            val retiredSeed = operation(engine, retiredTab,
                "window.profileFixture.seed(" + JSONObject.quote(retiredMarker) + ")")
            assertMarkers(retiredMarker, retiredSeed)
            main {
                engine.renameProfile(retiredProfile, retiredName)
                engine.selectTab(firstTab.id)
                assertTrue(engine.deleteProfile(retiredProfile))
            }
            waitFor("Loaded provider profile has a durable pending-restart intent") {
                main { engine.profileOperationStates[retiredProfile]?.status == ProfileOperationStatus.PENDING_RESTART }
            }
            val retirement = main { requireNotNull(engine.profileOperationStates[retiredProfile]) }
            assertEquals(ProfileOperationKind.DELETE, retirement.kind)
            assertFalse(retirement.nativeComplete)
            assertEquals(listOf(retiredTab), retirement.affectedTabIds)
            state.put("retirement", JSONObject().put("profileId", retiredProfile).put("profileName", retiredName)
                .put("token", retirement.token).put("affectedTabIds", JSONArray(retirement.affectedTabIds))
                .put("statusBeforeStop", retirement.status.name).put("marker", retiredMarker)
                .put("seedReadback", retiredSeed))

            // A test-owned native profile deliberately has no app registry row. Cleanup must
            // never infer that an unregistered native name is safe to prune.
            val unknownId = freshProfileId()
            val unknownCookie = "unknown-" + UUID.randomUUID().toString()
            val cookieDone = CountDownLatch(1)
            val cookieAccepted = AtomicReference(false)
            val manager = main {
                ProfileStore.getInstance().getOrCreateProfile(unknownId).cookieManager.also {
                    it.setCookie(URL, UNKNOWN_COOKIE + "=" + unknownCookie +
                        "; Path=/test/profiles/; Secure; SameSite=Lax; Max-Age=86400") { saved ->
                        cookieAccepted.set(saved); cookieDone.countDown()
                    }
                }
            }
            assertTrue("Unknown profile cookie callback completed", cookieDone.await(10, TimeUnit.SECONDS))
            assertTrue("Unknown profile persistent cookie was accepted", cookieAccepted.get())
            manager.flush()
            assertTrue("Unknown native profile is omitted from app metadata", main { engine.profiles.none { it.id == unknownId } })
            val nativeBefore = main { ProfileStore.getInstance().allProfileNames.toList() }
            assertTrue(nativeBefore.containsAll(ids + retiredProfile + unknownId))
            state.put("unknownNativeProfile", JSONObject().put("profileId", unknownId).put("cookieValue", unknownCookie))
                .put("nativeNamesBeforeStop", JSONArray(nativeBefore))
            main { engine.selectTab(firstTab.id) }
            checkpoint(engine)
            val saved = store.load()
            assertEquals("Remembered full-screen choice is durable before process stop",
                FullscreenMode.WITH_TABS, saved.settings.fullscreenMode)
            evidence.put("fullscreenMode", saved.settings.fullscreenMode.name)
            assertPreservedOriginalMetadata(saved, state)
            assertEquals(retirement.token, saved.profileOperations.single { it.profileId == retiredProfile }.token)
            assertTrue("Deletion authority is durable with the original intent", retiredProfile in saved.retiredProfileIds)
            assertFalse("An unknown native profile is never retirement authority", unknownId in saved.retiredProfileIds)
            assertEquals(7, saved.tabs.count { it.profileId in ids })
            objects(rows).forEach { assertSavedProfile(saved, it) }
            scenario.moveToState(Lifecycle.State.DESTROYED)
            evidence.put("activityDestroyedAtElapsedMs", SystemClock.elapsedRealtime())
                .put("activityStateAfterTeardown", scenario.state.name)
        }
        assertTrue("Final seed app metadata checkpoint completed", store.awaitIdle())
        state.put("seedCompletedAtEpochMs", System.currentTimeMillis())
        writeJson(checkpointFile, state)
        evidence.put("retirement", state.getJSONObject("retirement"))
            .put("unknownNativeProfile", state.getJSONObject("unknownNativeProfile"))
            .put("originalMetadataPreserved", true)
            .put("ownedProfileCount", 8).put("ownedOpenTabCount", 7)
            .put("seedCheckpointSha256", sha256(checkpointFile))
            .put("runnerPostTestGraceMs", args.getString("delay_msec")?.toLongOrNull() ?: 0L)
            .put("nativeStorageFlushAcknowledgement", false)
    }

    @Test fun verifyIndependentProfilesBeforeUpgrade() = runPhase("preflight") { verifyPersistentProfiles(seedCode) }

    @Test fun verifyIndependentProfilesAfterUpgrade() = runPhase("verify") { verifyPersistentProfiles(seedCode + 1) }

    private fun verifyPersistentProfiles(expectedVersion: Long) {
        assertEquals("The expected APK version is actually installed", expectedVersion, installedVersionCode())
        assertTrue("Immutable seed checkpoint survived", checkpointFile.isFile)
        val state = JSONObject(checkpointFile.readText())
        assertEquals(args.getString("profileUpgradeRun"), state.getString("runToken"))
        assertEquals(seedCode, state.getLong("seedVersionCode"))
        assertNotEquals("The seed process must not be reused", state.getInt("seedPid"), Process.myPid())
        val stopped = requireNotNull(args.getString("profileUpgradeStoppedPid")).toInt()
        assertNotEquals("Host-stopped process must not be reused", stopped, Process.myPid())
        if (phase == "verify") {
            val preflight = JSONObject(File(context.filesDir, "profile-upgrade-preflight.json").readText())
            assertEquals("passed", preflight.getString("status"))
            assertEquals(state.getString("runToken"), preflight.getString("runToken"))
            assertNotEquals("The preflight process must not be reused", preflight.getInt("pid"), Process.myPid())
        }
        val rows = state.getJSONArray("profiles")
        assertEquals(8, rows.length())
        val expectedIds = objects(rows).map { it.getString("profileId") }.toSet()
        assertEquals(8, expectedIds.size)
        assertFalse(expectedIds.contains(DEFAULT_PROFILE))
        val before = store.load()
        assertTrue("Saved profile mapping remains readable", store.snapshotReadable)
        assertTrue("Exact retirement survives process stop independently of pending UI operations",
            state.getJSONObject("retirement").getString("profileId") in before.retiredProfileIds)
        assertEquals("Remembered full-screen choice survives process restart and APK update",
            state.getString("expectedFullscreenMode"), before.settings.fullscreenMode.name)
        evidence.put("fullscreenMode", before.settings.fullscreenMode.name)
        assertPreservedOriginalMetadata(before, state)
        assertEquals(7, before.tabs.count { it.profileId in expectedIds })
        objects(rows).forEach { assertSavedProfile(before, it) }
        val observations = JSONArray()
        evidence.put("profiles", observations).put("ownedProfileCount", 8).put("ownedOpenTabCount", 7)
            .put("seedPid", state.getInt("seedPid")).put("hostStoppedPid", stopped)
            .put("immutableCheckpointSha256", sha256(checkpointFile))
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val engine = engine(scenario)
            requireCapabilities(engine)
            val retired = state.getJSONObject("retirement").getString("profileId")
            waitFor("The exact retired profile is removed after process restart") {
                main { retired !in engine.profileOperationStates }
            }
            val nativeNames = main { ProfileStore.getInstance().allProfileNames.toSet() }
            assertFalse("Retired native profile is absent", retired in nativeNames)
            assertFalse("Retired profile registry row is absent", main { engine.profiles.any { it.id == retired } })
            val preservedNative = stringValues(state.getJSONArray("nativeNamesBeforeStop")).filter { it != retired }.toSet()
            assertTrue("Only the exact recorded native profile may disappear", nativeNames.containsAll(preservedNative))
            val unknown = state.getJSONObject("unknownNativeProfile")
            val unknownId = unknown.getString("profileId")
            assertTrue("Unregistered native profile must remain", unknownId in nativeNames)
            assertTrue("Readback must not add an unknown registry row", main { engine.profiles.none { it.id == unknownId } })
            val unknownCookies = main {
                requireNotNull(ProfileStore.getInstance().getProfile(unknownId)).cookieManager.getCookie(URL).orEmpty()
            }
            assertEquals(unknown.getString("cookieValue"), unknownCookies.split(';').map(String::trim)
                .firstOrNull { it.startsWith(UNKNOWN_COOKIE + "=") }?.substringAfter('='))
            evidence.put("retirement", JSONObject().put("profileId", retired)
                .put("seedToken", state.getJSONObject("retirement").getString("token"))
                .put("nativeAbsent", true).put("appRegistryAbsent", true).put("pendingIntentRemoved", true))
                .put("unknownNativeProfile", JSONObject().put("profileId", unknownId)
                    .put("nativePresent", true).put("appRegistryAbsent", true).put("cookieRetained", true))
            val firstOpen = rows.getJSONObject(0).getString("tabId")
            objects(rows).forEach { row ->
                val retainedClosed = row.optBoolean("retainedClosed")
                val id = if (retainedClosed) {
                    assertTrue("Closed profile starts with no tab", main { engine.tabs.none { it.profileId == row.getString("profileId") } })
                    main { requireNotNull(engine.reopenProfile(row.getString("profileId"))) }.also {
                        assertNotEquals("Reopening creates new tab identity, retaining profile identity", row.getString("tabId"), it)
                    }
                } else row.getString("tabId")
                ready(engine, id)
                assertEquals(row.getString("userTitle"), main { engine.tab(id)?.userTitle })
                assertEquals(row.getString("userTitle"), main { engine.tab(id)?.displayTitle })
                evidence.put("stage", "read-only-profile-" + row.getInt("index"))
                val observed = operation(engine, id, "window.profileFixture.read()")
                assertMarkers(row.getString("marker"), observed)
                observations.put(JSONObject().put("profileId", row.getString("profileId")).put("tabId", id)
                    .put("retainedClosedProfileReopened", retainedClosed)
                    .put("nativeProfileId", actualProfile(engine, id)).put("storage", observed)
                    .put("sessionStorageObserved", observed.opt("session") ?: JSONObject.NULL)
                    .put("sessionStorageMatchedSeedObservation",
                        observed.opt("session") == row.opt("sessionBeforeStop"))
                    .put("sameDocumentIdAsSeed", observed.getString("documentId") == row.getString("seedDocumentId"))
                    .put("temporaryPageStateContinuityRequired", false).put("readOnlyStorageOperation", true))
                record()
                if (retainedClosed) {
                    main { engine.selectTab(firstOpen); assertTrue(engine.closeTab(id, confirmed = true)) }
                    assertRetainedProfile(engine, row)
                }
            }
            main { engine.selectTab(firstOpen) }
            checkpoint(engine)
            val after = store.load()
            assertEquals("Read-only profile verification preserves full-screen preference",
                state.getString("expectedFullscreenMode"), after.settings.fullscreenMode.name)
            assertPreservedOriginalMetadata(after, state)
            assertEquals(7, after.tabs.count { it.profileId in expectedIds })
            objects(rows).forEach { assertSavedProfile(after, it) }
            assertTrue("Retirement completion was durably checkpointed", after.profileOperations.none { it.profileId == retired })
            assertTrue("Completed retirement remains durable across later process loss", retired in after.retiredProfileIds)
            assertFalse("Unknown native profiles never enter the retirement record", unknownId in after.retiredProfileIds)
            assertTrue("Retained profiles never enter the retirement record", expectedIds.none { it in after.retiredProfileIds })
            evidence.getJSONObject("retirement").put("permanentExactIdRetained", true)
            scenario.moveToState(Lifecycle.State.DESTROYED)
            evidence.put("activityDestroyedAtElapsedMs", SystemClock.elapsedRealtime())
        }
        assertTrue("Readback metadata checkpoint completed", store.awaitIdle())
        assertEquals("Verification must not rewrite its seed", evidence.getString("immutableCheckpointSha256"), sha256(checkpointFile))
        evidence.put("originalMetadataPreserved", true).put("freshProcessVerified", true)
            .put("noStorageReseedDuringReadback", true)
    }

    private fun runPhase(name: String, work: () -> Unit) {
        assumeTrue("Run via scripts/profile-upgrade-device-test.sh", args.getString("profileUpgradePhase") == name)
        phase = name
        val token = requireNotNull(args.getString("profileUpgradeRun"))
        require(token.matches(Regex("[0-9a-f]{32}"))) { "A host-generated run token is required" }
        val provider = WebViewCompat.getCurrentWebViewPackage(context)
        evidence = JSONObject().put("status", "running").put("phase", phase).put("runToken", token)
            .put("pid", Process.myPid()).put("androidApi", Build.VERSION.SDK_INT)
            .put("installedVersionCode", installedVersionCode()).put("installedApkSha256", sha256(File(context.applicationInfo.sourceDir)))
            .put("webViewPackage", provider?.packageName ?: JSONObject.NULL).put("webViewVersion", provider?.versionName ?: JSONObject.NULL)
            .put("fixtureUrl", URL).put("scope", "Settled owned same-origin storage, explicit process stop and same-source install-r")
            .put("startedEpochMs", System.currentTimeMillis())
        record()
        try {
            assertEquals("Installed APK bytes match the host artifact",
                requireNotNull(args.getString("profileUpgradeArtifactSha")), evidence.getString("installedApkSha256"))
            work()
            evidence.put("status", "passed")
        } catch (error: Throwable) {
            evidence.put("status", "failed").put("failure", error.javaClass.simpleName + ": " + error.message)
            throw error
        } finally {
            evidence.put("finishedEpochMs", System.currentTimeMillis())
            record()
        }
    }

    private fun engine(scenario: ActivityScenario<MainActivity>): BrowserEngine {
        lateinit var value: BrowserEngine
        scenario.onActivity { value = it.engine }
        waitFor("Encrypted session and acknowledged network settings are ready") {
            main { value.startupFailureReason?.let { fail(it) }; value.sessionReady && value.networkReady }
        }
        return value
    }

    private fun requireCapabilities(engine: BrowserEngine) {
        assertTrue("Canonical profile-upgrade provider must support MULTI_PROFILE", main { engine.multiProfileSupported })
        assertTrue("Canonical provider must support service workers",
            WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE))
        evidence.put("multiProfileSupported", true).put("serviceWorkerSupported", true)
    }

    private fun ready(engine: BrowserEngine, id: String) {
        main { engine.selectTab(id) }
        waitFor("Durable profile mapping and resident fixture view: $id") {
            main {
                // The fixture deliberately opens eight profiles with a recommendation of three.
                engine.tabWarning?.let { warning ->
                    assertFalse(warning.popup)
                    assertTrue(warning.requested > warning.recommended)
                    assertEquals(URL, engine.tab(id)?.url)
                    engine.respondToTabWarning(true)
                }
                engine.selectedId == id && engine.tab(id) != null && id !in engine.pendingTabIds &&
                    id !in engine.restoringTabIds && engine.webView(id) != null
            }
        }
        waitFor("Owned profile fixture ready: $id") {
            js(engine, id, "document.readyState === 'complete' && window.profileFixtureReady === true && typeof window.profileDocumentId === 'string'") == "true"
        }
        assertEquals("The owned fixture URL is exact", URL, jsString(engine, id, "location.href"))
        assertEquals("Actual native profile matches durable metadata", main { engine.tab(id)?.profileId }, actualProfile(engine, id))
        waitFor("Website title callback is reflected in metadata") {
            main { requireNotNull(engine.tab(id)).title } == jsString(engine, id, "document.title")
        }
    }

    private fun actualProfile(engine: BrowserEngine, id: String): String =
        main { WebViewCompat.getProfile(requireNotNull(engine.webView(id))).name }

    private fun operation(engine: BrowserEngine, id: String, expression: String): JSONObject {
        js(engine, id, "window.__profileUpgrade = {status:'pending'}; Promise.resolve().then(() => (" + expression +
            ")).then(value => window.__profileUpgrade = {status:'complete',value}).catch(error => " +
            "window.__profileUpgrade = {status:'failed',error:String(error && error.stack || error)}); 'started'")
        var observed = JSONObject()
        try {
            waitFor("Bounded profile fixture operation completed") {
                observed = JSONObject(js(engine, id, "window.__profileUpgrade"))
                observed.optString("status") != "pending"
            }
            assertEquals("Fixture operation failed: $observed", "complete", observed.optString("status"))
            return observed.getJSONObject("value")
        } finally {
            evidence.put("lastOperation", observed).put("lastOperationTabId", id)
            record()
        }
    }

    private fun assertMarkers(marker: String, value: JSONObject) {
        for (key in listOf("cookie", "local", "indexed", "cache", "serviceWorker"))
            assertEquals("Same-origin profile marker for $key", marker, value.getString(key))
        val worker = value.getJSONObject("worker")
        assertTrue(worker.getBoolean("registered"))
        assertTrue(worker.getBoolean("controlling"))
        assertTrue("An actual worker fetch handled the fresh probe", worker.getBoolean("fetchHandled"))
        assertEquals(SCOPE, worker.getString("scope"))
        assertEquals(SCOPE + "sw.js", worker.getString("scriptUrl"))
        val challenge = worker.getString("challenge")
        assertTrue("Worker challenge is fresh and nonempty", challenge.isNotBlank() && challenges.add(challenge))
        assertEquals(challenge, worker.getString("replyChallenge"))
        assertEquals(marker, worker.getString("indexedMarker"))
        assertEquals(marker, worker.getString("cacheMarker"))
    }

    private fun assertSavedProfile(snapshot: BrowserSnapshot, row: JSONObject) {
        val profile = snapshot.profiles.single { it.id == row.getString("profileId") }
        assertEquals(row.getString("profileName"), profile.name)
        assertEquals(URL, profile.lastUrl)
        assertEquals(row.getString("siteTitle"), profile.lastTitle)
        assertEquals(row.getString("userTitle"), profile.lastUserTitle)
        val tabs = snapshot.tabs.filter { it.profileId == profile.id }
        if (row.optBoolean("retainedClosed")) assertTrue("Closed profile has no restored tab", tabs.isEmpty())
        else {
            assertEquals(1, tabs.size)
            assertEquals(row.getString("tabId"), tabs.single().id)
            assertEquals(URL, tabs.single().url)
            assertEquals(row.getString("userTitle"), tabs.single().userTitle)
        }
    }

    private fun assertRetainedProfile(engine: BrowserEngine, row: JSONObject) {
        val snapshot = main { BrowserSnapshot(tabs = engine.tabs.toList(), profiles = engine.profiles.toList()) }
        assertSavedProfile(snapshot, row)
    }

    private fun checkpoint(engine: BrowserEngine) {
        val done = CountDownLatch(1)
        val success = AtomicReference(false)
        main { engine.prepareForExternalNavigation(
            onSaved = { success.set(true); done.countDown() }, onFailure = { done.countDown() }) }
        assertTrue("Supported app metadata/cookie checkpoint callback completed", done.await(10, TimeUnit.SECONDS))
        assertTrue("App metadata/history and supported cookie flush succeeded", success.get())
        assertTrue(store.awaitIdle())
    }

    private fun assertPreservedOriginalMetadata(snapshot: BrowserSnapshot, state: JSONObject) {
        val tabs = tabFingerprints(snapshot.tabs)
        val profiles = profileFingerprints(snapshot.profiles)
        for (id in state.getJSONObject("originalTabFingerprints").keys()) {
            assertEquals("Original tab metadata is preserved for $id",
                state.getJSONObject("originalTabFingerprints").getString(id), tabs.getString(id))
        }
        for (id in state.getJSONObject("originalProfileFingerprints").keys()) {
            assertEquals("Original retained profile metadata is preserved for $id",
                state.getJSONObject("originalProfileFingerprints").getString(id), profiles.getString(id))
        }
    }

    private fun tabFingerprints(tabs: List<BrowserTab>) = JSONObject().apply {
        tabs.forEach { tab ->
            put(tab.id, digest(listOf(tab.id, tab.url, tab.title, tab.profileId, tab.userTitle,
                tab.openerTabId, tab.pinned, tab.keepAlive, tab.muted, tab.isGame, tab.lastSelectedAt).joinToString("\u0000")))
        }
    }
    private fun profileFingerprints(profiles: List<BrowserProfile>) = JSONObject().apply {
        profiles.forEach { profile ->
            put(profile.id, digest(listOf(profile.id, profile.name, profile.colorArgb, profile.lastUrl,
                profile.lastTitle, profile.lastUserTitle).joinToString("\u0000")))
        }
    }
    private fun digest(value: String) = MessageDigest.getInstance("SHA-256")
        .digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) { val count = input.read(buffer); if (count < 0) break; digest.update(buffer, 0, count) }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
    private fun record() = writeJson(File(context.filesDir, "profile-upgrade-$phase.json"), evidence)
    private fun writeJson(file: File, value: JSONObject) {
        val atomic = AtomicFile(file)
        val output = atomic.startWrite()
        try { output.write(value.toString(2).toByteArray(Charsets.UTF_8)); atomic.finishWrite(output) }
        catch (error: Throwable) { atomic.failWrite(output); throw error }
    }
    private fun objects(values: JSONArray) = (0 until values.length()).map(values::getJSONObject)
    private fun stringValues(values: JSONArray) = (0 until values.length()).map(values::getString)
    private fun freshProfileId() = "wut_" + UUID.randomUUID().toString().replace("-", "")
    private fun installedVersionCode(): Long {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        return if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
    }
    private fun js(engine: BrowserEngine, id: String, script: String): String {
        val result = AtomicReference<String>()
        val done = CountDownLatch(1)
        main { requireNotNull(engine.webView(id)).evaluateJavascript(script) { result.set(it); done.countDown() } }
        assertTrue("JavaScript callback completed", done.await(10, TimeUnit.SECONDS))
        return result.get()
    }
    private fun jsString(engine: BrowserEngine, id: String, script: String): String {
        // WebView and Android's JSON encoder can choose different optional escapes (for
        // example \/ versus /). Compare the complete decoded string, not encoder output.
        val encoded = js(engine, id, script)
        val parser = JSONTokener(encoded)
        val decoded = parser.nextValue()
        assertTrue("JavaScript must return one JSON string: $encoded",
            encoded.trimStart().startsWith("\"") && decoded is String && parser.nextClean() == '\u0000')
        return decoded as String
    }
    private fun waitFor(description: String, condition: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 30_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (condition()) return
            SystemClock.sleep(100)
        }
        fail(description)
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

    companion object {
        private const val URL = "https://appassets.androidplatform.net/test/profiles/index.html"
        private const val SCOPE = "https://appassets.androidplatform.net/test/profiles/"
        private const val UNKNOWN_COOKIE = "wut-upgrade-unknown"
    }
}

