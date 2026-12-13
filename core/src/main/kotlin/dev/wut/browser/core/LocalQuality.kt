package dev.wut.browser.core

/** Local drawing preferences. 0 preserves native behavior, -1 follows the existing pressure tracker. */
enum class LocalPreset(val height: Int, val fps: Int, val decorativeEffectsOff: Boolean = false) {
    ORIGINAL(0, 0), HIGH(1080, 60), BALANCED(480, 30), PERFORMANCE(720, 60, true),
    BATTERY(360, 15, true), ULTRA(144, 5, true), CUSTOM(0, 30), AUTO(-1, -1)
}

enum class QualityScope { DEFAULT, SITE, TAB }

data class LocalQuality(
    val preset: LocalPreset = LocalPreset.ORIGINAL,
    val height: Int = preset.height,
    val fps: Int = preset.fps,
    val reduceEffects: Boolean = preset.decorativeEffectsOff,
    val saveData: Boolean = false,
    val reduceBackground: Boolean = false,
    val muteBackground: Boolean = false,
) {
    init {
        require(height in heights && fps in frameLimits)
        require(preset == LocalPreset.CUSTOM ||
            (height == preset.height && fps == preset.fps && reduceEffects == preset.decorativeEffectsOff))
    }

    fun choose(mode: LocalPreset) = if (mode == LocalPreset.CUSTOM) copy(preset = mode)
        else LocalQuality(mode, saveData = saveData, reduceBackground = reduceBackground, muteBackground = muteBackground)

    fun resolve(pressure: PressureLevel, hidden: Boolean, keepAlive: Boolean): DrawingRequest {
        val low = hidden && reduceBackground && !keepAlive
        val adaptive = when (pressure) {
            PressureLevel.NORMAL -> LocalPreset.HIGH
            PressureLevel.ELEVATED -> LocalPreset.BALANCED
            PressureLevel.CONSTRAINED -> LocalPreset.BATTERY
            PressureLevel.CRITICAL -> LocalPreset.ULTRA
        }
        return DrawingRequest(
            height = if (height == -1) adaptive.height else height,
            fps = if (low) 1 else if (fps == -1) adaptive.fps else fps,
            reduceEffects = low || reduceEffects || (preset == LocalPreset.AUTO && adaptive.decorativeEffectsOff),
            saveData = saveData,
        )
    }

    companion object {
        val heights = listOf(0, 1080, 720, 480, 360, 240, 144, -1)
        val frameLimits = listOf(0, 60, 30, 20, 15, 10, 5, 1, -1)
    }
}

/** A request to a cooperating page, never an assertion of an achieved game FPS or bandwidth. */
data class DrawingRequest(val height: Int, val fps: Int, val reduceEffects: Boolean, val saveData: Boolean)

fun BrowserTab.localQuality(profile: BrowserProfile?, settings: BrowserSettings): LocalQuality? {
    if (cloud != null || profile?.id != profileId || profile.cloud != null) return null
    val origin = UrlPolicy.origin(url) ?: return null
    return localOverride ?: profile.siteQuality[origin] ?: settings.localDefault
}
