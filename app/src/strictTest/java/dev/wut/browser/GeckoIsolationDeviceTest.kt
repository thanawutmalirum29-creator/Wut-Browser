package dev.wut.browser

import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.test.platform.app.InstrumentationRegistry
import dev.wut.browser.runtime.ProfileManager
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.junit.Assert.*
import org.junit.Test
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoSession

/** Only included in the dedicated disposable instrumentation APK. No Internet origin. */
class GeckoIsolationDeviceTest {
    private val instrument = InstrumentationRegistry.getInstrumentation()
    private val pages = mutableListOf<GeckoSession>()
    private val profiles = mutableListOf<String>()
    private lateinit var runtime: GeckoRuntime
    private val html = """
        <!doctype html><meta charset="UTF-8"><script>
        const [action, marker] = location.hash.slice(1).split('-');
        const fail = () => { document.title = 'failed-' + marker };
        const cookie = () => document.cookie.split('; ').find(c => c.startsWith('owned='))?.slice(6);
        try {
          if (window.opener !== null || sessionStorage.owned) throw Error();
          if (action === 'seed') {
            if (cookie() || localStorage.owned) throw Error();
            document.cookie = 'owned=' + marker + '; Path=/; SameSite=Lax';
            localStorage.owned = marker;
          }
          if (cookie() !== marker || localStorage.owned !== marker) throw Error();
          sessionStorage.owned = marker;
          document.title = 'passed-' + marker;
        } catch { fail() }
        </script>
    """.trimIndent().toByteArray()

    @Test fun liveAndReopenedContextsUseOnlyTheirOwnStore() {
        check(BuildConfig.WUT_NETWORK_FIXTURES)
        val server = ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
        val listener = thread(isDaemon = true) {
            while (!server.isClosed) {
                val socket = runCatching { server.accept() }.getOrNull() ?: break
                thread(isDaemon = true) {
                    socket.use {
                        runCatching {
                            it.soTimeout = 5000
                            val reader = it.getInputStream().bufferedReader()
                            while (!reader.readLine().isNullOrEmpty()) { }
                            it.getOutputStream().apply {
                                write(("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nCache-Control: no-store\r\n" +
                                    "Content-Length: ${html.size}\r\nConnection: close\r\n\r\n").toByteArray())
                                write(html)
                                flush()
                            }
                        }
                    }
                }
            }
        }
        fun probe(index: Int, action: String): GeckoSession {
            val status = LinkedBlockingQueue<String>()
            lateinit var page: GeckoSession
            instrument.runOnMainSync {
                page = ProfileManager.session(profiles[index], false)
                pages.add(page)
                page.contentDelegate = object : GeckoSession.ContentDelegate {
                    override fun onTitleChange(session: GeckoSession, title: String?) {
                        if (title?.startsWith("passed-") == true || title?.startsWith("failed-") == true) status.offer(title)
                    }
                }
                page.open(runtime)
                page.setActive(true)
                page.loadUri("http://127.0.0.1:${server.localPort}/fixture#$action-$index")
            }
            assertEquals("Gecko $action $index", "passed-$index", status.poll(40, TimeUnit.SECONDS))
            return page
        }
        fun close(page: GeckoSession) {
            instrument.runOnMainSync { page.close(); pages.remove(page) }
        }
        val webProfile = "wut_" + ProfileManager.newId().replace("-", "")
        fun webViewProbe(action: String) {
            val status = LinkedBlockingQueue<String>()
            lateinit var view: WebView
            instrument.runOnMainSync {
                view = WebView(instrument.targetContext)
                WebViewCompat.setProfile(view, webProfile)
                check(WebViewCompat.getProfile(view).name == webProfile)
                view.settings.javaScriptEnabled = true
                view.settings.domStorageEnabled = true
                view.webChromeClient = object : WebChromeClient() {
                    override fun onReceivedTitle(view: WebView, title: String?) {
                        if (title == "passed-web" || title == "failed-web") status.offer(title)
                    }
                }
                // Same scheme, host, port, keys and document, served from memory in WebView.
                val doc = html.toString(Charsets.UTF_8).replace("location.hash.slice(1)", "'$action-web'")
                view.loadDataWithBaseURL("http://127.0.0.1:${server.localPort}/fixture", doc, "text/html", "UTF-8", null)
            }
            try { assertEquals("passed-web", status.poll(30, TimeUnit.SECONDS)) }
            finally { instrument.runOnMainSync { view.destroy() } }
        }
        try {
            webViewProbe("seed")
            instrument.runOnMainSync { runtime = GeckoRuntime.create(instrument.targetContext.applicationContext) }
            for (count in listOf(2, 4, 8, 16)) {
                while (profiles.size < count) {
                    profiles.add(ProfileManager.newId())
                    probe(profiles.lastIndex, "seed")
                }
                assertEquals(count, pages.size)
                for (i in profiles.indices) close(probe(i, "shared"))
                println("Gecko contexts checked $count")
            }
            pages.toList().forEach(::close)
            webViewProbe("read")
            for (i in profiles.indices) close(probe(i, "reopen"))
            webViewProbe("read")
        } finally {
            server.close()
            listener.join(1000)
            pages.toList().forEach(::close)
            if (::runtime.isInitialized) instrument.runOnMainSync {
                profiles.forEach { runtime.storageController.clearDataForSessionContext(ProfileManager.container(it)) }
            }
        }
    }
}
