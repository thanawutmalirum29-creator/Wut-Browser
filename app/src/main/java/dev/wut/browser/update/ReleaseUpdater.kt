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
        // Read only the channel chosen in Settings. Never turn a missing
        // Preview or a failed proxy request into an implicit channel switch.
        val latest = if (includePrereleases) {
            val list = JSONArray(fetchJson("$API/releases?per_page=20"))
            (0 until list.length()).mapNotNull { parseRelease(list.getJSONObject(it), true) }
                .maxWithOrNull { a, b -> compareVersions(a.tag, b.tag) }
        } else try {
            parseRelease(JSONObject(fetchJson("$API/releases/latest")), false)
        } catch (e: HttpFailure) {
            if (e.status != 404) throw e
            null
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
        val temporary = File.createTempFile("download-", ".part", updateDirectory)
        try {
            val connection = openConnection(release.apkUrl, api = false)
            try {
                val advertised = connection.contentLengthLong
                if (advertised > MAX_APK_BYTES) throw IOException("APK exceeds the download size limit")
                val hash = MessageDigest.getInstance("SHA-256")
                var downloaded = 0L
                connection.inputStream.use { input ->
                    temporary.outputStream().use { output ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            currentCoroutineContext().ensureActive()
                            ensureOpen()
                            val count = input.read(buffer)
                            if (count < 0) break
                            downloaded += count
                            if (downloaded > MAX_APK_BYTES || downloaded > release.sizeBytes) {
                                throw IOException("APK length does not match the release metadata")
                            }
                            output.write(buffer, 0, count)
                            hash.update(buffer, 0, count)
                            onProgress(downloaded, release.sizeBytes)
                        }
                        output.fd.sync()
                    }
                }
                require(downloaded == release.sizeBytes) { "Incomplete APK download" }
                ensureOpen()
                val actualHash = hash.digest().hex()
                require(MessageDigest.isEqual(actualHash.lowercase().toByteArray(), expectedHash.lowercase().toByteArray())) {
                    "APK checksum mismatch. The downloaded file was rejected."
                }
                val info = verifyPackage(temporary)
                require(info.versionName == release.tag.removePrefix("v").removeSuffix("-preview")) {
                    "APK version does not match the selected release"
                }
                val destination = File(updateDirectory, "wut-browser-${versionCode(info)}.apk")
                require(!destination.exists() || destination.delete()) { "Cannot replace cached APK" }
                require(temporary.renameTo(destination)) { "Cannot retain verified APK" }
                VerifiedApk(destination, actualHash, info.versionName ?: release.tag, versionCode(info))
            } finally {
                releaseConnection(connection)
            }
        } finally {
            if (temporary.exists()) temporary.delete()
        }
    }

    /** Recheck cached content before exposing its URI to the platform installer. */
    suspend fun installIntent(apk: VerifiedApk): Intent = withContext(Dispatchers.IO) {
        require(apk.file.canonicalFile.parentFile == updateDirectory.canonicalFile) { "Unexpected APK path" }
        val actualHash = apk.file.inputStream().use { input ->
            val hash = MessageDigest.getInstance("SHA-256")
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                hash.update(buffer, 0, count)
            }
            hash.digest().hex()
        }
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

    private fun openConnection(initial: String, api: Boolean): HttpURLConnection {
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

        internal fun parseRelease(json: JSONObject, preview: Boolean): ReleaseInfo? {
            if (json.opt("draft") != false || json.opt("prerelease") != preview) return null
            val tag = json.optString("tag_name")
            val version = tag.removePrefix("v").removeSuffix("-preview")
            val expected = "v$version" + if (preview) "-preview" else ""
            if (tag != expected || !Regex("""(0|[1-9][0-9]{0,6})(\.(0|[1-9][0-9]{0,6})){2}""").matches(version)) return null
            val name = "wut-browser-$version.apk"
            val assets = json.optJSONArray("assets") ?: return null
            val apk = (0 until assets.length()).mapNotNull { assets.optJSONObject(it) }
                .singleOrNull { it.optString("name") == name } ?: return null
            val url = apk.optString("browser_download_url")
            if (apk.optString("state") != "uploaded" ||
                url != "https://github.com/$REPOSITORY/releases/download/$tag/$name") return null
            val size = apk.optLong("size")
            val digest = apk.optString("digest")
            if (size !in 1..MAX_APK_BYTES || !Regex("sha256:[a-fA-F0-9]{64}").matches(digest)) return null
            return ReleaseInfo(tag, "https://github.com/$REPOSITORY/releases/tag/$tag",
                json.optString("body").take(1200), preview, name, url, size, digest.substringAfter(':'))
        }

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
