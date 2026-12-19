package dev.wut.browser.host

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.content.ContextCompat

internal object HostBackoff {
    fun delayMs(failures: Int): Long = minOf(60_000L, 1_000L shl failures.coerceIn(0, 6))

    fun automatic(armed: Boolean, boot: Boolean, optIn: Boolean, stopped: Boolean, notice: Boolean) =
        armed && (!boot || optIn) && !stopped && notice
}

/** The service and the non-exported boot receiver run in the same private process. */
internal class HostOwner(context: Context) {
    companion object {
        const val CHANNEL = "wut-host"

        // Safe to query in either process. Only :cloud_host opens the owner preferences.
        fun canShowStop(context: Context): Boolean {
            val manager = context.getSystemService(NotificationManager::class.java)
            return manager.areNotificationsEnabled() &&
                manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }
    }

    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences("host-owner", Context.MODE_PRIVATE)
    val activation get() = prefs.getString("armed", null)
    val boot get() = Build.VERSION.SDK_INT >= 33 && prefs.getBoolean("boot", false)
    val wake get() = Build.VERSION.SDK_INT >= 29 && prefs.getBoolean("wake", false)
    val notifications get() = canShowStop(app)
    // A crash between a local refusal and the encrypted checkpoint must not
    // resurrect a replaced QR or a cancelled app approval.
    var resetPending: Boolean
        get() = prefs.getBoolean("resetPending",false)
        set(value) { check(prefs.edit().putBoolean("resetPending",value).commit()) }
    var stopAppsPending: Boolean
        get() = prefs.getBoolean("stopAppsPending",false)
        set(value) { check(prefs.edit().putBoolean("stopAppsPending",value).commit()) }

    val interrupted: Map<String, String> get() = prefs.all.entries
        .filter { it.key.startsWith("deny:") }.associate { it.key.removePrefix("deny:") to it.value.toString() }
    fun recordRestriction(id: String, op: String): Boolean {
        require(PeerWire.hex.matches(id) && op in setOf("disconnect","revoke"))
        return prefs.edit().putString("deny:$id", op).commit()
    }
    fun recorded(id: String, op: String) {
        if (prefs.getString("deny:$id", null) == op) prefs.edit().remove("deny:$id").apply()
    }
    fun start(recoverable: Boolean) {
        // A foreground start following an OS eviction can resume the same
        // activation. Explicit stop, revoked permissions or Force Stop cannot.
        if (recoverable && automatic(false)) return
        check(prefs.edit().putString("armed", java.util.UUID.randomUUID().toString())
            .putBoolean("temporary", !recoverable).remove("resetPending").remove("stopAppsPending")
            .putLong("started", System.currentTimeMillis()).putBoolean("boot",false).putBoolean("wake",false).commit())
    }
    fun stop() {
        // Explicitly stopping or revoking the host disarms unattended recovery.
        prefs.edit().remove("armed").remove("started").remove("temporary").remove("boot").remove("wake").commit()
    }
    fun option(name: String, enabled: Boolean) {
        require(name == "boot" || name == "wake")
        if ((name == "boot" && Build.VERSION.SDK_INT < 33) || (name == "wake" && Build.VERSION.SDK_INT < 29)) return
        if (activation != null) prefs.edit().putBoolean(name, enabled).commit()
    }
    fun automatic(fromBoot: Boolean): Boolean {
        if (Build.VERSION.SDK_INT < 33 || activation == null || prefs.getBoolean("temporary", false) || fromBoot && !boot) return false
        val began = prefs.getLong("started", Long.MAX_VALUE)
        val stopped = runCatching {
            app.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null,0,16).any {
                // A stopped game helper in the same package is not a host stop.
                it.processName in setOf(app.packageName, app.packageName + ":cloud_host") &&
                    it.timestamp >= began && it.reason in setOf(ApplicationExitInfo.REASON_USER_REQUESTED,
                    ApplicationExitInfo.REASON_USER_STOPPED)
            }
        }.getOrDefault(true)
        val resume = HostBackoff.automatic(activation != null,fromBoot,boot,stopped,notifications)
        if (!resume) stop()
        return resume
    }
}

class HostBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED || Build.VERSION.SDK_INT < 33) return
        val owner = HostOwner(context)
        if (!owner.automatic(true)) return
        // A vendor or OS policy may prohibit boot starts. Never open an activity
        // or schedule a restart to work around a denied foreground-service launch.
        runCatching {
            ContextCompat.startForegroundService(context,Intent(context,CloudHostService::class.java)
                .setAction(CloudHostService.BOOT))
        }.onFailure { owner.option("boot",false) }
    }
}
