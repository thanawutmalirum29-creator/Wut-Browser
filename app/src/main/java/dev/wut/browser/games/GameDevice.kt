package dev.wut.browser.games

import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.ServiceConnection
import android.content.pm.ApplicationInfo
import android.content.pm.LauncherApps
import android.content.pm.PackageManager
import android.os.*
import dev.wut.browser.BuildConfig
import dev.wut.browser.host.approvedLaunch
import dev.wut.browser.host.launchableApps
import java.io.File
import kotlinx.coroutines.*
import rikka.shizuku.Shizuku

internal data class GameApp(
    val pkg: String, val label: String, val game: Boolean, val user: UserHandle,
    val serial: Long, val uid: Int, val installed: Long, val updated: Long,
    val component: ComponentName, val unlocked: Boolean, val system: Boolean, val slot: String = ""
) {
    val key get() = "$serial/$pkg"
    val nativeEligible get() = !system && serial >= 0 && installed > 0 && OwnerAccess.eligible(pkg)
    fun open(context: Context) {
        val users = context.getSystemService(UserManager::class.java)
        require(user in users.userProfiles && serial == users.getSerialNumberForUser(user))
        if (user == Process.myUserHandle()) {
            context.startActivity(approvedLaunch(context, pkg, updated))
        } else {
            val launcher = context.getSystemService(LauncherApps::class.java)
            require(launcher.getActivityList(pkg, user).any {
                it.componentName == component && it.firstInstallTime == installed && it.applicationInfo.uid == uid
            })
            launcher.startMainActivity(component, user, null, null)
        }
    }
}

internal data class GameInventory(val apps: List<GameApp>, val profiles: List<Long>, val restricted: Boolean)

internal fun inventory(context: Context): GameInventory {
    val users = context.getSystemService(UserManager::class.java)
    val launcher = context.getSystemService(LauncherApps::class.java)
    val local = launchableApps(context)
    val profiles = users.userProfiles
    var restricted = false
    val apps = profiles.flatMap { user ->
        val current = user == Process.myUserHandle()
        val serial = users.getSerialNumberForUser(user)
        val unlocked = runCatching { users.isUserUnlocked(user) }.getOrElse {
            current || runCatching { !users.isQuietModeEnabled(user) }.getOrDefault(false)
        }
        val items = runCatching { launcher.getActivityList(null, user) }.getOrElse {
            restricted = true
            emptyList()
        }
        if (!current && items.isEmpty()) restricted = true
        items.mapNotNull { item ->
            val pkg = item.componentName.packageName
            val known = local[pkg]
            val app = item.applicationInfo
            val system = app.flags and ApplicationInfo.FLAG_SYSTEM != 0
            if (current && known == null || !current && system || pkg == context.packageName ||
                item.user != user || !app.enabled || UserHandle.getUserHandleForUid(app.uid) != user) return@mapNotNull null
            val name = runCatching { item.label.toString().filterNot {
                it.isISOControl() || it.category == CharCategory.FORMAT
            }.take(48) }.getOrNull()
            GameApp(pkg, known?.label ?: name?.ifBlank { pkg } ?: pkg,
                known?.game ?: (app.category == ApplicationInfo.CATEGORY_GAME), user,
                serial, app.uid, item.firstInstallTime, known?.installed ?: -1L, item.componentName, unlocked, system)
        }
    }.distinctBy { it.key }.sortedWith(compareBy({ !it.game }, { it.label }, { it.serial }))
    return GameInventory(apps, profiles.map { users.getSerialNumberForUser(it) }, restricted)
}

internal fun rootHint(context: Context): SuState {
    val paths = System.getenv("PATH").orEmpty().split(':') + listOf("/system/bin", "/system/xbin")
    val found = paths.any { it.startsWith("/") && File(it, "su").canExecute() } ||
        listOf("com.topjohnwu.magisk", "me.weishu.kernelsu", "me.bmax.apatch").any {
            runCatching { context.packageManager.getPackageInfo(it, 0) }.isSuccess
        }
    return if (found) SuState.UNREQUESTED else SuState.NOT_FOUND
}

internal fun shellState(): ShellState = runCatching {
    when {
        !Shizuku.pingBinder() || Shizuku.isPreV11() || Shizuku.getVersion() < 13 -> ShellState.OFFLINE
        Shizuku.checkSelfPermission() != PackageManager.PERMISSION_GRANTED ->
            if (Shizuku.shouldShowRequestPermissionRationale()) ShellState.DENIED else ShellState.NEEDS_PERMISSION
        Shizuku.getUid() != 2000 || Process.myUid() >= 100000 -> ShellState.WRONG_UID
        else -> ShellState.READY
    }
}.getOrDefault(ShellState.OFFLINE)

