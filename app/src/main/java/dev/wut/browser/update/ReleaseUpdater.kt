package dev.wut.browser.update

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.FileProvider
import dev.wut.browser.BuildConfig
import dev.wut.browser.core.NetworkMode
import dev.wut.browser.core.NetworkPolicy
import dev.wut.browser.core.NetworkSettings
import java.io.File
import java.io.FileOutputStream
import java.util.zip.ZipInputStream
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URI
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

data class ReleaseInfo(
    val tag: String,
    val releaseUrl: String,
    val notes: String,
    val full: UpdateAsset,
    val delta: ApkDelta?,
)

data class UpdateCheck(
    val currentVersion: String,
    val latest: ReleaseInfo?,
    val updateAvailable: Boolean,
)

@ConsistentCopyVisibility
data class VerifiedApk internal constructor(
    val file: File,
    val sha256: String,
    val versionName: String,
    val versionCode: Long,
)

/**
 * Opt-in GitHub updater. It never receives browser credentials or touches profile data.
 * Each instance captures one route: system routing or the selected administrator's HTTP proxy.
 * Manual proxy failures never fall back to a direct connection. TLS validation stays platform-owned.
 * A matching SHA-256 AND package AND current signer AND increasing versionCode are required.
 * Android's package installer performs its own final APK signature validation and asks the user.
 */
class ReleaseUpdater(context: Context, private val networkSettings: NetworkSettings = NetworkSettings()) : AutoCloseable {
    private val app = context.applicationContext
    private val updateDirectory = File(app.cacheDir, "updates")
    private val closed = AtomicBoolean(false)
    private val activeConnections = ConcurrentHashMap.newKeySet<HttpURLConnection>()

    /** Stops future/redirect requests immediately; disconnect work never blocks the UI caller. */
    override fun close() {
        if (!closed.compareAndSet(false, true)) return
        val connections = activeConnections.toList()
        CONNECTION_CLEANUP.execute {
            connections.forEach { connection ->
                runCatching { connection.disconnect() }
                activeConnections.remove(connection)
            }
        }
    }

    private fun ensureOpen() {
        if (closed.get()) throw IOException("Update operation was cancelled.")
    }

    private fun track(connection: HttpURLConnection) {
        activeConnections.add(connection)
        // Covers close() taking its snapshot just before this registration.
        if (closed.get()) {
            activeConnections.remove(connection)
            CONNECTION_CLEANUP.execute { runCatching { connection.disconnect() } }
            ensureOpen()
        }
    }

    /** Called only by the IO work which owns the connection. */
    private fun releaseConnection(connection: HttpURLConnection) {
        activeConnections.remove(connection)
        runCatching { connection.disconnect() }
    }

    suspend fun checkForUpdate(): UpdateCheck = withContext(Dispatchers.IO) {
        ensureOpen()
        val latest = try {
            parseRelease(JSONObject(fetchJson("$API/releases/latest")))
        } catch (e: HttpFailure) {
            if (e.status != 404) throw e
            null
        }
        ensureOpen()
        UpdateCheck(BuildConfig.VERSION_NAME, latest,
            latest != null && compareVersions(latest.tag, BuildConfig.VERSION_NAME) > 0)
    }

    /** Show what remains after a disconnect. The server can still require a restart. */
    fun cachedBytes(asset: UpdateAsset): Long =
        File(updateDirectory, "${asset.sha256}.part").length().takeIf { it in 1..asset.size } ?: 0

