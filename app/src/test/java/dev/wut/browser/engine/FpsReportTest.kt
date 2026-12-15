package dev.wut.browser.engine

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class FpsReportTest {
    @Test fun onlyBoundedMeasurementsLeaveTheReceiver() {
        var now = 12_000L
        val report = FpsReport { now }
        val view = Any()
        val row = JSONObject().put("state", "Online").put("mode", "snapshot")
            .put("painted", 0).put("sent", 7.5).put("rtt", 90).put("load", 2)
            .put("url", "https://secret.example").put("token", "secret").put("title", "secret")
        report.addSample(row, view, "wifi")
        now += 1_000
        report.lifecycle(false)
        now += 10_000
        report.lifecycle(true)
        report.addSample(row.put("state", "Recovering"), view, "mobile")
        now += 1_000
        report.addSample(row.put("state", "Online").put("sent", "secret").put("painted", -1)
            .put("rtt", 999999999), Any(), "secret")
        val file = FpsReport.encode(report.snapshot(), "test", 35)
        assertFalse(file.contains("secret"))
        val data = JSONObject(file)
        val timeline = data.getJSONArray("timeline")
        assertEquals(5, timeline.length())
        assertEquals("background", timeline.getJSONObject(1).getString("event"))
        assertEquals("foreground", timeline.getJSONObject(2).getString("event"))
        assertFalse(timeline.getJSONObject(3).has("painted"))
        assertEquals(2, timeline.getJSONObject(4).getInt("segment"))
        assertEquals(12000L, data.getLong("durationMs"))
        val summary = data.getJSONObject("summary")
        assertEquals(0.0, summary.getJSONObject("painted").getDouble("mean"), 0.0)
        assertEquals(1, summary.getJSONObject("rtt").getInt("samples"))
        assertEquals(7.5, summary.getJSONObject("sent").getDouble("mean"), 0.0)
    }

    @Test fun historyIsLimitedAndExpiresWithoutNewFrames() {
        var now = 0L
        val report = FpsReport { now }
        val view = Any()
        val row = JSONObject().put("mode", "rtc").put("state", "Online").put("sent", 10)
        repeat(500) { report.addSample(row, view, "wifi"); now += 100 }
        assertTrue(report.hasSamples())
        assertEquals(360, report.snapshot().size)
        assertFalse(report.snapshot().last().second.has("sent"))
        now += 300_000
        assertFalse(report.hasSamples())
        assertTrue(report.snapshot().isEmpty())
    }
}
