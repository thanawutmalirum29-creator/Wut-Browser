package dev.wut.browser

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.ProxyController
import dev.wut.browser.core.WOLVESVILLE_URL
import dev.wut.browser.host.*
import java.util.UUID
import kotlinx.coroutines.*
import org.junit.Test
import org.junit.runner.RunWith

/** Disposable emulator only. Two ordinary official landing-page navigations.
 * No account, input, retries, game script, screenshot export or URL logging. */
@RunWith(AndroidJUnit4::class)
class OfficialHostTabsTest {
    @Test fun twoOfficialPages() = runBlocking {
        check(InstrumentationRegistry.getArguments().getString("wutHostSmoke") == "two-official-pages")
        val context: Context = ApplicationProvider.getApplicationContext()
        val editor = context.assets.open("cloud/editor.js").bufferedReader().use { it.readText() }
        val output = context.filesDir.resolve("official-tabs.txt")
        val pages = mutableListOf<HostedWebView>()
        val proxy = HostTunnel()
        withContext(Dispatchers.Main) {
            val mode = HostMode.detect(context)
            check(mode == HostMode.FULL || mode == HostMode.GUEST) { "No independent WebView profiles" }
            try {
                proxy.install(context)
                suspend fun sample() {
                    pages.forEachIndexed { index, page ->
                        val official = Uri.parse(page.url).host in setOf("www.wolvesville.com", "wolvesville.com")
                        val gameTitle = page.title.contains("wolvesville", ignoreCase = true)
                        val bytes = try { page.snapshot("", 720, 75, 1).getString("data").length }
                            catch (_: HostRejection) { 0 }
                        output.appendText("tab=${index + 1} official=$official gameTitle=$gameTitle frameChars=$bytes " +
                            "http5xx=${page.serverError ?: 0} active=${proxy.active} full=${proxy.busy} failures=${proxy.failures} " +
                            "dns=${proxy.dnsFailures} rejected=${proxy.rejected} idle=${proxy.abandoned}\n")
                    }
                }
                repeat(2) {
                    pages += HostedWebView(context, "host-" + UUID.randomUUID(), 720, WOLVESVILLE_URL,
                        editor, mode, initialViewport = HostViewport.game)
                    delay(20000)
                    sample()
                }
                delay(20000)
                sample()
            } finally {
                pages.forEach { it.close() }
                ProxyController.getInstance().clearProxyOverride({ it.run() }) {}
                proxy.close()
            }
        }
    }
}
