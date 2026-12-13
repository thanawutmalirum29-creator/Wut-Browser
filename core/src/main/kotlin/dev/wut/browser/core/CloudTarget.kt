package dev.wut.browser.core

/** Public directory identity only. Session capabilities never enter browser metadata. */
data class CloudTarget(val id: String, val name: String) {
    init {
        require(id.matches(Regex("[A-Za-z0-9_-]{1,128}")))
        require(name.isNotBlank() && name.length <= 80 && name.none {
            it.isISOControl() || it.category == CharCategory.FORMAT
        })
    }

    companion object {
        val Auto = CloudTarget("auto", "Auto Cloud")
    }
}
