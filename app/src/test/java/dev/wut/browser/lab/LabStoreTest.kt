package dev.wut.browser.lab

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.nio.file.Files

class LabStoreTest {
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
