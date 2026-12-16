package dev.wut.browser.update

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import dev.wut.browser.data.SessionStore
import kotlinx.coroutines.*

/** Optional idle checks. Only the Settings screen can open the installer. */
class UpdateJobs : JobService() {
    private var work: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        val prefs = preferences(this)
        if (!prefs.getBoolean("automatic", false)) return false
        val generation = routeGeneration
        work = CoroutineScope(Dispatchers.Main).launch {
            try {
                withContext(Dispatchers.IO) {
                    val store = SessionStore(this@UpdateJobs)
                    val route = store.load().settings.network
                    check(store.snapshotReadable && store.awaitIdle())
                    val updater = ReleaseUpdater(applicationContext, route)
                    try {
                        if (generation != routeGeneration) return@withContext
                        background = updater
                        if (generation != routeGeneration || !wifiAllowed(applicationContext)) return@withContext
                        val result = updater.checkForUpdate()
                        val candidate = result.latest?.takeIf { result.updateAvailable }
                        prefs.edit().putString("available", candidate?.tag).putBoolean("failed", false)
                            .putLong("checked", System.currentTimeMillis()).apply()
                        if (candidate?.delta != null && prefs.getBoolean("download", false) &&
                            updater.staged()?.versionName != candidate.tag.drop(1)) {
                            updater.downloadAndVerify(candidate) { _, _ ->
                                check(prefs.getBoolean("automatic", false) && prefs.getBoolean("download", false) &&
                                    wifiAllowed(applicationContext))
                            }
                        }
                    } finally {
                        if (background === updater) background = null
                        updater.close()
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                prefs.edit().putBoolean("failed", true).apply()
            }
            if (isActive) jobFinished(params, false)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        background?.close()
        work?.cancel()
        return true
    }

    companion object {
        private const val ID = 40401
        @Volatile private var background: ReleaseUpdater? = null
        @Volatile private var routeGeneration = 0L
        fun routeChanging() {
            routeGeneration++
            background?.close()
        }

        fun preferences(context: Context) = context.getSharedPreferences("wut-updates", Context.MODE_PRIVATE)

        fun wifiAllowed(context: Context): Boolean {
            if (!preferences(context).getBoolean("wifi", true)) return true
            val manager = context.getSystemService(ConnectivityManager::class.java) ?: return false
            val caps = manager.getNetworkCapabilities(manager.activeNetwork) ?: return false
            return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
        }

        fun schedule(context: Context): Boolean {
            val scheduler = context.getSystemService(JobScheduler::class.java) ?: return false
            val prefs = preferences(context)
            routeChanging()
            scheduler.cancel(ID)
            if (!prefs.getBoolean("automatic", false)) return true
            val net = if (prefs.getBoolean("wifi", true)) JobInfo.NETWORK_TYPE_UNMETERED else JobInfo.NETWORK_TYPE_ANY
            val job = JobInfo.Builder(ID, ComponentName(context, UpdateJobs::class.java))
                .setRequiredNetworkType(net).setRequiresDeviceIdle(true).setRequiresBatteryNotLow(true)
                .setPeriodic(12L * 60 * 60 * 1000).setPersisted(true).build()
            return scheduler.schedule(job) == JobScheduler.RESULT_SUCCESS
        }
    }
}
