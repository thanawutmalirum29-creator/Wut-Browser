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
    /** Process coordination only; never a native profile name or an instruction to scan its files. */
    internal val coordinationKey: String get() = directory.absolutePath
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
        val owned = snapshot.copy(tabs = snapshot.tabs.toList(), profiles = snapshot.profiles.toList(),
            favorites = snapshot.favorites.toList(), profileOperations = snapshot.profileOperations.map { it.copy(affectedTabIds = it.affectedTabIds.toList()) })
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

    /** Compatibility accessors for older callers. Production operations live in the atomic snapshot. */
    fun pendingProfileDeletions(): Set<String> = worker.call { readSnapshot().profileOperations
        .filter { it.kind == ProfileOperationKind.DELETE }.map { it.profileId }.toSet() }
    fun pendingProfileDeletionsAsync(callback: (Set<String>) -> Unit) = worker.read {
        val value = readSnapshot().profileOperations.filter { it.kind == ProfileOperationKind.DELETE }.map { it.profileId }.toSet()
        main.post { callback(value) }
    }
    @Deprecated("Save profileOperations with the tab/profile snapshot; a separate deletion file is not atomic")
    fun setPendingProfileDeletions(ids: Set<String>) {
        val owned = ids.toSet()
        worker.read {
            if (worker.writesBlocked) return@read
            try {
                require(owned.all { validIdentifier(it) && it != DEFAULT_PROFILE })
                val current = readSnapshot()
                if (worker.writesBlocked) return@read
                val existing = current.profileOperations.associateBy { it.profileId }
                val operations = current.profileOperations.filter { it.kind != ProfileOperationKind.DELETE } + owned.map { id ->
                    existing[id]?.also { require(it.kind == ProfileOperationKind.DELETE) }
                        ?: ProfileOperation(id, current.profiles.firstOrNull { it.id == id }?.name ?: id,
                            ProfileOperationKind.DELETE, affectedTabIds = current.tabs.filter { it.profileId == id }.map { it.id })
                }
                val retired = operations.filter { it.kind == ProfileOperationKind.DELETE }.map { it.profileId }.toSet()
                val saved = current.copy(tabs = current.tabs.filter { it.profileId !in retired },
                    profiles = current.profiles.filter { it.id !in retired }, profileOperations = operations)
                writeEncrypted(File(directory, "session.bin"), encodeSnapshot(saved).toString().toByteArray())
                worker.failedWrites.remove("session")
            } catch (_: Exception) { worker.failedWrites.add("session"); reportError("Profile cleanup could not be saved securely.") }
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
            val json = if (exists(file)) JSONObject(readEncrypted(file).toString(Charsets.UTF_8)) else null
            val saved = json?.let(::decodeSnapshot) ?: BrowserSnapshot()
            val legacyFile = File(directory, "profile-deletions.bin")
            val hasLegacy = exists(legacyFile)
            val legacy = if (hasLegacy) readLegacyPendingDeletions(legacyFile) else emptySet()
            val operations = saved.profileOperations.toMutableList()
            legacy.forEach { id ->
                val existing = operations.firstOrNull { it.profileId == id }
                require(existing == null || existing.kind == ProfileOperationKind.DELETE) { "Conflicting profile operations" }
                if (existing == null) operations.add(ProfileOperation(id,
                    saved.profiles.firstOrNull { it.id == id }?.name ?: id, ProfileOperationKind.DELETE))
            }
            operations.indices.forEach { index ->
                val operation = operations[index]
                require(saved.tabs.none { it.id in operation.affectedTabIds && it.profileId != operation.profileId }) {
                    "Cleanup history identifier belongs to another profile"
                }
                operations[index] = operation.copy(affectedTabIds = (operation.affectedTabIds +
                    saved.tabs.filter { it.profileId == operation.profileId }.map { it.id }).distinct())
            }
            val retired = operations.filter { it.kind == ProfileOperationKind.DELETE }.map { it.profileId }.toSet()
            val remainingTabs = saved.tabs.filter { it.profileId !in retired }
            val migrated = saved.copy(tabs = remainingTabs, profiles = saved.profiles.filter { it.id !in retired },
                selectedTabId = saved.selectedTabId?.takeIf { id -> remainingTabs.any { it.id == id } }
                    ?: remainingTabs.firstOrNull()?.id, profileOperations = operations)
            val normalizedRetirements = remainingTabs != saved.tabs || migrated.profiles != saved.profiles ||
                migrated.selectedTabId != saved.selectedTabId || operations != saved.profileOperations
            if (hasLegacy || (json != null && json.getInt("schema") == 1) || normalizedRetirements) {
                check(!worker.writesBlocked) { "Session writes are blocked" }
                // The old queue remains authoritative until its intent AND the removed references
                // are in one durable snapshot. No native profile API is called by this migration.
                writeEncrypted(file, encodeSnapshot(migrated).toString().toByteArray())
                worker.failedWrites.remove("session")
                if (hasLegacy) {
                    AtomicFile(legacyFile).delete()
                    check(!exists(legacyFile)) { "Legacy cleanup journal could not be retired" }
                }
            }
            migrated
        }
        catch (_: Exception) {
            worker.writesBlocked = true
            reportError("Saved tabs or profile cleanup could not be read safely. Existing data has been preserved; session loading and saving are paused. / อ่านข้อมูลแท็บหรือรายการล้างโปรไฟล์อย่างปลอดภัยไม่ได้ จึงคงข้อมูลเดิมไว้และหยุดโหลดหรือบันทึกเซสชัน")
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
    private fun readLegacyPendingDeletions(file: File): Set<String> {
        val array = JSONArray(readEncrypted(file).toString(Charsets.UTF_8))
        return (0 until array.length()).map { index ->
            val id = array.get(index) as? String ?: error("Invalid legacy profile identifier")
            require(validIdentifier(id) && id != DEFAULT_PROFILE) { "Invalid legacy retirement" }
            id
        }.toSet()
    }
    private fun validIdentifier(id: String) = id.matches(Regex("[A-Za-z0-9_-]{1,120}"))
    private fun exists(file: File) = file.exists() || File(file.path + ".bak").exists()
    private fun reportError(message: String) {
        worker.storageError = message
        main.post { onStorageError?.invoke(message) }
    }
    private fun stateFile(id: String): File {
        require(id.matches(Regex("[A-Za-z0-9_-]{1,120}"))) { "Invalid tab identifier" }
        return File(directory, "tab-$id.bin")
    }
    // Direct machine capabilities are separate from exportable tab metadata.
    // Only the dedicated Host process owns this file. It is not part of exports
    // or client-side direct pairing. Bind ciphertext to the owner activation.
    internal fun hostCheckpoint(activation: String): JSONObject? = worker.call {
        val file = File(directory, "host-runtime.bin")
        if (!exists(file)) null else JSONObject(String(readEncrypted(file))).takeIf {
            it.getString("activation") == activation && it.getInt("schema") == 1
        }
    }

    internal fun saveHostCheckpoint(value: String?) = worker.call {
        val file = File(directory, "host-runtime.bin")
        if (value == null) AtomicFile(file).delete()
        else writeEncrypted(file, value.toByteArray())
    }

    private fun readHosts(): JSONArray {
        val file = File(directory, "direct-hosts.bin")
        return if (exists(file)) JSONArray(String(readEncrypted(file))) else JSONArray()
    }
    internal fun directHosts() = worker.call { DirectGrants(readHosts()) }

    internal fun editDirectHosts(edit: DirectGrants.() -> Unit) = worker.call {
        val rows = readHosts()
        DirectGrants(rows).edit()
        writeEncrypted(File(directory, "direct-hosts.bin"), rows.toString().toByteArray())
    }

    private fun key(file: File): SecretKey = synchronized(keyLock) {
        // The Host is a second process. It must never race the browser to
        // initialize its session key on the first boot.
        val alias = if (file.name == "host-runtime.bin") "wut-host-recovery-v1" else KEY_ALIAS
        cachedKeys[alias]?.let { return@synchronized it }
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(alias, null) as? SecretKey
        val result = existing ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).setRandomizedEncryptionRequired(true).build())
        }.generateKey()
        cachedKeys[alias] = result
        result
    }
    private fun readEncrypted(file: File): ByteArray {
        val input = AtomicFile(file).openRead().use { stream ->
            require(file.length() <= MAX_BYTES) { "Saved file exceeds limit" }
            stream.readBytes()
        }
        require(input.size >= 1 + 12 + 16 && input[0] == 1.toByte()) { "Unknown encrypted format" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(file), GCMParameterSpec(128, input.copyOfRange(1, 13)))
        cipher.updateAAD(file.name.toByteArray(Charsets.UTF_8))
        return cipher.doFinal(input, 13, input.size - 13)
    }
    private fun writeEncrypted(file: File, plain: ByteArray) {
        require(plain.size < MAX_BYTES - 64) { "Saved state exceeds limit" }
        check(directory.exists() || directory.mkdirs()) { "Session directory unavailable" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(file))
        cipher.updateAAD(file.name.toByteArray(Charsets.UTF_8))
        require(cipher.iv.size == 12)
        val encrypted = byteArrayOf(1) + cipher.iv + cipher.doFinal(plain)
        val atomic = AtomicFile(file)
        val stream = atomic.startWrite()
        try { stream.write(encrypted); atomic.finishWrite(stream) }
        catch (error: Exception) { atomic.failWrite(stream); throw error }
    }

    private fun encodeCloud(target: CloudTarget) = JSONObject().put("id", target.id).put("name", target.name)

    // Legacy records without this field remain local. Reject malformed cloud metadata,
    // since loading a previously remote URL locally would change the privacy boundary.
    private fun decodeCloud(record: JSONObject): CloudTarget? {
        if (!record.has("cloud")) return null
        val cloud = record.getJSONObject("cloud")
        return CloudTarget(cloud.get("id") as String, cloud.get("name") as String)
    }

    private fun encodeQuality(q: LocalQuality) = JSONObject().apply {
        put("preset", q.preset.name); put("height", q.height); put("fps", q.fps)
        put("reduceEffects", q.reduceEffects); put("saveData", q.saveData)
        put("reduceBackground", q.reduceBackground); put("muteBackground", q.muteBackground)
    }

    private fun decodeQuality(json: JSONObject?): LocalQuality? = json?.let {
        // Ignore an invalid optional preference without discarding session or profile data.
        runCatching {
            LocalQuality(LocalPreset.valueOf(it.getString("preset")), it.get("height") as Int, it.get("fps") as Int,
                it.get("reduceEffects") as Boolean, it.get("saveData") as Boolean,
                it.get("reduceBackground") as Boolean, it.get("muteBackground") as Boolean)
        }.getOrNull()
    }

    private fun decodeSites(json: JSONObject?): Map<String, LocalQuality> = buildMap {
        json?.keys()?.asSequence()?.forEach { origin ->
            if (UrlPolicy.origin(origin) == origin) decodeQuality(json.optJSONObject(origin))?.let { put(origin, it) }
        }
    }

    private fun encodeSnapshot(snapshot: BrowserSnapshot): JSONObject = JSONObject().apply {
        require(snapshot.profileOperations.distinctBy { it.profileId }.size == snapshot.profileOperations.size)
        require(snapshot.profileOperations.distinctBy { it.token }.size == snapshot.profileOperations.size)
        require(snapshot.tabs.distinctBy { it.id }.size == snapshot.tabs.size && snapshot.profiles.distinctBy { it.id }.size == snapshot.profiles.size)
        snapshot.profileOperations.forEach {
            require(validIdentifier(it.profileId) && validIdentifier(it.token))
            require(it.kind != ProfileOperationKind.DELETE || it.profileId != DEFAULT_PROFILE)
            require(it.affectedTabIds.all(::validIdentifier))
            require(snapshot.tabs.none { tab -> tab.id in it.affectedTabIds && tab.profileId != it.profileId }) { "Cleanup references another profile's history" }
        }
        val retired = snapshot.profileOperations.filter { it.kind == ProfileOperationKind.DELETE }.map { it.profileId }.toSet()
        require(snapshot.profiles.none { it.id in retired } && snapshot.tabs.none { it.profileId in retired }) { "Retired profile still has active references" }
        put("schema", 2)
        put("selected", snapshot.selectedTabId)
        put("tabs", JSONArray().apply { snapshot.tabs.forEach { tab -> put(JSONObject().apply {
            put("id", tab.id); put("url", tab.url); put("title", tab.title); put("profileId", tab.profileId)
            put("pinned", tab.pinned); put("keepAlive", tab.keepAlive); put("muted", tab.muted)
            put("isGame", tab.isGame)
            put("lastSelectedAt", tab.lastSelectedAt)
            put("userTitle", tab.userTitle ?: JSONObject.NULL)
            put("openerTabId", tab.openerTabId ?: JSONObject.NULL)
            tab.cloud?.let { put("cloud", encodeCloud(it)) }
            if (tab.cloud == null) tab.localOverride?.let { put("localQuality", encodeQuality(it)) }
        }) } })
        put("profiles", JSONArray().apply { snapshot.profiles.forEach { profile -> put(JSONObject().apply {
            put("id", profile.id); put("name", profile.name); put("colorArgb", profile.colorArgb)
            profile.gameId?.let { put("gameId", it) }
            profile.instanceId?.let { put("instanceId", it) }
            put("lastUrl", profile.lastUrl); put("lastTitle", profile.lastTitle)
            put("lastUserTitle", profile.lastUserTitle ?: JSONObject.NULL)
            profile.cloud?.let { put("cloud", encodeCloud(it)) }
            if (profile.cloud == null && profile.siteQuality.isNotEmpty()) put("siteQuality", JSONObject().apply {
                profile.siteQuality.forEach { (origin, quality) -> put(origin, encodeQuality(quality)) }
            })
        }) } })
        put("profileOperations", JSONArray().apply { snapshot.profileOperations.forEach { operation -> put(JSONObject().apply {
            put("profileId", operation.profileId); put("profileName", operation.profileName)
            put("token", operation.token); put("kind", operation.kind.name); put("status", operation.status.name)
            put("nativeComplete", operation.nativeComplete); put("error", operation.error ?: JSONObject.NULL)
            put("affectedTabIds", JSONArray(operation.affectedTabIds))
        }) } })
        put("favorites", JSONArray().apply { snapshot.favorites.forEach { favorite -> put(JSONObject().apply {
            put("id", favorite.id); put("name", favorite.name); put("url", favorite.url)
            put("group", favorite.group); put("icon", favorite.icon)
        }) } })
        put("settings", JSONObject().apply {
            put("theme", snapshot.settings.theme); put("language", snapshot.settings.language)
            put("performanceMode", snapshot.settings.performanceMode.name)
            put("localDefault", encodeQuality(snapshot.settings.localDefault))
            put("keepScreenOn", snapshot.settings.keepScreenOn); put("orientation", snapshot.settings.orientation)
            put("smartResources", snapshot.settings.smartResources)
            put("protectTabs", snapshot.settings.protectTabs); put("thirdPartyCookies", snapshot.settings.thirdPartyCookies)
            put("customResidentCap", snapshot.settings.customResidentCap.coerceIn(1, 16))
            put("reduceBrowserEffects", snapshot.settings.reduceBrowserEffects)
            put("prefer60HzDisplay", snapshot.settings.prefer60HzDisplay)
            put("fullscreenMode", snapshot.settings.fullscreenMode.name)
            put("network", JSONObject().apply {
                put("mode", snapshot.settings.network.mode.name)
                put("proxyHost", snapshot.settings.network.proxyHost)
                put("proxyPort", snapshot.settings.network.proxyPort)
            })
        })
    }

    private fun decodeSnapshot(json: JSONObject): BrowserSnapshot {
        val schema = json.getInt("schema")
        require(schema in 1..2) { "Unknown session schema" }
        val tabs = json.optJSONArray("tabs") ?: JSONArray()
        val profiles = json.optJSONArray("profiles") ?: JSONArray()
        val favorites = json.optJSONArray("favorites") ?: JSONArray()
        val operations = if (schema >= 2) json.getJSONArray("profileOperations") else JSONArray()
        val parsedOperations = (0 until operations.length()).map { index -> operations.getJSONObject(index).let {
            val profileId = it.getString("profileId")
            val token = it.getString("token")
            val kind = ProfileOperationKind.valueOf(it.getString("kind"))
            require(validIdentifier(profileId) && validIdentifier(token)) { "Invalid profile operation identifier" }
            require(kind != ProfileOperationKind.DELETE || profileId != DEFAULT_PROFILE) { "Default cannot be retired" }
            val affected = if (!it.has("affectedTabIds")) JSONArray() else it.getJSONArray("affectedTabIds")
            val affectedTabIds = (0 until affected.length()).map { index ->
                (affected.get(index) as? String)?.also { id -> require(validIdentifier(id)) } ?: error("Invalid affected tab identifier")
            }.distinct()
            ProfileOperation(profileId = profileId, profileName = it.getString("profileName").take(160),
                token = token, kind = kind, status = ProfileOperationStatus.valueOf(it.getString("status")),
                nativeComplete = it.get("nativeComplete") as? Boolean ?: error("Invalid completion state"),
                error = optionalString(it, "error")?.take(1000), affectedTabIds = affectedTabIds)
        } }
        require(parsedOperations.distinctBy { it.profileId }.size == parsedOperations.size) { "Conflicting profile operations" }
        require(parsedOperations.distinctBy { it.token }.size == parsedOperations.size) { "Conflicting operation tokens" }
        val parsedProfiles = (0 until profiles.length()).map { index -> profiles.getJSONObject(index).let {
            val id = it.getString("id")
            require(validIdentifier(id)) { "Invalid profile identifier" }
            BrowserProfile(id, it.getString("name"), it.optLong("colorArgb", 0xFF8576FF),
                cloud = decodeCloud(it),
                gameId = optionalString(it, "gameId")?.also { game -> require(validIdentifier(game)) },
                instanceId = optionalString(it, "instanceId")?.also { instance -> require(validIdentifier(instance)) },
                siteQuality = if (it.has("cloud")) emptyMap() else decodeSites(it.optJSONObject("siteQuality")),
                lastUrl = optionalString(it, "lastUrl")?.let(UrlPolicy::normalize) ?: WOLVESVILLE_URL,
                lastTitle = optionalString(it, "lastTitle")?.take(160) ?: "Wolvesville",
                lastUserTitle = optionalString(it, "lastUserTitle")?.trim()?.take(160)?.takeIf(String::isNotEmpty))
        } }.also { require(it.distinctBy { profile -> profile.id }.size == it.size) { "Duplicate profile identifiers" } }.toMutableList().apply {
            if (none { it.id == DEFAULT_PROFILE }) add(0, BrowserProfile())
        }
        require(parsedProfiles.all { (it.gameId == null) == (it.instanceId == null) })
        val instances = parsedProfiles.mapNotNull { it.instanceId }
        require(instances.size == instances.toSet().size)
        val owners = parsedProfiles.associateBy { it.id }
        require(owners[DEFAULT_PROFILE]?.cloud == null)
        val validProfiles = owners.keys
        require(parsedOperations.none { it.kind == ProfileOperationKind.CLEAR && it.profileId !in validProfiles }) { "Clear operation has no profile" }
        val parsedTabs = (0 until tabs.length()).mapNotNull { index -> tabs.getJSONObject(index).let {
            val url = it.getString("url")
            val profile = if (!it.has("profileId")) DEFAULT_PROFILE else it.get("profileId") as? String
                ?: error("Invalid saved profile identifier")
            val id = it.getString("id")
            val opener = optionalString(it, "openerTabId")
            val target = decodeCloud(it)
            if (target != null) require(profile != DEFAULT_PROFILE && opener == null)
            require(owners[profile]?.cloud?.id == target?.id) { "Mismatched cloud profile" }
            require(validIdentifier(id) && validIdentifier(profile) && (opener == null || validIdentifier(opener))) { "Invalid tab/profile identifier" }
            // Preserve an explicit missing profile reference for a truthful blocked tab. Dropping
            // the last such tab would silently turn restoration into a fresh-session bootstrap.
            if (!UrlPolicy.isAllowedNavigation(url) && !(url == "about:blank" && opener != null)) null
            else BrowserTab(id = id, url = url, title = it.optString("title", "Tab"), profileId = profile, cloud = target,
                localOverride = if (target == null) decodeQuality(it.optJSONObject("localQuality")) else null,
                pinned = it.optBoolean("pinned"), keepAlive = it.optBoolean("keepAlive"), muted = it.optBoolean("muted"),
                lastSelectedAt = it.optLong("lastSelectedAt", 0), state = TabLifecycle.Unloaded,
                isGame = it.optBoolean("isGame", isKnownGameUrl(url)), openerTabId = opener,
                userTitle = optionalString(it, "userTitle")?.trim()?.take(160)?.takeIf(String::isNotEmpty))
        } }.also { require(it.distinctBy { tab -> tab.id }.size == it.size) { "Duplicate tab identifiers" } }
        val cloudTabs = parsedTabs.filter { it.cloud != null }
        require(cloudTabs.distinctBy { it.profileId }.size == cloudTabs.size) { "Shared cloud profile" }
        // Older snapshots have no retained location. Seed it from their own top-level tabs,
        // without assigning a new profile or materializing any native profile.
        parsedProfiles.indices.forEach { index ->
            val profile = parsedProfiles[index]
            val wire = (0 until profiles.length()).map { profiles.getJSONObject(it) }.firstOrNull { it.getString("id") == profile.id }
            if (wire?.has("lastUrl") != true) parsedTabs.filter { it.profileId == profile.id && it.openerTabId == null }
                .maxByOrNull { it.lastSelectedAt }?.let { tab ->
                    parsedProfiles[index] = profile.copy(lastUrl = tab.url, lastTitle = tab.title, lastUserTitle = tab.userTitle)
                }
        }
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
                url?.let { safeUrl -> Favorite(it.getString("id"), it.getString("name"), safeUrl,
                    it.optString("group").take(48), it.optString("icon", "🎮").take(12)) }
            } }.distinctBy { it.id },
            settings = BrowserSettings(
                theme = settings.optString("theme", "dark").takeIf { it in setOf("dark", "light", "system") } ?: "dark",
                language = settings.optString("language", "th").takeIf { it in setOf("th", "en", "system") } ?: "th",
                localDefault = decodeQuality(settings.optJSONObject("localDefault")) ?: LocalQuality(),
                performanceMode = mode, keepScreenOn = settings.optBoolean("keepScreenOn"),
                orientation = settings.optString("orientation", "auto").takeIf { it in setOf("auto", "portrait", "landscape") } ?: "auto",
                smartResources = settings.optBoolean("smartResources", true),
                protectTabs = settings.optBoolean("protectTabs", true), thirdPartyCookies = settings.optBoolean("thirdPartyCookies"),
                customResidentCap = settings.optInt("customResidentCap", 4).coerceIn(1, 16),
                reduceBrowserEffects = settings.optBoolean("reduceBrowserEffects"),
                prefer60HzDisplay = settings.optBoolean("prefer60HzDisplay"),
                fullscreenMode = FullscreenMode.entries.firstOrNull { it.name == settings.optString("fullscreenMode") }
                    ?: FullscreenMode.ASK,
                network = network),
            selectedTabId = json.optString("selected").takeIf { selected -> parsedTabs.any { it.id == selected } }
                ?: parsedTabs.firstOrNull()?.id, profileOperations = parsedOperations)
    }

    private fun optionalString(json: JSONObject, key: String): String? {
        if (!json.has(key) || json.isNull(key)) return null
        return json.get(key) as? String ?: error("Invalid $key value")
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
        private val cachedKeys = mutableMapOf<String, SecretKey>()
    }
}
