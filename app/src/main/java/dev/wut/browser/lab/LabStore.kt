package dev.wut.browser.lab

import org.json.JSONObject
import java.io.File
import java.util.UUID

internal data class HistoryEntry(val id: String, val summary: Summary, val baselineId: String? = null)

internal val Summary.complete: Boolean
    get() = end == End.TIMER && count > 0 && target in minutes && duration == target * 60_000L

/** The system picker does not disclose the shared game's identity. Only compare an
 * explicitly linked round. Losing a reference must never select another game. */
internal fun latestComparison(entries: List<HistoryEntry>, shared: Mode): Pair<Summary, Summary>? {
    val direct = when (shared) {
        Mode.CLOCK_SHARE -> Mode.CLOCK
        Mode.APP_VIEW -> Mode.GAME
        else -> return null
    }
    return entries.firstNotNullOfOrNull { entry ->
        val after = entry.summary
        if (after.mode != shared || !after.complete) return@firstNotNullOfOrNull null
        val before = entries.firstOrNull { candidate ->
            val s = candidate.summary
            (direct == Mode.CLOCK || candidate.id == entry.baselineId) &&
                s.mode == direct && s.complete && s.batch == after.batch && s.target == after.target
        }
        before?.summary?.let { it to after }
    }
}

/** Access from the serial IO queue. Each completed trial is committed by one rename. */
internal class LabStore(private val dir: File) {
    private fun records() = dir.listFiles().orEmpty().filter { it.isFile && it.extension == "jsonl" }
        .sortedByDescending { it.lastModified() }

    fun history(): List<HistoryEntry> = records().mapNotNull { file ->
        runCatching {
            // The summary occupies the first line, so loading history never decodes all samples.
            val first = JSONObject(file.bufferedReader().use { it.readLine() })
            HistoryEntry(file.nameWithoutExtension, Summary.fromJson(first), first.optString("baselineId").ifEmpty { null })
        }.getOrNull()
    }

    private fun path(id: String) = File(dir, UUID.fromString(id).toString() + ".jsonl")

    fun add(report: JSONObject, baselineId: String? = null) {
        check(dir.isDirectory || dir.mkdirs())
        val summary = Summary.fromJson(report.getJSONObject("summary"))
        // Link only the private index. JSON/CSV exports keep their original numeric schema.
        val index = summary.asJson()
        if (baselineId != null && summary.mode == Mode.APP_VIEW && summary.complete) {
            index.put("baselineId", UUID.fromString(baselineId).toString())
        }
        val temp = File.createTempFile("trial", ".tmp", dir)
        try {
            val out = path(UUID.randomUUID().toString())
            temp.outputStream().use { stream ->
                stream.write((index.toString() + "\n" + report.toString()).toByteArray())
                stream.fd.sync()
            }
            check(temp.renameTo(out))
            records().filter { it != out }.drop(KEEP - 1).forEach { check(it.delete()) }
        } finally {
            temp.delete()
        }
    }

    fun export(id: String, asCsv: Boolean): ByteArray {
        val text = path(id).bufferedReader().use { reader -> reader.readLine(); checkNotNull(reader.readLine()) }
        return (if (asCsv) csv(JSONObject(text)) else text).toByteArray()
    }

    fun delete(id: String) { check(path(id).delete()) }
    fun clear() { records().forEach { check(it.delete()) } }
}
