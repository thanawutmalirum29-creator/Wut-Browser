package dev.wut.browser.core

import java.util.UUID
import java.net.URI

const val BLANK_PAGE = "about:blank"
const val DEFAULT_PROFILE = "Default"
const val WOLVESVILLE_URL = "https://www.wolvesville.com/?play"
const val TEST_URL = "https://appassets.androidplatform.net/test/index.html"

enum class TabLifecycle { Active, Background, Suspended, Unloaded, Disconnected }
enum class PerformanceMode { AUTO, ECO, BALANCED, PERFORMANCE, CUSTOM }
enum class FullscreenMode { ASK, PLAIN, WITH_TABS, FLOATING }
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
    val url: String = BLANK_PAGE,
    val title: String = "New tab",
    val profileId: String = DEFAULT_PROFILE,
    val pinned: Boolean = false,
    val keepAlive: Boolean = false,
    val state: TabLifecycle = TabLifecycle.Unloaded,
    val progress: Int = 0,
    val muted: Boolean = true,
    val lastSelectedAt: Long = System.currentTimeMillis(),
    val error: String? = null,
    val isGame: Boolean = isKnownGameUrl(url),
    /** A user label is independent from the title supplied by the current website. */
    val userTitle: String? = null,
    /** Popups share their opener's profile and do not replace its retained reopening address. */
    val openerTabId: String? = null,
    val cloud: CloudTarget? = null,
    val localOverride: LocalQuality? = null,
) {
    val displayTitle: String get() = userTitle?.takeIf { it.isNotBlank() } ?: title
}

data class BrowserProfile(
    val id: String = DEFAULT_PROFILE,
    val name: String = "Default",
    val colorArgb: Long = 0xFF8576FF,
    val lastUrl: String = BLANK_PAGE,
    val lastTitle: String = "New tab",
    val lastUserTitle: String? = null,
    val cloud: CloudTarget? = null,
    val siteQuality: Map<String, LocalQuality> = emptyMap(),
    val gameId: String? = null,
    val instanceId: String? = null,
    // Presentation only. Never use a recyclable number as a storage or transport key.
    val sessionNumber: Int? = null,
)

object SessionNumbers {
    fun firstFree(numbers: Iterable<Int>): Int {
        val used = numbers.toHashSet()
        var candidate = 1
        while (candidate in used) candidate++
        return candidate
    }

    // Keep 0.4.6 names and identities intact, including after a language change.
    private val previous = Regex("""(?:Session |เซสชัน |.+ · )([1-9][0-9]*)""")

    fun next(profiles: List<BrowserProfile>, gameId: String?): Int = firstFree(
        profiles.filter { it.id != DEFAULT_PROFILE && it.gameId == gameId }.mapNotNull {
            it.sessionNumber ?: previous.matchEntire(it.name)?.groupValues?.get(1)?.toIntOrNull()
        }
    )
}

enum class ProfileOperationKind { CLEAR, DELETE }
enum class ProfileOperationStatus { SAVING, CLEARING, FINALIZING, PENDING_RESTART, UNSUPPORTED, FAILED }

/** An exact-ID journal entry. A missing registry row never authorizes deleting other native profiles. */
data class ProfileOperation(
    val profileId: String,
    val profileName: String,
    val kind: ProfileOperationKind,
    val token: String = UUID.randomUUID().toString(),
    val status: ProfileOperationStatus = ProfileOperationStatus.SAVING,
    val nativeComplete: Boolean = false,
    val error: String? = null,
    /** Exact app-owned history files to retire; never inferred by scanning a directory. */
    val affectedTabIds: List<String> = emptyList(),
)

data class Favorite(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val url: String,
    val group: String = "",
    val icon: String = "🎮",
)

data class BrowserSettings(
    val theme: String = "dark",
    val language: String = "th",
    val performanceMode: PerformanceMode = PerformanceMode.AUTO,
    val keepScreenOn: Boolean = false,
    val orientation: String = "auto",
    val protectTabs: Boolean = true,
    val smartResources: Boolean = true,
    val smartMultiScreen: Boolean = true,
    val thirdPartyCookies: Boolean = false,
    val customResidentCap: Int = 4,
    val reduceBrowserEffects: Boolean = false,
    val prefer60HzDisplay: Boolean = false,
    val network: NetworkSettings = NetworkSettings(),
    val fullscreenMode: FullscreenMode = FullscreenMode.ASK,
    val localDefault: LocalQuality = LocalQuality(),
)

data class BrowserSnapshot(
    val tabs: List<BrowserTab> = emptyList(),
    val profiles: List<BrowserProfile> = listOf(BrowserProfile()),
    val favorites: List<Favorite> = listOf(Favorite(id = "wolvesville", name = "Wolvesville", url = WOLVESVILLE_URL)),
    val settings: BrowserSettings = BrowserSettings(),
    val selectedTabId: String? = null,
    val profileOperations: List<ProfileOperation> = emptyList(),
    /** Exact authorized deletions remain reserved after UI completion; native persistence has no durable ACK. */
    val retiredProfileIds: Set<String> = emptySet(),
    val workspaces: List<Workspace> = emptyList(),
)

data class RendererEvent(val tabId: String, val timestamp: Long, val crashed: Boolean, val detail: String)
