package dev.wut.browser.update

import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.File
import java.util.Base64
import java.util.zip.GZIPOutputStream
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class ApkDeltaTest {
    @Test fun compatibleReleaseSliceWinsEvenWhenUniversalExceedsOldSizeLimit() {
        val tag = "v0.5.6"
        val abis = listOf("arm64-v8a", "armeabi-v7a", "x86", "x86_64")
        val assets = JSONArray()
        fun add(name: String, mib: Int) {
            assets.put(JSONObject().put("name", name).put("size", mib * 1024L * 1024)
                .put("digest", "sha256:" + "a".repeat(64))
                .put("browser_download_url", "https://github.com/${ReleaseUpdater.REPOSITORY}/releases/download/$tag/$name"))
        }
        add("wut-browser-0.5.6.apk", 299)
        for (abi in abis) add("wut-browser-0.5.6-$abi.apk.zip", if (abi == "x86") 19 else 110)
        for (abi in abis) {
            assertEquals("wut-browser-0.5.6-$abi.apk.zip",
                ReleaseUpdater.selectAsset(assets, tag, listOf(abi) + abis)?.name)
        }
    }

    @Test fun onlyStableCanBeSelectedEvenWithLegacyPreferences() {
        val json = JSONObject().put("tag_name", "v0.5.6").put("draft", false).put("prerelease", false)
        assertEquals("v0.5.6", ReleaseUpdater.stableTag(json))
        assertTrue(ReleaseUpdater.isNewerStable("v0.5.6", "0.5.5"))
        assertFalse(ReleaseUpdater.isNewerStable("v0.5.5", "0.5.5"))
        assertFalse(ReleaseUpdater.isNewerStable("v0.5.6-preview", "0.5.5"))
        assertNull(ReleaseUpdater.stableTag(json.put("draft", true)))
        assertNull(ReleaseUpdater.stableTag(json.put("draft", false).put("prerelease", true)))
        json.put("prerelease", false)
        for (tag in listOf("v0.5.6-preview", "v0.5.6-lab.2", "v0.5.6-rc", "0.5.6", "v1.2.3/.."))
            assertNull(ReleaseUpdater.stableTag(json.put("tag_name", tag)))
    }

    @Test fun onlySmallerPatchBoundToExactSourceAndReleaseIsEligible() {
        val hash = "a".repeat(64)
        val name = "wut-browser-0.5.5-to-0.5.6-arm64-v8a.wdelta"
        val file = JSONObject().put("name", name).put("size", 123).put("digest", "sha256:" + "b".repeat(64))
            .put("browser_download_url", "https://github.com/" + ReleaseUpdater.REPOSITORY + "/releases/download/v0.5.6/" + name)
        val entry = JSONObject().put("abi", "arm64-v8a").put("baseSha256", hash)
            .put("patchSha256", "b".repeat(64)).put("patchSize", 123)
            .put("targetSha256", "c".repeat(64)).put("targetSize", 500)
        val manifest = JSONObject().put("format", "wut-apk-delta-v1").put("package", "dev.wut.browser")
            .put("baseVersion", "0.5.5").put("version", "0.5.6").put("baseCode", 31).put("code", 32)
            .put("entries", JSONArray().put(entry))
        fun choose(full: Long = 456, digest: String = hash, arch: String = "arm64-v8a") =
            ApkDelta.select(manifest, JSONArray().put(file), "v0.5.6", full, listOf(arch), "0.5.5", 31) { digest }
        assertEquals(name, choose()?.asset?.name)
        assertNull(choose(full = 123))
        assertNull(choose(digest = "f".repeat(64)))
        assertNull(choose(arch = "x86"))
        manifest.put("baseCode", 16)
        assertNull(choose())
        manifest.put("baseCode", 31).put("code", 31)
        assertThrows(IllegalArgumentException::class.java) { choose() }
        manifest.put("code", 32)
        file.put("digest", "sha256:" + hash)
        assertNull(choose())
        file.put("digest", "sha256:" + "b".repeat(64)).put("browser_download_url", "https://example.org/" + name)
        assertNull(choose())
    }

    @Test fun pythonGeneratedPatchRebuildsExactBytesAndRejectsInvalidInputs() {
        val dir = kotlin.io.path.createTempDirectory().toFile()
        try {
            val a = ByteArray(512) { 65 } + byteArrayOf(-89, -128)
            val b = ByteArray(512) { 66 } + byteArrayOf(-89, -127)
            val base = File(dir, "installed.apk").apply { writeBytes(a + b) }
            val target = File(dir, "signed.apk").apply { writeBytes(b + "XYZ".toByteArray()) }
            val patch = File(dir, "patch")
            val out = File(dir, "rebuilt")
            // Produced by scripts/apk_delta.py. Copy from a shifted offset then add a literal.
            patch.writeBytes(Base64.getDecoder().decode("H4sIAAAAAAAA/wsPDXExMDAwZGBgYgLh/////42IjAIAILafdBcAAAA="))
            fun plan() = ApkDelta(UpdateAsset("patch", "", patch.length(), digestFile(patch) {}),
                digestFile(base) {}, digestFile(target) {}, target.length(), 32)
            val good = plan()
            good.applyTo(base, patch, out) {}
            assertArrayEquals(target.readBytes(), out.readBytes())
            assertTrue(out.delete())
            for (bad in listOf(good.copy(baseSha256 = "0"), good.copy(targetSha256 = "0"),
                good.copy(targetSize = 516), good.copy(targetSize = MAX_APK_BYTES + 1))) {
                assertThrows(Exception::class.java) { bad.applyTo(base, patch, out) {} }
                assertFalse(out.exists())
            }
            patch.appendBytes(byteArrayOf(2))
            assertThrows(Exception::class.java) { good.applyTo(base, patch, out) {} }
            for (length in listOf(Int.MIN_VALUE, 0, -517, 517, 99999)) {
                val bytes = ByteArrayOutputStream()
                DataOutputStream(GZIPOutputStream(bytes)).use {
                    it.writeBytes("WUTD0001")
                    it.writeInt(length)
                    it.writeInt(-1)
                }
                patch.writeBytes(bytes.toByteArray())
                assertThrows(Exception::class.java) { plan().applyTo(base, patch, out) {} }
                assertFalse(out.exists())
            }
            assertArrayEquals(a + b, base.readBytes())
        } finally { dir.deleteRecursively() }
    }
}
