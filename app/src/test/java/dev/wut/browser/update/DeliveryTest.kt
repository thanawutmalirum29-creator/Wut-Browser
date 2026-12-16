package dev.wut.browser.update

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.security.KeyPairGenerator
import java.security.Signature
import java.util.Base64
import java.util.zip.ZipOutputStream
import java.util.zip.ZipEntry
import java.io.File

class DeliveryTest {
    @Test fun rangeMustCoverTheExactRemainderOrRestart() {
        assertTrue(ReleaseUpdater.resume(206, "bytes 4-8/9", 4, 9))
        assertFalse(ReleaseUpdater.resume(200, null, 4, 9))
        for (header in listOf(null, "bytes 4-9/9", "bytes 3-8/9", "bytes 4-8/*")) {
            assertThrows(IllegalArgumentException::class.java) { ReleaseUpdater.resume(206, header, 4, 9) }
        }
    }

    @Test fun architectureMustMatchDeviceAndTagWithUniversalFallback() {
        val original = JSONObject().put("name", "wut-browser-0.4.0.apk").put("size", 3000)
            .put("digest", "sha256:" + "a".repeat(64)).put("browser_download_url",
                "https://github.com/" + ReleaseUpdater.REPOSITORY + "/releases/download/v0.4.0/wut-browser-0.4.0.apk")
        val list = JSONArray().put(original)
        for (abi in listOf("armeabi-v7a", "arm64-v8a")) {
            val name = "wut-browser-0.4.0-$abi.apk.zip"
            list.put(JSONObject().put("name", name).put("size", 1000).put("digest", "sha256:" + "b".repeat(64))
                .put("browser_download_url", "https://github.com/" + ReleaseUpdater.REPOSITORY + "/releases/download/v0.4.0/" + name))
        }
        assertEquals("wut-browser-0.4.0-arm64-v8a.apk.zip", ReleaseUpdater.selectAsset(list, "v0.4.0", listOf("arm64-v8a", "armeabi-v7a"))?.name)
        assertEquals(original.getString("name"), ReleaseUpdater.selectAsset(list, "v0.4.0", listOf("x86"))?.name)
        list.getJSONObject(2).remove("digest")
        assertEquals(original.getString("name"), ReleaseUpdater.selectAsset(list, "v0.4.0", listOf("arm64-v8a"))?.name)
    }

    @Test fun onlyOneNamedApkCanBeExtracted() {
        val directory = kotlin.io.path.createTempDirectory().toFile()
        val archive = File(directory, "bundle")
        val destination = File(directory, "staged")
        try {
            for (names in listOf(listOf("x.apk"), listOf("../x.apk"), listOf("x.apk", "z.apk"))) {
                ZipOutputStream(archive.outputStream()).use { zip ->
                    for (name in names) { zip.putNextEntry(ZipEntry(name)); zip.write(42); zip.closeEntry() }
                }
                val result = runCatching { ReleaseUpdater.extractSingle(archive, destination, "x.apk") }
                assertEquals(names == listOf("x.apk"), result.isSuccess)
                if (result.isSuccess) assertArrayEquals(byteArrayOf(42), destination.readBytes())
            }
        } finally { directory.deleteRecursively() }
    }

    @Test fun signedProfileRejectsTamperingUntrustedKeysAndUnsafeThresholds() {
        val pair = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
        val encoder = Base64.getEncoder()
        val publicKey = encoder.encodeToString(pair.public.encoded)
        fun signed(rtt: Int): JSONObject {
            val bytes = JSONObject().put("format", "wut-delivery-v1").put("revision", 3).put("rttMs", rtt)
                .put("lowFps", 8).put("loadPercent", 90).toString().toByteArray()
            val signer = Signature.getInstance("SHA256withRSA").apply { initSign(pair.private); update(bytes) }
            return JSONObject().put("payload", encoder.encodeToString(bytes)).put("signature", encoder.encodeToString(signer.sign()))
        }
        val receipt = signed(200)
        assertEquals(3, StreamProfile.verify(receipt.toString(), publicKey).revision)
        assertThrows(IllegalArgumentException::class.java) { StreamProfile.verify(receipt.toString()) }
        assertThrows(IllegalArgumentException::class.java) { StreamProfile.verify(signed(20).toString(), publicKey) }
        receipt.put("payload", signed(210).getString("payload"))
        assertThrows(IllegalArgumentException::class.java) { StreamProfile.verify(receipt.toString(), publicKey) }
    }
}
