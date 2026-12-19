package dev.wut.browser

import android.content.Context
import android.content.ContextWrapper
import android.os.Bundle
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import dev.wut.browser.core.*
import dev.wut.browser.data.SessionStore
import java.io.File
import java.security.KeyStore
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Real Android Keystore/Parcel tests; directories are isolated from the browser's user session. */
@RunWith(AndroidJUnit4::class)
class SessionStoreDeviceTest {
    private lateinit var context: Context
    private lateinit var directory: File

    @Before fun setup() {
        val base = ApplicationProvider.getApplicationContext<Context>()
        directory = File(base.noBackupFilesDir, "store-device-test-${UUID.randomUUID()}").apply { mkdirs() }
        context = object : ContextWrapper(base) {
            override fun getNoBackupFilesDir(): File = directory
        }
    }

    @After fun cleanup() {
        // The corruption test deliberately reports a false durable result. The barrier still
        // drains its queue before this isolated test directory is removed.
        SessionStore(context).awaitIdle()
        directory.deleteRecursively()
    }

    @Test fun encryptedMetadataAndNavigationStateRoundTrip() {
        val store = SessionStore(context)
        val privateMarker = "private-navigation-marker-${UUID.randomUUID()}"
        val snapshot = BrowserSnapshot(
            tabs = listOf(BrowserTab(id = "test-tab", url = "$TEST_URL?marker=$privateMarker", title = "Private tab", profileId = "profile-A", state = TabLifecycle.Active, pinned = true, keepAlive = true)),
            profiles = listOf(BrowserProfile(), BrowserProfile("profile-A", "Test profile", 0xFF55AA88)),
            favorites = listOf(Favorite("test-favorite", "Lab", TEST_URL)),
            settings = BrowserSettings(language = "th", theme = "light", performanceMode = PerformanceMode.CUSTOM,
                customResidentCap = 3, reduceBrowserEffects = true, prefer60HzDisplay = true,
                network = NetworkSettings(NetworkMode.MANUAL_PROXY, "proxy.example", 8443)),
            selectedTabId = "test-tab",
        )
        store.save(snapshot)
        store.saveWebViewState("test-tab", Bundle().apply { putString("fixture-private", privateMarker) }, "profile-A")
        store.setPendingProfileDeletions(setOf("retired-profile"))
        assertTrue("Encrypted writes reached a durable checkpoint", store.awaitIdle())
        assertNull(store.storageError)
        val restored = SessionStore(context)
        val result = restored.load()
        assertEquals(snapshot.profiles, result.profiles)
        assertEquals(snapshot.favorites, result.favorites)
        assertEquals(snapshot.settings, result.settings)
        assertEquals("test-tab", result.selectedTabId)
        assertEquals(snapshot.tabs.single().url, result.tabs.single().url)
        assertEquals(TabLifecycle.Unloaded, result.tabs.single().state)
        assertTrue(result.tabs.single().pinned)
        assertTrue(result.tabs.single().keepAlive)
        assertEquals(snapshot.tabs.single().isGame, result.tabs.single().isGame)
        assertEquals(privateMarker, restored.readWebViewState("test-tab", "profile-A")?.getString("fixture-private"))
        assertNull(restored.readWebViewState("test-tab", "other-profile"))
        assertEquals(privateMarker, restored.readWebViewState("test-tab", "profile-A")?.getString("fixture-private"))
        assertEquals(setOf("retired-profile"), restored.pendingProfileDeletions())
        File(directory, "browser-session").listFiles()!!.forEach { file ->
            assertFalse("${file.name} contains plaintext navigation data", file.readBytes().toString(Charsets.UTF_8).contains(privateMarker))
        }
        restored.deleteWebViewState("test-tab")
        assertNull(restored.readWebViewState("test-tab"))
    }

    @Test fun updateCheckpointRecoversLatestEncryptedSessionWithoutDuplicateTabsOrProfiles() {
        val store = SessionStore(context)
        val tab = BrowserTab(id = "keep", url = TEST_URL, profileId = "game-profile")
        val initial = BrowserSnapshot(tabs = listOf(tab), selectedTabId = tab.id,
            profiles = listOf(BrowserProfile(), BrowserProfile("game-profile", "Saved game", 0xFF55AA88)))
        store.save(initial)
        assertTrue(store.awaitIdle())
        store.checkpointForUpdate()
        val mirror = sessionFile("install-backup.bin")
        assertTrue(mirror.isFile)
        assertFalse(sessionFile().readBytes().contentEquals(mirror.readBytes()))
        // Android can trigger another save while the confirmation sheet is open.
        val latest = initial.copy(favorites = listOf(Favorite("new-favorite", "Saved game", TEST_URL)))
        store.save(latest)
        assertTrue(store.awaitIdle())
        assertFalse(mirror.readBytes().toString(Charsets.UTF_8).contains("new-favorite"))
        sessionFile().writeBytes(byteArrayOf(1, 2))
        val reopened = SessionStore(context)
        val saved = reopened.load()
        assertTrue(reopened.snapshotReadable)
        assertEquals(latest.profiles, saved.profiles)
        assertEquals(latest.favorites, saved.favorites)
        assertEquals(tab.id, saved.selectedTabId)
        assertEquals(tab.profileId, saved.tabs.single().profileId)
        assertEquals(tab.url, saved.tabs.single().url)
    }

