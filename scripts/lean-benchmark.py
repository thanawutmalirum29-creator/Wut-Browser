"""Inject a private, non-distributable loopback fixture into a disposable git archive only."""
from pathlib import Path
import sys

root = Path(sys.argv[1]).resolve()
if (root/".git").exists() or not (root/"BENCHMARK_DISPOSABLE").is_file():
    raise SystemExit("Use a fresh extracted source archive")
src = root/"app/src/main/java/dev/wut/browser"
test = (root/"app/src/androidTest/java/dev/wut/browser/AndroidHostDeviceTest.kt").read_text()


def replace(text, before, after):
    assert text.count(before) == 1, before
    return text.replace(before, after)


# Hold package, signer and version constant for alternating A/B installs.
build = root/"scripts/lean-build.sh"
build.write_text(replace(build.read_text(), "build control wutLeanControl 16", "build control wutLeanControl 17"))
# The emulator cannot attest a hardware encoder. Exercise the real native library via software VP8.
publisher = src/"host/AndroidTabPublisher.kt"
publisher.write_text(replace(publisher.read_text(),
    """val hardware = HardwareVideoEncoderFactory(egl.eglBaseContext, false, false) { codec ->
            plan.encoders.any { it.name == codec.name }
        }""", "val hardware = org.webrtc.SoftwareVideoEncoderFactory()"))
for point in ("PeerConnectionFactory.initialize(", "val root = EglBase.create()", "val engine = PeerConnectionFactory.builder()"):
    publisher.write_text(replace(publisher.read_text(), point,
        'android.util.Log.i("WutTabVideo","Entering '+point+'")\n                '+point))
main = src/"MainActivity.kt"
entry = replace(main.read_text(), "import android.Manifest", """import android.Manifest
import kotlinx.coroutines.launch
import androidx.lifecycle.lifecycleScope""")
entry = replace(entry, "setContent { BrowserScreen(this, engine, diagnostics) }", """
        setContent { BrowserScreen(this, engine, diagnostics) }
        if (BuildConfig.WUT_LEAN_TRIAL && intent.getBooleanExtra("ownedBenchmark", false)) {
            lifecycleScope.launch(kotlinx.coroutines.Dispatchers.Default) {
                try {
                    kotlinx.coroutines.delay(7000)
                    measureVideo()
                    android.util.Log.i("WutTabVideo", "MEASURED")
                } catch (e: Throwable) {
                    android.util.Log.e("WutTabVideo", "FAILED", e)
                }
            }
        }""")
main.write_text(entry)
prefix = """package dev.wut.browser

import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebResourceResponse
import dev.wut.browser.host.*
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*
import org.json.JSONObject

private fun assertEquals(a: Any?, b: Any?) = check(a == b)
private fun assertTrue(b: Boolean) = check(b)
private fun assertFalse(b: Boolean) = check(!b)

internal suspend fun MainActivity.measureVideo() = coroutineScope {
        val context = applicationContext
        check(HostVideoCapabilities.installed())
"""
body = test.split("@Test fun pairedTabVideoOrSameDocumentSnapshot() = runBlocking {")[1].split(
    "@Test fun signedAgentControlsTwoPrivateDisplays")[0].split("ApplicationProvider.getApplicationContext<Context>()", 1)[1]
body = replace(body, "tabs.videoCapabilities = HostVideoCapabilities.discover()",
               'tabs.videoCapabilities = HostVideoCapabilities(listOf(HostVideoCapabilities.Candidate("VP8") { _, _, _ -> true }))')
