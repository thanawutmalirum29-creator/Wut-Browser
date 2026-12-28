package dev.wut.browser.host

/** Only this specific companion is bundled with this game. Selection is visible
 * in the owner consent dialog; an old game-only grant never acquires it. */
internal const val HAY_DAY_PACKAGE = "com.supercell.hayday"
internal const val WUT_FLOW_PACKAGE = "com.wutflow.app"

internal fun selectSharedApp(selected: Set<String>, pkg: String, checked: Boolean,
                               installed: Set<String>): Set<String> {
    if (!checked) return selected - pkg
    if (pkg !in installed || selected.size >= 24 && pkg !in selected) return selected
    val next = selected + pkg
    return if (pkg == HAY_DAY_PACKAGE && WUT_FLOW_PACKAGE in installed && next.size < 24)
        next + WUT_FLOW_PACKAGE else next
}

/** Geometry belongs to the exact frame token, never to a client-provided package. */
internal data class OverlayStamp(val id: Int, val left: Int, val top: Int,
                                 val right: Int, val bottom: Int, val layer: Int) {
    fun contains(x: Int, y: Int) = x >= left && x < right && y >= top && y < bottom
}

internal fun companionPermitted(pkg: String, approved: Set<String>) =
    pkg == HAY_DAY_PACKAGE && HAY_DAY_PACKAGE in approved && WUT_FLOW_PACKAGE in approved
