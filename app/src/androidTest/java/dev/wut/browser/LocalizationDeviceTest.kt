package dev.wut.browser

import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.webkit.WebViewCompat
import dev.wut.browser.core.BrowserSettings
import dev.wut.browser.core.BrowserSnapshot
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.DiagnosticStatus
import dev.wut.browser.core.NetworkSettings
import dev.wut.browser.core.TEST_URL
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.fixtures.swipePanel
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import javax.xml.parsers.DocumentBuilderFactory
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.w3c.dom.Element

/** Real accessibility/rendering checks, using only the bundled page and no network probe. */
@RunWith(AndroidJUnit4::class)
class LocalizationDeviceTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private lateinit var engine: BrowserEngine
    private val seed = "localization-${UUID.randomUUID()}"

    @Test fun persistedEnglishAndThaiRenderTheMenuAndNetworkExplanations() {
        val store = SessionStore(context)
        val original = store.load()
        assertTrue("Existing session must be readable before the UI test", store.snapshotReadable)
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val uiConfiguration = Configurator.getInstance()
        val originalIdleTimeout = uiConfiguration.waitForIdleTimeout
        val observations = JSONArray()
        val evidence = JSONObject().put("status", "running").put("languages", observations)
            .put("fixtureUrl", TEST_URL).put("sdk", Build.VERSION.SDK_INT).put("device", Build.MODEL)
            .put("scope", "Rendered menu and Network panel after encrypted language save and Activity recreation")
            .put("externalNavigation", false).put("networkProbeStarted", false).put("proxyApplied", false)
            .put("visualReviewRequired", true)
        var scenario: ActivityScenario<MainActivity>? = null
        var failure: Throwable? = null
        var currentLanguage: String? = null
        try {
            // The owned page updates counters every 250 ms. Bound accessibility idle waits;
            // readiness still depends on the actual UI nodes, never a fixed rendering sleep.
            uiConfiguration.setWaitForIdleTimeout(1_000)
            evidence.put("uiAutomatorIdleTimeoutMs", 1_000)
            File(context.filesDir, "localization-evidence.json").writeText(evidence.toString(2))
            for (language in listOf("en", "th")) {
                for (suffix in listOf("", "-menu", "-failure")) {
                    for (extension in listOf("png", "xml")) {
                        File(context.filesDir, "localization-$language$suffix.$extension").delete()
                    }
                }
            }
            store.save(BrowserSnapshot(
                tabs = listOf(BrowserTab(id = seed, url = TEST_URL, title = "Localization fixture")),
                selectedTabId = seed,
                settings = BrowserSettings(language = "en", orientation = "portrait", reduceBrowserEffects = true),
            ))
            assertTrue("Controlled session checkpoint completed", store.awaitIdle())
            scenario = ActivityScenario.launch(MainActivity::class.java)
            engine = scenario.awaitSystemEngine()
            ready()
            evidence.put("webViewVersion", main { WebViewCompat.getCurrentWebViewPackage(context)?.versionName ?: "unavailable" })

            for (language in listOf("en", "th")) {
                currentLanguage = language
                val observation = JSONObject().put("language", language).put("status", "running")
                observations.put(observation)
                main { engine.updateSettings(engine.settings.copy(language = language)); engine.persistNow() }
                assertTrue("$language language checkpoint completed", store.awaitIdle())
                assertEquals("Language is persisted, not only recomposed", language, store.load().settings.language)
                scenario.recreate()
                engine = scenario.awaitSystemEngine()
                ready()
                assertEquals("Recreated Activity restores $language", language, main { engine.settings.language })
                observation.put("persistedLanguage", language).put("restoredLanguage", main { engine.settings.language })
                    .put("proxyOverrideSupported", main { engine.proxyOverrideSupported })
                verifyRenderedLanguage(device, scenario, language, observation)
                observation.put("status", "passed")
                File(context.filesDir, "localization-evidence.json").writeText(evidence.toString(2))
            }
            evidence.put("status", "passed")
        } catch (error: Throwable) {
            failure = error
            evidence.put("status", "failed").put("failedLanguage", currentLanguage ?: JSONObject.NULL)
                .put("failure", "${error.javaClass.simpleName}: ${error.message}")
            currentLanguage?.let { language ->
                runCatching { capture(device, "localization-$language-failure") }
                    .onSuccess { evidence.put("failureCapture", it) }
            }
        } finally {
            try {
                scenario?.close()
                assertTrue("UI Activity teardown checkpoint completed", store.awaitIdle())
                store.deleteWebViewState(seed)
                store.save(original)
                assertTrue("Original session restored after localization test", store.awaitIdle())
                evidence.put("originalSessionRestored", true)
            } catch (cleanupError: Throwable) {
                evidence.put("status", "failed").put("originalSessionRestored", false)
                    .put("cleanupFailure", "${cleanupError.javaClass.simpleName}: ${cleanupError.message}")
                if (failure == null) failure = cleanupError else failure.addSuppressed(cleanupError)
            }
            uiConfiguration.setWaitForIdleTimeout(originalIdleTimeout)
            evidence.put("timestampEpochMs", System.currentTimeMillis())
            File(context.filesDir, "localization-evidence.json").writeText(evidence.toString(2))
        }
        failure?.let { throw it }
    }

    private fun verifyRenderedLanguage(device: UiDevice, scenario: ActivityScenario<MainActivity>, language: String, observation: JSONObject) {
        fun text(en: String, th: String) = if (language == "th") th else en
        val document = javascript("window.fixtureInstanceId")
        val view = main { engine.webView(seed) }
        val menuLabels = JSONArray()
        val networkLabels = JSONArray()
        val scrollGestures = JSONArray()
        observation.put("renderedMenuLabels", menuLabels).put("renderedNetworkLabels", networkLabels)
            .put("scrollGestures", scrollGestures)

        val menuDescription = text("Quick actions, drag to move", "คำสั่งด่วน ลากเพื่อย้าย")
        waitFor("$language menu control rendered") { device.findObject(By.desc(menuDescription)) != null }
        device.findObject(By.desc(menuDescription)).click()
        visibleText(device, text("Menu", "เมนู")).click()
        val menuAnchor = visibleText(device, text("Game hub", "ศูนย์เกม"))
        menuLabels.put(menuAnchor.text)
        val menuScroll = scrollParentClass(menuAnchor)
        for (label in listOf(
            text("Split view", "แบ่งหน้าจอ"),
            text("Settings & updates", "ตั้งค่าและอัปเดต"),
            text("Browser profiles", "โปรไฟล์เบราว์เซอร์"),
            text("Games & favorites", "เกมและรายการโปรด"),
            text("Cloud Play", "เล่นบนคลาวด์"),
            text("Performance monitor", "ตรวจประสิทธิภาพ"),
            text("Network & connection checks", "เครือข่ายและตรวจการเชื่อมต่อ"),
        )) menuLabels.put(revealText(device, label, menuScroll, scrollGestures).text)
        observation.put("menuCapture", capture(device, "localization-$language-menu"))
        revealText(device, text("Network & connection checks", "เครือข่ายและตรวจการเชื่อมต่อ"), menuScroll, scrollGestures).click()

        networkLabels.put(visibleText(device, text("Network", "เครือข่าย")).text)
        val networkAnchor = visibleText(device, text("Connection", "สถานะการเชื่อมต่อ"))
        networkLabels.put(networkAnchor.text)
        val networkScroll = scrollParentClass(networkAnchor)
        fun observe(en: String, th: String): UiObject2 = revealText(device, text(en, th), networkScroll, scrollGestures).also {
            networkLabels.put(it.text)
        }
        observe("Android network", "เครือข่าย Android")
        observe("Android VPN", "VPN ของ Android")
        observe("Connection mode", "โหมดการเชื่อมต่อ")
        observe("Follow Android · default", "ตามการตั้งค่า Android · ค่าเริ่มต้น")
        observe("Connect directly when no system proxy is configured; use Android's assigned VPN/proxy when present.",
            "เชื่อมต่อโดยตรงเมื่อระบบไม่ได้ตั้ง Proxy และใช้ VPN/Proxy ตามที่ Android กำหนดเมื่อมีการตั้งค่า")
        val manual = observe("Administrator-approved HTTP proxy", "HTTP Proxy ที่ผู้ดูแลอนุญาต")
        if (main { engine.proxyOverrideSupported }) {
            // Selecting this draft reveals its explanation; Apply is never pressed.
            manual.click()
            observe("Proxy host or IP", "ชื่อโฮสต์หรือ IP ของ Proxy")
            observe("Port", "พอร์ต")
            observe("HTTPS and secure WebSockets use an HTTP CONNECT tunnel. This version has no proxy password, SOCKS or PAC editor, and no direct fallback if the selected proxy fails.",
                "HTTPS และ WebSocket แบบปลอดภัยใช้ HTTP CONNECT รุ่นนี้ยังไม่รองรับรหัสผ่าน Proxy, SOCKS หรือการกรอก PAC และไม่สลับไปต่อโดยตรงเมื่อ Proxy ที่เลือกใช้ไม่ได้")
            observation.put("capabilityExplanation", "supported_manual_proxy_draft")
        } else {
            observe("This WebView does not support app proxy overrides. System networking remains available.",
                "WebView รุ่นนี้ไม่รองรับการตั้ง Proxy ภายในแอป ยังใช้เครือข่ายตามระบบ Android ได้")
            observation.put("capabilityExplanation", "unsupported_proxy_override_system_available")
        }
        observation.put("networkCapture", capture(device, "localization-$language"))
        observe("The chosen proxy applies to every Wut tab and profile, and to Wut's update downloads. External apps keep their own Android network settings. Existing game pages are not reloaded; route changes can still affect their next requests or reconnects.",
            "Proxy ที่เลือกใช้กับทุกแท็บ ทุกโปรไฟล์ และการดาวน์โหลดอัปเดตของ Wut ส่วนแอปภายนอกใช้การตั้งค่าของตนเอง แอปจะไม่รีโหลดหน้าเกม แต่การเปลี่ยนเส้นทางยังอาจมีผลกับคำขอครั้งถัดไปหรือการเชื่อมต่อใหม่")
        observe("Check the selected website", "ตรวจการเชื่อมต่อเว็บไซต์ที่เลือก")
        observe("One bounded DNS/TCP/TLS check when you tap the button. No game page, cookies or credentials are sent. Times are this probe's elapsed time, not game ping, FPS or a bandwidth test.",
            "ตรวจ DNS/TCP/TLS แบบจำกัดเวลาเมื่อกดปุ่ม ไม่ส่งหน้าเกม คุกกี้ หรือรหัสผ่าน ตัวเลขเป็นเวลาที่ใช้ตรวจครั้งนี้ ไม่ใช่ค่า ping, FPS หรือการทดสอบความเร็วอินเทอร์เน็ตของเกม")
        assertEquals("Opening the panel must not apply its proxy draft", NetworkSettings(), main { engine.settings.network })
        assertEquals("Actual route remains SYSTEM", NetworkSettings(), main { engine.appliedNetworkRoute?.settings })
        scenario.onActivity { assertEquals("Viewing explanations must not start a probe", DiagnosticStatus.IDLE, it.networkDiagnosticState.status) }
        assertSame("UI inspection retains the existing WebView", view, main { engine.webView(seed) })
        assertEquals("UI inspection retains the local document", document, javascript("window.fixtureInstanceId"))
        assertEquals(TEST_URL, main { engine.webView(seed)?.url })
        assertEquals(listOf(seed), main { engine.tabs.map { it.id } })
        observation.put("sameDocumentAndWebView", true).put("appliedMode", "SYSTEM").put("probeStatus", "IDLE")
        val closeDescription = text("Close", "ปิด")
        visibleDescription(device, closeDescription).click()
        waitFor("$language panel dismissed") {
            device.findObject(By.desc(closeDescription)) == null && device.findObject(By.desc(menuDescription)) != null
        }
        visibleDescription(device, menuDescription).click()
        visibleText(device, text("Menu", "เมนู")).click()
        val reopened = visibleText(device, text("Game hub", "ศูนย์เกม"))
        revealText(device, text("Cloud Play", "เล่นบนคลาวด์"), scrollParentClass(reopened), scrollGestures).click()
        val exitPlayer = text("Return to browser", "กลับไปที่เบราว์เซอร์")
        visibleDescription(device, exitPlayer)
        waitFor("Bundled cloud receiver rendered in $language") {
            device.hasObject(By.clazz("android.webkit.WebView")) &&
                device.hasObject(By.textContains(text("HTTPS server", "เซิร์ฟเวอร์ HTTPS")))
        }
        visibleDescription(device, exitPlayer).click()
        waitFor("Cloud player dismissed") { !device.hasObject(By.desc(exitPlayer)) }
        assertSame("Cloud player leaves the local WebView attached", view, main { engine.webView(seed) })
        assertEquals("Cloud player did not navigate the local tab", document, javascript("window.fixtureInstanceId"))
        observation.put("cloudReceiverReturnedToDocument", true)
    }

    private fun visibleText(device: UiDevice, expected: String): UiObject2 {
        waitFor("Rendered text: $expected") { findVisibleText(device, expected) != null }
        return requireNotNull(findVisibleText(device, expected))
    }

    private fun visibleDescription(device: UiDevice, description: String): UiObject2 {
        waitFor("Rendered control: $description") { device.findObject(By.desc(description)) != null }
        return requireNotNull(device.findObject(By.desc(description)))
    }

    private fun findVisibleText(device: UiDevice, text: String): UiObject2? =
        device.findObject(By.pkg(context.packageName).text(text))?.takeIf {
            it.visibleBounds.width() > 0 && it.visibleBounds.height() > 0
        }

    private fun scrollParentClass(anchor: UiObject2): String? {
        var node: UiObject2? = anchor
        while (node != null) {
            if (node.isScrollable) return node.className
            node = node.parent
        }
        // A short menu can fit completely and correctly expose no scrolling action.
        return null
    }

    private fun revealText(device: UiDevice, expected: String, scrollClass: String?, gestures: JSONArray): UiObject2 {
        findVisibleText(device, expected)?.let { return it }
        val panelClass = scrollClass ?: throw AssertionError("Localized text is absent from the visible panel: $expected")
        for (direction in listOf(Direction.DOWN, Direction.UP)) {
            var unchangedGestures = 0
            for (step in 0 until 12) {
                // The proxy draft changes the scroll range. Do not retain its old UiObject2
                // or treat UiObject2.scroll(false) as proof that the content reached an end.
                val before = panelViewport(device, panelClass)
                // A previous gesture can become visible between the settled read and this
                // fresh hierarchy. Never scroll past a label that is now on screen.
                findVisibleText(device, expected)?.let { return it }
                val bounds = before.bounds
                val upper = bounds.top + bounds.height() / 4
                val lower = bounds.bottom - bounds.height() / 4
                val fromY = if (direction == Direction.DOWN) lower else upper
                val toY = if (direction == Direction.DOWN) upper else lower
                val gesture = JSONObject().put("target", expected).put("direction", direction.name)
                    .put("before", before.evidence()).put("fromY", fromY).put("toY", toY)
                    .put("status", "started")
                gestures.put(gesture)
                // A delivered swipe can be consumed by a child or the enclosing bottom sheet.
                // Retry on the accessibility node for this exact viewport, never on the WebView.
                val scrolled = unchangedGestures > 0 && scrollPanel(panelClass, bounds, direction)
                gesture.put("method", if (scrolled) "accessibility" else "swipe")
                if (!scrolled) {
                    val x = if (unchangedGestures == 0) bounds.centerX() else bounds.left + bounds.width() / 5
                    assertTrue("Panel swipe was injected", swipePanel(x, fromY, toY, gesture))
                }
                val after = settledPanelViewport(device, panelClass, before, gesture)
                val moved = after.signature != before.signature
                gesture.put("after", after.evidence()).put("contentMoved", moved).put("status", "observed")
                findVisibleText(device, expected)?.let { return it }
                unchangedGestures = if (moved) 0 else unchangedGestures + 1
                // Require two observed no-change gestures before trying the other direction.
                if (unchangedGestures >= 2) break
            }
        }
        throw AssertionError("Localized text was not rendered in the panel: $expected")
    }

    @Suppress("DEPRECATION") // Nodes must still be recycled before Android 13.
    private fun scrollPanel(className: String, bounds: Rect, direction: Direction): Boolean {
        val action = if (direction == Direction.DOWN) AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        fun visit(node: AccessibilityNodeInfo): Boolean {
            try {
                if (node.isScrollable && node.packageName?.toString() == context.packageName &&
                    node.className?.toString() == className && node.isVisibleToUser &&
                    Rect().also { node.getBoundsInScreen(it) } == bounds) {
                    return node.performAction(action)
                }
                for (i in 0 until node.childCount) {
                    if (visit(node.getChild(i) ?: continue)) return true
                }
                return false
            } finally {
                node.recycle()
            }
        }
        val root = InstrumentationRegistry.getInstrumentation().uiAutomation.rootInActiveWindow ?: return false
        return visit(root)
    }

    private data class PanelViewport(val bounds: Rect, val signature: String, val texts: List<String>) {
        fun evidence(): JSONObject = JSONObject().put("bounds", bounds.toShortString())
            .put("firstVisibleText", texts.firstOrNull()?.take(160) ?: JSONObject.NULL)
            .put("lastVisibleText", texts.lastOrNull()?.take(160) ?: JSONObject.NULL)
    }

    private fun panelViewport(device: UiDevice, className: String): PanelViewport {
        val output = ByteArrayOutputStream()
        device.dumpWindowHierarchy(output)
        val nodes = DocumentBuilderFactory.newInstance().newDocumentBuilder()
            .parse(output.toByteArray().inputStream()).getElementsByTagName("node")
        val panels = (0 until nodes.length).map { nodes.item(it) as Element }.filter {
            it.getAttribute("package") == context.packageName && it.getAttribute("class") == className &&
                it.getAttribute("scrollable") == "true" && !nodeBounds(it).isEmpty
        }
        assertEquals("Exactly one visible scroll container must own the open panel", 1, panels.size)
        val panel = panels.single()
        val bounds = nodeBounds(panel)
        val descendants = panel.getElementsByTagName("node")
        val markers = (0 until descendants.length).map { descendants.item(it) as Element }.mapNotNull {
            val text = it.getAttribute("text")
            val visible = nodeBounds(it)
            if (text.isBlank() || !visible.intersect(bounds)) null else text to visible.toShortString()
        }
        return PanelViewport(bounds, markers.joinToString("\n") { (text, rect) -> "$text@$rect" }, markers.map { it.first })
    }

    private fun nodeBounds(node: Element): Rect {
        val match = Regex("\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]").matchEntire(node.getAttribute("bounds"))
            ?: return Rect()
        val values = match.groupValues.drop(1).map(String::toInt)
        return Rect(values[0], values[1], values[2], values[3])
    }

    private fun settledPanelViewport(device: UiDevice, className: String, before: PanelViewport, gesture: JSONObject): PanelViewport {
        val started = SystemClock.elapsedRealtime()
        val deadline = started + 5_000
        var previous: PanelViewport? = null
        var unchanged: PanelViewport? = null
        var movementObserved = false
        gesture.put("movementObserved", false).put("settlement", "observing")
        while (SystemClock.elapsedRealtime() < deadline) {
            val current = panelViewport(device, className)
            val changed = current.signature != before.signature || current.bounds != before.bounds
            movementObserved = movementObserved || changed
            gesture.put("movementObserved", movementObserved)
                .put("observationElapsedMs", SystemClock.elapsedRealtime() - started)
            if (current.signature == previous?.signature && current.bounds == previous?.bounds) {
                // Two cached pre-gesture snapshots do not acknowledge a delivered scroll.
                // Wait for changed content to settle, or observe the unchanged viewport
                // throughout the existing deadline before counting a no-change gesture.
                if (changed) {
                    gesture.put("settlement", "movement_settled")
                    return current
                }
                unchanged = current
            } else {
                unchanged = null
            }
            previous = current
            SystemClock.sleep(100)
        }
        gesture.put("settlement", when {
            unchanged == null -> "deadline_unsettled"
            movementObserved -> "returned_to_start_at_deadline"
            else -> "unchanged_at_deadline"
        }).put("observationElapsedMs", SystemClock.elapsedRealtime() - started)
        return unchanged ?: throw AssertionError("Panel text and bounds did not settle after the scroll gesture")
    }

    private fun capture(device: UiDevice, name: String): JSONObject {
        InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        val hierarchy = File(context.filesDir, "$name.xml")
        val screenshot = File(context.filesDir, "$name.png")
        device.dumpWindowHierarchy(hierarchy)
        assertTrue("UI hierarchy captured for $name", hierarchy.length() > 0)
        assertTrue("Screenshot captured for $name", device.takeScreenshot(screenshot) && screenshot.length() > 0)
        return JSONObject().put("hierarchy", "files/${hierarchy.name}").put("screenshot", "files/${screenshot.name}")
    }

    private fun ready() {
        waitFor("Controlled session and route ready") { main { engine.sessionReady && engine.networkReady } }
        main { engine.selectTab(seed) }
        waitFor("Bundled fixture rendered") {
            main { engine.webView(seed) != null && seed !in engine.restoringTabIds } &&
                javascript("document.readyState === 'complete' && typeof window.fixtureInstanceId === 'string'") == "true"
        }
        assertEquals(TEST_URL, main { engine.webView(seed)?.url })
    }

    private fun javascript(script: String): String {
        val result = AtomicReference<String>()
        val complete = CountDownLatch(1)
        main { requireNotNull(engine.webView(seed)).evaluateJavascript(script) { result.set(it); complete.countDown() } }
        assertTrue("Local fixture callback completed", complete.await(10, TimeUnit.SECONDS))
        return result.get()
    }

    private fun waitFor(description: String, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 20_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (predicate()) return
            SystemClock.sleep(100)
        }
        throw AssertionError(description)
    }

    private fun <T> main(block: () -> T): T {
        val result = AtomicReference<T>()
        val failure = AtomicReference<Throwable?>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            try { result.set(block()) } catch (error: Throwable) { failure.set(error) }
        }
        failure.get()?.let { throw it }
        return result.get()
    }
}
