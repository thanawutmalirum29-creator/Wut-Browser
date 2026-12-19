package dev.wut.browser.games

import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Binder
import android.os.ParcelFileDescriptor
import android.os.Process
import android.os.UserHandle
import android.os.UserManager
import android.system.Os
import android.system.OsConstants
import kotlin.concurrent.thread
import kotlin.system.exitProcess

/** Created only by Shizuku 13+ in its shell user service. No root or network
 * transport here. One process and one private socket pair per display. */
class GameShell(private val context: Context) : IGameShell.Stub() {
    private val owner = context.packageManager.getApplicationInfo("dev.wut.browser", 0)

    private fun authorize() {
        check(Process.myUid() == 2000 && owner.uid in 10000..99999 && Binder.getCallingUid() == owner.uid)
    }

    override fun destroy() {
        if (Binder.getCallingUid() == 2000) exitProcess(0)
        authorize()
        exitProcess(0)
    }

    override fun slotSerial(user: Int, slot: String): Long {
        authorize()
        if (!OwnerAccess.matchesSlot(user, slot)) return -1
        return context.getSystemService(UserManager::class.java)
            .getSerialNumberForUser(UserHandle.getUserHandleForUid(user * 100000))
    }

    override fun createProfile(pkg: String, updated: Long, kind: String, slot: String): Int {
        authorize()
        require(OwnerAccess.eligible(pkg))
        val app = context.packageManager.getPackageInfo(pkg, 0)
        require(app.lastUpdateTime == updated && requireNotNull(app.applicationInfo).flags and ApplicationInfo.FLAG_SYSTEM == 0)
        return OwnerAccess.provision(pkg, false, ProfileKind.valueOf(kind), slot)
    }

    override fun screen(pkg: String, serial: Long, uid: Int, installed: Long, updated: Long,
                        height: Int, stop: Boolean, slot: String): ParcelFileDescriptor {
        authorize()
        require(OwnerAccess.eligible(pkg) && serial >= 0 && uid >= 10000 && installed > 0)
        val users = context.getSystemService(UserManager::class.java)
        val user = UserHandle.getUserHandleForUid(uid)
        require(users.getSerialNumberForUser(user) == serial)
        if (slot.isEmpty()) require(user in users.userProfiles)
        else {
            val source = context.packageManager.getPackageInfo(pkg, 0)
            require(source.lastUpdateTime == updated && requireNotNull(source.applicationInfo).uid == uid % 100000)
            require(slotSerial(uid / 100000, slot) == serial)
            if (!stop && !users.isUserRunning(user)) OwnerAccess.resumeSlot(uid / 100000, slot)
        }
        val width = ScreenQuality(height).width
        val process = ProcessBuilder("/system/bin/app_process", "/system/bin", "dev.wut.nativehost.Bridge",
            (uid / 100000).toString(), pkg, "owner", serial.toString(), if (slot.isEmpty()) installed.toString() else "slot",
            if (stop) "stop" else width.toString(), height.toString(), "160", uid.toString(), updated.toString())
            .apply { environment()["CLASSPATH"] = owner.sourceDir }.start()
        val (client, server) = ParcelFileDescriptor.createSocketPair()
        val input = ParcelFileDescriptor.AutoCloseInputStream(server)
        val output = ParcelFileDescriptor.AutoCloseOutputStream(server.dup())
        thread(name = "game-commands", isDaemon = true) {
            try {
                input.use { source ->
                    process.outputStream.use { sink ->
                        val buffer = ByteArray(4096)
                        while (true) {
                            val count = source.read(buffer)
                            if (count < 0) break
                            sink.write(buffer, 0, count)
                            sink.flush() // A heartbeat or touch can be much smaller than the pipe buffer.
                        }
                    }
                }
            } catch (_: Exception) {
                process.destroy()
            }
        }
        thread(name = "game-display", isDaemon = true) {
            try {
                process.errorStream.close()
                process.inputStream.use { it.copyTo(output) }
            } catch (_: Exception) {
                // Client or display closed. No game logs leave this process.
            } finally {
                runCatching { Os.shutdown(output.fd, OsConstants.SHUT_RDWR) }
                output.close()
                process.destroy()
            }
        }
        return client
    }
}
