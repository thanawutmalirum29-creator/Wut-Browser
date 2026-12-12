package dev.wut.browser.fixtures

import android.content.Context
import android.os.Process
import android.os.SystemClock
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/** Read-only process evidence at a known fixture population; no name-only renderer attribution. */
class ProfileProcessMetrics(private val context: Context) {
    fun capture(label: String): JSONObject {
        require(label.matches(Regex("[a-z0-9-]+")))
        val folder = File(context.filesDir, "independent-session-metrics/$label").apply { mkdirs() }
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        fun shell(name: String, command: String): String {
            val text = runCatching { device.executeShellCommand(command) }.getOrElse { "unavailable: $it" }
            File(folder, name).writeText(text)
            return text
        }
        val start = SystemClock.elapsedRealtime()
        val result = JSONObject().put("label", label).put("startedElapsedMs", start)
            .put("timestampEpochMs", System.currentTimeMillis())
            .put("rendererAttribution", "unavailable").put("renderers", JSONArray())
            .put("scope", "App/instrumentation process and only renderer PIDs verified by live service binding, process list, and meminfo identity; not per-tab or game-only memory")
            .put("rawEvidenceDirectory", "files/independent-session-metrics/$label")
        val names = Regex("(?m)^\\s*(\\d+)\\s+(\\S+)\\s*$").findAll(shell("process-list.txt", "ps -A -o PID,NAME"))
            .associate { it.groupValues[1].toInt() to it.groupValues[2] }
        val mainPid = Process.myPid()
        if (names[mainPid] != PACKAGE) return result.put("unavailableReason", "Main-process identity was not verified")
        val services = shell("service-bindings.txt", "dumpsys activity services")
        val bound = linkedMapOf<Int, String>()
        Regex("(?m)^\\s*\\* ServiceRecord\\{").split(services).drop(1).forEach { block ->
            val client = Regex("Client AppBindRecord\\{[^\\n]*\\bProcessRecord\\{[^\\n]*\\b$mainPid:${Regex.escape(PACKAGE)}/").containsMatchIn(block)
            val process = Regex("(?m)^\\s*app=ProcessRecord\\{\\S+\\s+(\\d+):([^/\\s}]+)/").find(block)
            if (client && process != null) {
                val pid = process.groupValues[1].toInt()
                val name = process.groupValues[2]
                if (pid != mainPid && "sandboxed_process" in name && names[pid] == name) bound[pid] = name
            }
        }
        val renderers = JSONArray()
        var sum = 0L
        var allAvailable = true
        (linkedMapOf(mainPid to PACKAGE) + bound).forEach { (pid, name) ->
            val raw = shell("meminfo-$pid.txt", "dumpsys meminfo $pid")
            val identity = Regex("\\*\\* MEMINFO in pid (\\d+) \\[([^]]+)] \\*\\*").find(raw)
            val verified = identity?.groupValues?.get(1)?.toIntOrNull() == pid && identity.groupValues[2] == name
            val pss = if (verified) Regex("(?m)^\\s*TOTAL PSS:\\s*(\\d+)").find(raw)?.groupValues?.get(1)?.toLongOrNull() else null
            val item = JSONObject().put("pid", pid).put("processName", name).put("memoryIdentityVerified", verified)
                .put("pssKb", pss ?: JSONObject.NULL)
            if (pss == null) allAvailable = false else sum += pss
            if (pid == mainPid) result.put("main", item) else renderers.put(item.put("associationProof", "Exact app PID in Client AppBindRecord and renderer app PID in ServiceRecord; both checked against ps"))
        }
        result.put("renderers", renderers).put("finishedElapsedMs", SystemClock.elapsedRealtime())
        if (renderers.length() > 0) result.put("rendererAttribution", "verified-service-bindings")
        else result.put("rendererUnavailableReason", "No renderer binding was verified; renderer total is not inferred")
        result.put("verifiedMainAndRendererPssKb", if (allAvailable && renderers.length() > 0) sum else JSONObject.NULL)
        File(folder, "sample.json").writeText(result.toString(2))
        return result
    }

    companion object { private const val PACKAGE = "dev.wut.browser" }
}