    @Test fun mixedCloudTabsKeepTheirOwnEncryptedProfileAndHostBindings() {
        val target = CloudTarget("host-1", "Private fixture host")
        val profiles = listOf(BrowserProfile()) + List(2) { BrowserProfile("cloud-$it", "Tab $it", lastUrl = TEST_URL, cloud = target) }
        val tabs = listOf(BrowserTab(url = TEST_URL)) + List(2) { BrowserTab(url = TEST_URL, profileId = profiles[it + 1].id, cloud = target) }
        val expected = BrowserSnapshot(tabs = tabs, profiles = profiles, selectedTabId = tabs.last().id)
        val store = SessionStore(context)
        store.save(expected)
        assertTrue(store.awaitIdle())
        assertEquals(expected, SessionStore(context).load())
        assertFalse(sessionFile().readBytes().toString(Charsets.UTF_8).contains(target.name))

        val wire = readAuthenticatedSnapshot()
        wire.getJSONArray("tabs").getJSONObject(1).getJSONObject("cloud").put("id", "https://unexpected.invalid")
        writeAuthenticatedSchemaFixture(wire)
        val corrupt = sessionFile().readBytes()
        assertTrue(store.load().tabs.isEmpty())
        assertFalse("Never restore malformed cloud bindings locally", store.snapshotReadable)
        assertArrayEquals(corrupt, sessionFile().readBytes())
    }

    @Test fun aColdFirstSavePreservesAuthenticatedRetirementsWithoutAnEarlierLoad() {
        val retired = "previously-retired-profile"
        val seed = SessionStore(context)
        seed.save(BrowserSnapshot(retiredProfileIds = setOf(retired)))
        assertTrue("The owned fixture has an authenticated retirement", seed.awaitIdle())
        val original = sessionFile().readBytes()

        fun freshStore(name: String): Pair<SessionStore, File> {
            val root = File(directory, name).apply { mkdirs() }
            val file = File(root, "browser-session/session.bin")
            file.parentFile!!.mkdirs()
            file.writeBytes(original)
            val coldContext = object : ContextWrapper(context) {
                override fun getNoBackupFilesDir(): File = root
            }
            // This unique path has never been passed to SessionStore; no private worker reset.
            return SessionStore(coldContext) to file
        }

        val (cold, _) = freshStore("first-save")
        cold.save(BrowserSnapshot(settings = BrowserSettings(language = "th")))
        assertTrue("A first save merges existing authenticated authority", cold.awaitIdle())
        assertEquals(setOf(retired), cold.load().retiredProfileIds)
        assertEquals("th", cold.load().settings.language)

        val encoderEntered = CountDownLatch(1)
        val encoderRelease = CountDownLatch(1)
        val qualities = mapOf("https://example.com" to LocalQuality())
        val heldQuality = object : Map<String, LocalQuality> by qualities {
            override val entries: Set<Map.Entry<String, LocalQuality>> get() {
                encoderEntered.countDown()
                check(encoderRelease.await(5, TimeUnit.SECONDS)) { "The test did not release its owned encoder" }
                return qualities.entries
            }
        }
        try {
            cold.save(BrowserSnapshot(profiles = listOf(BrowserProfile(),
                BrowserProfile("pending-profile", siteQuality = heldQuality))))
            assertTrue("The earlier real encoder is in flight", encoderEntered.await(5, TimeUnit.SECONDS))
            cold.save(BrowserSnapshot(profileOperations = listOf(ProfileOperation(
                "must-not-be-authorized", "Malformed", ProfileOperationKind.DELETE, token = "invalid token"))))
        } finally { encoderRelease.countDown() }
        assertFalse("An earlier queued success cannot erase a later rejected write", cold.awaitIdle())
        cold.save(BrowserSnapshot(settings = BrowserSettings(language = "th")))
        assertTrue("A later valid write can recover in queue order", cold.awaitIdle())
        assertEquals("Rejected metadata cannot authorize a later deletion", setOf(retired), cold.load().retiredProfileIds)

        val (conflict, conflictFile) = freshStore("first-conflict")
        conflict.save(BrowserSnapshot(profiles = listOf(BrowserProfile(), BrowserProfile(retired))))
        assertFalse("A first save cannot restore a retired profile", conflict.awaitIdle())
        assertArrayEquals("Rejected reuse preserves the exact previous ciphertext", original, conflictFile.readBytes())

        val (coldConflict, coldConflictFile) = freshStore("rejected-cold-authority")
        val newProfile = "new-unrelated-profile"
        coldConflict.save(BrowserSnapshot(profiles = listOf(BrowserProfile(), BrowserProfile(retired)),
            retiredProfileIds = setOf(newProfile)))
        assertFalse("A cold proposal must validate against authenticated disk before reserving IDs", coldConflict.awaitIdle())
        assertArrayEquals(original, coldConflictFile.readBytes())
        assertNotNull("The actual rejected write remains signaled", coldConflict.storageError)
        coldConflict.save(BrowserSnapshot(profiles = listOf(BrowserProfile(), BrowserProfile(newProfile))))
        assertTrue("A rejected cold proposal cannot retire an unrelated legitimate profile", coldConflict.awaitIdle())
        assertEquals(setOf(retired), coldConflict.load().retiredProfileIds)
        assertTrue(coldConflict.load().profiles.any { it.id == newProfile })
        assertNotNull("A later success does not suppress the recorded genuine failure", coldConflict.storageError)

        val (corrupt, corruptFile) = freshStore("first-corrupt")
        val invalid = original.copyOf().apply { this[lastIndex] = (this[lastIndex].toInt() xor 1).toByte() }
        corruptFile.writeBytes(invalid)
        corrupt.save(BrowserSnapshot())
        assertFalse("A first save must authenticate the previous snapshot", corrupt.awaitIdle())
        assertFalse(corrupt.snapshotReadable)
        assertArrayEquals("Unreadable retirement authority is never overwritten", invalid, corruptFile.readBytes())
    }