body = replace(body, "ActivityScenario.launch(MainActivity::class.java).use { scenario ->", "coroutineScope {")
body = replace(body, "scenario.onActivity { activity ->", "withContext(Dispatchers.Main) { val activity = this@measureVideo")
body = replace(body, "scenario.onActivity {", "withContext(Dispatchers.Main) {")
# Start the receiver WebView before obtaining a short-lived authorization. Keep the
# real negotiation deadline, sender pacing and the six-second measurement unchanged.
first = body.index("                    val prepared =")
last = body.index("                    withContext(Dispatchers.Main) { val activity", first)
body = body[:first] + '                    check(allowed)\n' + body[last:]
body = replace(body, "val sdp = send(", '''android.util.Log.i("WutTabVideo","Receiver ready for $fps")
                    val ticket = send("quality",settings().put("prepareVideo",fps)).getString("videoId")
                    val sdp = send(''')
body = replace(body, "withTimeout(3000)", "withTimeout(15_000)")
body = replace(body, "val offer = withTimeout(7000)", '''android.util.Log.i("WutTabVideo","Starting receiver for $fps")
                    val offer = withTimeout(30_000)''')
body = replace(body, 'js("window.answer("', '''android.util.Log.i("WutTabVideo","Answer ready for $fps")
                    js("window.answer("''')
# Fixed color chart on a moving background. Sample decoded centers, never the browser's screen.
body = replace(body, "let n=0", """let n=0
                    const chart = document.createElement('div')
                    chart.style.cssText='display:flex;position:fixed;top:40%;height:20%;width:100%;left:0'
                    for(const rgb of ['#fff','#ff0','#0ff','#0f0','#f0f','#f00','#00f','#000']){
                      const d=document.createElement('div')
                      d.style.cssText='flex:1;background:'+rgb
                      chart.appendChild(d)
                    }
                    document.body.appendChild(chart)""")
body = replace(body, "window.count=0", """window.count=0
                                window.measure=async function(){
                                  const stats=[...(await pc.getStats()).values()].find(r=>r.type==='inbound-rtp'&&r.kind==='video')
                                  const canvas=document.createElement('canvas')
                                  canvas.width=v.videoWidth
                                  canvas.height=v.videoHeight
                                  const ctx=canvas.getContext('2d')
                                  ctx.drawImage(v,0,0)
                                  let err=0
                                  for(let i=0;i<8;i++){
                                    const px=ctx.getImageData((i+.5)*canvas.width/8,canvas.height/2,1,1).data
                                    for(let c=0;c<3;c++) err+=(px[c]-(([7,3,6,2,5,1,4,0][i]>>c&1)*255))**2
                                  }
                                  window.metrics={width:v.videoWidth,height:v.videoHeight,mse:err/24,
                                    decoded:stats.framesDecoded,dropped:stats.framesDropped,bytes:stats.bytesReceived,
                                    qp:stats.qpSum||0}
                                }""")
body = replace(body, 'val before = js("window.count").toInt()', '''suspend fun measure(): JSONObject {
                        js("window.metrics=null; window.measure().catch(e=>window.metrics={error:e.name}); true")
                        return withTimeout(8000) {
                            var value: String
                            do { delay(50); value = js("window.metrics") } while (!value.startsWith("{"))
                            JSONObject(value)
                        }
                    }
                    delay(1800)
                    val baseline = measure()
                    val before = js("window.count").toInt()''')
body = replace(body, "delay(2100)", "delay(6000)")
body = replace(body, 'android.util.Log.i("WutTabVideo","Loopback target=$fps frames=$frames elapsedMs=$elapsed")',
               '''val end = measure()
                    val metrics = JSONObject().put("target",fps).put("frames",frames)
                        .put("elapsedMs",elapsed).put("width", end.getInt("width")).put("height",end.getInt("height"))
                        .put("chartMse", (baseline.getDouble("mse")+end.getDouble("mse"))/2)
                    for (key in listOf("decoded","dropped","bytes","qp"))
                        metrics.put(key,end.getLong(key)-baseline.getLong(key))
                    android.util.Log.i("WutTabVideo","SAMPLE $metrics")
                    check(end.getInt("width") == 640 && end.getInt("height") == 360)
                    check(baseline.getInt("width") == 640 && baseline.getInt("height") == 360)''')
(src/"MeasureVideo.kt").write_text((prefix+body).rstrip()+"\n")