    suspend fun downloadAndVerify(
        release: ReleaseInfo,
        fullConfirmed: Boolean = false,
        onProgress: (downloaded: Long, total: Long) -> Unit = { _, _ -> },
    ): VerifiedApk = withContext(Dispatchers.IO) {
        ensureOpen()
        val delta = if (fullConfirmed) null else requireNotNull(release.delta) { "Confirm full download first" }
        val asset = delta?.asset ?: release.full
        val expectedHash = asset.sha256
        require(asset.size in 1..MAX_APK_BYTES && expectedHash.matches(Regex("[0-9a-f]{64}")))
        require(isRepositoryAssetUrl(asset.url))
        updateDirectory.mkdirs()
        DOWNLOAD.withLock {
            ensureOpen()
            staged()?.takeIf { it.versionName == release.tag.drop(1) }?.let { return@withLock it }
            val part = File(updateDirectory, "$expectedHash.part")
            val unpacked = File(updateDirectory, "$expectedHash.unpack")
            // A background patch must not discard a user-confirmed full download (or the reverse).
            val resumable = setOfNotNull(release.full.sha256, release.delta?.asset?.sha256)
            updateDirectory.listFiles()?.filter { it.extension == "unpack" ||
                (it.extension == "part" && it.nameWithoutExtension !in resumable) }?.forEach { it.delete() }
            if (part.length() > asset.size) require(part.delete())
            val required = asset.size - part.length() + (delta?.targetSize ?: 0L)
            if (updateDirectory.usableSpace < required) throw InsufficientStorage()
            if (part.length() < asset.size) {
                val offset = part.length()
                val connection = openConnection(asset.url, api = false, offset = offset)
                try {
                    val append = resume(connection.responseCode, connection.getHeaderField("Content-Range"),
                        offset, asset.size)
                    var received = if (append) offset else 0L
                    val length = connection.contentLengthLong
                    require(length < 0 || length == asset.size - received) { "Unexpected download size" }
                    connection.inputStream.use { input ->
                        FileOutputStream(part, append).use { out ->
                            val buffer = ByteArray(65536)
                            while (true) {
                                currentCoroutineContext().ensureActive()
                                ensureOpen()
                                val n = input.read(buffer)
                                if (n < 0) break
                                received += n
                                require(received <= asset.size) { "Overlong download" }
                                out.write(buffer, 0, n)
                                onProgress(received, asset.size)
                            }
                            out.fd.sync()
                        }
                    }
                    require(received == asset.size) { "Incomplete download. Tap to resume." }
                } finally { releaseConnection(connection) }
            }
            val job = currentCoroutineContext()
            try {
                val source = if (delta != null) {
                    delta.applyTo(File(app.applicationInfo.sourceDir), part, unpacked) {
                        job.ensureActive()
                        ensureOpen()
                    }
                    unpacked
                } else {
                    require(hashFile(part) == expectedHash) { "Download checksum mismatch" }
                    if (asset.name.endsWith(".apk.zip")) {
                        extractSingle(part, unpacked, asset.name.removeSuffix(".zip"))
                        unpacked
                    } else part
                }
                ensureOpen()
                val info = verifyPackage(source)
                require(info.versionName == release.tag.drop(1)) { "Unexpected package version" }
                require(delta == null || versionCode(info) == delta.targetCode)
                val digest = hashFile(source)
                require(delta == null || digest == delta.targetSha256)
                val destination = File(updateDirectory, "$digest.apk")
                require(source.renameTo(destination)) { "Cannot retain verified APK" }
                val verified = VerifiedApk(destination, digest, checkNotNull(info.versionName), versionCode(info))
                UpdateJobs.preferences(app).edit().putString("apk", digest).putString("channel", "stable")
                    .putString("version", verified.versionName).putLong("code", verified.versionCode).apply()
                updateDirectory.listFiles()?.filter { it.extension in setOf("apk", "part") && it != destination }
                    ?.forEach { it.delete() }
                verified
            } finally {
                // Keep a complete transfer if leaving the screen interrupted local assembly.
                if (!closed.get() && job[kotlinx.coroutines.Job]?.isActive != false) part.delete()
                unpacked.delete()
            }
        }
    }

