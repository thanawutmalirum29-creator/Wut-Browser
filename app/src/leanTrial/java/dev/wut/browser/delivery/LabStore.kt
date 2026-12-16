package dev.wut.browser.delivery

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import dev.wut.browser.BuildConfig
import java.io.File
import java.io.FileOutputStream
import java.net.Proxy
import java.security.KeyStore
import java.security.MessageDigest
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

internal fun ByteArray.hex() = joinToString("") { "%02x".format(it) }

internal data class Archive(val full: Boolean, val size: Long, val digest: String,
    val apkSize: Long, val apkDigest: String, val file: File)

/** Lab-only HTTPS loopback. No externally supplied URL, ambient trust, redirects or dynamic loading. */
internal class LabStore(private val context: Context) {
    @Suppress("DEPRECATION")
    private fun signer(): X509Certificate {
        check(context.packageName == "dev.wut.browser.leantrial" && BuildConfig.WUT_LEAN_TRIAL)
        val pm = context.packageManager
        val current = if (Build.VERSION.SDK_INT >= 28)
            pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
                .signingInfo!!.apkContentsSigners.single()
        else pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES).signatures!!.single()
        return CertificateFactory.getInstance("X.509")
            .generateCertificate(current.toByteArray().inputStream()) as X509Certificate
    }

    private val cert by lazy { signer() }
    private val directory = File(context.noBackupFilesDir, "lean-${BuildConfig.VERSION_CODE}")
    private val client by lazy {
        val store = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
            load(null)
            setCertificateEntry("disposable-lab", cert)
        }
        val trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply {
            init(store)
        }.trustManagers.filterIsInstance<X509TrustManager>().single()
        val ssl = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
        OkHttpClient.Builder().sslSocketFactory(ssl.socketFactory, trust)
            .proxy(Proxy.NO_PROXY).followRedirects(false).followSslRedirects(false)
            .retryOnConnectionFailure(false).connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS).callTimeout(5, TimeUnit.MINUTES).build()
    }

    private fun request(name: String) = Request.Builder().url("https://127.0.0.1:18443/$name")
        .header("Accept-Encoding", "identity")

    private fun receipt(raw: ByteArray, full: Boolean, abi: String): Archive {
        require(raw.size in 1..8192)
        val envelope = JSONObject(raw.decodeToString())
        val payload = Base64.decode(envelope.getString("payload"), Base64.NO_WRAP)
        val signature = Base64.decode(envelope.getString("signature"), Base64.NO_WRAP)
        require(Signature.getInstance("SHA256withRSA").run {
            initVerify(cert.publicKey)
            update(payload)
            verify(signature)
        })
        val info = JSONObject(payload.decodeToString())
        require(info.getString("format") == "wut-lean-1" && info.getString("package") == context.packageName)
        require(info.getString("signer") == MessageDigest.getInstance("SHA-256").digest(cert.encoded).hex())
        require(info.getInt("versionCode") == BuildConfig.VERSION_CODE && info.getString("abi") == abi)
        require(info.getString("kind") == if (full) "full" else "video")
        val bytes = info.getLong("size")
        val apkBytes = info.getLong("apkSize")
        require(bytes in 1..(48L shl 20) && apkBytes in 1..(96L shl 20))
        fun hash(field: String) = info.getString(field).also { require(it.matches(Regex("[a-f0-9]{64}"))) }
        val digest = hash("sha256")
        return Archive(full, bytes, digest, apkBytes, hash("apkSha256"), File(directory, "$digest.part"))
    }

    private fun metadata(name: String, full: Boolean, abi: String): Archive {
        val cache = File(directory, "$name.json")
        if (cache.exists() && cache.length() <= 8192) {
            runCatching { receipt(cache.readBytes(), full, abi) }.getOrNull()?.let { return it }
        }
        client.newCall(request("$name.json").build()).execute().use { response ->
            require(response.code == 200 && response.body!!.contentLength() in 1..8192)
            val bytes = response.body!!.bytes()
            val result = receipt(bytes, full, abi)
            cache.writeBytes(bytes)
            return result
        }
    }

    suspend fun download(full: Boolean, report: (Int) -> Unit): Archive {
        check(directory.isDirectory || directory.mkdirs())
        val abi = if (full) "universal" else Build.SUPPORTED_ABIS.first()
        val name = "${if (full) "full" else "video"}-${BuildConfig.VERSION_CODE}-$abi"
        val item = metadata(name, full, abi)
        val file = item.file
        if (file.length() > item.size) check(file.delete())
        val start = file.length()
        if (start < item.size) {
            val get = request("$name.apk.gz")
            if (start > 0) get.header("Range", "bytes=$start-")
            client.newCall(get.build()).execute().use { response ->
                val continuing = response.code == 206
                if (continuing) {
                    require(start > 0 && response.header("Content-Range") == "bytes $start-${item.size-1}/${item.size}")
                } else require(response.code == 200)
                var written = if (continuing) start else 0L
                val body = response.body!!
                require(body.contentLength() == item.size - written)
                check(directory.usableSpace > item.size - written + item.apkSize)
                FileOutputStream(file, continuing).use { out ->
                    val input = body.byteStream()
                    val buffer = ByteArray(65536)
                    var last = -1
                    while (written < item.size) {
                        currentCoroutineContext().ensureActive()
                        val n = input.read(buffer)
                        require(n > 0 && written+n <= item.size)
                        out.write(buffer, 0, n)
                        written += n
                        val percent = (written*100/item.size).toInt()
                        if (last != percent) report(percent)
                        last = percent
                    }
                    out.fd.sync()
                }
            }
        }
        val sha = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(65536)
            while (true) {
                currentCoroutineContext().ensureActive()
                val n = input.read(buffer)
                if (n < 0) break
                sha.update(buffer, 0, n)
            }
        }
        if (file.length() != item.size || sha.digest().hex() != item.digest) {
            file.delete()
            error("Corrupt download")
        }
        return item
    }
}
