package dev.wut.browser.host

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.graphics.Region
import android.annotation.TargetApi
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Rect
import android.os.PowerManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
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
                    activity.applicationInfo.category == ApplicationInfo.CATEGORY_GAME ||
                        activity.applicationInfo.flags and ApplicationInfo.FLAG_IS_GAME != 0 ||
                        pkg in setOf("com.roblox.client", "com.werewolfapps.online"))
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

/** Capture only the selected window. Touch fallback is limited to approved foreground games. */
@TargetApi(34)
class AppWindowService : AccessibilityService() {
    companion object {
        internal var current: AppWindowService? = null
            private set
    }
    private var generation = 0
    override fun onServiceConnected() { current = this }
    // Android exposes a device-wide IME mode. Only hold it while a visible,
    // approved text field is being streamed. Never override a user preference.
    private val timer = Handler(Looper.getMainLooper())
    private var hiddenFor: String? = null
    private var typingIn: String? = null
    private val restore = Runnable { restoreKeyboard() }
    private fun restoreKeyboard() {
        timer.removeCallbacks(restore)
        if (hiddenFor != null) runCatching {
            if (softKeyboardController.showMode == SHOW_MODE_HIDDEN)
                softKeyboardController.setShowMode(SHOW_MODE_AUTO)
        }
        hiddenFor = null
        typingIn = null
    }
    private fun receiverKeyboard(token: String, pkg: String) {
        if (hiddenFor != token) {
            restoreKeyboard()
            if (softKeyboardController.showMode != SHOW_MODE_AUTO ||
                !softKeyboardController.setShowMode(SHOW_MODE_HIDDEN)) return
            hiddenFor = token
            typingIn = pkg
        }
        timer.removeCallbacks(restore)
        timer.postDelayed(restore, 4500)
    }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        typingIn?.let { if (allowedWindow(it) == null) restoreKeyboard() }
    }
    override fun onInterrupt() { restoreKeyboard(); generation++ }
    override fun onDestroy() {
        restoreKeyboard()
        generation++
        if (current === this) current = null
        super.onDestroy()
    }

    private fun allowedWindow(pkg: String): AccessibilityWindowInfo? =
        windows.singleOrNull { it.displayId == Display.DEFAULT_DISPLAY && it.isActive && it.isFocused &&
            it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.root?.packageName?.toString() == pkg }

    internal fun bindApps(apps: Map<String, Launchable>, typing: Boolean = false): AppWindows = object : AppWindows {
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
            if (allowedWindow(pkg) != null) return
            startActivity(approvedLaunch(this@AppWindowService, pkg, apps.getValue(pkg).installed))
        }

        private var editor: AccessibilityNodeInfo? = null
        private var editorKey: String? = null

        override fun end() {
            if (hiddenFor != null && hiddenFor == editorKey) restoreKeyboard()
            editor = null
            editorKey = null
        }

        private fun editable(pkg: String, window: AccessibilityWindowInfo): AccessibilityNodeInfo? {
            if (!typing) return null
            val node = window.root?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return null
            return node.takeIf {
                it.windowId == window.id && it.packageName?.toString() == pkg &&
                    it.isFocused && it.isEditable && it.isVisibleToUser && it.isEnabled &&
                    !it.isPassword && !it.isAccessibilityDataSensitive &&
                    it.actionList.any { a -> a.id == AccessibilityNodeInfo.ACTION_SET_TEXT }
            }
        }

        private fun editorFor(pkg: String, window: AccessibilityWindowInfo): String? {
            val node = editable(pkg, window)
            if (node == null) { end(); return null }
            if (node != editor) {
                end()
                editor = node
                editorKey = PeerWire.token()
            }
            return editorKey
        }

        override fun useReceiverKeyboard(pkg: String, key: String) {
            if (key == editorKey && valid(pkg)) receiverKeyboard(key, pkg)
        }

        override suspend fun write(pkg: String, frame: AppImage, text: String): Boolean {
            if (!typing || !valid(pkg) || frame.editor == null || frame.editor != editorKey) return false
            val window = allowedWindow(pkg)?.takeIf { it.id == frame.window } ?: return false
            val node = editable(pkg, window) ?: return false
            if (node != editor || !node.refresh() || node != editable(pkg, window)) return false
            if (!valid(pkg) || allowedWindow(pkg)?.id != frame.window) return false
            return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
            })
        }

        override var protectedWindow = false
            private set

        override suspend fun capture(pkg: String, maxEdge: Int): AppImage? {
            protectedWindow = false
            if (!valid(pkg)) return null
            val target = allowedWindow(pkg) ?: run { end(); return null }
            val id = target.id
            val bounds = Rect().also(target::getBoundsInScreen)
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
            } ?: run { end(); return null }
            val frame = result.hardwareBuffer.use { buffer ->
                withContext(Dispatchers.Default) {
                    val bitmap = Bitmap.wrapHardwareBuffer(buffer, result.colorSpace) ?: return@withContext null
                    try {
                        val w = bitmap.width
                        val h = bitmap.height
                        val scale = minOf(1.0, maxEdge.toDouble() / maxOf(w,h))
                        val scaled = Bitmap.createScaledBitmap(bitmap, (scale*w).toInt().coerceAtLeast(1),
                            (scale*h).toInt().coerceAtLeast(1),true)
                        try {
                            val bytes = ByteArrayOutputStream()
                            check(scaled.compress(Bitmap.CompressFormat.JPEG,70,bytes))
                            require(bytes.size() <= 1024 * 1024)
                            AppImage(id,w,h,SystemClock.elapsedRealtime(),Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP),
                                left = bounds.left, top = bounds.top)
                        } finally { if (scaled !== bitmap) scaled.recycle() }
                    } finally { bitmap.recycle() }
                }
            }
            val current = allowedWindow(pkg)
            if (frame == null || !valid(pkg) || current?.id != id || bounds != Rect().also(current::getBoundsInScreen)) {
                end()
                return null
            }
            return frame.copy(editor = editorFor(pkg, current))
        }

        override suspend fun act(pkg: String, frame: AppImage, touch: AppTouch): Boolean {
            if (!valid(pkg)) return false
            val window = allowedWindow(pkg)?.takeIf { it.id == frame.window } ?: return false
            val bounds = Rect().also(window::getBoundsInScreen)
            if (bounds.width() != frame.width || bounds.height() != frame.height ||
                bounds.left != frame.left || bounds.top != frame.top) return false
            val action = when (touch.kind) {
                "tap" -> AccessibilityNodeInfo.ACTION_CLICK
                "hold" -> AccessibilityNodeInfo.ACTION_LONG_CLICK
                "forward" -> AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
                "backward" -> AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                "drag" -> null
                else -> return false
            }
            val x = (touch.x * frame.width).toInt()
            val y = (touch.y * frame.height).toInt()
            val endX = (touch.endX * frame.width).toInt()
            val endY = (touch.endY * frame.height).toInt()
            val area = Rect(minOf(x,endX), minOf(y,endY), maxOf(x,endX)+1, maxOf(y,endY)+1)
            var remaining = 512
            var blocked = false
            fun safe(node: AccessibilityNodeInfo) = node.windowId == frame.window &&
                node.packageName?.toString() == pkg && node.isEnabled && node.isVisibleToUser &&
                !node.isPassword && !node.isAccessibilityDataSensitive
            fun find(node: AccessibilityNodeInfo, depth: Int): AccessibilityNodeInfo? {
                if (--remaining < 0 || depth > 28) { blocked = true; return null }
                val rect = Rect().also(node::getBoundsInWindow)
                if (!Rect.intersects(rect,area) || !node.isVisibleToUser) return null
                if (!safe(node)) { blocked = true; return null }
                if (node.childCount > remaining) { blocked = true; return null }
                for (i in node.childCount - 1 downTo 0) {
                    find(node.getChild(i) ?: continue,depth+1)?.let { return it }
                    if (blocked) return null
                }
                return node.takeIf { rect.contains(x,y) && it.actionList.any { item -> item.id == action } }
            }
            val root = window.root ?: return false
            if (!safe(root) || !Rect().also(root::getBoundsInWindow).contains(area)) return false
            val node = find(root,0)
            if (blocked) return false
            val current = allowedWindow(pkg)?.takeIf { it.id == frame.window } ?: return false
            if (bounds != Rect().also(current::getBoundsInScreen) || !valid(pkg)) return false
            if (node != null && action != null) {
                if (!node.refresh() || !safe(node) || !Rect().also(node::getBoundsInWindow).contains(x,y) ||
                    node.actionList.none { it.id == action }) return false
                if (node.performAction(action)) return true
            }

            // Canvas and SurfaceView often have no clickable descendants. Android
            // dispatches by display, so reject covered regions and other windows.
            if (apps[pkg]?.game != true || (touch.kind !in setOf("tap","hold") && x == endX && y == endY)) return false
            area.offset(bounds.left, bounds.top)
            if (!bounds.contains(area)) return false
            val uncovered = Region(area)
            uncovered.op(Region().also(current::getRegionInScreen), Region.Op.DIFFERENCE)
            if (!uncovered.isEmpty || windows.any { other ->
                    other.displayId == Display.DEFAULT_DISPLAY && other.id != current.id &&
                        other.layer >= current.layer && Rect.intersects(area, Rect().also(other::getBoundsInScreen))
                }) return false
            val path = Path().apply {
                moveTo((bounds.left+x).toFloat(), (bounds.top+y).toFloat())
                if (x != endX || y != endY) lineTo((bounds.left+endX).toFloat(), (bounds.top+endY).toFloat())
            }
            val duration = when (touch.kind) {
                "tap" -> 65L
                "hold" -> android.view.ViewConfiguration.getLongPressTimeout().toLong() + 100L
                else -> 270L
            }
            val gesture = GestureDescription.Builder().setDisplayId(Display.DEFAULT_DISPLAY)
                .addStroke(GestureDescription.StrokeDescription(path,0,duration)).build()
            val latest = allowedWindow(pkg)?.takeIf { it.id == frame.window } ?: return false
            if (!valid(pkg) || bounds != Rect().also(latest::getBoundsInScreen) ||
                SystemClock.elapsedRealtime() - frame.time !in 0..4500) return false
            return suspendCancellableCoroutine { done ->
                val result = object : GestureResultCallback() {
                    override fun onCompleted(gestureDescription: GestureDescription) { if (done.isActive) done.resume(true) }
                    override fun onCancelled(gestureDescription: GestureDescription) { if (done.isActive) done.resume(false) }
                }
                if (!dispatchGesture(gesture,result,null)) done.resume(false)
            }
        }
    }
}
