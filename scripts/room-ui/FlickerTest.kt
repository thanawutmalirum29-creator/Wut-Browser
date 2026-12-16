package dev.wut.browser.ui

import androidx.compose.runtime.*
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import android.content.Context
import android.view.View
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
            println("$label detaches=${view.detaches} sizes=${view.sizes} viewport=${view.width}x${view.height} scale=${view.scaleX}")
        }
        sample("initial")
        repeat(6) { ui.runOnIdle { loading = !loading } }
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
        repeat(6) { ui.runOnIdle { loading = !loading } }
        sample("loaded")
        ui.runOnIdle {
            val view = probes.getValue("a")
            assertEquals(0, view.detaches)
            assertEquals(2, view.sizes)
        }
    }
}
