package dev.wut.browser.core

enum class EngineChoice { AUTO, SYSTEM, GECKO }
enum class EngineRoute { SYSTEM, GECKO, NATIVE }
enum class ProviderState { MISSING, DISABLED, LIMITED, READY, FAILED }

data class EngineCapabilities(
    val sdk: Int, val provider: ProviderState, val geckoInstalled: Boolean,
    val profiles: Boolean, val messages: Boolean, val glEs: Int
) {
    val system get() = provider == ProviderState.READY || provider == ProviderState.LIMITED
    val gecko get() = geckoInstalled && sdk >= 26 && glEs >= 0x20000

    /** Used at a cold start or after explicit confirmation, never in response to resource samples. */
    fun route(choice: EngineChoice): EngineRoute = when (choice) {
        EngineChoice.GECKO -> if (gecko) EngineRoute.GECKO else EngineRoute.NATIVE
        EngineChoice.SYSTEM -> if (system) EngineRoute.SYSTEM else EngineRoute.NATIVE
        EngineChoice.AUTO -> when {
            provider == ProviderState.READY && profiles && messages -> EngineRoute.SYSTEM
            gecko -> EngineRoute.GECKO
            system -> EngineRoute.SYSTEM
            else -> EngineRoute.NATIVE
        }
    }
}

object EngineResourceManager {
    fun budget(freeMiB: Long, lowRam: Boolean, thermal: Int, trim: Boolean = false) = when {
        trim || lowRam || freeMiB < 512 || thermal >= 3 -> 1
        freeMiB < 1536 || thermal >= 2 -> 2
        else -> 4
    }

    /** Evict oldest hidden ordinary sessions only. A visible game cannot be migrated by this policy. */
    fun reclaim(resident: List<String>, visible: Set<String>, protected: Set<String>, limit: Int) =
        resident.filterNot { it in visible || it in protected }.take((resident.size - limit).coerceAtLeast(0))
}
