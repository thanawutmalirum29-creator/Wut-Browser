package dev.wut.browser.lab

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import kotlin.math.roundToInt

internal enum class Mode { CLOCK, CLOCK_SHARE, GAME, APP_VIEW, APP_PNG, APP_MP4 }
internal enum class End { TIMER, USER, CLOSED, REVOKED, LOCKED, HIDDEN, RESIZED, FAILED, SAVED }
internal enum class Batch { A, B, C, D }

internal val minutes = listOf(1, 5, 10, 30)
internal const val KEEP = 20

/** A numeric schema, not a dump of the app, picker intent, WebView or directory names. */
internal data class Reading(
    val ms: Long, val cpu: Double? = null, val pss: Int? = null, val battery: Int? = null,
    val temp: Double? = null, val thermal: Int? = null,
    val source: Double? = null, val drawn: Double? = null, val received: Double? = null,
    val p50: Int? = null, val p95: Int? = null, val skipped: Int? = null,
    val width: Int? = null, val height: Int? = null, val stalled: Boolean? = null
) {
    fun values() = listOf(ms, cpu, pss, battery, temp, thermal, source, drawn, received, p50, p95, skipped, width, height, stalled)
    companion object {
        val fields = listOf("elapsedMs", "wutCpuPercentOneCore", "wutPssKiB", "batteryPercent", "batteryC",
            "thermalStatus", "clockSourceFps", "clockDrawFps", "projectionFramesPerSecond", "clockP50Ms",
            "clockP95Ms", "clockSkippedTotal", "width", "height", "stalled")
    }
}

internal data class Summary(val batch: Batch, val mode: Mode, val time: Long, val duration: Long,
    val target: Int, val end: End, val count: Int, val cpu: Double?, val memory: Double?,
    val source: Double?, val drawn: Double?, val received: Double?, val drop: Int?,
    val temperature: Double?, val batteryUsed: Int?, val stalls: Int) {
    fun asJson(): JSONObject = obj(head, listOf(batch.name, mode.name, time, duration, target, end.name,
        count, cpu, memory, source, drawn, received, drop, temperature, batteryUsed, stalls))

    companion object {
        val head = listOf("batch", "mode", "startedEpochMs", "elapsedTotalMs", "targetMinutes", "end",
            "samples", "meanWutCpu", "meanWutPssMiB", "meanSourceFps", "meanDrawFps", "meanProjectionFps",
            "clockSkipped", "peakBatteryC", "batteryUsedPoints", "stalledSamples")
        fun fromJson(o: JSONObject): Summary {
            fun num(k: String) = if (o.isNull(k)) null else o.getDouble(k).takeIf(Double::isFinite)
            return Summary(Batch.valueOf(o.getString("batch")), Mode.valueOf(o.getString("mode")),
                o.getLong("startedEpochMs"), o.getLong("elapsedTotalMs"), o.getInt("targetMinutes"),
                End.valueOf(o.getString("end")), o.getInt("samples"), num("meanWutCpu"), num("meanWutPssMiB"),
                num("meanSourceFps"), num("meanDrawFps"), num("meanProjectionFps"), num("clockSkipped")?.toInt(),
                num("peakBatteryC"), num("batteryUsedPoints")?.toInt(), o.getInt("stalledSamples"))
        }
    }
}

private fun obj(names: List<String>, values: List<Any?>) = JSONObject().apply {
    require(names.size == values.size)
    names.zip(values).forEach { (name, value) -> put(name, value ?: JSONObject.NULL) }
}

internal fun Double.rounded() = (this * 100.0).roundToInt() / 100.0

internal class Trial(val mode: Mode, val batch: Batch, val target: Int, val wall: Long, val started: Long) {
    init { require(target in minutes) }
    val limit = target * 60_000L
    private val data = mutableListOf<Reading>()

    fun accept(r: Reading) {
        require(r.ms in 0..limit && r.ms > (data.lastOrNull()?.ms ?: -1L))
        require(data.size < 2_000)
        data.add(r)
    }

    fun summary(now: Long, end: End): Summary {
        fun avg(f: (Reading) -> Double?) = data.mapNotNull(f).average().takeIf(Double::isFinite)?.rounded()
        val battery = data.mapNotNull { it.battery }
        return Summary(batch, mode, wall, (now - started).coerceIn(0, limit), target, end, data.size,
            avg { it.cpu }, avg { it.pss?.div(1024.0) }, avg { it.source }, avg { it.drawn }, avg { it.received },
            data.mapNotNull { it.skipped }.maxOrNull(), data.mapNotNull { it.temp }.maxOrNull(),
            if (battery.size >= 2) battery.first() - battery.last() else null, data.count { it.stalled == true })
    }

    fun report(now: Long, end: End, api: Int): JSONObject = JSONObject().apply {
        put("schema", 1)
        put("androidApi", api)
        put("summary", summary(now, end).asJson())
        put("series", JSONArray().apply { data.forEach { put(obj(Reading.fields, it.values())) } })
    }
}

/** CSV uses only enums and numbers generated here. Never include a package name or user label. */
internal fun csv(report: JSONObject): String = buildString {
    val summary = Summary.fromJson(report.getJSONObject("summary")).asJson()
    val samples = report.getJSONArray("series")
    val columns = Summary.head + "androidApi" + Reading.fields
    append(columns.joinToString(",")).append("\r\n")
    for (i in 0 until maxOf(1, samples.length())) {
        val row = samples.optJSONObject(i)
        val values = Summary.head.map { summary.opt(it) } + report.getInt("androidApi") +
            Reading.fields.map { row?.opt(it)?.takeIf { v -> v is Number || v is Boolean } }
        append(values.joinToString(",") { v ->
            when (v) {
                null, JSONObject.NULL -> ""
                is Double -> String.format(Locale.ROOT, "%.2f", v)
                else -> v.toString()
            }
        }).append("\r\n")
    }
}

/** No surface with user-visible or writable output until the host is in front,
 * absent from the recording and the selected task is hidden behind it. */
internal class ScopeCheck {
    enum class Decision { WAIT, REJECT, READY }
    var decision = Decision.WAIT
        private set
    fun observe(foreground: Boolean, unlocked: Boolean, ownWindowRecorded: Boolean, targetVisible: Boolean?): Decision {
        if (decision == Decision.REJECT) return decision
        if (!unlocked || ownWindowRecorded || (decision == Decision.WAIT && (!foreground || targetVisible == true))) {
            decision = Decision.REJECT
        } else if (targetVisible == false) decision = Decision.READY
        return decision
    }
}
