package dev.wut.browser.lab

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.nio.file.Files

class LabStoreTest {
    @Test fun onlyExplicitlyPairedGameRunsCompareAndTheLinkStaysPrivate() {
        val dir = Files.createTempDirectory("lab-pair").toFile()
        try {
            val store = LabStore(dir)
            fun run(mode: Mode, at: Long) = Trial(mode, Batch.B, 1, at, 0).apply {
                accept(Reading(1000, cpu = 15.0, temp = 35.0))
            }.report(60_000, End.TIMER, 35)
            store.add(run(Mode.GAME, 1))
            val baseline = store.history().single()
            store.add(run(Mode.GAME, 2))
            store.add(run(Mode.APP_VIEW, 3))
            assertNull(latestComparison(store.history(), Mode.APP_VIEW))
            store.add(run(Mode.APP_VIEW, 4), baseline.id)
            val history = LabStore(dir).history()
            val shared = history.single { it.summary.time == 4L }
            assertEquals(baseline.summary to shared.summary, latestComparison(history, Mode.APP_VIEW))
            for (asCsv in listOf(true, false)) {
                val exported = String(store.export(shared.id, asCsv))
                assertFalse(exported.contains("baselineId"))
                assertFalse(exported.contains(baseline.id))
            }
            store.delete(baseline.id)
            assertNull(latestComparison(store.history(), Mode.APP_VIEW))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun comparisonsRequireCompleteMatchingRunsAndClockStillPairsAutomatically() {
        val s = Trial(Mode.GAME, Batch.A, 1, 1, 0).apply {
            accept(Reading(1000))
        }.summary(60_000, End.TIMER)
        val direct = HistoryEntry("id", s)
        val shared = HistoryEntry("view", s.copy(mode = Mode.APP_VIEW), direct.id)
        for (invalid in listOf(s.copy(batch = Batch.B), s.copy(target = 5, duration = 300_000),
            s.copy(count = 0), s.copy(duration = 59_999), s.copy(end = End.USER), s.copy(mode = Mode.APP_MP4))) {
            assertNull(latestComparison(listOf(shared, direct.copy(summary = invalid)), Mode.APP_VIEW))
        }
        assertNull(latestComparison(listOf(direct, shared.copy(summary = shared.summary.copy(end = End.REVOKED))), Mode.APP_VIEW))
        val clock = direct.copy(summary = s.copy(mode = Mode.CLOCK))
        val mirror = HistoryEntry("mirror", s.copy(mode = Mode.CLOCK_SHARE))
        assertEquals(clock.summary to mirror.summary, latestComparison(listOf(mirror, clock), Mode.CLOCK_SHARE))
    }

    @Test fun localHistorySurvivesReopenAndSupportsBoundedDeleteAndBothFormats() {
        val dir = Files.createTempDirectory("lab").toFile()
        try {
            repeat(KEEP + 2) {
                val run = Trial(Mode.GAME, Batch.A, 1, it.toLong(), 0)
                run.accept(Reading(1000, pss = 4070, battery = 51))
                LabStore(dir).add(run.report(1000, End.USER, 36))
            }
            val store = LabStore(dir)
            assertEquals(KEEP, store.history().size)
            val item = store.history().first()
            val json = JSONObject(String(store.export(item.id, false)))
            assertEquals(item.summary, Summary.fromJson(json.getJSONObject("summary")))
            assertEquals(4070, json.getJSONArray("series").getJSONObject(0).getInt("wutPssKiB"))
            assertTrue(String(store.export(item.id, true)).contains("4070"))
            assertThrows(IllegalArgumentException::class.java) { store.export("../other", false) }
            store.delete(item.id)
            assertEquals(KEEP-1, store.history().size)
            store.clear()
            assertTrue(store.history().isEmpty())
        } finally {
            dir.deleteRecursively()
        }
    }
}
