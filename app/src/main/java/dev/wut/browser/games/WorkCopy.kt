package dev.wut.browser.games

import android.app.Activity
import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.PersistableBundle
import android.os.UserManager

/** Interactive personal-device path. The OS creates a separate managed
 * profile and copies this controller into it. No device owner, admin policy,
 * cross-profile data bridge or unattended install is requested. */
internal object WorkCopy {
    private const val PACKAGE = "dev.wut.browser.work.PACKAGE"
    private fun admin(context: Context) = ComponentName(context, CopyAdmin::class.java)
    private fun policy(context: Context) = context.getSystemService(DevicePolicyManager::class.java)
    private fun managed(context: Context) = policy(context).isProfileOwnerApp(context.packageName) &&
        (Build.VERSION.SDK_INT < 30 || context.getSystemService(UserManager::class.java).isManagedProfile)
    private fun pending(context: Context) = context.getSharedPreferences("work-copy", Context.MODE_PRIVATE)

    fun available(context: Context) = runCatching {
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_MANAGED_USERS) &&
            android.os.Process.myUid() < 100000 &&
            !policy(context).isProfileOwnerApp(context.packageName) &&
            (Build.VERSION.SDK_INT < 30 || !context.getSystemService(UserManager::class.java).isManagedProfile) &&
            policy(context).isProvisioningAllowed(DevicePolicyManager.ACTION_PROVISION_MANAGED_PROFILE)
    }.getOrDefault(false)

    fun request(context: Context, app: GameApp): Intent {
        require(available(context) && app.nativeEligible && app.uid < 100000 && app.unlocked)
        val source = context.packageManager.getPackageInfo(app.pkg, 0)
        require(source.lastUpdateTime == app.updated && source.applicationInfo?.uid == app.uid)
        return Intent(DevicePolicyManager.ACTION_PROVISION_MANAGED_PROFILE)
            .putExtra(DevicePolicyManager.EXTRA_PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME, admin(context))
            .putExtra(DevicePolicyManager.EXTRA_PROVISIONING_ADMIN_EXTRAS_BUNDLE,
                PersistableBundle().apply { putString(PACKAGE, app.pkg) })
    }

    @Suppress("DEPRECATION")
    fun complete(context: Context, intent: Intent): Boolean {
        if (!managed(context)) return false
        val extras = intent.getParcelableExtra<PersistableBundle>(DevicePolicyManager.EXTRA_PROVISIONING_ADMIN_EXTRAS_BUNDLE)
        val pkg = extras?.getString(PACKAGE)?.takeIf(OwnerAccess::eligible)
        if (pkg != null) pending(context).edit().putString(PACKAGE, pkg).apply()
        policy(context).setProfileEnabled(admin(context))
        return true
    }

    fun requested(context: Context): String? = runCatching {
        if (managed(context)) pending(context).getString(PACKAGE, null)?.takeIf(OwnerAccess::eligible) else null
    }.getOrNull()

    fun dismiss(context: Context) = pending(context).edit().remove(PACKAGE).apply()

    fun install(context: Context, pkg: String): Boolean {
        require(pkg == requested(context))
        if (Build.VERSION.SDK_INT < 28) return false
        // Some controllers need affiliation or store approval. Do not
        // change affiliation, permissions or system policy to obtain it.
        return runCatching { policy(context).installExistingPackage(admin(context), pkg) }.getOrDefault(false)
    }
}

class CopyAdmin : DeviceAdminReceiver() {
    override fun onProfileProvisioningComplete(context: Context, intent: Intent) {
        runCatching { WorkCopy.complete(context, intent) }
    }
}

/** Only Android's provisioning UI may call this activity. */
class WorkSetup : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(RESULT_CANCELED)
        if (Build.VERSION.SDK_INT >= 29) runCatching {
            when (intent.action) {
                DevicePolicyManager.ACTION_GET_PROVISIONING_MODE -> {
                    val personal = DevicePolicyManager.PROVISIONING_MODE_MANAGED_PROFILE
                    val mode = if (Build.VERSION.SDK_INT >= 31) {
                        val allowed = intent.getIntegerArrayListExtra(DevicePolicyManager.EXTRA_PROVISIONING_ALLOWED_PROVISIONING_MODES)
                        val byod = DevicePolicyManager.PROVISIONING_MODE_MANAGED_PROFILE_ON_PERSONAL_DEVICE
                        when {
                            allowed == null || byod in allowed -> byod
                            personal in allowed -> personal
                            else -> return@runCatching
                        }
                    } else personal
                    setResult(RESULT_OK, Intent().putExtra(DevicePolicyManager.EXTRA_PROVISIONING_MODE, mode))
                }
                DevicePolicyManager.ACTION_ADMIN_POLICY_COMPLIANCE ->
                    if (WorkCopy.complete(this, intent)) setResult(RESULT_OK)
            }
        }
        finish()
    }
}
