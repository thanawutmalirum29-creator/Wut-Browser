package dev.wut.browser.ui

import androidx.compose.runtime.*
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import android.content.Context
import android.view.View
import dev.wut.browser.host.HostViewport
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w360dp-h800dp-mdpi")
class FlickerTest {
    // Register a blank activity in the test sandbox only. Do not launch the browser or game.
    @get:Rule(order = 0) val registerActivity = object : org.junit.rules.ExternalResource() {
        override fun before() {
            val app = org.robolectric.RuntimeEnvironment.getApplication()
            val pm = org.robolectric.Shadows.shadowOf(app.packageManager)
            pm.addActivityIfNotPresent(android.content.ComponentName(app, androidx.activity.ComponentActivity::class.java))
        }
    }
    @get:Rule(order = 1) val ui = createComposeRule()

    class Probe(context:Context): View(context) {
        var detaches = 0
        var sizes = 0
        override fun onDetachedFromWindow() { detaches++; super.onDetachedFromWindow() }
        override fun onSizeChanged(w:Int,h:Int,oldw:Int,oldh:Int) { sizes++ }
    }

    private fun checkFit(view: Probe) {
        val frame = view.parent as PaneFrame
        assertEquals(frame.width.toFloat(), view.width * view.scaleX, .01f)
        assertEquals(frame.height.toFloat(), view.height * view.scaleY, .01f)
        assertEquals(0f, view.translationX, .01f)
        assertEquals(0f, view.translationY, .01f)
        assertEquals(view.scaleX, view.scaleY, .005f)
    }

    @Test fun eachPaneCanUseTheWholeGridAndReturnWithoutDetaching() {
        val ids = List(12) { "tab$it" }
        var enlarged by mutableStateOf<String?>(null)
        val probes = mutableMapOf<String, Probe>()
        ui.setContent {
            Box(Modifier.width(360.dp).height(720.dp)) {
                PaneGrid(ids, enlarged, .5f, .5f, {}, {}) { id ->
                    PaneSurface(true, 100, { context -> probes.getOrPut(id) { Probe(context) } },
                        onDown = {})
                }
            }
        }
        val normal = ui.runOnIdle { probes.mapValues { it.value.scaleX } }
        for (id in ids) {
            ui.runOnIdle { enlarged = id }
            ui.runOnIdle {
                val view = probes.getValue(id)
                val frame = view.parent as PaneFrame
                checkFit(view)
                assertEquals(360, frame.width)
                assertEquals(720, frame.height)
                assertTrue(view.scaleX > normal.getValue(id))
                assertEquals(listOf(id), probes.filterValues { (it.parent as PaneFrame).width == 360 }.keys.toList())
            }
        }
        ui.runOnIdle { enlarged = null }
        ui.runOnIdle {
            assertEquals(normal, probes.mapValues { it.value.scaleX })
            probes.values.forEach(::checkFit)
            assertTrue(probes.values.all { it.detaches == 0 })
        }
    }

    @Test fun sevenPortraitGamesStayVisibleAtTheirOriginalResolution() {
        val ids = List(7) { "tab$it" }
        val probes = mutableMapOf<String, Probe>()
        var count by mutableIntStateOf(7)
        ui.setContent {
            Box(Modifier.size(360.dp, 520.dp)) {
                PaneGrid(ids.take(count), null, .5f, .5f, {}, {}, gameAspect = .45f) { id ->
                    Column {
                        Spacer(Modifier.height(36.dp))
                        PaneSurface(true, 100, { probes.getOrPut(id) { Probe(it) } }, {}, gameSize = HostViewport.game)
                    }
                }
            }
        }
        fun checkGrid() = ui.runOnIdle {
            val bounds = ids.map { id ->
                val page = probes.getValue(id)
                val frame = page.parent as PaneFrame
                assertEquals(360, page.width)
                assertEquals(800, page.height)
                assertEquals(1, page.sizes)
                if (id != ids.last()) assertEquals(0, page.detaches)
                assertEquals(page.scaleX, page.scaleY, .001f)
                assertTrue(page.width * page.scaleX >= 89f)
                assertEquals(frame.width.toFloat(), page.width * page.scaleX + 2 * page.translationX, .01f)
                assertEquals(frame.height.toFloat(), page.height * page.scaleY + 2 * page.translationY, .01f)
                val rect = android.graphics.Rect()
                assertTrue(frame.getGlobalVisibleRect(rect))
                assertEquals(frame.width, rect.width())
                assertEquals(frame.height, rect.height())
                rect
            }
            assertEquals(listOf(90,90,90,90,120,120,120), bounds.map { it.width() })
            assertEquals(2, bounds.map { it.top }.distinct().size)
            bounds
        }
        val original = checkGrid()
        ui.runOnIdle { count = 6 }
        ui.waitForIdle()
        ui.runOnIdle { count = 7 }
        assertEquals(original.take(6), checkGrid().take(6))
    }

    @Test fun resizeAndFocus() {
        var ids by mutableStateOf(listOf("a","b"))
        var loading by mutableStateOf(false)
        var focused by mutableStateOf(false)
        var fraction by mutableFloatStateOf(0.5f)
        val probes = mutableMapOf<String, Probe>()
        ui.setContent {
            Box(Modifier.fillMaxWidth().height(720.dp)) {
                PaneGrid(ids, if (focused) "a" else null, fraction, .5f, {}, {}) { id ->
                    PaneSurface(ids.size > 1, if (loading) 50 else 100,
                        { context -> probes.getOrPut(id) { Probe(context) } }, {})
                }
            }
        }
        fun sample(label: String) = ui.runOnIdle {
            val view = probes.getValue("a")
            probes.filterKeys { it in ids }.values.forEach(::checkFit)
            println("$label detaches=${view.detaches} sizes=${view.sizes} viewport=${view.width}x${view.height} scale=${view.scaleX}")
        }
        sample("initial")
        val initialSizes = ui.runOnIdle { probes.mapValues { it.value.sizes } }
        repeat(6) { ui.runOnIdle { loading = !loading } }
        ui.runOnIdle { assertEquals(initialSizes, probes.mapValues { it.value.sizes }) }
        sample("progress")
        repeat(6) { i -> ui.runOnIdle { fraction = .3f + i*.05f } }
        sample("drag")
        ui.runOnIdle { ids = listOf("a","b","c","d") }
        sample("four")
        ui.runOnIdle { focused = true }
        sample("review")
        ui.runOnIdle { focused = false }
        sample("return")
        ui.runOnIdle { ids = listOf("a") }
        sample("one")
        val oneSizes = ui.runOnIdle { probes.mapValues { it.value.sizes } }
        repeat(6) { ui.runOnIdle { loading = !loading } }
        ui.runOnIdle { assertEquals(oneSizes, probes.mapValues { it.value.sizes }) }
        sample("loaded")
        ui.runOnIdle {
            val view = probes.getValue("a")
            assertEquals(0, view.detaches)
            checkFit(view)
            assertEquals(1f, view.scaleX, .001f)
        }
    }
}
