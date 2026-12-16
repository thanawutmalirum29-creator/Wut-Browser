package dev.wut.browser.core

/** References only. Live tabs and retained profiles remain the sole owners of navigation and data. */
data class Workspace(
    val name: String,
    val profiles: List<String>,
    val focus: Int,
    val split: Float = .5f,
    val rows: Float = .5f,
) {
    init {
        require(name.isNotBlank() && name.length <= 60 && name.none(Char::isISOControl))
        require(profiles.all { it.isNotBlank() } && profiles.distinct().size == profiles.size)
        require(focus in profiles.indices && split in .2f.. .8f && rows in .2f.. .8f)
    }

    /** Never pick a different account, a popup, or one of several ambiguous tabs. */
    fun resolve(tabs: List<BrowserTab>, available: List<BrowserProfile>): List<BrowserTab>? {
        val retained = available.associateBy { it.id }
        val open = tabs.filter { it.openerTabId == null }.groupBy { it.profileId }
        return profiles.map { id ->
            val profile = retained[id] ?: return null
            val matches = open[id].orEmpty()
            if (matches.size > 1) return null
            matches.firstOrNull()?.also {
                if (profile.cloud != it.cloud) return null
            } ?: BrowserTab(url = profile.lastUrl, title = profile.lastTitle, profileId = id,
                userTitle = profile.lastUserTitle, cloud = profile.cloud,
                isGame = profile.gameId != null || isKnownGameUrl(profile.lastUrl))
        }
    }

    fun without(profileId: String): Workspace? {
        if (profileId !in profiles) return this
        val kept = profiles - profileId
        if (kept.isEmpty()) return null
        return copy(profiles = kept, focus = kept.indexOf(profiles[focus]).coerceAtLeast(0))
    }
}