    @Test fun consecutiveDeletesKeepBothOrderedDurableCheckpointsWithoutAStorageError() {
        val store = SessionStore(context)
        val first = "ordered-first"
        val second = "ordered-second"
        val kept = "ordered-kept"
        val profiles = listOf(BrowserProfile(), BrowserProfile(first), BrowserProfile(second),
            BrowserProfile(kept, lastTitle = "Unrelated metadata remains"))
        val initial = BrowserSnapshot(profiles = profiles,
            tabs = listOf(BrowserTab(id = "first-tab", profileId = first), BrowserTab(id = "second-tab", profileId = second)))
        store.save(initial)
        assertTrue(store.awaitIdle())
        val encoderEntered = CountDownLatch(1)
        val encoderRelease = CountDownLatch(1)
        val qualities = mapOf("https://example.com" to LocalQuality())
        val heldQuality = object : Map<String, LocalQuality> by qualities {
            override val entries: Set<Map.Entry<String, LocalQuality>> get() {
                encoderEntered.countDown()
                check(encoderRelease.await(5, TimeUnit.SECONDS)) { "The test did not release its owned encoder" }
                return qualities.entries
            }
        }
        val firstCheckpoint = java.util.concurrent.atomic.AtomicReference<Boolean>()
        val firstFlushed = CountDownLatch(1)
        val firstRead = java.util.concurrent.atomic.AtomicReference<BrowserSnapshot>()
        val firstReadDone = CountDownLatch(1)
        val deletionA = ProfileOperation(first, "First", ProfileOperationKind.DELETE, affectedTabIds = listOf("first-tab"))
        val deletionB = ProfileOperation(second, "Second", ProfileOperationKind.DELETE, affectedTabIds = listOf("second-tab"))
        try {
            store.save(initial.copy(profiles = profiles.map { if (it.id == kept) it.copy(siteQuality = heldQuality) else it }))
            assertTrue("The preceding real encoder holds the worker", encoderEntered.await(5, TimeUnit.SECONDS))
            store.save(initial.copy(profiles = profiles.filter { it.id != first },
                tabs = initial.tabs.filter { it.profileId != first }, profileOperations = listOf(deletionA)))
            store.flushAsync { firstCheckpoint.set(it); firstFlushed.countDown() }
            store.loadAsync { firstRead.set(it); firstReadDone.countDown() }
            store.save(initial.copy(profiles = profiles.filter { it.id !in setOf(first, second) },
                tabs = emptyList(), profileOperations = listOf(deletionA, deletionB)))
        } finally { encoderRelease.countDown() }
        assertTrue("Both writes and the ordered barriers finish", store.awaitIdle())
        assertTrue(firstFlushed.await(5, TimeUnit.SECONDS))
        assertTrue(firstReadDone.await(5, TimeUnit.SECONDS))
        assertEquals("The first deletion checkpoint is genuinely durable", true, firstCheckpoint.get())
        assertEquals(setOf(first), firstRead.get().retiredProfileIds)
        assertEquals(second, firstRead.get().tabs.single().profileId)
        val final = store.load()
        assertEquals(setOf(first, second), final.retiredProfileIds)
        assertEquals(setOf(DEFAULT_PROFILE, kept), final.profiles.map { it.id }.toSet())
        assertEquals("Unrelated metadata remains", final.profiles.single { it.id == kept }.lastTitle)
        assertNull("A later accepted deletion cannot turn an earlier owned write into a storage error", store.storageError)
    }

    @Test fun rejectedSavesCannotReplaceAnAcceptedRetirementCheckpoint() {
        // Exercise both admission paths while a real encrypted write holds the queue.
        // No read/flush barrier may be inserted between the accepted and rejected saves.
        listOf("malformed", "stale").forEach { rejection ->
            fun isolatedContext(name: String) = object : ContextWrapper(context) {
                override fun getNoBackupFilesDir(): File = File(directory, name).apply { mkdirs() }
            }
            val ownedContext = isolatedContext("queued-$rejection")
            val store = SessionStore(ownedContext)
            val victim = "queued-retirement-$rejection"
            val unrelated = "unrelated-$rejection"
            val kept = "kept-$rejection"
            val profiles = listOf(BrowserProfile(), BrowserProfile(victim),
                BrowserProfile(kept, lastTitle = "Unrelated metadata remains"))
            val initial = BrowserSnapshot(profiles = profiles,
                tabs = listOf(BrowserTab(id = "victim-tab", profileId = victim)))
            store.save(initial)
            assertTrue(store.awaitIdle())
            val encoderEntered = CountDownLatch(1)
            val encoderRelease = CountDownLatch(1)
            val qualities = mapOf("https://example.com" to LocalQuality())
            val heldQuality = object : Map<String, LocalQuality> by qualities {
                override val entries: Set<Map.Entry<String, LocalQuality>> get() {
                    encoderEntered.countDown()
                    check(encoderRelease.await(5, TimeUnit.SECONDS)) { "The test did not release its owned encoder" }
                    return qualities.entries
                }
            }
            val deletion = ProfileOperation(victim, "Deleted", ProfileOperationKind.DELETE,
                affectedTabIds = listOf("victim-tab"))
            val accepted = initial.copy(profiles = profiles.filter { it.id != victim },
                tabs = emptyList(), selectedTabId = null, profileOperations = listOf(deletion))
            try {
                store.save(initial.copy(profiles = profiles.map { if (it.id == kept) it.copy(siteQuality = heldQuality) else it }))
                assertTrue("The preceding real encoder holds the worker", encoderEntered.await(5, TimeUnit.SECONDS))
                store.save(accepted)
                if (rejection == "malformed") {
                    store.save(BrowserSnapshot(profileOperations = listOf(ProfileOperation(
                        unrelated, "Rejected", ProfileOperationKind.DELETE, token = "invalid token"))))
                } else {
                    store.save(initial.copy(retiredProfileIds = setOf(unrelated)))
                }
            } finally { encoderRelease.countDown() }
            assertFalse("The rejected save must still report its ordered failure", store.awaitIdle())
            assertNotNull(store.storageError)

            // A new directory/worker authenticates the bytes on disk, independent of accepted IDs in memory.
            val restoredContext = isolatedContext("restored-$rejection")
            val restoredFile = File(restoredContext.noBackupFilesDir, "browser-session/session.bin")
            restoredFile.parentFile!!.mkdirs()
            File(ownedContext.noBackupFilesDir, "browser-session/session.bin").copyTo(restoredFile)
            val restored = SessionStore(restoredContext).load()
            assertEquals("A rejected caller cannot discard the accepted deletion", setOf(victim), restored.retiredProfileIds)
            assertEquals(listOf(deletion), restored.profileOperations)
            assertTrue(restored.tabs.isEmpty())
            assertEquals(setOf(DEFAULT_PROFILE, kept), restored.profiles.map { it.id }.toSet())
            assertEquals("Unrelated metadata remains", restored.profiles.single { it.id == kept }.lastTitle)
            assertFalse("Rejected metadata grants no unrelated deletion authority", unrelated in restored.retiredProfileIds)

            store.save(accepted)
            assertTrue("A later valid write can recover in queue order", store.awaitIdle())
            assertNotNull("The genuine earlier failure stays visible", store.storageError)
        }
    }

