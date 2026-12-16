package dev.wut.browser.runtime

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.media.MediaCodecList
import android.os.Build
import android.os.PowerManager
import android.webkit.WebView
import androidx.webkit.WebViewFeature
import dev.wut.browser.core.*
import dev.wut.browser.data.SessionStore
import dev.wut.browser.engine.BrowserEngine
import java.util.zip.ZipFile

internal data class CompatibilityDiagnostics(
    val capabilities: EngineCapabilities,
    val provider: String,
    val abi: String,
    val freeMiB: Long,
    val lowRam: Boolean,
    val thermal: Int,
    val decoders: List<String>,
    val audioMute: Boolean,
) {
    companion object {
        fun memory(context: Context): Pair<Long, Boolean> = runCatching {
            val am = context.getSystemService(ActivityManager::class.java)
            val info = ActivityManager.MemoryInfo().also(am::getMemoryInfo)
            info.availMem / 1048576 to (info.lowMemory || am.isLowRamDevice)
        }.getOrDefault(0L to true)

        fun heat(context: Context) = if (Build.VERSION.SDK_INT >= 29)
            runCatching { context.getSystemService(PowerManager::class.java).currentThermalStatus }.getOrDefault(-1)
            else -1

        // No WebView constructor, GeckoRuntime, WebRTC factory, surface or website on this path.
        fun inspect(context: Context): CompatibilityDiagnostics {
            val info = runCatching { WebView.getCurrentWebViewPackage() }
            val pkg = info.getOrNull()
            val enabled = pkg != null && pkg.applicationInfo?.enabled != false
            fun feature(key: String) = enabled && runCatching { WebViewFeature.isFeatureSupported(key) }.getOrDefault(false)
            val profiles = feature(WebViewFeature.MULTI_PROFILE)
            val messages = feature(WebViewFeature.WEB_MESSAGE_LISTENER)
            val state = when {
                info.isFailure -> ProviderState.FAILED
                pkg == null -> ProviderState.MISSING
                !enabled -> ProviderState.DISABLED
                !profiles || !messages || !feature(WebViewFeature.DOCUMENT_START_SCRIPT) -> ProviderState.LIMITED
                else -> ProviderState.READY
            }
            val gl = runCatching {
                context.getSystemService(ActivityManager::class.java).deviceConfigurationInfo.reqGlEsVersion
            }.getOrDefault(0)
            val (free, low) = memory(context)
            val abis = if (android.os.Process.is64Bit()) Build.SUPPORTED_64_BIT_ABIS else Build.SUPPORTED_32_BIT_ABIS
            val packaged = runCatching {
                ZipFile(context.applicationInfo.sourceDir).use { apk ->
                    apk.getEntry("assets/omni.ja") != null && abis.any { abi ->
                        listOf("libxul.so", "libmozglue.so").all { apk.getEntry("lib/$abi/$it") != null }
                    }
                }
            }.getOrDefault(false)
            val codecs = runCatching {
                MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filterNot { it.isEncoder }.flatMap { codec ->
                    codec.supportedTypes.filter { it.startsWith("video/") }.map {
                        it.removePrefix("video/") + if (Build.VERSION.SDK_INT >= 29 && codec.isHardwareAccelerated) " (HW)" else ""
                    }
                }.distinct().sorted()
            }.getOrDefault(emptyList())
            return CompatibilityDiagnostics(
                EngineCapabilities(Build.VERSION.SDK_INT, state, packaged, profiles, messages, gl),
                pkg?.let { "${it.packageName} ${it.versionName}" } ?: "—",
                abis.joinToString(), free, low, heat(context), codecs, feature(WebViewFeature.MUTE_AUDIO)
            )
        }
    }
}

/** The existing owner continues to handle all WebView navigation, profiles and checkpoints. */
internal class SystemWebViewEngine {
    fun open(activity: Activity, resume: Boolean) = BrowserEngine(activity, SessionStore(activity), resume)
}

internal class BrowserEngineManager(private val activity: Activity, val report: CompatibilityDiagnostics) {
    private val prefs = activity.getSharedPreferences("wut-browser-engine", Context.MODE_PRIVATE)
    val choice = EngineChoice.entries.firstOrNull { it.name == prefs.getString("choice", null) } ?: EngineChoice.AUTO
    val route = report.capabilities.route(choice)
    fun confirm(choice: EngineChoice) {
        prefs.edit().putString("choice", choice.name).apply()
        activity.recreate()
    }
}
