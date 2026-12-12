package dev.wut.browser.core

/** Stable IDs survive order changes; pinning only partitions ordering and never opens a new tab. */
object TabOrder {
    fun move(tabs: List<BrowserTab>, id: String, delta: Int): List<BrowserTab> {
        val index = tabs.indexOfFirst { it.id == id }
        if (index < 0 || delta == 0) return tabs
        val tab = tabs[index]
        val target = (index + delta).coerceIn(0, tabs.lastIndex)
        if (tabs[target].pinned != tab.pinned) return tabs
        return tabs.toMutableList().apply { removeAt(index); add(target, tab) }
    }

    fun pinnedFirst(tabs: List<BrowserTab>): List<BrowserTab> = tabs.filter { it.pinned } + tabs.filterNot { it.pinned }

    fun nextId(tabs: List<BrowserTab>, selectedId: String?, delta: Int): String? {
        if (tabs.isEmpty()) return null
        val current = tabs.indexOfFirst { it.id == selectedId }.coerceAtLeast(0)
        return tabs[Math.floorMod(current + delta, tabs.size)].id
    }
}
