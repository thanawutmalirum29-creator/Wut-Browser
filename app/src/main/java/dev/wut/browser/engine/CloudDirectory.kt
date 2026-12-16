package dev.wut.browser.engine

import android.content.Context
import dev.wut.browser.core.CloudTarget
import dev.wut.browser.core.UrlPolicy
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import dev.wut.browser.data.SessionStore
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

internal data class CloudMachine(val target: CloudTarget, val details: String, val available: Boolean, val direct: Boolean = false,
                                 val issue: DirectIssue? = null, val canUpdate: Boolean = false)

/** Read deployment origins from the installed APK only. Players never supply network credentials. */
internal class CloudDirectory(context: Context) {
    val direct by lazy { DirectHosts(SessionStore(context.applicationContext), dev.wut.browser.host.relayEndpoint(context)) }
    val origins: List<String> = runCatching {
        val config = context.assets.open("cloud/network.json").bufferedReader().use { JSONObject(it.readText()) }
        listOf("gateway", "backup").map { config.optString(it) }
            .filter { it.isNotBlank() && UrlPolicy.origin(it) == it }.distinct()
    }.getOrDefault(emptyList())

    suspend fun discover(): List<CloudMachine>? = withContext(Dispatchers.IO) {
        val saved = runCatching { direct.candidates() }.getOrDefault(emptyList())
        val privateHosts = saved.map { (active, pending) ->
            async {
                val recovered = pending?.let { direct.discover(it, pending = true) }
                if (active != null && (recovered == null || recovered.issue != null)) direct.discover(active)
                else requireNotNull(recovered)
            }
        }.awaitAll()
        for (origin in origins) {
            val result = runCatching { listHosts(origin) }.getOrNull()
            if (result != null) return@withContext (privateHosts + result).distinctBy { it.target.id }
        }
        privateHosts.takeIf { it.isNotEmpty() }
    }

    private fun listHosts(origin: String): List<CloudMachine> {
        val connection = URL("$origin/v1/hosts").openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 4_000
            connection.readTimeout = 4_000
            connection.useCaches = false
            require(connection.responseCode == 200)
            val source = StringBuilder()
            connection.inputStream.bufferedReader().use { reader ->
                val buffer = CharArray(8192)
                while (true) {
                    val count = reader.read(buffer)
                    if (count == -1) break
                    require(source.length + count <= 512 * 1024)
                    source.append(buffer, 0, count)
                }
            }
            val hosts = JSONObject(source.toString()).getJSONArray("hosts")
            return (0 until hosts.length()).mapNotNull { index ->
                val row = hosts.optJSONObject(index) ?: return@mapNotNull null
                val target = runCatching { CloudTarget(row.getString("id"), row.getString("name")) }.getOrNull()
                    ?: return@mapNotNull null
                if (target.id == CloudTarget.Auto.id) return@mapNotNull null
                fun metric(key: String, unit: String) = row.optInt(key, -1).takeIf { it >= 0 }?.let { "$it $unit" }
                val sessions = row.optInt("sessions", -1)
                val capacity = if (row.optBoolean("unbounded")) null else row.optInt("capacity", -1)
                val gpu = (row.opt("gpu") as? String)?.filterNot(Char::isISOControl)?.take(80)?.ifBlank { null }
                val details = listOfNotNull(metric("cores", "CPU"), metric("cpuPercent", "%"),
                    metric("freeMiB", "MiB free"), gpu, metric("ping", "ms ↔ gateway"),
                    if (sessions >= 0 && (capacity == null || capacity >= 0)) "$sessions/${capacity ?: "∞"} sessions" else null).joinToString(" · ")
                CloudMachine(target, details, sessions >= 0 && (capacity == null || sessions < capacity))
            }.distinctBy { it.target.id }
        } finally {
            connection.disconnect()
        }
    }
}
