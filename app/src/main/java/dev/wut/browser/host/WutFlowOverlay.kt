package dev.wut.browser.host

// Game metadata is only a picker hint. It must never decide which windows
// can be captured or which approved surfaces accept gestures.
internal const val HAY_DAY_PACKAGE = "com.supercell.hayday"
internal const val POOL_PACKAGE = "com.miniclip.eightballpool"
internal const val WUT_FLOW_PACKAGE = "com.wutflow.app"

internal fun selectSharedApp(
    selected: Set<String>, pkg: String, checked: Boolean, installed: Set<String>,
    suggestWutFlow: Boolean = pkg == HAY_DAY_PACKAGE || pkg == POOL_PACKAGE
): Set<String> {
    if (!checked) return selected - pkg
    if (pkg !in installed || selected.size >= 24 && pkg !in selected) return selected
    val next = selected + pkg
    return if (suggestWutFlow && WUT_FLOW_PACKAGE in installed && next.size < 24)
        next + WUT_FLOW_PACKAGE else next
}

/** Internal to a frame token. Never trust an owner name or window ID from the receiver. */
internal data class OverlayStamp(
    val id: Int, val left: Int, val top: Int, val right: Int, val bottom: Int,
    val layer: Int, val owner: String = ""
) {
    fun contains(x: Int, y: Int) = x >= left && x < right && y >= top && y < bottom
    fun intersects(other: OverlayStamp) = left < right && top < bottom &&
        left < other.right && right > other.left && top < other.bottom && bottom > other.top
}

internal enum class WindowKind { APPLICATION, FLOATING, OTHER }

internal data class WindowLayer(
    val stamp: OverlayStamp, val kind: WindowKind, val active: Boolean, val focused: Boolean,
    val parentId: Int? = null
)

internal data class SharedLayout(val base: OverlayStamp, val overlays: List<OverlayStamp>)

/**
 * Resolve one Android display, bottom to top. An overlay may have touch focus
 * while its app underneath keeps keyboard focus. Neither allows selecting a
 * background app, another activity, an IME or a system permission window.
 */
internal fun sharedLayout(pkg: String, approved: Set<String>, windows: List<WindowLayer>): SharedLayout? {
    if (pkg !in approved) return null
    val active = windows.singleOrNull { it.active } ?: return null
    val focused = windows.singleOrNull { it.focused } ?: return null
    val apps = windows.filter { it.kind == WindowKind.APPLICATION && it.stamp.owner == pkg }
    var base = apps.firstOrNull { it.focused } ?: apps.firstOrNull { it.active }
        ?: apps.singleOrNull() ?: return null
    // Popups attached to the selected app share the parent's coordinates.
    while (base.parentId != null) {
        val parent = apps.singleOrNull { it.stamp.id == base.parentId } ?: break
        if (parent.stamp.layer >= base.stamp.layer) return null
        base = parent
    }
    val target = base.stamp
    if (target.left >= target.right || target.top >= target.bottom) return null
    val selected = mutableSetOf(target.id)
    val overlays = mutableListOf<OverlayStamp>()
    for (window in windows.sortedBy { it.stamp.layer }) {
        val stamp = window.stamp
        if (stamp.id == target.id || stamp.layer < target.layer || !stamp.intersects(target)) continue
        when (window.kind) {
            WindowKind.APPLICATION -> if (stamp.owner != pkg || window.parentId !in selected) return null
            WindowKind.FLOATING -> if (stamp.owner !in approved) continue
            WindowKind.OTHER -> continue
        }
        if (stamp.layer == target.layer || !selected.add(stamp.id)) return null
        overlays.add(stamp)
    }
    if (active.stamp.id !in selected || focused.stamp.id !in selected) return null
    return SharedLayout(target, overlays)
}