    @Test fun malformedRetirementReferencesCannotHideBehindDiscardedTabUrls() {
        initializedWireStore()
        val template = readAuthenticatedSnapshot().toString()
        val retired = "retired-exact-profile"
        val sibling = "untouched-sibling-profile"
        val cases = listOf("retired-reference", "borrowed-history", "invalid-profile-array", "invalid-tab-array",
            "no-owner", "foreign-opener", "opener-cycle", "host-profile")
        cases.forEach { name ->
            val wire = JSONObject(template).put("retiredProfileIds", JSONArray().put(retired))
                .put("profiles", JSONArray().put(JSONObject().put("id", DEFAULT_PROFILE).put("name", "Default"))
                    .put(JSONObject().put("id", sibling).put("name", "Sibling")))
                .put("tabs", JSONArray().put(JSONObject().put("id", "owned-history")
                    .put("profileId", if (name == "retired-reference") retired else sibling)
                    .put("url", "javascript:discard_this_url")))
            if (name == "borrowed-history") wire.put("profileOperations", JSONArray().put(JSONObject()
                .put("profileId", retired).put("profileName", "Retired").put("token", "exact-delete-token")
                .put("kind", "DELETE").put("status", "PENDING_RESTART").put("nativeComplete", false)
                .put("affectedTabIds", JSONArray().put("owned-history"))))
            val tab = wire.getJSONArray("tabs").getJSONObject(0)
            if (name == "no-owner") tab.remove("profileId")
            if (name == "host-profile") wire.getJSONArray("profiles").getJSONObject(1).put("id", "host-private")
            if (name == "foreign-opener" || name == "opener-cycle") {
                tab.put("url", TEST_URL).put("openerTabId", "other")
                val other = JSONObject().put("id", "other").put("url", TEST_URL).put("profileId", DEFAULT_PROFILE)
                if (name == "opener-cycle") other.put("profileId", sibling).put("openerTabId", "owned-history")
                wire.getJSONArray("tabs").put(other)
            }
            if (name == "invalid-profile-array") wire.put("profiles", "invalid")
            if (name == "invalid-tab-array") wire.put("tabs", "invalid")
            writeAuthenticatedSchemaFixture(wire)
            val original = sessionFile().readBytes()
            val root = File(directory, name).apply { mkdirs() }
            val file = File(root, "browser-session/session.bin")
            file.parentFile!!.mkdirs()
            file.writeBytes(original)
            val isolated = object : ContextWrapper(context) {
                override fun getNoBackupFilesDir(): File = root
            }
            val store = SessionStore(isolated)
            assertTrue("$name cannot expose a normalized replacement snapshot", store.load().tabs.isEmpty())
            assertFalse("$name blocks native recovery before an engine can use it", store.snapshotReadable)
            assertArrayEquals("$name preserves the exact authenticated source", original, file.readBytes())
            store.save(BrowserSnapshot())
            assertFalse("$name cannot be silently overwritten", store.awaitIdle())
            assertArrayEquals(original, file.readBytes())
        }
    }

    @Test fun corruptCiphertextIsPreservedAndCannotBeSilentlyOverwritten() {
        val original = SessionStore(context)
        original.save(BrowserSnapshot(tabs = listOf(BrowserTab(id = "old-tab", url = TEST_URL))))
        assertTrue("Original ciphertext exists before tampering", original.awaitIdle())
        val file = File(directory, "browser-session/session.bin")
        assertTrue(file.exists())
        val corrupt = file.readBytes().apply { this[lastIndex] = (this[lastIndex].toInt() xor 1).toByte() }
        file.writeBytes(corrupt)
        val store = SessionStore(context)
        assertTrue(store.load().tabs.isEmpty())
        assertNotNull(store.storageError)
        assertFalse("Unreadable metadata cannot authorize a default SYSTEM route", store.snapshotReadable)
        store.save(BrowserSnapshot(tabs = listOf(BrowserTab(id = "replacement", url = TEST_URL))))
        assertFalse("Write protection must not claim a successful checkpoint", store.awaitIdle())
        assertArrayEquals("Corrupted ciphertext must be retained for diagnosis; do not silently erase the previous session", corrupt, file.readBytes())
    }

