package dev.wut.browser.data

import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Parcel
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import dev.wut.browser.core.*
import java.io.File
import java.security.KeyStore
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONObject

/**
 * App-owned history/metadata is AES-GCM encrypted. WebView owns its separate profile databases.
 * Saves are serialized/coalesced off the UI thread. Capture WebView.saveState on the UI thread,
 * then hand this store the owned Bundle snapshot. Reads have asynchronous UI-callback variants.
 */
class SessionStore(context: Context) {
    private val directory = File(context.noBackupFilesDir, "browser-session")
    private val worker = synchronized(workers) { workers.getOrPut(directory.absolutePath) { StorageWorker() } }
    private val main = Handler(Looper.getMainLooper())
    var onStorageError: ((String) -> Unit)? = null
    val storageError: String? get() = worker.storageError
    /** Read after load/loadAsync: a failed snapshot read must not be mistaken for new defaults. */
    val snapshotReadable: Boolean get() = !worker.writesBlocked

    /** Blocking compatibility API for instrumentation/worker callers. Prefer loadAsync in UI. */
    fun load(): BrowserSnapshot = worker.call { readSnapshot() }
    fun loadAsync(callback: (BrowserSnapshot) -> Unit) = worker.read {
        val value = readSnapshot()
        main.post { callback(value) }
    }

    fun save(snapshot: BrowserSnapshot) {
        val owned = snapshot.copy(tabs = snapshot.tabs.toList(), profiles = snapshot.profiles.toList(), favorites = snapshot.favorites.toList())
        worker.write("session") {
            if (worker.writesBlocked) return@write
            try { writeEncrypted(File(directory, "session.bin"), encodeSnapshot(owned).toString().toByteArray()); worker.failedWrites.remove("session") }
            catch (_: Exception) { worker.failedWrites.add("session"); reportError("Session could not be saved securely. Previous saved data has been preserved.") }
        }
    }

    fun saveWebViewState(tabId: String, state: Bundle) {
        val file = stateFile(tabId)
        val owned = state.deepCopy()
        worker.write("tab-$tabId") {
            if (worker.writesBlocked) return@write
            val parcel = Parcel.obtain()
            try {
                parcel.writeBundle(owned)
                writeEncrypted(file, parcel.marshall())
                worker.failedWrites.remove("tab-$tabId")
            } catch (_: Exception) { worker.failedWrites.add("tab-$tabId"); reportError("Navigation history could not be saved securely.") }
            finally { parcel.recycle() }
        }
    }

    /** Blocking compatibility API for tests/worker callers; engine restoration uses async. */
    fun readWebViewState(tabId: String): Bundle? {
        val file = stateFile(tabId)
        return worker.call { readState(file) }
    }
    fun readWebViewStateAsync(tabId: String, callback: (Bundle?) -> Unit) {
        val file = stateFile(tabId)
        worker.read { val value = readState(file); main.post { callback(value) } }
    }
    fun deleteWebViewState(tabId: String) {
        val file = stateFile(tabId)
        worker.write("tab-$tabId") {
            try {
                AtomicFile(file).delete()
                check(!exists(file)) { "Saved history was not deleted" }
                worker.failedWrites.remove("tab-$tabId")
            } catch (_: Exception) {
                worker.failedWrites.add("tab-$tabId")
                reportError("A closed tab's saved navigation history could not be removed.")
            }
        }
    }

    fun pendingProfileDeletions(): Set<String> = worker.call { readPendingDeletions() }
    fun pendingProfileDeletionsAsync(callback: (Set<String>) -> Unit) = worker.read {
        val value = readPendingDeletions()
        main.post { callback(value) }
    }
    fun setPendingProfileDeletions(ids: Set<String>) {
        val owned = ids.toSet()
        worker.write("profile-deletions") {
            if (worker.writesBlocked) return@write
            try { writeEncrypted(File(directory, "profile-deletions.bin"), JSONArray(owned.toList()).toString().toByteArray()); worker.failedWrites.remove("profile-deletions") }
            catch (_: Exception) { worker.failedWrites.add("profile-deletions"); reportError("Profile cleanup could not be saved securely.") }
        }
    }

    /** Await a durable checkpoint only off-main. A false result never means data is durable. */
    fun awaitIdle(timeoutMillis: Long = 5_000): Boolean {
        check(Looper.myLooper() != Looper.getMainLooper()) { "Use flushAsync for a UI checkpoint" }
        val latch = CountDownLatch(1)
        worker.read { latch.countDown() }
        return latch.await(timeoutMillis, TimeUnit.MILLISECONDS) && !worker.writesBlocked && worker.failedWrites.isEmpty()
    }

