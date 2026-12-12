package dev.wut.browser.data

import android.content.Context
import android.os.Bundle
import android.os.Parcel
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import dev.wut.browser.core.*
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONObject

/**
 * Encrypts app-owned tab metadata/history with an Android Keystore key. WebView owns cookies,
 * IndexedDB and caches in its app-private profile directories; this class does not encrypt them.
 * Files are excluded from Android backup to avoid restoring ciphertext without its Keystore key.
 */
class SessionStore(context: Context) {
    private val directory = File(context.noBackupFilesDir, "browser-session").apply { mkdirs() }
    private val lock = Any()
    @Volatile var storageError: String? = null
        private set
    private var writesBlocked = false

    fun load(): BrowserSnapshot = synchronized(lock) {
        val file = File(directory, "session.bin")
        if (!file.exists() && !File(file.path + ".bak").exists()) return@synchronized BrowserSnapshot()
        try {
            decodeSnapshot(JSONObject(readEncrypted(file).toString(Charsets.UTF_8)))
        } catch (_: Exception) {
            writesBlocked = true
            storageError = "Saved tabs could not be decrypted or read. Existing data has been preserved; session saving is paused."
            BrowserSnapshot()
        }
    }

    fun save(snapshot: BrowserSnapshot) = synchronized(lock) {
        if (writesBlocked) return@synchronized
        try { writeEncrypted(File(directory, "session.bin"), encodeSnapshot(snapshot).toString().toByteArray()) }
        catch (_: Exception) { storageError = "Session could not be saved securely. Previous saved data has been preserved." }
    }

    fun saveWebViewState(tabId: String, state: Bundle) = synchronized(lock) {
        if (writesBlocked) return@synchronized
        val parcel = Parcel.obtain()
        try {
            parcel.writeBundle(state)
            writeEncrypted(stateFile(tabId), parcel.marshall())
        } catch (_: Exception) { storageError = "Navigation history could not be saved securely." }
        finally { parcel.recycle() }
    }

    fun readWebViewState(tabId: String): Bundle? = synchronized(lock) {
        val file = stateFile(tabId)
        if (!file.exists() && !File(file.path + ".bak").exists()) return@synchronized null
        val parcel = Parcel.obtain()
        try {
            val bytes = readEncrypted(file)
            parcel.unmarshall(bytes, 0, bytes.size)
            parcel.setDataPosition(0)
            parcel.readBundle(javaClass.classLoader)
        } catch (_: Exception) {
            storageError = "A tab's saved navigation history could not be restored. Its last URL remains available."
            null
        } finally { parcel.recycle() }
    }

    fun deleteWebViewState(tabId: String) = synchronized(lock) { AtomicFile(stateFile(tabId)).delete() }

    fun pendingProfileDeletions(): Set<String> = synchronized(lock) {
        val file = File(directory, "profile-deletions.bin")
        if (!file.exists() && !File(file.path + ".bak").exists()) return@synchronized emptySet()
        try {
            val array = JSONArray(readEncrypted(file).toString(Charsets.UTF_8))
            (0 until array.length()).map { array.getString(it) }.toSet()
        } catch (_: Exception) {
            storageError = "Pending profile cleanup could not be restored. Existing profile files have been preserved."
            emptySet()
        }
    }

    fun setPendingProfileDeletions(ids: Set<String>) = synchronized(lock) {
        if (writesBlocked) return@synchronized
        try { writeEncrypted(File(directory, "profile-deletions.bin"), JSONArray(ids.toList()).toString().toByteArray()) }
        catch (_: Exception) { storageError = "Profile cleanup could not be saved securely." }
    }

