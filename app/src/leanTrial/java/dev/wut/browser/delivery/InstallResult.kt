package dev.wut.browser.delivery

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import java.security.MessageDigest
import java.util.zip.GZIPInputStream
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow

internal class InstallResult : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            val approval = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
            if (approval != null && runCatching {
                context.startActivity(approval.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }.isSuccess) return
        }
        android.util.Log.i("LeanTrial", "PackageInstaller result $status")
        result.value = status
        if (status == PackageInstaller.STATUS_SUCCESS) {
            context.noBackupFilesDir.listFiles()?.filter { it.name.matches(Regex("lean-[0-9]+")) }
                ?.forEach { it.deleteRecursively() }
        }
    }

    companion object {
        val result = MutableStateFlow<Int?>(null)

        suspend fun submit(context: Context, item: Archive) {
            val manager = context.packageManager.packageInstaller
            val mode = if (item.full) PackageInstaller.SessionParams.MODE_FULL_INSTALL
                else PackageInstaller.SessionParams.MODE_INHERIT_EXISTING
            val params = PackageInstaller.SessionParams(mode).apply {
                setAppPackageName(context.packageName)
                setSize(item.apkSize)
                if (Build.VERSION.SDK_INT >= 31)
                    setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
            }
            val id = manager.createSession(params)
            var submitted = false
            try {
                manager.openSession(id).use { session ->
                    val name = if (item.full) "base.apk" else "config.wutvideo.apk"
                    val sha = MessageDigest.getInstance("SHA-256")
                    session.openWrite(name, 0, item.apkSize).use { output ->
                        GZIPInputStream(item.file.inputStream().buffered()).use { input ->
                            val buffer = ByteArray(65536)
                            var count = 0L
                            while (true) {
                                currentCoroutineContext().ensureActive()
                                val n = input.read(buffer)
                                if (n < 0) break
                                count += n
                                require(count <= item.apkSize)
                                sha.update(buffer, 0, n)
                                output.write(buffer, 0, n)
                            }
                            require(count == item.apkSize && sha.digest().hex() == item.apkDigest)
                        }
                        session.fsync(output)
                    }
                    // Only Android receives the archive. It enforces APK signatures, package and split versions.
                    val intent = Intent(context, InstallResult::class.java).setAction("${context.packageName}.install.$id")
                    val flags = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
                    val callback = PendingIntent.getBroadcast(context, id, intent, flags or PendingIntent.FLAG_UPDATE_CURRENT)
                    currentCoroutineContext().ensureActive()
                    result.value = null
                    session.commit(callback.intentSender)
                    submitted = true
                }
            } finally {
                if (!submitted) runCatching { manager.abandonSession(id) }
            }
        }
    }
}
