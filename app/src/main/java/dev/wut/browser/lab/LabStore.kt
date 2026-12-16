package dev.wut.browser.lab

import org.json.JSONObject
import java.io.File
import java.util.UUID

internal data class HistoryEntry(val id: String, val summary: Summary)

/** Access from the serial IO queue. Each completed trial is committed by one rename. */
internal class LabStore(private val dir: File) {
    private fun records() = dir.listFiles().orEmpty().filter { it.isFile && it.extension == "jsonl" }
        .sortedByDescending { it.lastModified() }

    fun history(): List<HistoryEntry> = records().mapNotNull { file ->
        runCatching {
            // The summary occupies the first line, so loading history never decodes all samples.
            val first = file.bufferedReader().use { it.readLine() }
            HistoryEntry(file.nameWithoutExtension, Summary.fromJson(JSONObject(first)))
        }.getOrNull()
    }

    private fun path(id: String) = File(dir, UUID.fromString(id).toString() + ".jsonl")

    fun add(report: JSONObject) {
        check(dir.isDirectory || dir.mkdirs())
        val summary = Summary.fromJson(report.getJSONObject("summary"))
        val temp = File.createTempFile("trial", ".tmp", dir)
        try {
            val out = path(UUID.randomUUID().toString())
            temp.outputStream().use { stream ->
                stream.write((summary.asJson().toString() + "\n" + report.toString()).toByteArray())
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
