package dev.wut.browser.host

import android.app.ActivityManager
import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Process
import android.webkit.WebView
import androidx.webkit.ProcessGlobalConfig
import androidx.webkit.WebViewFeature
import java.io.File
import java.util.UUID

/** Choose a renderer before starting the private host process. A remote peer cannot select it. */
internal enum class HostMode {
    FULL, GUEST, COMPAT, TEXT;

    val temporary get() = this == GUEST || this == COMPAT

    companion object {
        fun detect(context: Context): HostMode = runCatching {
            val separateStorage = Build.VERSION.SDK_INT >= 28 || WebViewFeature.isStartupFeatureSupported(
                context, WebViewFeature.STARTUP_FEATURE_SET_DATA_DIRECTORY_SUFFIX)
            if (!separateStorage || !listOf(WebViewFeature.PROXY_OVERRIDE,
                    WebViewFeature.DOCUMENT_START_SCRIPT, WebViewFeature.MUTE_AUDIO)
                    .all(WebViewFeature::isFeatureSupported)) return@runCatching TEXT
            // Some providers support profiles but lack asynchronous browsing-data
            // deletion. Give those providers profiles in a disposable directory.
            val profiles = listOf(WebViewFeature.MULTI_PROFILE,
                WebViewFeature.SERVICE_WORKER_BASIC_USAGE, WebViewFeature.SERVICE_WORKER_FILE_ACCESS,
                WebViewFeature.SERVICE_WORKER_CONTENT_ACCESS, WebViewFeature.SERVICE_WORKER_BLOCK_NETWORK_LOADS)
                .all(WebViewFeature::isFeatureSupported)
            when {
                !profiles -> COMPAT
                WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA) -> FULL
                else -> GUEST
            }
        }.getOrDefault(TEXT)
    }
}

/** Only :cloud_host may install a process-wide directory or proxy. */
internal object HostDirectory {
    private var configured: HostMode? = null

    private fun inHostProcess(context: Context): Boolean {
        val process = if (Build.VERSION.SDK_INT >= 28) Application.getProcessName()
            else context.getSystemService(ActivityManager::class.java).runningAppProcesses
                ?.firstOrNull { it.pid == Process.myPid() }?.processName
        return process == context.packageName + ":cloud_host"
    }

    fun prepare(context: Context, mode: HostMode) {
        check(mode != HostMode.TEXT && inHostProcess(context))
        if (configured != null) {
            check(configured == HostMode.FULL && mode == HostMode.FULL)
            return
        }
        // This process has not touched WebView yet. Only retire an exact,
        // previously issued guest namespace. Never walk the owner's directories.
        val issued = context.getSharedPreferences("wut-guest-storage", Context.MODE_PRIVATE)
        val old = issued.getString("suffix", null)
        if (old != null && old.matches(Regex("wut_guest_[0-9a-f]{32}"))) {
            context.getDir("webview_$old", Context.MODE_PRIVATE).deleteRecursively()
            File(context.cacheDir, "webview_$old").deleteRecursively()
            issued.edit().remove("suffix").apply()
        }
        val suffix = if (mode.temporary) {
            val name = "wut_guest_" + UUID.randomUUID().toString().replace("-", "")
            check(issued.edit().putString("suffix", name).commit())
            name
        } else "wut_cloud_host"
        if (Build.VERSION.SDK_INT >= 28) WebView.setDataDirectorySuffix(suffix)
        else {
            check(WebViewFeature.isStartupFeatureSupported(context, WebViewFeature.STARTUP_FEATURE_SET_DATA_DIRECTORY_SUFFIX))
            ProcessGlobalConfig.apply(ProcessGlobalConfig().setDataDirectorySuffix(context, suffix))
        }
        configured = mode
    }

    fun finishGuest(context: Context) {
        // A directory suffix is immutable for the lifetime of a WebView process.
        // After service teardown, end only the disposable process, never the browser.
        if (configured?.temporary == true && inHostProcess(context)) Process.killProcess(Process.myPid())
    }
}
