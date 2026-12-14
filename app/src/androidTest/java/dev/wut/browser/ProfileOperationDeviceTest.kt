package dev.wut.browser

import android.content.Context
import android.os.Looper
import android.os.SystemClock
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import dev.wut.browser.core.BrowserProfile
import dev.wut.browser.core.BrowserSettings
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.PerformanceMode
import dev.wut.browser.core.ProfileOperationKind
import dev.wut.browser.core.ProfileOperationStatus
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Real provider operations against owned HTTPS assets; synthetic cookies are not account logins. */
@RunWith(AndroidJUnit4::class)
class ProfileOperationDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private lateinit var scenario: ActivityScenario<MainActivity>
    private lateinit var engine: BrowserEngine
    private lateinit var profileA: String
    private lateinit var profileNameA: String
    private lateinit var firstA: String

    @Before fun prepareOwnedProfile() {
        val capabilities = main {
            JSONObject()
                .put("MULTI_PROFILE", WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE))
                .put("DELETE_BROWSING_DATA", WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA))
                .put("SERVICE_WORKER_BASIC_USAGE", WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE))
                .put("providerPackage", WebViewCompat.getCurrentWebViewPackage(context)?.packageName ?: "unavailable")
                .put("providerVersion", WebViewCompat.getCurrentWebViewPackage(context)?.versionName ?: "unavailable")
        }
        val supported = capabilities.getBoolean("MULTI_PROFILE") && capabilities.getBoolean("DELETE_BROWSING_DATA")
        val required = InstrumentationRegistry.getArguments().getString("wutRequireProfileOperations") == "true"
        record("capabilities", capabilities.put("status", if (supported) "supported" else "unsupported")
            .put("requiredByRun", required))
        if (required) assertTrue("Canonical profile operations require real MULTI_PROFILE and DELETE_BROWSING_DATA support", supported)
        assumeTrue("This provider lacks MULTI_PROFILE or DELETE_BROWSING_DATA; profile operations are not simulated", supported)

        val suffix = UUID.randomUUID().toString().replace("-", "")
        profileA = "wut_operation_a_$suffix"
        profileNameA = "Owned profile A ${suffix.take(8)}"
        firstA = "operation-tab-a-$suffix"
        val store = SessionStore(context)
        val previous = store.load()
        assertTrue("Test setup must not overwrite an unreadable session", store.snapshotReadable)
        // Other tests may leave a legitimate process-restart retirement pending. Preserve its
        // exact journal and registry instead of making a new fixture erase cleanup intent.
        store.save(BrowserSnapshot(
            tabs = listOf(BrowserTab(id = firstA, url = FIXTURE_URL, title = "Owned profile operation", profileId = profileA, isGame = true)),
            profiles = previous.profiles + BrowserProfile(profileA, profileNameA, lastUrl = FIXTURE_URL),
            selectedTabId = firstA,
            settings = BrowserSettings(language = "en", performanceMode = PerformanceMode.CUSTOM, customResidentCap = 8),
            profileOperations = previous.profileOperations,
        ))
        assertTrue("The owned profile mapping is durable before Activity launch", store.awaitIdle())
        scenario = ActivityScenario.launch(MainActivity::class.java)
        scenario.onActivity { engine = it.engine }
        waitFor("Owned session startup completed") { main { engine.sessionReady && engine.networkReady } }
        main { engine.selectTab(firstA) }
        ready(firstA)
        assertEquals(profileA, main { WebViewCompat.getProfile(requireNotNull(engine.webView(firstA))).name })
    }

    @After fun finish() {
        if (::scenario.isInitialized) {
            scenario.close()
            assertTrue("Operation-test teardown reached its durable checkpoint", SessionStore(context).awaitIdle())
        }
    }

    @Test fun scopedClearCheckpointsCompletionAndCanRepeatAfterActivityRecreation() = evidenceCase("scoped_clear_and_recreation") { evidence ->
        val secondA = main { engine.addTab(FIXTURE_URL, profileId = profileA, isGame = true) }
        ready(secondA)
        val b = main { engine.addTab(FIXTURE_URL, isGame = true) }
        ready(b)
        val profileB = main { requireNotNull(engine.tab(b)).profileId }
        assertNotEquals(profileA, profileB)
        val markerA = "clear-a-${UUID.randomUUID()}"
        val markerB = "keep-b-${UUID.randomUUID()}"
        assertMarked(seed(firstA, markerA, "session-a-one"), markerA, "session-a-one")
        assertMarked(setSession(secondA, "session-a-two"), markerA, "session-a-two")
        assertMarked(seed(b, markerB, "session-b-one"), markerB, "session-b-one")
        main { engine.selectTab(b) }
        checkpoint()
        val store = SessionStore(context)
        listOf(firstA, secondA).forEach { assertNotNull("There is real saved navigation history to clear for $it", store.readWebViewState(it)) }
        val beforeB = main { requireNotNull(engine.webView(b)) }
        val documentB = js(b, "window.profileDocumentId")
        evidence.put("profileA", profileA).put("profileB", profileB)
            .put("affectedTabs", JSONArray(listOf(firstA, secondA)))

        val firstClear = JSONObject()
        evidence.put("firstClear", firstClear)
        clearAndObserve(listOf(firstA, secondA), b, beforeB, firstClear)
        assertSame("Clearing A does not replace B's WebView", beforeB, main { engine.webView(b) })
        assertEquals("Clearing A does not reload B's document", documentB, js(b, "window.profileDocumentId"))
        firstClear.put("unaffectedProfileRead", read(b).also { assertMarked(it, markerB, "session-b-one") })
        val firstBlankReads = JSONArray()
        listOf(firstA, secondA).forEach { id ->
            assertTrue("A completed clear allows deliberate loading of $id", main { engine.loadDeferredTab(id) })
            ready(id)
            firstBlankReads.put(assertClearedFixture(id))
        }
        firstClear.put("allAffectedViewsReloadedBlank", true).put("clearedProfileReads", firstBlankReads)
        evidence.put("firstClear", firstClear)
        record("scoped_clear_and_recreation", evidence)

        main { engine.selectTab(b) }
        scenario.recreate()
        scenario.onActivity { engine = it.engine }
        waitFor("Recreated operation-test session is ready") { main { engine.sessionReady && engine.networkReady } }
        ready(b)
        assertEquals(profileA, main { engine.tab(firstA)?.profileId })
        assertEquals(profileA, main { engine.tab(secondA)?.profileId })
        assertEquals(profileB, main { engine.tab(b)?.profileId })
        assertMarked(setSession(b, "session-b-after-recreation"), markerB, "session-b-after-recreation")
        listOf(firstA, secondA).forEach { id -> main { engine.selectTab(id) }; ready(id) }
        val secondMarkerA = "clear-a-again-${UUID.randomUUID()}"
        assertMarked(seed(firstA, secondMarkerA, "session-a-again"), secondMarkerA, "session-a-again")
        assertMarked(setSession(secondA, "session-a-two-again"), secondMarkerA, "session-a-two-again")
        main { engine.selectTab(b) }
        checkpoint()
        val recreatedB = main { requireNotNull(engine.webView(b)) }
        val recreatedDocumentB = js(b, "window.profileDocumentId")
        val repeatedClear = JSONObject()
        evidence.put("repeatedClear", repeatedClear)
        clearAndObserve(listOf(firstA, secondA), b, recreatedB, repeatedClear)
        assertNotEquals("A new clear has a new journal token", firstClear.getString("token"), repeatedClear.getString("token"))
        assertSame(recreatedB, main { engine.webView(b) })
        assertEquals(recreatedDocumentB, js(b, "window.profileDocumentId"))
        repeatedClear.put("unaffectedProfileRead", read(b).also { assertMarked(it, markerB, "session-b-after-recreation") })
        val repeatedBlankReads = JSONArray()
        listOf(firstA, secondA).forEach { id ->
            assertTrue(main { engine.loadDeferredTab(id) })
            ready(id)
            repeatedBlankReads.put(assertClearedFixture(id))
        }
        repeatedClear.put("allAffectedViewsReloadedBlank", true).put("clearedProfileReads", repeatedBlankReads)
        evidence.put("repeatedClear", repeatedClear)
            .put("scope", "Two actual native clears around Activity recreation; exact callback-window scheduling is not injected. B retains storage across recreation and its document within each clear.")
    }

    @Test fun deletingLoadedProfileRetainsNamedIntentAndPreservesOtherNativeProfiles() = evidenceCase("loaded_profile_delete") { evidence ->
        val b = main { engine.addTab(FIXTURE_URL, isGame = true) }
        ready(b)
        val profileB = main { requireNotNull(engine.tab(b)).profileId }
        val markerA = "delete-a-${UUID.randomUUID()}"
        val markerB = "keep-b-delete-${UUID.randomUUID()}"
        assertMarked(seed(firstA, markerA, "delete-session-a"), markerA, "delete-session-a")
        assertMarked(seed(b, markerB, "delete-session-b"), markerB, "delete-session-b")
        val loadedNativeA = main { ProfileStore.getInstance().getOrCreateProfile(profileA) }
        val unregistered = "wut_unregistered_" + UUID.randomUUID().toString().replace("-", "")
        val nativeMarker = "unregistered-${UUID.randomUUID()}"
        evidence.put("profileA", profileA).put("profileNameA", profileNameA).put("profileB", profileB)
            .put("unregisteredNativeProfile", unregistered)
        seedUnregisteredCookie(unregistered, nativeMarker)
        assertFalse(main { engine.profiles.any { it.id == unregistered } })
        main { engine.selectTab(b) }
        checkpoint()
        val beforeB = main { requireNotNull(engine.webView(b)) }
        val documentB = js(b, "window.profileDocumentId")
        assertTrue("The explicit deletion request was accepted", main { engine.deleteProfile(profileA) })
        waitFor("The loaded profile remains an explicit named restart retirement") {
            main { engine.profileOperationStates[profileA]?.status == ProfileOperationStatus.PENDING_RESTART }
        }
        assertTrue("The pending retirement is durable", SessionStore(context).awaitIdle())
        val durable = SessionStore(context).load()
        val operation = durable.profileOperations.single { it.profileId == profileA }
        assertEquals(profileNameA, operation.profileName)
        assertEquals(ProfileOperationKind.DELETE, operation.kind)
        assertEquals(ProfileOperationStatus.PENDING_RESTART, operation.status)
        assertFalse("A loaded-profile rejection does not claim native completion", operation.nativeComplete)
        assertTrue(operation.token.isNotBlank())
        assertEquals(setOf(firstA), operation.affectedTabIds.toSet())
        assertTrue("The exact deletion remains authorized beyond its pending UI entry", profileA in durable.retiredProfileIds)
        assertFalse("An unrelated native profile is never inferred as deleted", unregistered in durable.retiredProfileIds)
        assertFalse(durable.tabs.any { it.profileId == profileA })
        assertFalse(durable.profiles.any { it.id == profileA })
        assertNull("The retired tab's saved navigation history is removed", SessionStore(context).readWebViewState(firstA))
        assertNull(main { engine.tab(firstA) })
        assertFalse(main { engine.loadDeferredTab(firstA) })
        assertSame(beforeB, main { engine.webView(b) })
        assertEquals(documentB, js(b, "window.profileDocumentId"))
        val unchangedB = read(b).also { assertMarked(it, markerB, "delete-session-b") }
        val nativeNames = main { ProfileStore.getInstance().allProfileNames }
        assertTrue("A's loaded native profile still awaits process restart", profileA in nativeNames)
        assertTrue("The native profile omitted from app metadata is retained", unregistered in nativeNames)
        assertTrue("The unregistered native profile's scoped cookie is unchanged", hasUnregisteredCookie(unregistered, nativeMarker))
        assertFalse(durable.profiles.any { it.id == unregistered })
        assertFalse(durable.profileOperations.any { it.profileId == unregistered })
        evidence.put("profileA", profileA).put("profileNameA", profileNameA).put("profileB", profileB)
            .put("loadedNativeName", main { loadedNativeA.name })
            .put("token", operation.token).put("statusAfterRequest", operation.status.name)
            .put("nativeComplete", operation.nativeComplete).put("affectedTabIds", JSONArray(operation.affectedTabIds))
            .put("unaffectedProfileRead", unchangedB).put("unregisteredNativeProfile", unregistered)
            .put("unregisteredNativeCookiePreserved", true)
            .put("scope", "Same-process named pending deletion and unaffected-profile preservation. Fresh-process deletion and unregistered-native-profile preservation are verified by the separate profile-upgrade phases.")
    }

    private fun clearAndObserve(affected: List<String>, unaffected: String, unaffectedView: WebView, evidence: JSONObject): JSONObject {
        val done = CountDownLatch(1)
        val result = AtomicReference<Boolean>()
        val callbacks = AtomicInteger()
        val callbackObservation = AtomicReference<JSONObject>()
        val callbackFailure = AtomicReference<Throwable?>()
        main {
            engine.clearProfile(profileA) { success ->
                callbacks.incrementAndGet()
                try {
                    // Observe file bytes now, before any storage-queue read could wait behind a
                    // premature completion write and accidentally turn an early callback into a pass.
                    val disk = journalAtCallback(profileA)
                    callbackObservation.set(disk.put("success", success)
                        .put("mainThread", Looper.myLooper() == Looper.getMainLooper())
                        .put("targetOperationAbsent", profileA !in engine.profileOperationStates)
                        .put("targetViewsStillDeferred", affected.all { engine.webView(it) == null })
                        .put("unaffectedViewRetained", engine.webView(unaffected) === unaffectedView))
                    result.set(success)
                } catch (error: Throwable) {
                    evidence.put("callbackError", error.message?.take(1500) ?: error.javaClass.simpleName)
                    callbackFailure.set(error)
                }
                finally { done.countDown() }
            }
            val operation = requireNotNull(engine.profileOperationStates[profileA])
            evidence.put("token", operation.token).put("initialStatus", operation.status.name)
            assertEquals(ProfileOperationKind.CLEAR, operation.kind)
            assertEquals(affected.toSet(), operation.affectedTabIds.toSet())
            affected.forEach { id ->
                assertNull("Every view in the clearing profile is destroyed", engine.webView(id))
                assertFalse("A clearing profile rejects deliberate reloads", engine.loadDeferredTab(id))
            }
            assertSame("Other profiles remain resident while clearing starts", unaffectedView, engine.webView(unaffected))
        }
        assertTrue("The native clear and durable completion callbacks finished", done.await(50, TimeUnit.SECONDS))
        callbackFailure.get()?.let { throw it }
        evidence.put("callback", callbackObservation.get() ?: JSONObject.NULL).put("callbackCount", callbacks.get())
        assertEquals(true, result.get())
        assertEquals("A clear reports completion once", 1, callbacks.get())
        val callback = requireNotNull(callbackObservation.get())
        for (key in listOf("mainThread", "targetOperationAbsent", "durableTargetJournalAbsentAtCallback", "targetViewsStillDeferred", "unaffectedViewRetained")) {
            assertTrue("Completion callback condition: $key", callback.getBoolean(key))
        }
        val store = SessionStore(context)
        val durable = store.load()
        assertTrue(store.snapshotReadable)
        assertTrue("The profile registry survives a clear", durable.profiles.any { it.id == profileA })
        assertFalse("Success follows durable removal of this exact journal entry", durable.profileOperations.any { it.profileId == profileA })
        affected.forEach { id ->
            assertEquals(profileA, durable.tabs.first { it.id == id }.profileId)
            assertNull("Clearing retires the saved history for $id", store.readWebViewState(id))
        }
        return evidence.put("callback", callback).put("callbackCount", callbacks.get())
            .put("durableTargetJournalAbsent", true).put("durableAffectedHistoryAbsent", true)
    }

    /** Read-only observation of this disposable test session, using the real authenticated format. */
    private fun journalAtCallback(profileId: String): JSONObject {
        val file = File(context.noBackupFilesDir, "browser-session/session.bin")
        val bytes = file.readBytes()
        check(bytes.size >= 1 + 12 + 16 && bytes[0] == 1.toByte()) { "Callback snapshot has an invalid encrypted envelope" }
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val key = keyStore.getKey("wut-browser-session-v1", null) as SecretKey
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(1, 13)))
            updateAAD(file.name.toByteArray(Charsets.UTF_8))
        }
        val snapshot = JSONObject(cipher.doFinal(bytes, 13, bytes.size - 13).toString(Charsets.UTF_8))
        check(snapshot.getInt("schema") == 3)
        val retired = snapshot.getJSONArray("retiredProfileIds")
        check((0 until retired.length()).none { retired.getString(it) == profileId }) {
            "A clear completion must not retire its retained profile"
        }
        val operations = snapshot.getJSONArray("profileOperations")
        val absent = (0 until operations.length()).none { operations.getJSONObject(it).getString("profileId") == profileId }
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
        return JSONObject().put("durableTargetJournalAbsentAtCallback", absent).put("snapshotCiphertextSha256AtCallback", digest)
    }

    private fun checkpoint() {
        val done = CountDownLatch(1)
        val result = AtomicReference<Boolean>()
        main { engine.prepareForExternalNavigation(
            onSaved = { result.set(true); done.countDown() },
            onFailure = { result.set(false); done.countDown() }) }
        assertTrue("Metadata/history/cookie checkpoint completed", done.await(15, TimeUnit.SECONDS))
        assertEquals(true, result.get())
    }

    private fun seed(id: String, marker: String, session: String): JSONObject = call(id,
        "(async()=>{await profileFixture.seed(${JSONObject.quote(marker)});await profileFixture.setSession(${JSONObject.quote(session)});return await profileFixture.read();})()")

    private fun setSession(id: String, marker: String): JSONObject = call(id,
        "(async()=>{await profileFixture.setSession(${JSONObject.quote(marker)});return await profileFixture.read();})()")

    private fun read(id: String): JSONObject = call(id, "profileFixture.read()")

    private fun assertMarked(value: JSONObject, marker: String, session: String) {
        STORAGE_KEYS.forEach { key ->
            assertTrue("Fixture reports $key explicitly", value.has(key))
            assertEquals("Stored $key marker belongs to the selected profile", marker, value.getString(key))
        }
        assertEquals(session, value.getString("session"))
        val worker = value.getJSONObject("worker")
        assertTrue(worker.getBoolean("registered"))
        assertTrue(worker.getBoolean("controlling"))
        assertTrue("The actual worker handles a fresh fetch", worker.getBoolean("fetchHandled"))
        assertFalse(worker.isNull("challenge"))
        assertTrue(worker.getString("challenge").isNotBlank())
        assertEquals(worker.getString("challenge"), worker.getString("replyChallenge"))
        assertEquals(marker, worker.getString("indexedMarker"))
        assertEquals(marker, worker.getString("cacheMarker"))
        assertEquals(FIXTURE_SCOPE, worker.getString("scope"))
        assertEquals(FIXTURE_SCOPE + "sw.js", worker.getString("scriptUrl"))
    }

    private fun assertBlank(value: JSONObject) {
        STORAGE_KEYS.forEach { key ->
            assertTrue("Fixture reports missing $key explicitly", value.has(key))
            assertTrue("Cleared profile has no $key marker", value.isNull(key))
        }
        assertTrue(value.has("session"))
        assertTrue("The replacement document has no previous tab session marker", value.isNull("session"))
        val worker = value.getJSONObject("worker")
        assertFalse("Clearing removes the service worker registration", worker.getBoolean("registered"))
        assertFalse(worker.getBoolean("controlling"))
        assertFalse(worker.getBoolean("fetchHandled"))
        assertTrue(worker.isNull("indexedMarker"))
        assertTrue(worker.isNull("cacheMarker"))
    }

    private fun assertClearedFixture(id: String): JSONObject {
        val value = read(id).also(::assertBlank)
        val inventory = call(id, "profileFixture.inspect()")
        assertEquals("All page and worker IndexedDB databases are removed", 0, inventory.getJSONArray("databaseNames").length())
        assertEquals("All page and worker CacheStorage caches are removed", 0, inventory.getJSONArray("cacheNames").length())
        assertFalse(inventory.getBoolean("workerRegistered"))
        assertFalse(inventory.getBoolean("workerControlling"))
        return JSONObject().put("tabId", id).put("read", value).put("inventory", inventory)
    }

    private fun seedUnregisteredCookie(profileId: String, marker: String) {
        val done = CountDownLatch(1)
        val result = AtomicReference<Boolean>()
        main {
            ProfileStore.getInstance().getOrCreateProfile(profileId).cookieManager.setCookie(FIXTURE_URL,
                "$UNREGISTERED_COOKIE=$marker; Path=/; Max-Age=86400; Secure; SameSite=Lax") {
                result.set(it); done.countDown()
            }
        }
        assertTrue(done.await(10, TimeUnit.SECONDS))
        assertEquals(true, result.get())
        assertTrue(hasUnregisteredCookie(profileId, marker))
    }

    private fun hasUnregisteredCookie(profileId: String, marker: String): Boolean = main {
        ProfileStore.getInstance().getProfile(profileId)?.cookieManager?.getCookie(FIXTURE_URL)
            ?.split(';')?.any { it.trim() == "$UNREGISTERED_COOKIE=$marker" } == true
    }

    private fun ready(id: String) {
        assertTrue("Owned tab creation was accepted", id.isNotEmpty())
        waitFor("Tab mapping and WebView restoration completed for $id") {
            main { engine.tab(id) != null && id !in engine.pendingTabIds && engine.webView(id) != null && id !in engine.restoringTabIds }
        }
        waitFor("Owned profile fixture is ready for $id") {
            js(id, "window.profileFixtureReady===true && typeof window.profileDocumentId==='string'") == "true"
        }
    }

    private fun call(id: String, expression: String): JSONObject {
        val slot = "__operation_" + UUID.randomUUID().toString().replace("-", "")
        js(id, "window.$slot={done:false};Promise.resolve().then(()=>($expression)).then(value=>window.$slot={done:true,value},error=>window.$slot={done:true,error:String(error)});true")
        waitFor("Owned profile fixture operation completed") { js(id, "window.$slot.done===true") == "true" }
        val result = JSONObject(js(id, "window.$slot"))
        assertFalse("Owned fixture failed: ${result.optString("error")}", result.has("error"))
        return result.getJSONObject("value")
    }

    private fun js(id: String, script: String): String {
        val done = CountDownLatch(1)
        val result = AtomicReference<String>()
        main { requireNotNull(engine.webView(id)).evaluateJavascript(script) { result.set(it); done.countDown() } }
        assertTrue("Owned fixture JavaScript callback completed", done.await(10, TimeUnit.SECONDS))
        return result.get()
    }

    private fun waitFor(description: String, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 30_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (predicate()) return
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

    private fun evidenceCase(name: String, block: (JSONObject) -> Unit) {
        val evidence = JSONObject().put("status", "running")
        record(name, evidence)
        try { block(evidence); evidence.put("status", "passed") }
        catch (error: Throwable) {
            evidence.put("status", "failed").put("error", error.message?.take(1500) ?: error.javaClass.simpleName)
            throw error
        } finally { record(name, evidence) }
    }

    private fun record(name: String, value: JSONObject) {
        val file = File(context.filesDir, "profile-operation-evidence.json")
        val evidence = runCatching { JSONObject(file.readText()) }.getOrDefault(JSONObject())
        evidence.put(name, value.put("timestampEpochMs", System.currentTimeMillis()))
        evidence.put("fixture", FIXTURE_URL).put("device", android.os.Build.MODEL).put("sdk", android.os.Build.VERSION.SDK_INT)
        file.writeText(evidence.toString(2))
    }

    companion object {
        private const val FIXTURE_SCOPE = "https://appassets.androidplatform.net/test/profiles/"
        private const val FIXTURE_URL = FIXTURE_SCOPE + "index.html"
        private const val UNREGISTERED_COOKIE = "wut_unregistered_native_marker"
        private val STORAGE_KEYS = listOf("cookie", "local", "indexed", "cache", "serviceWorker")
    }
}