    @Test fun schemaThreeLabelsRetainedLocationAndExactOperationRoundTrip() {
        val store = SessionStore(context)
        val tab = BrowserTab(id = "labelled-tab", url = "$TEST_URL?current=one", title = "Website title",
            profileId = "labelled-profile", userTitle = "My independent tab", lastSelectedAt = 1234L)
        val profile = BrowserProfile("labelled-profile", "Named session", 0xFF55AA88,
            lastUrl = "$TEST_URL?retained=two", lastTitle = "Retained website title", lastUserTitle = "Retained label")
        val operation = ProfileOperation(profile.id, profile.name, ProfileOperationKind.CLEAR,
            token = "operation-roundtrip-token", status = ProfileOperationStatus.FINALIZING,
            nativeComplete = true, affectedTabIds = listOf(tab.id))
        val expected = BrowserSnapshot(tabs = listOf(tab), profiles = listOf(BrowserProfile(), profile),
            selectedTabId = tab.id, profileOperations = listOf(operation))
        store.save(expected)
        assertTrue("Schema three metadata reached an encrypted durable checkpoint", store.awaitIdle())

        val wire = readAuthenticatedSnapshot()
        assertEquals(3, wire.getInt("schema"))
        assertEquals("A completed clear never creates deletion authority", 0, wire.getJSONArray("retiredProfileIds").length())
        assertEquals(tab.userTitle, wire.getJSONArray("tabs").getJSONObject(0).getString("userTitle"))
        val retained = wire.getJSONArray("profiles").getJSONObject(1)
        assertEquals(profile.lastUrl, retained.getString("lastUrl"))
        assertEquals(profile.lastTitle, retained.getString("lastTitle"))
        assertEquals(profile.lastUserTitle, retained.getString("lastUserTitle"))
        val pending = wire.getJSONArray("profileOperations").getJSONObject(0)
        assertEquals(operation.profileId, pending.getString("profileId"))
        assertEquals(operation.profileName, pending.getString("profileName"))
        assertEquals(operation.token, pending.getString("token"))
        assertEquals("CLEAR", pending.getString("kind"))
        assertEquals("FINALIZING", pending.getString("status"))
        assertTrue(pending.getBoolean("nativeComplete"))
        assertEquals(listOf(tab.id), stringValues(pending.getJSONArray("affectedTabIds")))
        assertEquals("Production decoding preserves the complete schema three snapshot", expected, SessionStore(context).load())
        assertFalse("The user label is not plaintext on disk",
            sessionFile().readBytes().toString(Charsets.UTF_8).contains(requireNotNull(tab.userTitle)))
    }

    @Test fun moreThanThirtyTwoTabsAndFullscreenChoicesSurviveEncryptedRestoration() {
        // Metadata only: do not allocate 65 WebViews or native profiles to test persistence.
        val profiles = listOf(BrowserProfile()) + (0 until 65).map { index ->
            BrowserProfile("retained-profile-$index", "Retained account $index", 0xFF55AA88,
                lastUrl = "$TEST_URL?retained=$index", lastUserTitle = "Saved tab $index")
        }
        val tabs = (0 until 65).map { index ->
            BrowserTab(id = "retained-tab-$index", url = "$TEST_URL?retained=$index",
                profileId = profiles[index + 1].id, userTitle = "Saved tab $index",
                state = TabLifecycle.Unloaded, isGame = index % 2 == 0)
        }
        val original = BrowserSnapshot(tabs = tabs, profiles = profiles, selectedTabId = tabs.last().id,
            settings = BrowserSettings(language = "th", performanceMode = PerformanceMode.CUSTOM,
                customResidentCap = 1, network = NetworkSettings(NetworkMode.MANUAL_PROXY, "proxy.example", 8443)))
        FullscreenMode.entries.forEach { mode ->
            val expected = original.copy(settings = original.settings.copy(fullscreenMode = mode))
            val writer = SessionStore(context)
            writer.save(expected)
            assertTrue("The 65-tab snapshot and $mode choice reached the encrypted checkpoint", writer.awaitIdle())
            assertNull(writer.storageError)
            val reader = SessionStore(context)
            val actual = reader.load()
            assertTrue(reader.snapshotReadable)
            assertNull(reader.storageError)
            assertEquals("No fixed tab cap may truncate restored profile mappings", expected, actual)
            assertEquals(65, actual.tabs.size)
            assertEquals(tabs.map { it.id }, actual.tabs.map { it.id })
            assertEquals(tabs.map { it.profileId }, actual.tabs.map { it.profileId })
            assertFalse("Saved profile labels remain encrypted",
                sessionFile().readBytes().toString(Charsets.UTF_8).contains("Saved tab 64"))
        }

        // Older snapshots and unknown future preferences must ask again without losing accounts.
        for (saved in listOf<String?>(null, "FUTURE_FULLSCREEN_MODE")) {
            val wire = readAuthenticatedSnapshot()
            if (saved == null) wire.getJSONObject("settings").remove("fullscreenMode")
            else wire.getJSONObject("settings").put("fullscreenMode", saved)
            writeAuthenticatedSchemaFixture(wire)
            val reader = SessionStore(context)
            val actual = reader.load()
            assertTrue(reader.snapshotReadable)
            assertNull(reader.storageError)
            assertEquals("Missing or future fullscreen preferences select ASK only", original, actual)
        }
    }