    suspend fun staged(): VerifiedApk? = withContext(Dispatchers.IO) {
        val prefs = UpdateJobs.preferences(app)
        val hash = prefs.getString("apk", null)?.takeIf { it.matches(Regex("[0-9a-f]{64}")) }
            ?: return@withContext null
        val file = File(updateDirectory, "$hash.apk")
        val code = prefs.getLong("code", -1)
        if (code <= BuildConfig.VERSION_CODE || prefs.getString("channel", null) != "stable") {
            file.delete()
            return@withContext null
        }
        if (!file.isFile || hashFile(file) != hash) return@withContext null
        val info = runCatching { verifyPackage(file) }.getOrNull() ?: return@withContext null
        if (versionCode(info) != code || info.versionName != prefs.getString("version", null)) return@withContext null
        VerifiedApk(file, hash, info.versionName.orEmpty(), versionCode(info))
    }

    internal suspend fun updateProfile() = withContext(Dispatchers.IO) {
        val conn = openConnection("https://github.com/$REPOSITORY/releases/latest/download/wut-update.json", false)
        try {
            require(conn.responseCode == 200)
            val text = conn.inputStream.use { it.readBytesBounded(32768, ::ensureOpen).toString(Charsets.UTF_8) }
            StreamProfile.apply(app, text)
        } finally { releaseConnection(conn) }
    }

    private fun hashFile(file: File) = digestFile(file, ::ensureOpen)

    /** Recheck cached content before exposing its URI to the platform installer. */
    suspend fun installIntent(apk: VerifiedApk): Intent = withContext(Dispatchers.IO) {
        require(apk.file.canonicalFile.parentFile == updateDirectory.canonicalFile) { "Unexpected APK path" }
        val actualHash = hashFile(apk.file)
        require(actualHash == apk.sha256) { "Cached APK changed after verification" }
        verifyPackage(apk.file)
        val uri = FileProvider.getUriForFile(app, "${app.packageName}.files", apk.file)
        Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }

    @Suppress("DEPRECATION")
    private fun verifyPackage(file: File): PackageInfo {
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val installed = app.packageManager.getPackageInfo(app.packageName, flags)
        val archive = requireNotNull(app.packageManager.getPackageArchiveInfo(file.absolutePath, flags)) {
            "The downloaded file is not a readable signed Android package"
        }
        require(archive.packageName == app.packageName && archive.packageName == PACKAGE_NAME) {
            "APK package name mismatch"
        }
        require(versionCode(archive) > versionCode(installed)) { "The APK must be newer than the installed app" }
        val installedSigners = signerDigests(installed)
        val archiveSigners = signerDigests(archive)
        require(installedSigners.isNotEmpty() && installedSigners == archiveSigners) {
            "APK signing certificate does not match this installation. Update rejected."
        }
        return archive
    }

