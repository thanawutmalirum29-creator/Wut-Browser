package dev.wut.browser

import android.content.Context
import android.os.PowerManager
import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.WebResourceResponse
import android.widget.FrameLayout
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.CloudTabReceiver
import dev.wut.browser.engine.DirectHosts
import dev.wut.browser.host.HostSessions
import dev.wut.browser.host.HostVideoCapabilities
import dev.wut.browser.host.HostedWebView
import dev.wut.browser.host.PeerGrants
import dev.wut.browser.host.PrivateHost
import dev.wut.browser.ui.ReceiverView
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Only run on two separate disposable AVDs. The driver passes one invitation
 * through their private directories, never in arguments or test output.
 */
@RunWith(AndroidJUnit4::class)
class PairedTrialDeviceTest {
    private val context get() = ApplicationProvider.getApplicationContext<Context>()
    private val site = "https://owned.example.test/"
    private fun file(name: String) = context.filesDir.resolve("paired-$name")
    private fun flag(name: String) = file(name).writeText("1")
    private fun report(name: String, data: JSONObject) = file(name).writeText(data.toString())

    @Test fun sender() = runBlocking {
        val editor = context.assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
        val loads = AtomicInteger()
        val grants = PeerGrants()
        val tabs = HostSessions(SystemClock::elapsedRealtime) { profile, height, url ->
            HostedWebView(context, profile, height, url, editor) { target ->
                check(target == site)
                loads.incrementAndGet()
                val html = """<!doctype html><html><head><title>Paired motion</title></head>
                    <body><script>
                    let n = 0
                    setInterval(()=>document.body.style.background='hsl('+(++n*31%360)+' 85% 50%)',65)
                    </script></body></html>"""
                WebResourceResponse("text/html","utf-8",html.byteInputStream())
            }
        }
        tabs.videoCapabilities = HostVideoCapabilities.discover()
        val host = withContext(Dispatchers.IO) { PrivateHost(context,tabs,grants) }
        val power = context.getSystemService(PowerManager::class.java)
        val record = JSONObject()
        var previous: List<String>? = null
        ActivityScenario.launch(MainActivity::class.java).use {
            try {
                withContext(Dispatchers.Main) {
                    host.start()
                    // Android Emulator's alias to the isolated runner loopback.
                    file("invite").writeText(grants.invite(listOf("10.0.2.2"),false))
                    flag("ready")
                }
                withTimeout(280_000) {
                    while (!file("finish").exists()) {
                        delay(500)
                        withContext(Dispatchers.Main) {
                            val state = host.report()
                            val rows = tabs.snapshot()
                            if (rows.length() == 1) {
                                val row = rows.getJSONObject(0)
                                val keys = listOf("session","owner","id","profile","url","seq").map { k -> row.getString(k) }
                                check(row.getString("url")==site && row.getLong("seq")==0L)
                                if (previous == null) previous = keys else check(previous==keys)
                            }
                            check(rows.length() <= 1 && loads.get() <= 1)
                            record.put("loads",loads.get()).put("frames",state.getLong("frames"))
                                .put("cpu",state.optLong("cpu")).put("thermal",state.getInt("thermal")).put("displays",rows.length())
                                .put("screenOn",power.isInteractive).put("saver",power.isPowerSaveMode)
                                .put("sameTab",previous!=null && rows.length()==1)
                            if (rows.length() > 0) record.put("encoder",
                                state.getJSONArray("dashboard").getJSONObject(0).optString("encoderFormat","unconfirmed"))
                            report("host",record)
                        }
                    }
                }
                withContext(Dispatchers.Main) {
                    check(previous!=null && loads.get()==1 && tabs.count==1)
                    check(grants.devices.size==1)
                    host.manage("revoke",grants.devices.keys.single()) {}
                    check(grants.devices.isEmpty() && tabs.count==0)
                    flag("revoked")
                }
                delay(2000)
            } finally {
                file("invite").delete()
                withContext(Dispatchers.Main) { host.close(); tabs.close() }
            }
        }
    }

    @Test fun receiver() = runBlocking {
        val saved = DirectHosts(SessionStore(context))
        val machine = saved.pair(file("invite").readText())
        file("invite").delete()
        check(machine.available && machine.direct)
        val tab = BrowserTab(url=site,cloud=machine.target)
        var latest = JSONObject()
        var lost = false
        var samples = 0
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            lateinit var view: ReceiverView
            scenario.onActivity { activity ->
                view = ReceiverView(activity)
                activity.addContentView(view,FrameLayout.LayoutParams(640,360))
                CloudTabReceiver(activity,emptyList(),location={},alternative={_,_->lost=true},
                    lost={_,_->lost=true},sample={ latest=it; samples++ }).load(view,tab,false)
            }
            suspend fun inspect(): JSONObject = withTimeout(10000) {
                val result = CompletableDeferred<String>()
                withContext(Dispatchers.Main) {
                    view.evaluateJavascript("""(() => {
                        const i=window.wutTab?.info()
                        return {rate:document.querySelector('#rate')?.value,status:i?.status||'boot',page:i?.title==='Paired motion',
                          frames:Number(document.querySelector('#snapshot')?.dataset.frame||0)}
                    })()""") { result.complete(it) }
                }
                val value=result.await()
                if (value.startsWith("{")) JSONObject(value) else JSONObject()
            }
            try {
                withTimeout(240_000) {
                    while (!file("done").exists()) {
                        delay(500)
                        val control = file("rate")
                        if (control.exists()) {
                            val rate = control.readText().trim()
                            check(rate == "s5" || rate == "auto")
                            control.delete()
                            withContext(Dispatchers.Main) {
                                view.evaluateJavascript("""(() => {
                                    const option = document.querySelector('#rate')
                                    option.value = '$rate'
                                    option.dispatchEvent(new Event('change'))
                                })()""", null)
                            }
                        }
                        val actual = inspect()
                        withContext(Dispatchers.Main) {
                            check(!lost)
                            actual.put("samples",samples)
                            for (key in listOf("rtt","sent","painted","load","height","reconnects","mode","frame","captureMs","encodeMs","requestedFps","replyBytes")) {
                                if (latest.has(key)) actual.put(key,latest.get(key))
                            }
                            report("receiver",actual)
                        }
                    }
                }
                check(samples>0)
            } finally {
                withContext(Dispatchers.Main) { (view.parent as? ViewGroup)?.removeView(view); view.destroy() }
            }
        }
    }
}
