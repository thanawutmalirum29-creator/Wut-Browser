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
        val owned = try {
            snapshot.copy(tabs = snapshot.tabs.toList(), profiles = snapshot.profiles.toList(),
                workspaces = snapshot.workspaces.map { it.copy(profiles = it.profiles.toList()) },
                favorites = snapshot.favorites.toList(), profileOperations = snapshot.profileOperations.map { it.copy(affectedTabIds = it.affectedTabIds.toList()) },
                retiredProfileIds = snapshot.retiredProfileIds.toSet()).also { ProfileRetirements.recordedIds(it) }
        } catch (_: Exception) {
            // A rejection reports an ordered failure; it is not a replacement snapshot.
            // Keep any previously accepted retirement write ahead of this barrier.
            worker.read {
                worker.failedWrites.add("session")
                reportError("Session conflicts with a recorded profile retirement. Previous saved data has been preserved.")
            }
            return
        }
        worker.session(
            prepare = {
                // Cold submissions run on the worker, before they can reserve any new ID.
                if (!worker.retirementsLoaded && !worker.writesBlocked) readSnapshot()
                if (worker.writesBlocked) null else worker.retirements.capture(owned)
            },
            persist = { accepted ->
                if (!worker.writesBlocked) try {
                    val retained = worker.retirements.prepareWrite(accepted)
                    writeEncrypted(File(directory, "session.bin"), encodeSnapshot(retained).toString().toByteArray())
                    worker.retirements.written(retained)
                    worker.failedWrites.remove("session")
                }
                catch (_: Exception) { worker.failedWrites.add("session"); reportError("Session could not be saved securely. Previous saved data has been preserved.") }
            },
            reject = {
                worker.failedWrites.add("session")
                reportError("Session conflicts with a recorded profile retirement. Previous saved data has been preserved.")
            },
        )
    }

    // Keep Gecko state outside WebView's snapshot, database, and per-tab history files.
    // Use the same authenticated, serialized storage and never overwrite after a failed read.
    internal fun loadGecko(): String? = worker.call {
        val file = File(directory, "gecko-tabs.bin")
        if (exists(file)) readEncrypted(file).toString(Charsets.UTF_8) else null
    }

    internal fun saveGecko(value: String) = worker.write("gecko-tabs") {
        try {
            writeEncrypted(File(directory, "gecko-tabs.bin"), value.toByteArray())
            worker.failedWrites.remove("gecko-tabs")
        } catch (_: Exception) {
            worker.failedWrites.add("gecko-tabs")
            reportError("Could not save Gecko tabs / บันทึกแท็บ Gecko ไม่สำเร็จ")
        }
    }

    fun saveWebViewState(tabId: String, state: Bundle, profileId: String = DEFAULT_PROFILE) {
        require(validIdentifier(profileId) && !profileId.startsWith("host-"))
        val file = stateFile(tabId)
        // The identifiers are inside the authenticated record. Moving the encrypted
        // file or reassigning a tab cannot transfer its back/forward history.
        val owned = Bundle().apply {
            putString("wut.tab", tabId)
            putString("wut.profile", profileId)
            putBundle("wut.history", state.deepCopy())
        }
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
    fun readWebViewState(tabId: String, profileId: String? = null): Bundle? {
        val file = stateFile(tabId)
        return worker.call { readState(file, tabId, profileId) }
    }
    fun readWebViewStateAsync(tabId: String, profileId: String, callback: (Bundle?) -> Unit) {
        val file = stateFile(tabId)
        worker.read { val value = readState(file, tabId, profileId); main.post { callback(value) } }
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
                val retained = worker.retirements.prepareWrite(saved)
                writeEncrypted(File(directory, "session.bin"), encodeSnapshot(retained).toString().toByteArray())
                worker.retirements.written(retained)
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

    // Mirror only the latest committed snapshot while handing off to Android's installer.
    // Invalidate the old mirror before ANY session write (including profile retirement).
    private val updateMirror get() = File(directory, "install-backup.bin")
    internal fun checkpointForUpdate(nativeShell: Boolean = false) = worker.call {
        check(!worker.writesBlocked && worker.failedWrites.isEmpty())
        val session = File(directory, "session.bin")
        if (nativeShell) {
            // The worker serializes this read after every pending Gecko write. A native-only
            // install can legitimately have no WebView state. Never replace an unreadable file.
            check(worker.retirementsLoaded)
            val gecko = File(directory, "gecko-tabs.bin")
            if (exists(gecko)) readEncrypted(gecko)
            if (!exists(session) && !exists(updateMirror)) return@call
        }
        val data = checkNotNull(readForUpdate(session))
        decodeSnapshot(JSONObject(data.toString(Charsets.UTF_8)))
        writeEncrypted(updateMirror, data)
        check(readEncrypted(updateMirror).contentEquals(data))
        worker.installing = true
    }

    private fun readForUpdate(file: File): ByteArray? {
        if (!exists(updateMirror)) return if (exists(file)) readEncrypted(file) else null
        return try { readEncrypted(file) } catch (_: Exception) {
            // A separately authenticated snapshot can recover a torn write. An incompatible
            // schema or invalid profile operation still blocks the load normally.
            val recovered = readEncrypted(updateMirror)
            decodeSnapshot(JSONObject(recovered.toString(Charsets.UTF_8)))
            // Repair before a later save can invalidate the only good copy.
            writeEncrypted(file, recovered, repairing = true)
            check(readEncrypted(file).contentEquals(recovered))
            recovered
        }
    }

    private fun readSnapshot(): BrowserSnapshot {
        val file = File(directory, "session.bin")
        return try {
            val json = readForUpdate(file)?.let { JSONObject(it.toString(Charsets.UTF_8)) }
            val saved = json?.let(::decodeSnapshot) ?: BrowserSnapshot()
            val legacyFile = File(directory, "profile-deletions.bin")
            val hasLegacy = exists(legacyFile)
            val legacy = if (hasLegacy) readLegacyPendingDeletions(legacyFile) else emptySet()
            val migrated = ProfileRetirements.migrate(saved, legacy)
            if (hasLegacy || (json != null && json.getInt("schema") < 3) || migrated != saved) {
                check(!worker.writesBlocked) { "Session writes are blocked" }
                // Intent, removed references and permanent exact-ID retirement must be durable
                // together before the engine can call any native profile API.
                writeEncrypted(file, encodeSnapshot(migrated).toString().toByteArray())
                worker.failedWrites.remove("session")
                if (hasLegacy) {
                    AtomicFile(legacyFile).delete()
                    check(!exists(legacyFile)) { "Legacy cleanup journal could not be retired" }
                }
            }
            worker.retirements.restored(migrated.retiredProfileIds)
            worker.retirementsLoaded = true
            migrated
        }
        catch (_: Exception) {
            worker.writesBlocked = true
            reportError("Saved tabs or profile cleanup could not be read safely. Existing data has been preserved; session loading and saving are paused. / อ่านข้อมูลแท็บหรือรายการล้างโปรไฟล์อย่างปลอดภัยไม่ได้ จึงคงข้อมูลเดิมไว้และหยุดโหลดหรือบันทึกเซสชัน")
            BrowserSnapshot()
        }
    }
    private fun readState(file: File, tabId: String, profileId: String?): Bundle? {
        val parcel = Parcel.obtain()
        return try {
            if (!exists(file)) return null
            val bytes = readEncrypted(file)
            parcel.unmarshall(bytes, 0, bytes.size)
            parcel.setDataPosition(0)
            val record = parcel.readBundle(javaClass.classLoader) ?: return null
            if (record.containsKey("wut.history") || record.containsKey("wut.tab") || record.containsKey("wut.profile")) {
                require(record.getString("wut.tab") == tabId)
                require(profileId == null || record.getString("wut.profile") == profileId)
                requireNotNull(record.getBundle("wut.history"))
            } else {
                // The old format was keyed by exact tab ID. Require its durable owner
                // before allowing the engine to use it, then wrap on the next save.
                if (profileId != null) require(readSnapshot().tabs.singleOrNull { it.id == tabId }?.profileId == profileId)
                record
            }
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
        val file = File(directory, "direct-hosts.bin")
        val encoded = rows.toString().toByteArray()
        writeEncrypted(file, encoded)
        // AtomicFile can report a failed rename only in logcat on some releases.
        // Verify the staged grant is readable before spending a one-use QR.
        check(readEncrypted(file).contentEquals(encoded)) { "Pairing storage unavailable" }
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
    private fun writeEncrypted(file: File, plain: ByteArray, repairing: Boolean = false) {
        require(plain.size < MAX_BYTES - 64) { "Saved state exceeds limit" }
        check(directory.exists() || directory.mkdirs()) { "Session directory unavailable" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(file))
        cipher.updateAAD(file.name.toByteArray(Charsets.UTF_8))
        require(cipher.iv.size == 12)
        val encrypted = byteArrayOf(1) + cipher.iv + cipher.doFinal(plain)
        val snapshot = !repairing && file.name == "session.bin"
        if (snapshot && exists(updateMirror)) {
            AtomicFile(updateMirror).delete()
            check(!exists(updateMirror))
        }
        val atomic = AtomicFile(file)
        val stream = atomic.startWrite()
        try { stream.write(encrypted); atomic.finishWrite(stream) }
        catch (error: Exception) { atomic.failWrite(stream); throw error }
        if (snapshot && worker.installing) writeEncrypted(updateMirror, plain)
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
        put("schema", 3)
        // Shared with pre-queue capture: malformed operations must never become authority.
        put("retiredProfileIds", encodeRetiredProfileIds(snapshot))
        put("selected", snapshot.selectedTabId)
        put("workspaces", encodeWorkspaces(snapshot.workspaces))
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
            profile.sessionNumber?.let { put("sessionNumber", it) }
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
            put("smartMultiScreen", snapshot.settings.smartMultiScreen)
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
        require(schema in 1..3) { "Unknown session schema" }
        val tabs = if (schema >= 3) json.getJSONArray("tabs") else json.optJSONArray("tabs") ?: JSONArray()
        val profiles = if (schema >= 3) json.getJSONArray("profiles") else json.optJSONArray("profiles") ?: JSONArray()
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
        val retired = decodeRetiredProfileIds(json, schema, parsedOperations)
        val parsedProfiles = (0 until profiles.length()).map { index -> profiles.getJSONObject(index).let {
            val id = it.getString("id")
            require(validIdentifier(id)) { "Invalid profile identifier" }
            BrowserProfile(id, it.getString("name"), it.optLong("colorArgb", 0xFF8576FF),
                cloud = decodeCloud(it),
                sessionNumber = it.optInt("sessionNumber").takeIf { number -> number > 0 },
                gameId = optionalString(it, "gameId")?.also { game -> require(validIdentifier(game)) },
                instanceId = optionalString(it, "instanceId")?.also { instance -> require(validIdentifier(instance)) },
                siteQuality = if (it.has("cloud")) emptyMap() else decodeSites(it.optJSONObject("siteQuality")),
                lastUrl = optionalString(it, "lastUrl")?.let(UrlPolicy::normalize) ?: BLANK_PAGE,
                lastTitle = optionalString(it, "lastTitle")?.take(160) ?: "New tab",
                lastUserTitle = optionalString(it, "lastUserTitle")?.trim()?.take(160)?.takeIf(String::isNotEmpty))
        } }.also { require(it.distinctBy { profile -> profile.id }.size == it.size) { "Duplicate profile identifiers" } }.toMutableList().apply {
            if (none { it.id == DEFAULT_PROFILE }) add(0, BrowserProfile())
        }
        require(parsedProfiles.all { (it.gameId == null) == (it.instanceId == null) })
        val instances = parsedProfiles.mapNotNull { it.instanceId }
        require(instances.size == instances.toSet().size)
        val owners = parsedProfiles.associateBy { it.id }
        require(owners[DEFAULT_PROFILE]?.cloud == null)
        require((owners.keys + parsedOperations.map { it.profileId }).none { it.startsWith("host-") }) {
            "Native host storage cannot be owned by a browser profile"
        }
        val validProfiles = owners.keys
        require(parsedOperations.none { it.kind == ProfileOperationKind.CLEAR && it.profileId !in validProfiles }) { "Clear operation has no profile" }
        // Only unambiguous, pre-profile sessions may inherit the original store.
        val legacyDefault = schema == 1 && owners.keys == setOf(DEFAULT_PROFILE) &&
            (0 until tabs.length()).none { i -> tabs.getJSONObject(i).has("profileId") }
        val parsedTabs = (0 until tabs.length()).mapNotNull { index -> tabs.getJSONObject(index).let {
            val url = it.getString("url")
            val profile = if (!it.has("profileId") && legacyDefault) DEFAULT_PROFILE else it.opt("profileId") as? String
                ?: error("Invalid saved profile identifier")
            val id = it.getString("id")
            val opener = optionalString(it, "openerTabId")
            val target = decodeCloud(it)
            if (target != null) require(profile != DEFAULT_PROFILE && opener == null)
            require(owners[profile]?.cloud?.id == target?.id) { "Mismatched cloud profile" }
            require(validIdentifier(id) && validIdentifier(profile) && (opener == null || validIdentifier(opener))) { "Invalid tab/profile identifier" }
            // An invalid URL may be discarded below, but it cannot hide a conflicting raw
            // profile/history reference and thereby authorize native or history deletion.
            require(profile !in retired) { "Retired profile still has active references" }
            require(parsedOperations.none { it.profileId != profile && id in it.affectedTabIds }) {
                "Cleanup history identifier belongs to another profile"
            }
            // Preserve an explicit missing profile reference for a truthful blocked tab. Dropping
            // the last such tab would silently turn restoration into a fresh-session bootstrap.
            if (!UrlPolicy.isAllowedNavigation(url) && !(url == BLANK_PAGE && target == null)) null
            else BrowserTab(id = id, url = url, title = it.optString("title", "Tab"), profileId = profile, cloud = target,
                localOverride = if (target == null) decodeQuality(it.optJSONObject("localQuality")) else null,
                pinned = it.optBoolean("pinned"), keepAlive = it.optBoolean("keepAlive"), muted = it.optBoolean("muted", true),
                lastSelectedAt = it.optLong("lastSelectedAt", 0), state = TabLifecycle.Unloaded,
                isGame = it.optBoolean("isGame", isKnownGameUrl(url)), openerTabId = opener,
                userTitle = optionalString(it, "userTitle")?.trim()?.take(160)?.takeIf(String::isNotEmpty))
        } }.also { require(it.distinctBy { tab -> tab.id }.size == it.size) { "Duplicate tab identifiers" } }
        // Closed openers can be absent. An existing opener must belong to the same
        // engine store. A broken reference never authorizes joining another profile.
        val byTab = parsedTabs.associateBy { it.id }
        val verified = mutableSetOf<String>()
        for (row in parsedTabs) {
            val chain = mutableSetOf<String>()
            var current = row
            while (current.id !in verified) {
                require(chain.add(current.id)) { "Cyclic popup owner" }
                val parent = current.openerTabId?.let(byTab::get) ?: break
                require(parent.profileId == row.profileId && parent.cloud == null) { "Cross-profile popup owner" }
                current = parent
            }
            verified.addAll(chain)
        }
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
        // Older builds opened an unused first tab on their own. Hide only the
        // untouched legacy placeholder. Retain its profile and all site data.
        val restored = if (json.has("workspaces")) parsedTabs else parsedTabs.filterNot { tab ->
            tab.url == BLANK_PAGE && tab.title == "New tab" && tab.userTitle == null && tab.cloud == null &&
                tab.openerTabId == null && !tab.isGame && !tab.keepAlive && !tab.pinned && tab.localOverride == null &&
                !tab.muted && parsedTabs.none { it.openerTabId == tab.id } &&
                parsedProfiles.any { profile -> profile.id == tab.profileId &&
                    profile.id.matches(Regex("wut_[0-9a-f]{32}")) && profile.name in setOf("Session 1", "เซสชัน 1") &&
                    profile.lastUrl == BLANK_PAGE && profile.lastUserTitle == null && profile.gameId == null &&
                    profile.cloud == null && profile.siteQuality.isEmpty() }
        }
        val snapshot = BrowserSnapshot(tabs = restored, profiles = parsedProfiles,
            workspaces = decodeWorkspaces(json.optJSONArray("workspaces"), parsedProfiles.map { it.id }.toSet()),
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
                smartMultiScreen = settings.optBoolean("smartMultiScreen", true),
                protectTabs = settings.optBoolean("protectTabs", true), thirdPartyCookies = settings.optBoolean("thirdPartyCookies"),
                customResidentCap = settings.optInt("customResidentCap", 4).coerceIn(1, 16),
                reduceBrowserEffects = settings.optBoolean("reduceBrowserEffects"),
                prefer60HzDisplay = settings.optBoolean("prefer60HzDisplay"),
                fullscreenMode = FullscreenMode.entries.firstOrNull { it.name == settings.optString("fullscreenMode") }
                    ?: FullscreenMode.ASK,
                network = network),
            selectedTabId = json.optString("selected").takeIf { selected -> restored.any { it.id == selected } }
                ?: restored.firstOrNull()?.id, profileOperations = parsedOperations, retiredProfileIds = retired)
        if (schema >= 3) ProfileRetirements.recordedIds(snapshot)
        return snapshot
    }

    private fun optionalString(json: JSONObject, key: String): String? {
        if (!json.has(key) || json.isNull(key)) return null
        return json.get(key) as? String ?: error("Invalid $key value")
    }

    /** One serialized queue per app storage directory, without retaining an Activity/Context. */
    private class StorageWorker {
        var installing = false
        val retirements = ProfileRetirementLedger()
        @Volatile var retirementsLoaded = false // Set only after this worker authenticates its disk snapshot.
        @Volatile var storageError: String? = null
        @Volatile var writesBlocked = false
        val failedWrites: MutableSet<String> = ConcurrentHashMap.newKeySet()
        private val queueLock = Any()
        private val admissionLock = Any()
        private var coldAdmissions = 0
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
        /** Cold saves authenticate in order. Warm saves retain the existing coalescing epochs. */
        fun session(prepare: () -> BrowserSnapshot?, persist: (BrowserSnapshot) -> Unit, reject: () -> Unit) =
            synchronized(admissionLock) {
                if (!retirementsLoaded || coldAdmissions > 0) {
                    coldAdmissions++
                    read {
                        try {
                            val owned = try { prepare() } catch (_: Exception) { reject(); null }
                            owned?.let(persist)
                        } finally { synchronized(admissionLock) { coldAdmissions-- } }
                    }
                } else {
                    // No I/O in this section. A cold predecessor must finish before new callers
                    // can advance accepted authority; the writer itself uses committed authority.
                    val owned = try { prepare() } catch (_: Exception) { read(reject); null }
                    if (owned != null) write("session") { persist(owned) }
                }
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
        internal fun encodeRetiredProfileIds(snapshot: BrowserSnapshot): JSONArray =
            JSONArray(ProfileRetirements.recordedIds(snapshot).sorted())

        internal fun decodeRetiredProfileIds(json: JSONObject, schema: Int, operations: List<ProfileOperation>): Set<String> {
            require(schema in 1..3) { "Unknown session schema" }
            if (schema < 3) {
                require(!json.has("retiredProfileIds")) { "Retirement metadata requires its declared schema" }
                return emptySet()
            }
            val values = json.getJSONArray("retiredProfileIds")
            val ids = (0 until values.length()).map { index ->
                values.get(index) as? String ?: error("Invalid retired profile identifier")
            }
            require(ids.size == ids.toSet().size) { "Repeated retired profile identifier" }
            val retired = ids.toSet()
            ProfileRetirements.validateIds(retired)
            require(operations.filter { it.kind == ProfileOperationKind.DELETE }.all { it.profileId in retired }) {
                "Deletion intent lost its permanent retirement"
            }
            return retired
        }

        private const val KEY_ALIAS = "wut-browser-session-v1"
        private const val MAX_BYTES = 8 * 1024 * 1024
        private val workers = mutableMapOf<String, StorageWorker>()
        private val keyLock = Any()
        private val cachedKeys = mutableMapOf<String, SecretKey>()
    }
}
