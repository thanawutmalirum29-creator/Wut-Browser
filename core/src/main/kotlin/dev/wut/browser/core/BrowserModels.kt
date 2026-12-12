package dev.wut.browser.core

import java.util.UUID
import java.net.URI

const val DEFAULT_PROFILE = "Default"
const val WOLVESVILLE_URL = "https://www.wolvesville.com/?play"
const val TEST_URL = "https://appassets.androidplatform.net/test/index.html"

enum class TabLifecycle { Active, Background, Suspended, Unloaded, Disconnected }
enum class PerformanceMode { AUTO, ECO, BALANCED, PERFORMANCE, CUSTOM }
enum class AudioState { UNKNOWN, MUTED }

/** Safe default for the first supported game; other games can be marked explicitly by the user. */
fun isKnownGameUrl(url: String): Boolean = runCatching {
    val uri = URI(url)
    val host = uri.host?.lowercase() ?: return@runCatching false
    uri.scheme.equals("https", true) && uri.userInfo == null &&
        (host == "wolvesville.com" || host.endsWith(".wolvesville.com"))
}.getOrDefault(false)

data class BrowserTab(
    val id: String = UUID.randomUUID().toString(),
    val url: String = WOLVESVILLE_URL,
    val title: String = "Wolvesville",
    val profileId: String = DEFAULT_PROFILE,
    val pinned: Boolean = false,
    val keepAlive: Boolean = false,
    val state: TabLifecycle = TabLifecycle.Unloaded,
    val progress: Int = 0,
    val muted: Boolean = false,
    val lastSelectedAt: Long = System.currentTimeMillis(),
    val error: String? = null,
    val isGame: Boolean = isKnownGameUrl(url),
)

data class BrowserProfile(
    val id: String = DEFAULT_PROFILE,
    val name: String = "Default",
    val colorArgb: Long = 0xFF8576FF,
)

data class Favorite(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val url: String,
)

data class BrowserSettings(
    val theme: String = "dark",
    val language: String = "th",
    val performanceMode: PerformanceMode = PerformanceMode.AUTO,
    val keepScreenOn: Boolean = false,
    val orientation: String = "auto",
    val protectTabs: Boolean = true,
    val thirdPartyCookies: Boolean = false,
    val customResidentCap: Int = 4,
    val reduceBrowserEffects: Boolean = false,
    val prefer60HzDisplay: Boolean = false,
    val network: NetworkSettings = NetworkSettings(),
)

data class BrowserSnapshot(
    val tabs: List<BrowserTab> = emptyList(),
    val profiles: List<BrowserProfile> = listOf(BrowserProfile()),
    val favorites: List<Favorite> = listOf(Favorite(id = "wolvesville", name = "Wolvesville", url = WOLVESVILLE_URL)),
    val settings: BrowserSettings = BrowserSettings(),
    val selectedTabId: String? = null,
)

data class RendererEvent(val tabId: String, val timestamp: Long, val crashed: Boolean, val detail: String)