    private fun stateFile(id: String): File {
        require(id.matches(Regex("[A-Za-z0-9_-]{1,120}"))) { "Invalid tab identifier" }
        return File(directory, "tab-$id.bin")
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build())
        }.generateKey()
    }

    private fun readEncrypted(file: File): ByteArray {
        val input = AtomicFile(file).openRead().use { stream ->
            require(file.length() <= MAX_BYTES) { "Saved file exceeds limit" }
            stream.readBytes()
        }
        require(input.size >= 1 + 12 + 16 && input[0] == 1.toByte()) { "Unknown encrypted format" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, input.copyOfRange(1, 13)))
        cipher.updateAAD(file.name.toByteArray(Charsets.UTF_8))
        return cipher.doFinal(input, 13, input.size - 13)
    }

    private fun writeEncrypted(file: File, plain: ByteArray) {
        require(plain.size < MAX_BYTES - 64) { "Saved state exceeds limit" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(file.name.toByteArray(Charsets.UTF_8))
        require(cipher.iv.size == 12)
        val encrypted = byteArrayOf(1) + cipher.iv + cipher.doFinal(plain)
        val atomic = AtomicFile(file)
        val stream = atomic.startWrite()
        try { stream.write(encrypted); atomic.finishWrite(stream) }
        catch (error: Exception) { atomic.failWrite(stream); throw error }
    }

    private fun encodeSnapshot(snapshot: BrowserSnapshot): JSONObject = JSONObject().apply {
        put("schema", 1)
        put("selected", snapshot.selectedTabId)
        put("tabs", JSONArray().apply { snapshot.tabs.forEach { tab -> put(JSONObject().apply {
            put("id", tab.id); put("url", tab.url); put("title", tab.title); put("profileId", tab.profileId)
            put("pinned", tab.pinned); put("keepAlive", tab.keepAlive); put("muted", tab.muted)
            put("lastSelectedAt", tab.lastSelectedAt)
        }) } })
        put("profiles", JSONArray().apply { snapshot.profiles.forEach { profile -> put(JSONObject().apply {
            put("id", profile.id); put("name", profile.name); put("colorArgb", profile.colorArgb)
        }) } })
        put("favorites", JSONArray().apply { snapshot.favorites.forEach { favorite -> put(JSONObject().apply {
            put("id", favorite.id); put("name", favorite.name); put("url", favorite.url)
        }) } })
        put("settings", JSONObject().apply {
            put("theme", snapshot.settings.theme); put("language", snapshot.settings.language)
            put("performanceMode", snapshot.settings.performanceMode.name)
            put("keepScreenOn", snapshot.settings.keepScreenOn); put("orientation", snapshot.settings.orientation)
            put("protectTabs", snapshot.settings.protectTabs); put("thirdPartyCookies", snapshot.settings.thirdPartyCookies)
        })
    }

    private fun decodeSnapshot(json: JSONObject): BrowserSnapshot {
        require(json.getInt("schema") == 1) { "Unknown session schema" }
        val tabs = json.optJSONArray("tabs") ?: JSONArray()
        val profiles = json.optJSONArray("profiles") ?: JSONArray()
        val favorites = json.optJSONArray("favorites") ?: JSONArray()
        val parsedProfiles = (0 until profiles.length()).map { index -> profiles.getJSONObject(index).let {
            BrowserProfile(it.getString("id"), it.getString("name"), it.optLong("colorArgb", 0xFF8576FF))
        } }.distinctBy { it.id }.toMutableList().apply {
            if (none { it.id == DEFAULT_PROFILE }) add(0, BrowserProfile())
        }
        val validProfiles = parsedProfiles.map { it.id }.toSet()
        val parsedTabs = (0 until tabs.length()).mapNotNull { index -> tabs.getJSONObject(index).let {
            val url = it.getString("url")
            val profile = it.optString("profileId", DEFAULT_PROFILE)
            if (!UrlPolicy.isAllowedNavigation(url) || profile !in validProfiles) null
            else BrowserTab(id = it.getString("id"), url = url, title = it.optString("title", "Tab"), profileId = profile,
                pinned = it.optBoolean("pinned"), keepAlive = it.optBoolean("keepAlive"), muted = it.optBoolean("muted"),
                lastSelectedAt = it.optLong("lastSelectedAt", 0), state = TabLifecycle.Unloaded)
        } }.distinctBy { it.id }
        val settings = json.optJSONObject("settings") ?: JSONObject()
        val mode = runCatching { PerformanceMode.valueOf(settings.optString("performanceMode", "BALANCED")) }.getOrDefault(PerformanceMode.BALANCED)
        return BrowserSnapshot(tabs = parsedTabs, profiles = parsedProfiles,
            favorites = (0 until favorites.length()).mapNotNull { index -> favorites.getJSONObject(index).let {
                val url = UrlPolicy.normalize(it.getString("url"))
                url?.let { safeUrl -> Favorite(it.getString("id"), it.getString("name"), safeUrl) }
            } }.distinctBy { it.id },
            settings = BrowserSettings(
                theme = settings.optString("theme", "dark").takeIf { it in setOf("dark", "light", "system") } ?: "dark",
                language = settings.optString("language", "system").takeIf { it in setOf("th", "en", "system") } ?: "system",
                performanceMode = mode, keepScreenOn = settings.optBoolean("keepScreenOn"),
                orientation = settings.optString("orientation", "auto").takeIf { it in setOf("auto", "portrait", "landscape") } ?: "auto",
                protectTabs = settings.optBoolean("protectTabs", true), thirdPartyCookies = settings.optBoolean("thirdPartyCookies")),
            selectedTabId = json.optString("selected").takeIf { selected -> parsedTabs.any { it.id == selected } }
                ?: parsedTabs.firstOrNull()?.id)
    }

    companion object {
        private const val KEY_ALIAS = "wut-browser-session-v1"
        private const val MAX_BYTES = 8 * 1024 * 1024
    }
}