    @Test fun legacyDeletionIntentMigratesWithRemovedReferencesInOneDurableSnapshot() {
        val store = initializedWireStore()
        store.saveWebViewState("legacy-retired-tab", Bundle().apply { putString("marker", "retired-history") })
        store.saveWebViewState("legacy-kept-tab", Bundle().apply { putString("marker", "kept-history") })
        assertTrue(store.awaitIdle())
        val keptHistory = sessionFile("tab-legacy-kept-tab.bin").readBytes()
        writeAuthenticatedSchemaFixture(legacySessionFixture())
        val legacy = sessionFile("profile-deletions.bin")
        writeAuthenticatedFixture(legacy, JSONArray(listOf("legacy-retired-profile")).toString())

        val loaded = store.load()
        assertTrue("A valid legacy intent remains readable", store.snapshotReadable)
        assertNull(store.storageError)
        assertEquals(listOf("legacy-kept-tab"), loaded.tabs.map { it.id })
        assertEquals(setOf(DEFAULT_PROFILE, "legacy-kept-profile"), loaded.profiles.map { it.id }.toSet())
        assertEquals("legacy-kept-tab", loaded.selectedTabId)
        val operation = loaded.profileOperations.single()
        assertEquals("legacy-retired-profile", operation.profileId)
        assertEquals("Legacy retired session", operation.profileName)
        assertEquals(ProfileOperationKind.DELETE, operation.kind)
        assertFalse("Migration does not claim native cleanup already completed", operation.nativeComplete)
        assertEquals(listOf("legacy-retired-tab"), operation.affectedTabIds)
        assertTrue("Migration allocates a real operation token", operation.token.isNotBlank())

        // Read the actual authenticated file immediately after load, without a later save/flush.
        // The returned migration must already have durable intent and removed references together.
        val durable = readAuthenticatedSnapshot()
        assertRetirementWire(durable, operation.token, setOf("legacy-retired-tab"))
        assertFalse("The legacy journal retires only after the combined snapshot is durable", legacy.exists())
        assertFalse(File(legacy.path + ".bak").exists())
        assertEquals(loaded, SessionStore(context).load())
        assertArrayEquals("Migrating one profile preserves the other profile's saved history",
            keptHistory, sessionFile("tab-legacy-kept-tab.bin").readBytes())
        assertEquals("kept-history", store.readWebViewState("legacy-kept-tab")?.getString("marker"))
    }

    @Test fun corruptLegacyDeletionIntentPreservesBothSourcesAndBlocksSaving() {
        assertLegacyIntentFailurePreservesSources(JSONArray(listOf("legacy-retired-profile")), corrupt = true)
    }

    @Test fun authenticatedMalformedLegacyDeletionIntentPreservesBothSourcesAndBlocksSaving() {
        assertLegacyIntentFailurePreservesSources(JSONArray().put(17), corrupt = false)
    }

    @Test fun schemaTwoRetirementNormalizesOldReferencesDurablyBeforeCleanup() {
        val store = initializedWireStore()
        val token = "schema-two-retirement-token"
        val pending = JSONObject().put("profileId", "legacy-retired-profile")
            .put("profileName", "Legacy retired session").put("token", token)
            .put("kind", "DELETE").put("status", "PENDING_RESTART")
            .put("nativeComplete", false).put("error", JSONObject.NULL)
            .put("affectedTabIds", JSONArray(listOf("already-closed-tab")))
        writeAuthenticatedSchemaFixture(legacySessionFixture().put("schema", 2)
            .put("profileOperations", JSONArray().put(pending)))
        val oldBytes = sessionFile().readBytes()

        val loaded = store.load()
        assertTrue(store.snapshotReadable)
        assertNull(store.storageError)
        assertEquals(listOf("legacy-kept-tab"), loaded.tabs.map { it.id })
        assertEquals(setOf(DEFAULT_PROFILE, "legacy-kept-profile"), loaded.profiles.map { it.id }.toSet())
        assertEquals("legacy-kept-tab", loaded.selectedTabId)
        val operation = loaded.profileOperations.single()
        assertEquals(token, operation.token)
        assertEquals(ProfileOperationStatus.PENDING_RESTART, operation.status)
        assertFalse("Storage normalization cannot acknowledge native deletion", operation.nativeComplete)
        assertEquals(setOf("already-closed-tab", "legacy-retired-tab"), operation.affectedTabIds.toSet())
        val durableBytes = sessionFile().readBytes()
        assertFalse("Schema two stale references are rewritten before load returns", oldBytes.contentEquals(durableBytes))
        assertRetirementWire(readAuthenticatedSnapshot(), token, operation.affectedTabIds.toSet())
        assertFalse("Schema two normalization needs no separate retirement file", sessionFile("profile-deletions.bin").exists())
        assertEquals(loaded, SessionStore(context).load())
        assertArrayEquals("The normalized durable snapshot is stable on the next read", durableBytes, sessionFile().readBytes())
    }