internal class ShellConnection(context: Context) : ServiceConnection {
    private val args = Shizuku.UserServiceArgs(ComponentName(context, GameShell::class.java))
        .daemon(false).processNameSuffix("game_shell").version(BuildConfig.VERSION_CODE)
    private var bound: CompletableDeferred<IGameShell>? = null
    override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
        if (binder != null && binder.pingBinder()) bound?.complete(IGameShell.Stub.asInterface(binder))
    }
    override fun onServiceDisconnected(name: ComponentName?) {
        bound?.cancel()
        bound = null
    }
    suspend fun get(): IGameShell {
        check(shellState() == ShellState.READY)
        val deferred = bound ?: CompletableDeferred<IGameShell>().also {
            bound = it
            try { Shizuku.bindUserService(args, this) }
            catch (e: Exception) { bound = null; throw e }
        }
        return try { withTimeout(10000) { deferred.await() } }
        catch (e: TimeoutCancellationException) { close(); error("Shizuku unavailable") }
    }
    fun close() {
        if (bound != null) runCatching { Shizuku.unbindUserService(args, this, true) }
        bound?.cancel()
        bound = null
    }
}

internal data class DeviceLoad(val cpu: Long?, val free: Long, val total: Long, val temperature: Float?,
                               val usage: Usage, val pressure: Boolean)

internal class LoadSampler {
    private var elapsed = SystemClock.elapsedRealtime()
    private var cpu = Process.getElapsedCpuTime()
    fun read(context: Context): DeviceLoad {
        val now = SystemClock.elapsedRealtime()
        val used = Process.getElapsedCpuTime()
        val percent = if (now - elapsed < 500) null else (used - cpu) * 100 / (now - elapsed)
        elapsed = now
        cpu = used
        val info = ActivityManager.MemoryInfo().also {
            context.getSystemService(ActivityManager::class.java).getMemoryInfo(it)
        }
        val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            ?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
            ?.takeIf { it in -500..1500 }?.div(10f)
        val hot = Build.VERSION.SDK_INT >= 29 &&
            context.getSystemService(PowerManager::class.java).currentThermalStatus >= PowerManager.THERMAL_STATUS_SEVERE
        fun read(path: String) = runCatching { File(path).bufferedReader().use { it.readLine() } }.getOrNull()
        val zram = read("/sys/block/zram0/mm_stat")?.trim()?.split(Regex("\\s+"))?.getOrNull(2)?.toLongOrNull()
        val gpu = read("/sys/class/kgsl/kgsl-3d0/gpu_busy_percentage")?.trim()?.substringBefore(' ')
            ?.removeSuffix("%")?.toIntOrNull()?.takeIf { it in 0..100 }
        return DeviceLoad(percent, info.availMem / 1048576, info.totalMem / 1048576, battery,
            Usage(zram, gpu), info.lowMemory || hot || (gpu ?: 0) >= 95)
    }
}

// A full secondary user can be absent from LauncherApps. Only inspect slots
// created here, after matching their random Android user name and serial.
internal fun GameInventory.withSlots(context: Context, shell: IGameShell): GameInventory {
    val prefs = context.getSharedPreferences("android-game-settings", 0)
    val extra = prefs.all.mapNotNull { (key, value) ->
        if (!key.startsWith("slot/") || value !is String) return@mapNotNull null
        val user = key.substringAfter('/').toIntOrNull()?.takeIf { it in 1..21473 } ?: return@mapNotNull null
        val slot = value.substringBefore('/')
        val source = apps.firstOrNull { it.pkg == value.substringAfter('/') && it.uid < 100000 && it.nativeEligible }
            ?: return@mapNotNull null
        val serial = runCatching { shell.slotSerial(user, slot) }.getOrNull() ?: return@mapNotNull null
        if (serial < 0 || serial != prefs.getLong("serial/$slot", serial)) return@mapNotNull null
        prefs.edit().putLong("serial/$slot", serial).apply()
        val uid = user * 100000 + source.uid
        source.copy(user = UserHandle.getUserHandleForUid(uid), serial = serial, uid = uid, slot = slot)
    }
    return copy(apps = (apps + extra).distinctBy { it.key }.sortedWith(compareBy({ !it.game }, { it.label }, { it.serial })),
        profiles = (profiles + extra.map { it.serial }).distinct())
}
