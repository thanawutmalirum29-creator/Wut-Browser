package dev.wut.browser.host

import android.os.PowerManager

/** Coarse feedback only. Never attach the owner's device details to a frame. */
internal class HostLoad {
    var level = 0
        private set
    private var lowerSince: Long? = null

    fun update(now: Long, cpu: Long?, free: Long, total: Long, lowMemory: Boolean, thermal: Int) {
        val next = when {
            lowMemory || thermal >= PowerManager.THERMAL_STATUS_SEVERE -> 2
            thermal >= PowerManager.THERMAL_STATUS_MODERATE || (cpu ?: 0) >= 85 ||
                (total > 0 && (free < total / 10 || free < 384L * 1024 * 1024)) -> 1
            else -> 0
        }
        // Back off on the first warning. Recover one step at a time only
        // after a second lower reading, even if the owner polls repeatedly.
        if (next >= level) {
            level = next
            lowerSince = null
        } else {
            val since = lowerSince
            if (since == null) lowerSince = now
            else if (now - since >= 4000) {
                level--
                lowerSince = null
            }
        }
    }
}