    @Test fun authenticatedMissingProfileIdIsPreservedForBlockedRecovery() {
        val store = initializedWireStore()
        val wire = legacySessionFixture()
        wire.getJSONArray("tabs").getJSONObject(0).put("profileId", "missing-profile")
        writeAuthenticatedSchemaFixture(wire)

        val loaded = store.load()
        assertTrue(store.snapshotReadable)
        assertNull(store.storageError)
        assertEquals("An explicit missing registry ID remains available for blocked recovery", "missing-profile",
            loaded.tabs.first { it.id == "legacy-retired-tab" }.profileId)
        assertEquals("The other tab keeps its own profile", "legacy-kept-profile",
            loaded.tabs.first { it.id == "legacy-kept-tab" }.profileId)
        assertFalse("Loading does not invent a registry row for the missing profile", loaded.profiles.any { it.id == "missing-profile" })
        val durableTabs = readAuthenticatedSnapshot().getJSONArray("tabs")
        assertEquals(2, durableTabs.length())
        assertEquals("missing-profile", durableTabs.getJSONObject(0).getString("profileId"))
        assertEquals("legacy-kept-profile", durableTabs.getJSONObject(1).getString("profileId"))
    }

    @Test fun onlyPreProfileLegacySessionsInheritDefault() {
        val store = initializedWireStore()
        val wire = legacySessionFixture().apply { remove("profiles") }
        val tabs = wire.getJSONArray("tabs")
        for (i in 0 until tabs.length()) tabs.getJSONObject(i).remove("profileId")
        writeAuthenticatedSchemaFixture(wire)

        val loaded = store.load()
        assertTrue(store.snapshotReadable)
        assertNull(store.storageError)
        assertEquals(listOf(DEFAULT_PROFILE, DEFAULT_PROFILE), loaded.tabs.map { it.profileId })
        val durableTabs = readAuthenticatedSnapshot().getJSONArray("tabs")
        assertEquals(2, durableTabs.length())
        for (i in 0 until durableTabs.length()) assertEquals(DEFAULT_PROFILE, durableTabs.getJSONObject(i).getString("profileId"))
    }

    @Test fun missingFieldInMixedLegacySessionBlocksDefaultFallbackAndPreservesOriginal() {
        val store = initializedWireStore()
        val wire = legacySessionFixture()
        wire.getJSONArray("tabs").getJSONObject(0).put("profileId", "missing-profile")
        wire.getJSONArray("tabs").getJSONObject(1).remove("profileId")
        writeAuthenticatedSchemaFixture(wire)
        val original = sessionFile().readBytes()

        assertTrue("Ambiguous profile ownership must not expose any tab", store.load().tabs.isEmpty())
        assertFalse(store.snapshotReadable)
        assertNotNull(store.storageError)
        store.save(BrowserSnapshot())
        assertFalse("A blocked load also blocks replacement", store.awaitIdle())
        assertArrayEquals(original, sessionFile().readBytes())
    }

    @Test fun tabStateIdentifiersCannotEscapeTheirPrivateDirectory() {
        val store = SessionStore(context)
        var rejected = false
        try { store.readWebViewState("../../outside") } catch (_: IllegalArgumentException) { rejected = true }
        assertTrue(rejected)
    }

    @Test fun malformedOrUnavailableSavedNetworkNeverBecomesSystemRouting() {
        for (network in listOf(
            NetworkSettings(NetworkMode.MANUAL_PROXY, "https://invalid-host/path", 8080),
            NetworkSettings(NetworkMode.MANUAL_PROXY, "proxy.example", 0),
            NetworkSettings(NetworkMode.UNAVAILABLE),
        )) {
            val store = SessionStore(context)
            store.save(BrowserSnapshot(settings = BrowserSettings(network = network)))
            assertTrue(store.awaitIdle())
            val restored = SessionStore(context).load().settings.network
            assertNotEquals("Invalid saved proxy must never choose SYSTEM silently", NetworkMode.SYSTEM, restored.mode)
            assertNotNull("Invalid configuration remains blocked by route validation", NetworkPolicy.validate(restored))
        }
    }

    @Test fun authenticatedVersionOneSchemaRejectsCoercedPortsAndUnknownModes() {
        val store = SessionStore(context)
        store.save(BrowserSnapshot()) // Creates the real Keystore key without exposing it.
        assertTrue(store.awaitIdle())
        fun manual(port: Any) = JSONObject().put("mode", "MANUAL_PROXY")
            .put("proxyHost", "proxy.example").put("proxyPort", port)
        val cases = listOf(
            "fractional port" to manual(8080.75),
            "overflowing port" to manual(4_294_975_376L),
            "string port" to manual("8080"),
            "non-string host" to manual(8080).put("proxyHost", 123),
            "unknown mode" to manual(8080).put("mode", "FUTURE_ROUTE_MODE"),
            "missing mode" to manual(8080).apply { remove("mode") },
            "non-object network field" to JSONObject.NULL,
        )
        for ((label, network) in cases) {
            writeAuthenticatedSchemaFixture(JSONObject().put("schema", 1)
                .put("settings", JSONObject().put("network", network)))
            val loaded = store.load()
            assertNull("$label is schema validation, not ciphertext corruption", store.storageError)
            assertEquals(label, NetworkMode.UNAVAILABLE, loaded.settings.network.mode)
            assertNotNull(label, NetworkPolicy.validate(loaded.settings.network))
        }
        writeAuthenticatedSchemaFixture(JSONObject().put("schema", 1).put("settings", JSONObject()))
        assertEquals("Old valid schema without network preserves system behavior", NetworkSettings(), store.load().settings.network)
    }

    private fun initializedWireStore(): SessionStore = SessionStore(context).also {
        it.save(BrowserSnapshot()) // Creates the real Keystore key without exposing it.
        assertTrue("The authenticated wire fixture has a durable initial snapshot", it.awaitIdle())
    }

