package dev.wut.browser.host

import android.accessibilityservice.AccessibilityService
import android.annotation.TargetApi
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Rect
import android.os.PowerManager
import android.os.SystemClock
import android.util.Base64
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

internal data class Launchable(val label: String, val installed: Long, val game: Boolean = false)

/** The owner picks from launcher apps only. No system UI, home, Wut or arbitrary intents. */
internal fun launchableApps(context: Context): Map<String, Launchable> {
    val pm = context.packageManager
    val home = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME),0)
        .map { it.activityInfo.packageName }.toSet()
    return pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0)
        .mapNotNull { item ->
            val activity = item.activityInfo
            val pkg = activity.packageName
            val system = activity.applicationInfo.flags and ApplicationInfo.FLAG_SYSTEM != 0
            if (pkg == context.packageName || !activity.exported || !activity.enabled || pkg in home ||
                (system && pkg !in setOf("com.android.deskclock","com.google.android.deskclock",
                    "com.android.calculator2","com.google.android.calculator"))) return@mapNotNull null
            runCatching {
                val name = activity.applicationInfo.loadLabel(pm).toString()
                    .filterNot { it.isISOControl() || it.category == CharCategory.FORMAT }.trim().take(48)
                pkg to Launchable(name.ifBlank { pkg },pm.getPackageInfo(pkg,0).lastUpdateTime,
                    activity.applicationInfo.category == ApplicationInfo.CATEGORY_GAME)
            }.getOrNull()
        }.toMap()
}

/** A foreground launch from the owner UI may only target a still-approved installation. */
internal fun approvedLaunch(context: Context, pkg: String, installed: Long): Intent {
    val pm = context.packageManager
    require(pm.getPackageInfo(pkg, 0).lastUpdateTime == installed)
    val intent = requireNotNull(pm.getLaunchIntentForPackage(pkg))
    require(intent.component?.packageName == pkg)
    return intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}

/** No global gestures or display screenshots. Only the current, owner-approved window is eligible. */
@TargetApi(34)
class AppWindowService : AccessibilityService() {
    companion object {
        internal var current: AppWindowService? = null
            private set
    }
    private var generation = 0
    override fun onServiceConnected() { current = this }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit
    override fun onInterrupt() { generation++ }
    override fun onDestroy() {
        generation++
        if (current === this) current = null
        super.onDestroy()
    }

    private fun allowedWindow(pkg: String): AccessibilityWindowInfo? =
        windows.singleOrNull { it.displayId == Display.DEFAULT_DISPLAY && it.isActive && it.isFocused &&
            it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.root?.packageName?.toString() == pkg }

    internal fun bindApps(apps: Map<String, Launchable>): AppWindows = object : AppWindows {
        private val original = generation
        override val ready get() = original == generation && current === this@AppWindowService &&
            getSystemService(PowerManager::class.java).isInteractive &&
            !getSystemService(KeyguardManager::class.java).isDeviceLocked &&
            !getSystemService(KeyguardManager::class.java).isKeyguardLocked &&
            HostOwner.canShowStop(this@AppWindowService)

        private fun valid(pkg: String) = ready && apps[pkg]?.installed ==
            packageManager.getPackageInfo(pkg,0).lastUpdateTime

        override fun open(pkg: String) {
            require(valid(pkg))
            startActivity(approvedLaunch(this@AppWindowService, pkg, apps.getValue(pkg).installed))
        }

        override var protectedWindow = false
            private set

        override suspend fun capture(pkg: String): AppImage? {
            protectedWindow = false
            if (!valid(pkg)) return null
            val id = allowedWindow(pkg)?.id ?: return null
            val result = withTimeoutOrNull(2000) {
                suspendCancellableCoroutine<ScreenshotResult?> { done ->
                    takeScreenshotOfWindow(id, mainExecutor, object : TakeScreenshotCallback {
                        override fun onSuccess(value: ScreenshotResult) {
                            done.resume(value) { _, image, _ -> image?.hardwareBuffer?.close() }
                        }
                        override fun onFailure(errorCode: Int) {
                            if (done.isActive) protectedWindow = errorCode == ERROR_TAKE_SCREENSHOT_SECURE_WINDOW
                            done.resume(null)
                        }
                    })
                }
            } ?: return null
            val frame = result.hardwareBuffer.use { buffer ->
                withContext(Dispatchers.Default) {
                    val bitmap = Bitmap.wrapHardwareBuffer(buffer, result.colorSpace) ?: return@withContext null
                    try {
                        val w = bitmap.width
                        val h = bitmap.height
                        val scale = minOf(1.0, 960.0 / maxOf(w,h))
                        val scaled = Bitmap.createScaledBitmap(bitmap, (scale*w).toInt().coerceAtLeast(1),
                            (scale*h).toInt().coerceAtLeast(1),true)
                        try {
                            val bytes = ByteArrayOutputStream()
                            check(scaled.compress(Bitmap.CompressFormat.JPEG,70,bytes))
                            require(bytes.size() <= 1024 * 1024)
                            AppImage(id,w,h,SystemClock.elapsedRealtime(),Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP))
                        } finally { if (scaled !== bitmap) scaled.recycle() }
                    } finally { bitmap.recycle() }
                }
            }
            return frame?.takeIf { valid(pkg) && allowedWindow(pkg)?.id == id }
        }

        override fun act(pkg: String, frame: AppImage, x: Double, y: Double, kind: String): Boolean {
            if (!valid(pkg)) return false
            val window = allowedWindow(pkg)?.takeIf { it.id == frame.window } ?: return false
            val bounds = Rect().also(window::getBoundsInScreen)
            if (bounds.width() != frame.width || bounds.height() != frame.height) return false
            val action = when (kind) {
                "tap" -> AccessibilityNodeInfo.ACTION_CLICK
                "hold" -> AccessibilityNodeInfo.ACTION_LONG_CLICK
                "forward" -> AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
                "backward" -> AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                else -> return false
            }
            var remaining = 512
            fun eligible(node: AccessibilityNodeInfo): Boolean {
                if (node.windowId != frame.window || node.packageName?.toString() != pkg ||
                    !node.isVisibleToUser || !node.isEnabled || node.isPassword || node.isAccessibilityDataSensitive) return false
                val rect = Rect().also(node::getBoundsInWindow)
                return rect.contains((x*frame.width).toInt(), (y*frame.height).toInt())
            }
            fun find(node: AccessibilityNodeInfo, depth: Int): AccessibilityNodeInfo? {
                if (--remaining < 0 || depth > 28 || !eligible(node)) return null
                for (i in minOf(node.childCount,remaining) - 1 downTo 0) {
                    find(node.getChild(i) ?: continue,depth+1)?.let { return it }
                }
                return node.takeIf { it.actionList.any { item -> item.id == action } }
            }
            val node = find(window.root ?: return false,0) ?: return false
            // The view can move, disappear or lose its action during traversal.
            if (!node.refresh() || !eligible(node) || node.actionList.none { it.id == action }) return false
            val current = allowedWindow(pkg)?.takeIf { it.id == frame.window } ?: return false
            return bounds == Rect().also(current::getBoundsInScreen) && valid(pkg) && node.performAction(action)
        }
    }
}