    @Suppress("DEPRECATION")
    private fun signerDigests(info: PackageInfo): Set<String> {
        val signatures = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
        return signatures?.map { MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).hex() }?.toSet().orEmpty()
    }

    @Suppress("DEPRECATION")
    private fun versionCode(info: PackageInfo): Long = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

    private fun parseRelease(json: JSONObject): ReleaseInfo? {
        val tag = stableTag(json) ?: return null
        val assets = json.optJSONArray("assets") ?: return null
        val abis = Build.SUPPORTED_ABIS.toList()
        val full = selectAsset(assets, tag, abis) ?: return null
        val page = "https://github.com/$REPOSITORY/releases/tag/$tag"
        if (json.optString("html_url") != page) return null
        val delta = if (compareVersions(tag, BuildConfig.VERSION_NAME) > 0) {
            try {
                findDelta(tag, assets, full, abis)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                // The full asset remains a separate, user-confirmed option. Never fetch it here.
                ensureOpen()
                null
            }
        } else null
        return ReleaseInfo(tag, page, json.optString("body"), full, delta)
    }

    private fun findDelta(tag: String, assets: JSONArray, full: UpdateAsset, abis: List<String>): ApkDelta? {
        val receipt = UpdateAsset.find(assets, tag, "android-delta.json") ?: return null
        require(receipt.size <= 32768)
        val connection = openConnection(receipt.url, api = false)
        val bytes = try {
            require(connection.responseCode == 200)
            connection.inputStream.use { it.readBytesBounded(32768, ::ensureOpen) }
        } finally { releaseConnection(connection) }
        require(bytes.size.toLong() == receipt.size &&
            MessageDigest.getInstance("SHA-256").digest(bytes).hex() == receipt.sha256)
        val manifest = StreamProfile.verifiedPayload(bytes.toString(Charsets.UTF_8))
        return ApkDelta.select(manifest, assets, tag, full.size, abis,
            BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE) { hashFile(File(app.applicationInfo.sourceDir)) }
    }

    private fun fetchJson(url: String): String {
        ensureOpen()
        val connection = openConnection(url, api = true)
        return try {
            connection.inputStream.use { stream ->
                val bytes = stream.readBytesBounded(MAX_JSON_BYTES, ::ensureOpen)
                ensureOpen()
                bytes.toString(Charsets.UTF_8)
            }
        } finally { releaseConnection(connection) }
    }

    private fun openConnection(initial: String, api: Boolean, offset: Long = 0): HttpURLConnection {
        ensureOpen()
        require(NetworkPolicy.validate(networkSettings) == null) { "Network configuration is unavailable. Review Network mode before checking updates." }
        val selectedProxy = when (networkSettings.mode) {
            NetworkMode.SYSTEM -> null
            NetworkMode.MANUAL_PROXY -> Proxy(Proxy.Type.HTTP,
                InetSocketAddress.createUnresolved(NetworkPolicy.normalize(networkSettings).proxyHost, networkSettings.proxyPort))
            NetworkMode.UNAVAILABLE -> throw IOException("Network configuration is unavailable")
        }
        var current = initial
        repeat(6) {
            ensureOpen()
            val uri = URI(current)
            require(uri.scheme == "https" && uri.userInfo == null && uri.port in listOf(-1, 443)) { "Unsafe update URL" }
            val allowed = if (api) uri.host == "api.github.com" else uri.host in ASSET_HOSTS
            require(allowed) { "Update redirect host is not allowed" }
            val url = uri.toURL()
            val connection = (if (selectedProxy == null) url.openConnection() else url.openConnection(selectedProxy)) as HttpURLConnection
            track(connection)
            try {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 15_000
                connection.readTimeout = 30_000
                connection.setRequestProperty("User-Agent", "Wut-Browser/${BuildConfig.VERSION_NAME}")
                connection.setRequestProperty("Accept", if (api) "application/vnd.github+json" else "application/octet-stream")
                if (!api) connection.setRequestProperty("Accept-Encoding", "identity")
                if (offset > 0) connection.setRequestProperty("Range", "bytes=$offset-")
                if (api) connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
                ensureOpen()
                val status = connection.responseCode
                ensureOpen()
                if (status in listOf(301, 302, 303, 307, 308)) {
                    val next = connection.getHeaderField("Location")
                    releaseConnection(connection)
                    require(!next.isNullOrBlank()) { "Missing update redirect URL" }
                    current = uri.resolve(next).toString()
                } else {
                    if (status !in 200..299) throw HttpFailure(status)
                    return connection
                }
            } catch (error: Exception) {
                releaseConnection(connection)
                throw error
            }
        }
        throw IOException("Too many update redirects")
    }

    private class HttpFailure(val status: Int) : IOException("GitHub update request failed (HTTP $status)")

    companion object {
        private val DOWNLOAD = Mutex()

        internal fun isNewerStable(tag: String, current: String) =
            STABLE.matches(tag) && compareVersions(tag, current) > 0

        internal fun stableTag(release: JSONObject): String? {
            if (release.optBoolean("draft", true) || release.optBoolean("prerelease", true)) return null
            return release.optString("tag_name").takeIf { STABLE.matches(it) }
        }

        internal fun selectAsset(assets: JSONArray, tag: String, abis: List<String>): UpdateAsset? {
            val base = "wut-browser-${tag.drop(1)}"
            return abis.firstNotNullOfOrNull { UpdateAsset.find(assets, tag, "$base-$it.apk.zip") }
                ?: UpdateAsset.find(assets, tag, "$base.apk")
        }

        internal fun resume(status: Int, range: String?, offset: Long, size: Long): Boolean {
            if (status == 200) return false
            require(status == 206 && offset in 1 until size && range == "bytes $offset-${size - 1}/$size") {
                "Invalid resume range"
            }
            return true
        }

        internal fun extractSingle(source: File, output: File, expected: String) {
            ZipInputStream(source.inputStream().buffered()).use { zip ->
                require(zip.nextEntry?.name == expected && '/' !in expected && '\\' !in expected)
                FileOutputStream(output).use { out ->
                    var count = 0L
                    val bytes = ByteArray(65536)
                    while (true) {
                        val n = zip.read(bytes)
                        if (n < 0) break
                        count += n
                        require(count <= MAX_APK_BYTES)
                        out.write(bytes, 0, n)
                    }
                    require(count > 0 && zip.nextEntry == null)
                    out.fd.sync()
                }
            }
        }

        private val CONNECTION_CLEANUP = Executors.newSingleThreadExecutor { task ->
            Thread(task, "Wut-update-cancel").apply { isDaemon = true }
        }
        const val REPOSITORY = "thanawutmalirum29-creator/Wut-Browser"
        const val PACKAGE_NAME = "dev.wut.browser"
        private const val API = "https://api.github.com/repos/$REPOSITORY"
        private const val MAX_JSON_BYTES = 2 * 1024 * 1024
        private val ASSET_HOSTS = setOf("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com")
        private val VERSION_PATTERN = Regex("^v?([0-9]+)\\.([0-9]+)\\.([0-9]+)(?:-([0-9A-Za-z.-]+))?$")

        internal fun isRepositoryAssetUrl(url: String): Boolean = runCatching {
            val uri = URI(url)
            uri.scheme == "https" && uri.host == "github.com" && uri.userInfo == null && uri.port in listOf(-1, 443) &&
                uri.path.startsWith("/$REPOSITORY/releases/download/") && !uri.path.contains("/../")
        }.getOrDefault(false)

        internal fun compareVersions(left: String, right: String): Int {
            val a = VERSION_PATTERN.matchEntire(left)?.groupValues ?: return -1
            val b = VERSION_PATTERN.matchEntire(right)?.groupValues ?: return 1
            for (index in 1..3) {
                val comparison = a[index].toBigInteger().compareTo(b[index].toBigInteger())
                if (comparison != 0) return comparison
            }
            val preA = a[4]
            val preB = b[4]
            if (preA == preB) return 0
            if (preA.isEmpty()) return 1
            if (preB.isEmpty()) return -1
            val partsA = preA.split('.')
            val partsB = preB.split('.')
            for (index in 0 until minOf(partsA.size, partsB.size)) {
                val x = partsA[index]
                val y = partsB[index]
                if (x == y) continue
                val nx = x.toBigIntegerOrNull()
                val ny = y.toBigIntegerOrNull()
                return when {
                    nx != null && ny != null -> nx.compareTo(ny)
                    nx != null -> -1
                    ny != null -> 1
                    else -> x.compareTo(y)
                }
            }
            return partsA.size.compareTo(partsB.size)
        }
    }
}

internal class InsufficientStorage : IOException("Insufficient space for the update")

private fun java.io.InputStream.readBytesBounded(maximum: Int, checkOpen: () -> Unit): ByteArray {
    val output = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) {
        checkOpen()
        val count = read(buffer)
        if (count < 0) break
        if (output.size() + count > maximum) throw IOException("Update metadata is too large")
        output.write(buffer, 0, count)
    }
    return output.toByteArray()
}