    private fun legacySessionFixture(): JSONObject = JSONObject().put("schema", 1)
        .put("selected", "legacy-retired-tab")
        .put("profiles", JSONArray()
            .put(JSONObject().put("id", DEFAULT_PROFILE).put("name", "Default"))
            .put(JSONObject().put("id", "legacy-retired-profile").put("name", "Legacy retired session"))
            .put(JSONObject().put("id", "legacy-kept-profile").put("name", "Legacy kept session")))
        .put("tabs", JSONArray()
            .put(JSONObject().put("id", "legacy-retired-tab").put("profileId", "legacy-retired-profile")
                .put("url", "$TEST_URL?legacy=retired").put("title", "Retired tab").put("lastSelectedAt", 200L))
            .put(JSONObject().put("id", "legacy-kept-tab").put("profileId", "legacy-kept-profile")
                .put("url", "$TEST_URL?legacy=kept").put("title", "Kept tab").put("lastSelectedAt", 100L)))
        .put("settings", JSONObject().put("language", "th"))

    private fun assertRetirementWire(wire: JSONObject, token: String, affectedTabIds: Set<String>) {
        assertEquals(3, wire.getInt("schema"))
        assertEquals(setOf("legacy-retired-profile"), stringValues(wire.getJSONArray("retiredProfileIds")).toSet())
        assertEquals("legacy-kept-tab", wire.getString("selected"))
        val tabs = wire.getJSONArray("tabs")
        assertEquals(1, tabs.length())
        assertEquals("legacy-kept-tab", tabs.getJSONObject(0).getString("id"))
        assertEquals("legacy-kept-profile", tabs.getJSONObject(0).getString("profileId"))
        val profiles = wire.getJSONArray("profiles")
        assertEquals(setOf(DEFAULT_PROFILE, "legacy-kept-profile"),
            (0 until profiles.length()).map { profiles.getJSONObject(it).getString("id") }.toSet())
        val operations = wire.getJSONArray("profileOperations")
        assertEquals("One combined exact-profile retirement is durable", 1, operations.length())
        val operation = operations.getJSONObject(0)
        assertEquals("legacy-retired-profile", operation.getString("profileId"))
        assertEquals("Legacy retired session", operation.getString("profileName"))
        assertEquals(token, operation.getString("token"))
        assertEquals("DELETE", operation.getString("kind"))
        assertFalse(operation.getBoolean("nativeComplete"))
        assertEquals(affectedTabIds, stringValues(operation.getJSONArray("affectedTabIds")).toSet())
    }

    private fun assertLegacyIntentFailurePreservesSources(intent: JSONArray, corrupt: Boolean) {
        val store = initializedWireStore()
        writeAuthenticatedSchemaFixture(legacySessionFixture())
        val legacy = sessionFile("profile-deletions.bin")
        writeAuthenticatedFixture(legacy, intent.toString())
        if (corrupt) legacy.writeBytes(legacy.readBytes().apply { this[lastIndex] = (this[lastIndex].toInt() xor 1).toByte() })
        val originalSnapshot = sessionFile().readBytes()
        val originalIntent = legacy.readBytes()

        assertTrue("An unreadable intent must not expose partially migrated tabs", store.load().tabs.isEmpty())
        assertFalse("Unreadable cleanup intent blocks session loading", store.snapshotReadable)
        assertNotNull(store.storageError)
        assertArrayEquals("Failure preserves the original encrypted session", originalSnapshot, sessionFile().readBytes())
        assertArrayEquals("Failure preserves the original encrypted cleanup intent", originalIntent, legacy.readBytes())
        store.save(BrowserSnapshot(tabs = listOf(BrowserTab(id = "replacement-tab", url = TEST_URL))))
        assertFalse("Blocked saving cannot claim a durable checkpoint", store.awaitIdle())
        assertArrayEquals("A later save cannot overwrite the preserved session", originalSnapshot, sessionFile().readBytes())
        assertArrayEquals("A later save cannot retire the unreadable intent", originalIntent, legacy.readBytes())
    }

    private fun stringValues(array: JSONArray): List<String> = (0 until array.length()).map(array::getString)
    private fun sessionFile(name: String = "session.bin") = File(directory, "browser-session/$name")

    /** Authenticated test-owned wire-format fixtures, not a production decoder bypass or reflection. */
    private fun writeAuthenticatedSchemaFixture(json: JSONObject) = writeAuthenticatedFixture(sessionFile(), json.toString())

    private fun writeAuthenticatedFixture(file: File, text: String) {
        require(file.parentFile?.canonicalFile == sessionFile().parentFile?.canonicalFile)
        val keystore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val key = keystore.getKey("wut-browser-session-v1", null) as SecretKey
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(Cipher.ENCRYPT_MODE, key)
            updateAAD(file.name.toByteArray(Charsets.UTF_8))
        }
        assertEquals(12, cipher.iv.size)
        file.writeBytes(byteArrayOf(1) + cipher.iv + cipher.doFinal(text.toByteArray(Charsets.UTF_8)))
    }

    private fun readAuthenticatedSnapshot(): JSONObject {
        val file = sessionFile()
        val bytes = file.readBytes()
        assertTrue(bytes.size >= 1 + 12 + 16)
        assertEquals(1.toByte(), bytes[0])
        val keystore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val key = keystore.getKey("wut-browser-session-v1", null) as SecretKey
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(1, 13)))
            updateAAD(file.name.toByteArray(Charsets.UTF_8))
        }
        return JSONObject(cipher.doFinal(bytes, 13, bytes.size - 13).toString(Charsets.UTF_8))
    }
}
