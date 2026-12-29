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
import android.graphics.Canvas
import android.graphics.Rect
import android.graphics.RectF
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
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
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
                        pkg in setOf("com.roblox.client", "com.werewolfapps.online", HAY_DAY_PACKAGE))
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
    private var displayWindowChangedAt = 0L
    private var fullDisplayObserve:(()->Unit)?=null
    private val captureGate = Mutex()
    private val lastWindowCapture = LinkedHashMap<Int,Long>()
    // The platform rejects a repeated request for the same window at <=333 ms.
    // Enforce that exact interval at the API call boundary, not an extra delay
    // after a frame is returned or decoded.
    private suspend fun paceWindow(id: Int) {
        val previous = lastWindowCapture[id]
        if (previous != null) {
            val remaining = previous + 334L - SystemClock.uptimeMillis()
            if (remaining > 0) delay(remaining)
        }
        lastWindowCapture.remove(id)
        lastWindowCapture[id] = SystemClock.uptimeMillis()
        while (lastWindowCapture.size > 32) lastWindowCapture.remove(lastWindowCapture.keys.first())
    }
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
        if(event?.eventType in setOf(AccessibilityEvent.TYPE_WINDOWS_CHANGED,AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED))
            runCatching { fullDisplayObserve?.invoke() }
        typingIn?.let { if (allowedWindow(it) == null) restoreKeyboard() }
    }
    override fun onInterrupt() { restoreKeyboard(); generation++;fullDisplayObserve=null }
    override fun onDestroy() {
        restoreKeyboard()
        generation++
        fullDisplayObserve=null
        if (current === this) current = null
        super.onDestroy()
    }

    private fun allowedWindow(pkg: String): AccessibilityWindowInfo? =
        windows.singleOrNull { it.displayId == Display.DEFAULT_DISPLAY && it.isActive && it.isFocused &&
            it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.root?.packageName?.toString() == pkg }

    /** Local owner-approved full-display session, distinct from persistent
     * per-app permission. Never dispatch into system/protected/host windows.
     * An ordinary launcher/app or approved WutFlow overlay can be controlled;
     * Android's permission, security and sensitive input surfaces stay local. */
    internal fun bindFullDisplay(snapshot:FullDisplaySnapshot?,video:AppScreenVideo?,edge:Int):AppWindows {
        require((snapshot==null)!=(video==null))
        val original=generation
        val ownerApps=launchableApps(this).keys
        val homes=packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME),0)
            .map { it.activityInfo.packageName }.toSet()
        fun sourceSize()=(snapshot?.width?:video!!.sourceWidth) to (snapshot?.height?:video!!.sourceHeight)
        fun displaySize():Pair<Int,Int>{
            val metrics=android.util.DisplayMetrics()
            @Suppress("DEPRECATION")
            getSystemService(android.hardware.display.DisplayManager::class.java)
                .getDisplay(Display.DEFAULT_DISPLAY).getRealMetrics(metrics)
            return metrics.widthPixels to metrics.heightPixels
        }
        fun rootSafe(node:AccessibilityNodeInfo?):Boolean {
            if(node==null||!node.isVisibleToUser||node.isPassword||node.isAccessibilityDataSensitive)return false
            val focus=node.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            return focus==null||(!focus.isPassword&&!focus.isAccessibilityDataSensitive)
        }
        fun plain(w:AccessibilityWindowInfo):Boolean{
            val pkg=w.root?.packageName?.toString()?:return false
            return w.type==AccessibilityWindowInfo.TYPE_APPLICATION&&pkg!=packageName&&
                (pkg in ownerApps||pkg in homes)&&rootSafe(w.root)
        }
        fun companion(w:AccessibilityWindowInfo)=w.type in setOf(AccessibilityWindowInfo.TYPE_SYSTEM,AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY)&&
            WUT_FLOW_PACKAGE in ownerApps&&w.root?.packageName?.toString()==WUT_FLOW_PACKAGE&&rootSafe(w.root)
        fun selected():List<AccessibilityWindowInfo>?{
            if(sourceSize()!=displaySize())return null
            val all=windows.filter{it.displayId==Display.DEFAULT_DISPLAY}
            val focused=all.filter{it.isActive||it.isFocused}
            if(focused.isEmpty()||focused.any{!plain(it)&&!companion(it)})return null
            val base=all.filter(::plain).filter{it.isActive||it.isFocused||
                focused.any(::companion)&&focused.none(::plain)}.maxByOrNull{it.layer}?:return null
            if(all.any{it.type==AccessibilityWindowInfo.TYPE_APPLICATION&&it.layer>base.layer&&it.id!=base.id})return null
            return (listOf(base)+all.filter{it.layer>base.layer&&companion(it)}).sortedBy{it.layer}
        }
        fun stamps(ws:List<AccessibilityWindowInfo>)=ws.map{w->
            val b=Rect().also(w::getBoundsInScreen);OverlayStamp(w.id,b.left,b.top,b.right,b.bottom,w.layer)
        }
        var signature:List<Pair<OverlayStamp,String>>?=null
        var revision=0L
        fun observe(){
            val current=selected()?.let{ws->stamps(ws).zip(ws.map{it.root?.packageName?.toString().orEmpty()})}
            if(current!=signature){signature=current;revision++;displayWindowChangedAt=SystemClock.elapsedRealtime()}
        }
        val observer:()->Unit={observe()}
        fullDisplayObserve=observer
        displayWindowChangedAt=SystemClock.elapsedRealtime()
        observe()
        return object:AppWindows{
            private var ended=false
            override val fullDisplay=true
            override val fullMode=if(video!=null)"video" else "snapshot"
            override val fullRevision get():Long{observe();return revision}
            override val maxEdge=edge.coerceAtMost(960)
            override val ready get()=!ended&&original==generation&&current===this@AppWindowService&&
                snapshot?.closed!=true&&video?.closed!=true&&getSystemService(PowerManager::class.java).isInteractive&&
                !getSystemService(KeyguardManager::class.java).isDeviceLocked&&!getSystemService(KeyguardManager::class.java).isKeyguardLocked&&
                HostOwner.canShowStop(this@AppWindowService)
            override fun end(){if(!ended){ended=true;if(fullDisplayObserve===observer)fullDisplayObserve=null;snapshot?.close();video?.close()}}
            override fun open(pkg:String){require(pkg==FULL_DISPLAY_KEY&&ready)}
            override fun videoEligible(pkg:String):Boolean{observe();return pkg==FULL_DISPLAY_KEY&&ready&&selected()!=null}
            override suspend fun capture(pkg:String,maxEdge:Int):AppImage?{
                if(!videoEligible(pkg))return null
                val before=selected()?:return null
                val stamp=stamps(before)
                val (w,h)=sourceSize()
                snapshot?.ensureFreshAfter(displayWindowChangedAt+150)
                val picture=snapshot?.picture(maxEdge)
                if(snapshot!=null&&picture==null)return null
                val at=picture?.time?:video!!.lastFrameTime
                if(SystemClock.elapsedRealtime()-at !in 0..4500||at<displayWindowChangedAt+150||
                    picture!=null&&(picture.width!=w||picture.height!=h)||!videoEligible(pkg)||
                    sourceSize()!=(w to h)||stamps(selected()?:return null)!=stamp)return null
                return AppImage(before.first().id,w,h,at,picture?.jpeg.orEmpty(),overlays=stamp)
            }
            private fun validFrame(pkg:String,f:AppImage):List<AccessibilityWindowInfo>?{
                if(!videoEligible(pkg)||SystemClock.elapsedRealtime()-f.time !in 0..4500||
                    f.time<displayWindowChangedAt||sourceSize()!=(f.width to f.height))return null
                val current=selected()?:return null
                return current.takeIf{stamps(it)==f.overlays}
            }
            override suspend fun navigate(pkg:String,frame:AppImage,kind:String):Boolean{
                if(validFrame(pkg,frame)==null)return false
                return performGlobalAction(when(kind){
                    "home"->GLOBAL_ACTION_HOME
                    "back"->GLOBAL_ACTION_BACK
                    else->return false
                })
            }
            override suspend fun act(pkg:String,frame:AppImage,touch:AppTouch):Boolean {
                val chosen=validFrame(pkg,frame)?:return false
                val x=(touch.x*frame.width).toInt();val y=(touch.y*frame.height).toInt()
                val ex=(touch.endX*frame.width).toInt();val ey=(touch.endY*frame.height).toInt()
                val area=Rect(minOf(x,ex),minOf(y,ey),maxOf(x,ex)+1,maxOf(y,ey)+1)
                val target=chosen.lastOrNull{Region().also(it::getRegionInScreen).contains(x,y)}?:return false
                val region=Region(area)
                region.op(Region().also(target::getRegionInScreen),Region.Op.DIFFERENCE)
                if(!region.isEmpty||windows.any{it.displayId==Display.DEFAULT_DISPLAY&&it.id!=target.id&&it.layer>=target.layer&&
                    (if(companion(it))Region(area).op(Region().also(it::getRegionInScreen),Region.Op.INTERSECT)
                     else Rect.intersects(area,Rect().also(it::getBoundsInScreen)))})return false
                val root=target.root?:return false
                val targetPkg=root.packageName?.toString()?:return false
                // Bound traversal and deny sensitive intersecting nodes, including
                // an obscured password field. No text injection or OS permission UI.
                var budget=1024
                fun safe(node:AccessibilityNodeInfo,depth:Int):Boolean{
                    if(--budget<0||depth>35)return false
                    if(!node.isVisibleToUser||!Rect.intersects(area,Rect().also(node::getBoundsInScreen)))return true
                    if(node.windowId!=target.id||node.packageName?.toString()!=targetPkg||
                        node.isPassword||node.isAccessibilityDataSensitive||!node.isEnabled||node.childCount>budget)return false
                    return (0 until node.childCount).all{index->node.getChild(index)?.let{safe(it,depth+1)}?:true}
                }
                if(!rootSafe(root)||!safe(root,0)||validFrame(pkg,frame)==null)return false
                val path=Path().apply{moveTo(x.toFloat(),y.toFloat());if(x!=ex||y!=ey)lineTo(ex.toFloat(),ey.toFloat())}
                val duration=when(touch.kind){"tap"->65L;"hold"->android.view.ViewConfiguration.getLongPressTimeout().toLong()+100;else->270L}
                val gesture=GestureDescription.Builder().setDisplayId(Display.DEFAULT_DISPLAY)
                    .addStroke(GestureDescription.StrokeDescription(path,0,duration)).build()
                return suspendCancellableCoroutine{done->
                    val cb=object:GestureResultCallback(){
                        override fun onCompleted(description:GestureDescription){if(done.isActive)done.resume(true)}
                        override fun onCancelled(description:GestureDescription){if(done.isActive)done.resume(false)}
                    }
                    if(!dispatchGesture(gesture,cb,null))done.resume(false)
                }
            }
        }
    }

    internal fun bindApps(apps: Map<String, Launchable>, typing: Boolean = false): AppWindows = object : AppWindows {
        private val original = generation
        override val ready get() = original == generation && current === this@AppWindowService &&
            getSystemService(PowerManager::class.java).isInteractive &&
            !getSystemService(KeyguardManager::class.java).isDeviceLocked &&
            !getSystemService(KeyguardManager::class.java).isKeyguardLocked &&
            HostOwner.canShowStop(this@AppWindowService)

        private fun valid(pkg: String): Boolean {
            val installed = apps[pkg]?.installed ?: return false
            return ready && installed == runCatching { packageManager.getPackageInfo(pkg,0).lastUpdateTime }.getOrNull()
        }

        private fun isCompanion(window: AccessibilityWindowInfo): Boolean =
            window.displayId == Display.DEFAULT_DISPLAY &&
                window.type in setOf(AccessibilityWindowInfo.TYPE_SYSTEM, AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) &&
                window.root?.packageName?.toString() == WUT_FLOW_PACKAGE

        private fun companionAllowed(pkg: String) =
            companionPermitted(pkg, apps.keys) && valid(WUT_FLOW_PACKAGE)

        private fun targetWindow(pkg: String): AccessibilityWindowInfo? {
            allowedWindow(pkg)?.let { return it }
            if (!companionAllowed(pkg)) return null
            // A focusable WutFlow panel may briefly own focus. Never treat a
            // background Hay Day window as foreground if any other app owns focus.
            val all = windows.filter { it.displayId == Display.DEFAULT_DISPLAY }
            if (all.none { it.isActive && it.isFocused && isCompanion(it) } ||
                all.any { (it.isActive || it.isFocused) && !isCompanion(it) &&
                    it.root?.packageName?.toString() != pkg }) return null
            val game = all.singleOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION &&
                it.root?.packageName?.toString() == pkg } ?: return null
            val gameBounds = Rect().also(game::getBoundsInScreen)
            if (all.any { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.id != game.id &&
                it.layer >= game.layer && Rect.intersects(gameBounds, Rect().also(it::getBoundsInScreen)) }) return null
            return game
        }

        private fun companionWindows(pkg: String, target: AccessibilityWindowInfo): List<OverlayStamp> {
            if (!companionAllowed(pkg)) return emptyList()
            val targetBounds = Rect().also(target::getBoundsInScreen)
            return windows.filter { it.layer > target.layer && isCompanion(it) }
                .mapNotNull {
                    val bounds = Rect().also(it::getBoundsInScreen)
                    if (bounds.isEmpty || !Rect.intersects(bounds, targetBounds)) null
                    else OverlayStamp(it.id, bounds.left, bounds.top, bounds.right, bounds.bottom, it.layer)
                }.sortedBy { it.layer }
        }

        override fun videoEligible(pkg:String):Boolean = valid(pkg) && targetWindow(pkg)!=null

        override fun open(pkg: String) {
            require(valid(pkg))
            if (targetWindow(pkg) != null) return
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
        override var captureTemporary = false
            private set

        private fun temporaryError(code: Int) = code == ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT ||
            code == ERROR_TAKE_SCREENSHOT_INTERNAL_ERROR

        private suspend fun captureSingle(pkg: String, maxEdge: Int): AppImage? {
            protectedWindow = false
            if (!valid(pkg)) return null
            val target = allowedWindow(pkg) ?: run { end(); return null }
            val id = target.id
            val bounds = Rect().also(target::getBoundsInScreen)
            var error = ERROR_TAKE_SCREENSHOT_INTERNAL_ERROR
            paceWindow(id)
            val result = withTimeoutOrNull(2000) {
                suspendCancellableCoroutine<ScreenshotResult?> { done ->
                    takeScreenshotOfWindow(id, mainExecutor, object : TakeScreenshotCallback {
                        override fun onSuccess(value: ScreenshotResult) {
                            done.resume(value) { _, image, _ -> image?.hardwareBuffer?.close() }
                        }
                        override fun onFailure(errorCode: Int) {
                            if (done.isActive) {
                                error = errorCode
                                protectedWindow = errorCode == ERROR_TAKE_SCREENSHOT_SECURE_WINDOW
                            }
                            done.resume(null)
                        }
                    })
                }
            } ?: run {
                val current = allowedWindow(pkg)
                captureTemporary = temporaryError(error) && valid(pkg) && current?.id == id &&
                    bounds == Rect().also(current::getBoundsInScreen) && companionWindows(pkg,current).isEmpty()
                end()
                return null
            }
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
            if (frame == null || !valid(pkg) || current?.id != id || bounds != Rect().also(current::getBoundsInScreen) ||
                companionWindows(pkg,current).isNotEmpty()) {
                end()
                return null
            }
            return frame.copy(editor = editorFor(pkg, current))
        }

        private suspend fun readWindow(id: Int, width: Int, height: Int, scale: Double,
                                       owned: MutableList<Bitmap>): Pair<Bitmap?,Int> {
            var error = ERROR_TAKE_SCREENSHOT_INTERNAL_ERROR
            paceWindow(id)
            val result = withTimeoutOrNull(2000) {
                suspendCancellableCoroutine<ScreenshotResult?> { done ->
                    takeScreenshotOfWindow(id, mainExecutor, object : TakeScreenshotCallback {
                        override fun onSuccess(value: ScreenshotResult) {
                            done.resume(value) { _, image, _ -> image?.hardwareBuffer?.close() }
                        }
                        override fun onFailure(errorCode: Int) {
                            if (done.isActive) error = errorCode
                            done.resume(null)
                        }
                    })
                }
            } ?: return null to error
            return result.hardwareBuffer.use { buffer ->
                withContext(Dispatchers.Default) {
                    val bitmap = Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)
                        ?: return@withContext null to ERROR_TAKE_SCREENSHOT_INTERNAL_ERROR
                    try {
                        if (bitmap.width != width || bitmap.height != height)
                            return@withContext null to ERROR_TAKE_SCREENSHOT_INVALID_WINDOW
                        // Resize the individual approved surface before copying
                        // out of GPU memory. The merged JPEG remains one frame.
                        val scaled = Bitmap.createScaledBitmap(bitmap,(scale*width).toInt().coerceAtLeast(1),
                            (scale*height).toInt().coerceAtLeast(1),true)
                        var keepScaled = false
                        try {
                            val software = if (scaled !== bitmap && scaled.config != Bitmap.Config.HARDWARE)
                                scaled else scaled.copy(Bitmap.Config.ARGB_8888,false)
                            if (software == null) return@withContext null to ERROR_TAKE_SCREENSHOT_INTERNAL_ERROR
                            keepScaled = software === scaled
                            synchronized(owned) { owned.add(software) }
                            software to 0
                        } finally { if (scaled !== bitmap && !keepScaled) scaled.recycle() }
                    } finally { bitmap.recycle() }
                }
            }
        }

        override suspend fun capture(pkg: String, maxEdge: Int): AppImage? {
            protectedWindow = false
            captureTemporary = false
            if (!valid(pkg)) return null
            if (targetWindow(pkg) == null) { end(); return null }
            // Different paired receivers cannot race the same Accessibility service.
            if (!captureGate.tryLock()) {
                captureTemporary = true
                return null
            }
            try {
                return captureApproved(pkg,maxEdge)
            } finally { captureGate.unlock() }
        }

        private suspend fun captureApproved(pkg: String, maxEdge: Int): AppImage? {
            val target = targetWindow(pkg) ?: run { end(); return null }
            val id = target.id
            val bounds = Rect().also(target::getBoundsInScreen)
            val overlays = companionWindows(pkg, target)
            // Never capture the whole device, never cache a companion separately.
            if (overlays.isEmpty()) return captureSingle(pkg,maxEdge)
            if (overlays.size > 4 || bounds.isEmpty) return null
            fun stillApproved(): Boolean {
                val current = targetWindow(pkg) ?: return false
                return valid(pkg) && companionAllowed(pkg) && current.id == id
            }
            fun unchanged(): Boolean {
                val current = targetWindow(pkg) ?: return false
                return stillApproved() && current.id == id && bounds == Rect().also(current::getBoundsInScreen) &&
                    companionWindows(pkg, current) == overlays
            }
            val w = bounds.width()
            val h = bounds.height()
            val scale = minOf(1.0, maxEdge.toDouble()/maxOf(w,h))
            val owned = mutableListOf<Bitmap>()
            try {
                // Android's window API limits captures per window ID, rather
                // than per service. Start the approved surfaces in one batch
                // instead of waiting for a complete game readback before W.
                val shots = coroutineScope {
                    (listOf(async { readWindow(id,w,h,scale,owned) }) +
                        overlays.map { stamp -> async {
                            readWindow(stamp.id,stamp.right-stamp.left,stamp.bottom-stamp.top,scale,owned)
                        } }).awaitAll()
                }
                protectedWindow = shots.any { it.second == ERROR_TAKE_SCREENSHOT_SECURE_WINDOW }
                if (!unchanged() || protectedWindow || shots.any { it.first == null }) {
                    // An approved overlay can move while W is being opened or
                    // dragged. Refuse the mixed geometry but keep this a short
                    // wait only if the same game and companion remain approved.
                    captureTemporary = !protectedWindow && stillApproved() &&
                        shots.all { it.first != null || temporaryError(it.second) }
                    end()
                    return null
                }
                val game = requireNotNull(shots.first().first)
                val frame = withContext(Dispatchers.Default) {
                    val merged = Bitmap.createBitmap(game.width,game.height,Bitmap.Config.ARGB_8888)
                    try {
                        val canvas = Canvas(merged)
                        canvas.drawBitmap(game,0f,0f,null)
                        val sx = merged.width.toFloat()/w
                        val sy = merged.height.toFloat()/h
                        for ((index,stamp) in overlays.withIndex()) {
                            val bmp = requireNotNull(shots[index+1].first)
                            val dst = RectF((stamp.left-bounds.left)*sx,(stamp.top-bounds.top)*sy,
                                (stamp.right-bounds.left)*sx,(stamp.bottom-bounds.top)*sy)
                            canvas.drawBitmap(bmp,null,dst,null)
                        }
                        val bytes = ByteArrayOutputStream()
                        check(merged.compress(Bitmap.CompressFormat.JPEG,70,bytes))
                        require(bytes.size() <= 1024*1024)
                        AppImage(id,w,h,SystemClock.elapsedRealtime(),Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP),
                            left=bounds.left,top=bounds.top,overlays=overlays)
                    } finally { merged.recycle() }
                }
                if (!unchanged()) { captureTemporary = stillApproved(); end(); return null }
                // A visible overlay must not grant text editing of the game under it.
                end()
                return frame
            } finally { synchronized(owned) { owned.forEach { it.recycle() }; owned.clear() } }
        }

        override suspend fun act(pkg: String, frame: AppImage, touch: AppTouch): Boolean {
            if (!valid(pkg)) return false
            val window = targetWindow(pkg)?.takeIf { it.id == frame.window } ?: return false
            val bounds = Rect().also(window::getBoundsInScreen)
            if (bounds.width() != frame.width || bounds.height() != frame.height ||
                bounds.left != frame.left || bounds.top != frame.top ||
                companionWindows(pkg,window) != frame.overlays) return false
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
            // A pixel drawn from WutFlow must be dispatched to that window, not
            // to the clickable game node underneath. A drag can move the bubble
            // outside its original bounds, but never through an unrelated window.
            val sx = bounds.left + x
            val sy = bounds.top + y
            val screenArea = Rect(area).apply { offset(bounds.left,bounds.top) }
            val overlay = frame.overlays.lastOrNull { it.contains(sx,sy) }
            if (overlay != null) {
                if (!companionAllowed(pkg) || !bounds.contains(screenArea)) return false
                val current = windows.singleOrNull { it.id == overlay.id && isCompanion(it) } ?: return false
                if (!Region().also(current::getRegionInScreen).contains(sx,sy)) return false
                if (windows.any { other -> other.displayId == Display.DEFAULT_DISPLAY &&
                    other.id != overlay.id && other.layer >= overlay.layer &&
                    Rect.intersects(screenArea, Rect().also(other::getBoundsInScreen)) }) return false
                val latest = targetWindow(pkg)?.takeIf { it.id == frame.window } ?: return false
                if (!valid(pkg) || !companionAllowed(pkg) || bounds != Rect().also(latest::getBoundsInScreen) ||
                    companionWindows(pkg, latest) != frame.overlays ||
                    SystemClock.elapsedRealtime() - frame.time !in 0..4500) return false
                return gesture(bounds,x,y,endX,endY,touch.kind)
            }
            if (frame.overlays.any { Rect.intersects(screenArea,Rect(it.left,it.top,it.right,it.bottom)) }) return false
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
            if (bounds != Rect().also(current::getBoundsInScreen) || !valid(pkg) ||
                companionWindows(pkg,current) != frame.overlays) return false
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
            val latest = allowedWindow(pkg)?.takeIf { it.id == frame.window } ?: return false
            if (!valid(pkg) || bounds != Rect().also(latest::getBoundsInScreen) ||
                companionWindows(pkg,latest) != frame.overlays ||
                SystemClock.elapsedRealtime() - frame.time !in 0..4500) return false
            return gesture(bounds,x,y,endX,endY,touch.kind)
        }

        private suspend fun gesture(bounds: Rect, x: Int, y: Int, endX: Int, endY: Int, kind: String): Boolean {
            val path = Path().apply {
                moveTo((bounds.left+x).toFloat(), (bounds.top+y).toFloat())
                if (x != endX || y != endY) lineTo((bounds.left+endX).toFloat(), (bounds.top+endY).toFloat())
            }
            val duration = when (kind) {
                "tap" -> 65L
                "hold" -> android.view.ViewConfiguration.getLongPressTimeout().toLong() + 100L
                else -> 270L
            }
            val gesture = GestureDescription.Builder().setDisplayId(Display.DEFAULT_DISPLAY)
                .addStroke(GestureDescription.StrokeDescription(path,0,duration)).build()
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
