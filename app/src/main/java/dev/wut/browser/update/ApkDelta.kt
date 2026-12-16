package dev.wut.browser.update

import java.io.DataInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.zip.GZIPInputStream
import org.json.JSONArray
import org.json.JSONObject

internal const val MAX_APK_BYTES = 150L * 1024 * 1024
private val SHA = Regex("[0-9a-f]{64}")
internal val STABLE = Regex("v[0-9]+\\.[0-9]+\\.[0-9]+")
private val ABIS = setOf("arm64-v8a", "armeabi-v7a", "x86", "x86_64", "universal")

data class UpdateAsset(val name: String, val url: String, val size: Long, val sha256: String) {
    companion object {
        internal fun find(assets: JSONArray, tag: String, name: String): UpdateAsset? {
            if (!STABLE.matches(tag)) return null
            val url = "https://github.com/${ReleaseUpdater.REPOSITORY}/releases/download/$tag/$name"
            val matching = (0 until assets.length()).map { assets.getJSONObject(it) }
                .singleOrNull { it.optString("name") == name } ?: return null
            val size = matching.optLong("size")
            val digest = matching.optString("digest")
            if (matching.optString("browser_download_url") != url || size !in 1..MAX_APK_BYTES ||
                !digest.startsWith("sha256:") || !SHA.matches(digest.drop(7))) return null
            return UpdateAsset(name, url, size, digest.drop(7))
        }
    }
}

/** Data only. The installed APK is read-only and the destination is private temporary storage. */
@ConsistentCopyVisibility
data class ApkDelta internal constructor(
    val asset: UpdateAsset, val baseSha256: String, val targetSha256: String,
    val targetSize: Long, val targetCode: Long,
) {
    companion object {
        // The caller verifies the RSA envelope before interpreting the manifest.
        internal fun select(
            manifest: JSONObject, assets: JSONArray, tag: String, fullSize: Long, abis: List<String>,
            version: String, code: Int, baseDigest: () -> String,
        ): ApkDelta? {
            require(manifest.getString("format") == "wut-apk-delta-v1" &&
                manifest.getString("package") == ReleaseUpdater.PACKAGE_NAME &&
                "v" + manifest.getString("version") == tag && STABLE.matches(tag))
            val targetCode = manifest.getLong("code")
            require(targetCode > code)
            if (manifest.getString("baseVersion") != version || manifest.getInt("baseCode") != code) return null
            val entries = manifest.getJSONArray("entries")
            require(entries.length() in 1..ABIS.size)
            val hash = baseDigest()
            require(SHA.matches(hash))
            val entry = (0 until entries.length()).map { entries.getJSONObject(it) }
                .singleOrNull { it.getString("baseSha256") == hash } ?: return null
            val abi = entry.getString("abi")
            if (abi !in ABIS || (abi != "universal" && abi !in abis)) return null
            val name = "wut-browser-$version-to-${tag.drop(1)}-$abi.wdelta"
            val patch = UpdateAsset.find(assets, tag, name) ?: return null
            if (patch.size >= fullSize || patch.size != entry.getLong("patchSize") ||
                patch.sha256 != entry.getString("patchSha256")) return null
            val target = entry.getString("targetSha256")
            val size = entry.getLong("targetSize")
            require(SHA.matches(target) && size in 1..MAX_APK_BYTES)
            return ApkDelta(patch, hash, target, size, targetCode)
        }
    }

    /** WUTD0001 uses a signed big-endian length. Positive copies a source range, negative adds literals. */
    internal fun applyTo(base: File, patch: File, output: File, checkActive: () -> Unit) {
        require(targetSize in 1..MAX_APK_BYTES && base.length() in 1..MAX_APK_BYTES)
        require(patch.length() == asset.size && digestFile(patch, checkActive) == asset.sha256)
        require(digestFile(base, checkActive) == baseSha256)
        require(output.createNewFile())
        try {
            RandomAccessFile(base, "r").use { source ->
                DataInputStream(GZIPInputStream(patch.inputStream().buffered())).use { input ->
                    FileOutputStream(output).use { out ->
                        val buffer = ByteArray(65536)
                        val hash = MessageDigest.getInstance("SHA-256")
                        val magic = ByteArray(8)
                        input.readFully(magic)
                        require(magic.contentEquals("WUTD0001".toByteArray()))
                        var remaining = targetSize
                        var commands = 0
                        while (remaining > 0) {
                            require(++commands <= 131072)
                            val length = input.readInt().toLong()
                            var left = kotlin.math.abs(length)
                            require(left in 1..remaining)
                            if (length > 0) {
                                val offset = input.readInt().toLong()
                                require(offset in 0..source.length() - left)
                                source.seek(offset)
                            }
                            remaining -= left
                            while (left > 0) {
                                checkActive()
                                val n = minOf(left, buffer.size.toLong()).toInt()
                                if (length > 0) source.readFully(buffer, 0, n) else input.readFully(buffer, 0, n)
                                hash.update(buffer, 0, n)
                                out.write(buffer, 0, n)
                                left -= n
                            }
                        }
                        require(input.read() == -1 && hash.digest().hex() == targetSha256)
                        out.fd.sync()
                    }
                }
            }
        } catch (e: Exception) {
            output.delete()
            throw e
        }
    }
}

internal fun digestFile(file: File, checkActive: () -> Unit): String = file.inputStream().use { input ->
    val hash = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(65536)
    while (true) {
        checkActive()
        val n = input.read(buffer)
        if (n < 0) break
        hash.update(buffer, 0, n)
    }
    hash.digest().hex()
}

internal fun ByteArray.hex(): String = joinToString("") { "%02x".format(it) }