    /** Main-thread callback, no UI wait. Later writes cannot coalesce across this checkpoint. */
    fun flushAsync(timeoutMillis: Long = 3_000, onComplete: (Boolean) -> Unit) {
        require(timeoutMillis > 0)
        val completed = AtomicBoolean(false)
        val timeout = Runnable { if (completed.compareAndSet(false, true)) onComplete(false) }
        main.postDelayed(timeout, timeoutMillis)
        worker.read {
            val success = !worker.writesBlocked && worker.failedWrites.isEmpty()
            main.post {
                if (completed.compareAndSet(false, true)) { main.removeCallbacks(timeout); onComplete(success) }
            }
        }
    }

    private fun readSnapshot(): BrowserSnapshot {
        val file = File(directory, "session.bin")
        return try {
            if (!exists(file)) BrowserSnapshot()
            else decodeSnapshot(JSONObject(readEncrypted(file).toString(Charsets.UTF_8)))
        }
        catch (_: Exception) {
            worker.writesBlocked = true
            reportError("Saved tabs could not be decrypted or read. Existing data has been preserved; session saving is paused.")
            BrowserSnapshot()
        }
    }
    private fun readState(file: File): Bundle? {
        val parcel = Parcel.obtain()
        return try {
            if (!exists(file)) return null
            val bytes = readEncrypted(file)
            parcel.unmarshall(bytes, 0, bytes.size)
            parcel.setDataPosition(0)
            parcel.readBundle(javaClass.classLoader)
        } catch (_: Exception) {
            reportError("A tab's saved navigation history could not be restored. Its last URL remains available.")
            null
        } finally { parcel.recycle() }
    }
    private fun readPendingDeletions(): Set<String> {
        val file = File(directory, "profile-deletions.bin")
        return try {
            if (!exists(file)) return emptySet()
            val array = JSONArray(readEncrypted(file).toString(Charsets.UTF_8))
            (0 until array.length()).map { array.getString(it) }.toSet()
        } catch (_: Exception) {
            reportError("Pending profile cleanup could not be restored. Existing profile files have been preserved.")
            emptySet()
        }
    }
    private fun exists(file: File) = file.exists() || File(file.path + ".bak").exists()
    private fun reportError(message: String) {
        worker.storageError = message
        main.post { onStorageError?.invoke(message) }
    }
    private fun stateFile(id: String): File {
        require(id.matches(Regex("[A-Za-z0-9_-]{1,120}"))) { "Invalid tab identifier" }
        return File(directory, "tab-$id.bin")
    }
    private fun key(): SecretKey = synchronized(keyLock) {
        cachedKey?.let { return@synchronized it }
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(KEY_ALIAS, null) as? SecretKey
        val result = existing ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).setRandomizedEncryptionRequired(true).build())
        }.generateKey()
        cachedKey = result
        result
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
        check(directory.exists() || directory.mkdirs()) { "Session directory unavailable" }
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
            put("isGame", tab.isGame)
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
            put("customResidentCap", snapshot.settings.customResidentCap.coerceIn(1, 16))
            put("reduceBrowserEffects", snapshot.settings.reduceBrowserEffects)
            put("prefer60HzDisplay", snapshot.settings.prefer60HzDisplay)
            put("network", JSONObject().apply {
                put("mode", snapshot.settings.network.mode.name)
                put("proxyHost", snapshot.settings.network.proxyHost)
                put("proxyPort", snapshot.settings.network.proxyPort)
            })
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
                lastSelectedAt = it.optLong("lastSelectedAt", 0), state = TabLifecycle.Unloaded,
                isGame = it.optBoolean("isGame", isKnownGameUrl(url)))
        } }.distinctBy { it.id }
        val settings = json.optJSONObject("settings") ?: JSONObject()
        val mode = runCatching { PerformanceMode.valueOf(settings.optString("performanceMode", "AUTO")) }.getOrDefault(PerformanceMode.AUTO)
        val savedNetwork = settings.optJSONObject("network")
        // Old releases have no network field. Unknown/newer or malformed configurations must
        // never silently fall back to a different route and bypass the user's chosen proxy.
        val network = if (!settings.has("network")) NetworkSettings()
        else if (savedNetwork == null) NetworkSettings(mode = NetworkMode.UNAVAILABLE)
        else {
            val savedMode = runCatching { NetworkMode.valueOf(savedNetwork.getString("mode")) }.getOrDefault(NetworkMode.UNAVAILABLE)
            val savedHost = savedNetwork.opt("proxyHost") as? String
            val rawPort = savedNetwork.opt("proxyPort")
            // optInt coerces fractions/strings and can wrap large numbers; never let a malformed
            // port select a different valid proxy endpoint. Our schema writes an integer only.
            val savedPort = when (rawPort) {
                is Int -> rawPort.takeIf { it in 1..65535 }
                is Long -> rawPort.takeIf { it in 1L..65535L }?.toInt()
                else -> null
            }
            NetworkSettings(
                mode = if (savedMode == NetworkMode.MANUAL_PROXY && (savedHost == null || savedPort == null)) NetworkMode.UNAVAILABLE else savedMode,
                proxyHost = savedHost.orEmpty(),
                proxyPort = savedPort ?: 0,
            )
        }
        return BrowserSnapshot(tabs = parsedTabs, profiles = parsedProfiles,
            favorites = (0 until favorites.length()).mapNotNull { index -> favorites.getJSONObject(index).let {
                val url = UrlPolicy.normalize(it.getString("url"))
                url?.let { safeUrl -> Favorite(it.getString("id"), it.getString("name"), safeUrl) }
            } }.distinctBy { it.id },
            settings = BrowserSettings(
                theme = settings.optString("theme", "dark").takeIf { it in setOf("dark", "light", "system") } ?: "dark",
                language = settings.optString("language", "th").takeIf { it in setOf("th", "en", "system") } ?: "th",
                performanceMode = mode, keepScreenOn = settings.optBoolean("keepScreenOn"),
                orientation = settings.optString("orientation", "auto").takeIf { it in setOf("auto", "portrait", "landscape") } ?: "auto",
                protectTabs = settings.optBoolean("protectTabs", true), thirdPartyCookies = settings.optBoolean("thirdPartyCookies"),
                customResidentCap = settings.optInt("customResidentCap", 4).coerceIn(1, 16),
                reduceBrowserEffects = settings.optBoolean("reduceBrowserEffects"),
                prefer60HzDisplay = settings.optBoolean("prefer60HzDisplay"),
                network = network),
            selectedTabId = json.optString("selected").takeIf { selected -> parsedTabs.any { it.id == selected } }
                ?: parsedTabs.firstOrNull()?.id)
    }

    /** One serialized queue per app storage directory, without retaining an Activity/Context. */
    private class StorageWorker {
        @Volatile var storageError: String? = null
        @Volatile var writesBlocked = false
        val failedWrites: MutableSet<String> = ConcurrentHashMap.newKeySet()
        private val queueLock = Any()
        private val pending = linkedMapOf<String, () -> Unit>()
        private var draining = false
        private var epoch = 0L
        private var nextRead = 0L
        private val executor = ThreadPoolExecutor(1, 1, 30, TimeUnit.SECONDS, LinkedBlockingQueue<Runnable>()) { task ->
            Thread(task, "WutSessionStore").apply { isDaemon = true }
        }.apply { allowCoreThreadTimeOut(true) }

        fun write(key: String, action: () -> Unit) = synchronized(queueLock) {
            pending["$epoch:$key"] = action
            startDrain()
        }
        fun read(action: () -> Unit) = synchronized(queueLock) {
            pending["read-${nextRead++}"] = action
            epoch++ // Writes requested after this read/checkpoint cannot replace earlier writes.
            startDrain()
        }
        fun <T> call(action: () -> T): T {
            val result = CompletableFuture<T>()
            read { try { result.complete(action()) } catch (error: Exception) { result.completeExceptionally(error) } }
            return result.get()
        }
        private fun startDrain() {
            if (draining) return
            draining = true
            executor.execute {
                while (true) {
                    val action = synchronized(queueLock) {
                        val key = pending.keys.firstOrNull()
                        if (key == null) { draining = false; null } else pending.remove(key)
                    } ?: break
                    try { action() } catch (_: Exception) { storageError = "A secure storage operation could not complete." }
                }
            }
        }
    }
    companion object {
        private const val KEY_ALIAS = "wut-browser-session-v1"
        private const val MAX_BYTES = 8 * 1024 * 1024
        private val workers = mutableMapOf<String, StorageWorker>()
        private val keyLock = Any()
        private var cachedKey: SecretKey? = null
    }
}
