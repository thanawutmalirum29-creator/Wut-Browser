package dev.wut.browser.lab

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.util.Locale

class LabReportTest {
    @Test fun readingsAreBoundedAndTimedByElapsedTime() {
        val t = Trial(Mode.CLOCK_SHARE, Batch.B, 1, 1700000000000, 10)
        t.accept(Reading(1000, 10.0, 2048, 90, 34.0, source = 60.0, drawn = 59.0, p50 = 17, p95 = 22, skipped = 1))
        t.accept(Reading(2000, 20.0, 4096, 89, 36.0, source = 60.0, drawn = 0.0, skipped = 4, stalled = true))
        assertThrows(IllegalArgumentException::class.java) { t.accept(Reading(2000)) }
        assertThrows(IllegalArgumentException::class.java) { t.accept(Reading(60001)) }
        val s = t.summary(99999, End.TIMER)
        assertEquals(60000L, s.duration)
        assertEquals(15.0, s.cpu)
        assertEquals(3.0, s.memory)
        assertEquals(29.5, s.drawn)
        assertEquals(1, s.batteryUsed)
        assertEquals(4, s.drop)
        assertEquals(1, s.stalls)
        assertEquals(s, Summary.fromJson(JSONObject(s.asJson().toString())))
    }

    @Test fun exportsKeepMissingValuesDistinctFromZero() {
        for (n in minutes) {
            val t = Trial(Mode.GAME, Batch.A, n, 43, 100)
            t.accept(Reading(1200, 0.0, 1024, 97, 37.2, 2))
            val json = t.report(2200, End.USER, 35)
            assertEquals(2100, json.getJSONObject("summary").getInt("elapsedTotalMs"))
            assertTrue(json.getJSONArray("series").getJSONObject(0).isNull("clockSourceFps"))
            val (header, row) = csv(json).split("\r\n")
            val fields = header.split(",").zip(row.split(",")).toMap()
            assertEquals("0.00", fields["wutCpuPercentOneCore"])
            assertEquals("", fields["clockSourceFps"])
            assertEquals("37.20", fields["batteryC"])
        }
        assertThrows(IllegalArgumentException::class.java) { Trial(Mode.GAME, Batch.A, 60, 0, 0) }
    }

    @Test fun corruptedPayloadCannotInjectSpreadsheetFormulas() {
        val t = Trial(Mode.APP_VIEW, Batch.D, 5, 1, 2)
        t.accept(Reading(1000, received = 27.0))
        val report = t.report(4999, End.REVOKED, 36)
        report.getJSONArray("series").getJSONObject(0).put("clockSourceFps", "=test(123)")
        assertFalse(csv(report).contains("=test"))
        assertFalse(report.toString().lowercase(Locale.ROOT).contains("package"))
        report.getJSONObject("summary").put("mode", "=test(123)")
        assertThrows(IllegalArgumentException::class.java) { csv(report) }
    }

    @Test fun screenOrSelfOrLostForegroundCannotOpenTheOutput() {
        for (probe in listOf(
            { s: ScopeCheck -> s.observe(true, true, false, true) },
            { s: ScopeCheck -> s.observe(false, true, false, false) },
            { s: ScopeCheck -> s.observe(true, false, false, false) },
            { s: ScopeCheck -> s.observe(true, true, true, false) }
        )) {
            val s = ScopeCheck()
            assertEquals(ScopeCheck.Decision.REJECT, probe(s))
            assertEquals(ScopeCheck.Decision.REJECT, s.observe(true, true, false, false))
        }
    }

    @Test fun noVisibilitySignalNeverEnablesOutputAndLockRevokes() {
        val s = ScopeCheck()
        assertEquals(ScopeCheck.Decision.WAIT, s.observe(true, true, false, null))
        assertEquals(ScopeCheck.Decision.READY, s.observe(true, true, false, false))
        assertEquals(ScopeCheck.Decision.READY, s.observe(false, true, false, true))
        assertEquals(ScopeCheck.Decision.REJECT, s.observe(false, false, false, true))
    }
}
