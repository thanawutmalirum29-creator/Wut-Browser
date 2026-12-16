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
import java.net.URL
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
    val prerelease: Boolean,
    val apkName: String,
    val apkUrl: String,
    val sizeBytes: Long,
    val sha256: String?,
)

data class UpdateCheck(
    val currentVersion: String,
    val latest: ReleaseInfo?,
    val updateAvailable: Boolean,
)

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

    suspend fun checkForUpdate(includePrereleases: Boolean = false): UpdateCheck = withContext(Dispatchers.IO) {
        ensureOpen()
        val candidates = mutableListOf<ReleaseInfo>()
        try {
            parseRelease(JSONObject(fetchJson("$API/releases/latest")))?.let(candidates::add)
        } catch (e: HttpFailure) {
            if (e.status != 404) throw e
        }
        // Stable builds use /latest. Only an explicit opt-in also checks prereleases.
        if (includePrereleases) {
            ensureOpen()
            val list = JSONArray(fetchJson("$API/releases?per_page=20"))
            for (index in 0 until list.length()) {
                parseRelease(list.getJSONObject(index))?.let(candidates::add)
            }
        }
        val latest = candidates.distinctBy { it.tag }.maxWithOrNull { a, b ->
            compareVersions(a.tag, b.tag)
        }
        ensureOpen()
        UpdateCheck(BuildConfig.VERSION_NAME, latest,
            latest != null && compareVersions(latest.tag, BuildConfig.VERSION_NAME) > 0)
    }

    suspend fun downloadAndVerify(
        release: ReleaseInfo,
        onProgress: (downloaded: Long, total: Long) -> Unit = { _, _ -> },
    ): VerifiedApk = withContext(Dispatchers.IO) {
        ensureOpen()
        require(release.sizeBytes in 1..MAX_APK_BYTES) { "Invalid APK size in release metadata" }
        val expectedHash = requireNotNull(release.sha256) {
            "This release has no SHA-256 digest. Automatic installation is unavailable."
        }
        require(expectedHash.matches(Regex("[0-9a-fA-F]{64}"))) { "Invalid release digest" }
        require(isRepositoryAssetUrl(release.apkUrl)) { "APK is not an asset of the Wut-Browser repository" }
        updateDirectory.mkdirs()
        DOWNLOAD.withLock {
            ensureOpen()
            val part = File(updateDirectory, "$expectedHash.part")
            val unpacked = File(updateDirectory, "$expectedHash.unpack")
            updateDirectory.listFiles()?.filter { it != part && it.extension in setOf("part", "unpack") }
                ?.forEach { it.delete() }
            if (part.length() > release.sizeBytes) require(part.delete())
            if (part.length() < release.sizeBytes) {
                val offset = part.length()
                val connection = openConnection(release.apkUrl, api = false, offset = offset)
                try {
                    val append = resume(connection.responseCode, connection.getHeaderField("Content-Range"),
                        offset, release.sizeBytes)
                    var received = if (append) offset else 0L
                    val length = connection.contentLengthLong
                    require(length < 0 || length == release.sizeBytes - received) { "Unexpected download size" }
                    connection.inputStream.use { input ->
                        FileOutputStream(part, append).use { out ->
                            val buffer = ByteArray(65536)
                            while (true) {
                                currentCoroutineContext().ensureActive()
                                ensureOpen()
                                val n = input.read(buffer)
                                if (n < 0) break
                                received += n
                                require(received <= release.sizeBytes) { "Overlong download" }
                                out.write(buffer, 0, n)
                                onProgress(received, release.sizeBytes)
                            }
                            out.fd.sync()
                        }
                    }
                    require(received == release.sizeBytes) { "Incomplete download. Tap to resume." }
                } finally { releaseConnection(connection) }
            }
            try {
                require(hashFile(part).equals(expectedHash, ignoreCase = true)) { "Download checksum mismatch" }
                val source = if (release.apkName.endsWith(".apk.zip")) {
                    extractSingle(part, unpacked, release.apkName.removeSuffix(".zip"))
                    unpacked
                } else part
                ensureOpen()
                val info = verifyPackage(source)
                require(info.versionName == release.tag.removePrefix("v").removeSuffix("-preview") ||
                    info.versionName == release.tag.removePrefix("v")) { "Unexpected package version" }
                val digest = hashFile(source)
                val destination = File(updateDirectory, "$digest.apk")
                require(source.renameTo(destination)) { "Cannot retain verified APK" }
                val verified = VerifiedApk(destination, digest, checkNotNull(info.versionName), versionCode(info))
                UpdateJobs.preferences(app).edit().putString("apk", digest)
                    .putString("version", verified.versionName).putLong("code", verified.versionCode).apply()
                updateDirectory.listFiles()?.filter { it.extension == "apk" && it != destination }?.forEach { it.delete() }
                verified
            } finally {
                part.delete()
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
        if (code <= BuildConfig.VERSION_CODE) {
            file.delete()
            return@withContext null
        }
        if (!file.isFile || hashFile(file) != hash) return@withContext null
        val info = runCatching { verifyPackage(file) }.getOrNull() ?: return@withContext null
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

    private fun hashFile(file: File): String = file.inputStream().use { input ->
        val hash = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(65536)
        while (true) {
            ensureOpen()
            val n = input.read(buffer)
            if (n < 0) break
            hash.update(buffer, 0, n)
        }
        hash.digest().hex()
    }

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
        if (json.optBoolean("draft")) return null
        val tag = json.optString("tag_name")
        if (!VERSION_PATTERN.matches(tag)) return null
        val assets = json.optJSONArray("assets") ?: return null
        val apks = (0 until assets.length()).map { assets.getJSONObject(it) }.filter {
            val name = it.optString("name")
            name.endsWith(".apk", ignoreCase = true) && !name.contains("androidTest", ignoreCase = true)
        }
        // Signed release file takes precedence over an explicitly labelled debug preview.
        val universal = apks.sortedBy { it.optString("name").contains("debug", ignoreCase = true) }.firstOrNull() ?: return null
        val apk = selectAsset(assets, universal, tag, Build.SUPPORTED_ABIS.toList())
        val url = apk.optString("browser_download_url")
        if (!isRepositoryAssetUrl(url)) return null
        val rawDigest = apk.optString("digest")
        val hash = rawDigest.takeIf { it.startsWith("sha256:") }?.removePrefix("sha256:")
        val page = json.optString("html_url")
        if (!page.startsWith("https://github.com/$REPOSITORY/releases/")) return null
        return ReleaseInfo(tag, page, json.optString("body"), json.optBoolean("prerelease"),
            apk.optString("name"), url, apk.optLong("size"), hash)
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
            val url = URL(current)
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

        internal fun selectAsset(assets: JSONArray, universal: JSONObject, tag: String, abis: List<String>): JSONObject {
            val base = "wut-browser-" + tag.removePrefix("v").removeSuffix("-preview")
            if (universal.optString("name") != "$base.apk") return universal
            for (abi in abis) {
                val name = "$base-$abi.apk.zip"
                for (i in 0 until assets.length()) {
                    val item = assets.getJSONObject(i)
                    if (item.optString("name") == name &&
                        item.optString("browser_download_url") == "https://github.com/$REPOSITORY/releases/download/$tag/$name" &&
                        item.optString("digest").matches(Regex("sha256:[0-9a-f]{64}")) &&
                        item.optLong("size") in 1..MAX_APK_BYTES) return item
                }
            }
            return universal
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
        private const val MAX_APK_BYTES = 150L * 1024 * 1024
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

private fun ByteArray.hex(): String = joinToString("") { "%02x".format(it) }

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
