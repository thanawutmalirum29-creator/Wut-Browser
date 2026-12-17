package dev.wut.browser.ui

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.webkit.WebView
import dev.wut.browser.engine.fitOnResize
import dev.wut.browser.host.*
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[35])
class ScreenBridgeTest {
    @Test fun nativePinchAndZoomButtonsDisabled() {
        val view = WebView(RuntimeEnvironment.getApplication())
        view.settings.setSupportZoom(true)
        view.settings.builtInZoomControls = true
        view.fitOnResize()
        assertFalse(view.settings.supportZoom())
        assertFalse(view.settings.builtInZoomControls)
        assertFalse(view.settings.displayZoomControls)
        view.destroy()
    }

    @Test fun pairedScreenBridgeSendsOnlyOneRequestAndStopsAfterRevocation() = runBlocking {
        val now = System.currentTimeMillis()
        val grants = PeerGrants { now }
        val device = PeerGrants.Device(PeerWire.token(),"Fixture",now)
        grants.devices[device.handle] = device
        val change = ScreenRequest()
        val ticket = change.describe().getString("ticket")
        var requests = 0
        var saved = 0
        val endpoint = Messenger(Handler(Looper.getMainLooper()) { msg ->
            if (msg.what == PeerScreens.REQUEST) {
                val command = JSONObject(msg.data.getString("body")!!)
                if (change.request(command.getString("ticket"))) requests++
                msg.replyTo.send(Message.obtain().apply {
                    data = Bundle().apply { putString("reply",change.describe().toString()) }
                })
            }
            true
        })
        val bridge = PeerScreens(device.handle,endpoint)
        fun receive(): PeerGrants.Request {
            val body = JSONObject().put("op","gameScreens").put("host",grants.id)
                .put("action","request").put("ticket",ticket)
            return grants.accept(PeerWire.seal(grants.id,device.key, JSONObject().put("at",now).put("body",body)))
        }
        repeat(2) {
            val response = async(start=CoroutineStart.UNDISPATCHED) { bridge.execute(receive(),grants) { saved++ } }
            shadowOf(Looper.getMainLooper()).idle()
            assertEquals("waiting",withTimeout(1500) { response.await() }.getString("status"))
        }
        assertEquals(2,saved)
        assertEquals(1,requests)
        assertTrue(change.decide(true))
        assertFalse(change.decide(true))
        bridge.stop()
        assertTrue(runCatching { bridge.execute(receive(),grants) {} }.isFailure)
    }
}
