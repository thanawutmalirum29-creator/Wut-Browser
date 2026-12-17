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
    FULL, GUEST, TEXT;

    companion object {
        fun detect(context: Context): HostMode = runCatching {
            val separateStorage = Build.VERSION.SDK_INT >= 28 || WebViewFeature.isStartupFeatureSupported(
                context, WebViewFeature.STARTUP_FEATURE_SET_DATA_DIRECTORY_SUFFIX)
            if (!separateStorage || !listOf(WebViewFeature.PROXY_OVERRIDE,
                    WebViewFeature.DOCUMENT_START_SCRIPT, WebViewFeature.MUTE_AUDIO)
                    .all(WebViewFeature::isFeatureSupported)) return@runCatching TEXT
            // Framework ServiceWorkerController is available on every supported Android
            // release. Only the full renderer needs per-profile WebKit controls.
            if (listOf(WebViewFeature.MULTI_PROFILE, WebViewFeature.DELETE_BROWSING_DATA,
                    WebViewFeature.SERVICE_WORKER_BASIC_USAGE, WebViewFeature.SERVICE_WORKER_FILE_ACCESS,
                    WebViewFeature.SERVICE_WORKER_CONTENT_ACCESS, WebViewFeature.SERVICE_WORKER_BLOCK_NETWORK_LOADS)
                    .all(WebViewFeature::isFeatureSupported)) FULL else GUEST
        }.getOrDefault(TEXT)
    }
}

/** The browser and the two private renderers must never use the same WebView storage. */
internal object HostDirectory {
    private var configured: HostMode? = null

    private fun processName(context: Context): String? =
        if (Build.VERSION.SDK_INT >= 28) Application.getProcessName()
        else context.getSystemService(ActivityManager::class.java).runningAppProcesses
            ?.firstOrNull { it.pid == Process.myPid() }?.processName

    fun prepare(context: Context, mode: HostMode) {
        val process = processName(context)
        val second = process == context.packageName + ":cloud_guest"
        check(if (second) mode == HostMode.GUEST
            else process == context.packageName + ":cloud_host" && mode != HostMode.TEXT)
        if (configured != null) {
            check(configured == HostMode.FULL && mode == HostMode.FULL)
            return
        }
        // This process has not touched WebView yet. Only retire an exact,
        // previously issued guest namespace. Never walk the owner's directories.
        val issued = context.getSharedPreferences(if (second) "wut-guest-storage-2" else "wut-guest-storage", Context.MODE_PRIVATE)
        val old = issued.getString("suffix", null)
        if (old != null && old.matches(Regex("wut_guest_[0-9a-f]{32}"))) {
            context.getDir("webview_$old", Context.MODE_PRIVATE).deleteRecursively()
            File(context.cacheDir, "webview_$old").deleteRecursively()
            issued.edit().remove("suffix").apply()
        }
        val suffix = if (mode == HostMode.GUEST) {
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
        if (configured == HostMode.GUEST && processName(context) in setOf(
                context.packageName + ":cloud_host", context.packageName + ":cloud_guest")) Process.killProcess(Process.myPid())
    }
}
