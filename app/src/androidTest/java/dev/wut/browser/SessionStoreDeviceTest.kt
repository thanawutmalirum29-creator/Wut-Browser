package dev.wut.browser

import android.content.Context
import android.content.ContextWrapper
import android.os.Bundle
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import dev.wut.browser.core.*
import dev.wut.browser.data.SessionStore
import java.io.File
import java.util.UUID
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
                customResidentCap = 3, reduceBrowserEffects = true, prefer60HzDisplay = true),
            selectedTabId = "test-tab",
        )
        store.save(snapshot)
        store.saveWebViewState("test-tab", Bundle().apply { putString("fixture-private", privateMarker) })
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
        assertEquals(privateMarker, restored.readWebViewState("test-tab")?.getString("fixture-private"))
        assertEquals(setOf("retired-profile"), restored.pendingProfileDeletions())
        File(directory, "browser-session").listFiles()!!.forEach { file ->
            assertFalse("${file.name} contains plaintext navigation data", file.readBytes().toString(Charsets.UTF_8).contains(privateMarker))
        }
        restored.deleteWebViewState("test-tab")
        assertNull(restored.readWebViewState("test-tab"))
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
        store.save(BrowserSnapshot(tabs = listOf(BrowserTab(id = "replacement", url = TEST_URL))))
        assertFalse("Write protection must not claim a successful checkpoint", store.awaitIdle())
        assertArrayEquals("Corrupted ciphertext must be retained for diagnosis; do not silently erase the previous session", corrupt, file.readBytes())
    }

    @Test fun tabStateIdentifiersCannotEscapeTheirPrivateDirectory() {
        val store = SessionStore(context)
        var rejected = false
        try { store.readWebViewState("../../outside") } catch (_: IllegalArgumentException) { rejected = true }
        assertTrue(rejected)
    }
}
