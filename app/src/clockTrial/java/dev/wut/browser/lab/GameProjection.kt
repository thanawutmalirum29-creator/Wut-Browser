package dev.wut.browser.lab

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.PowerManager
import android.os.SystemClock
import android.view.Display
import android.view.SurfaceView
import android.view.WindowManager
import androidx.annotation.RequiresApi
import java.util.function.Consumer
import kotlin.math.roundToInt

/** Only packaged in the clock trial. All state transitions run on the main looper.
 * Android does not expose the chosen task name or a public "task only" result bit.
 * Require independent signals while the user is looking at the Lab, before reading
 * a single frame. Never derive the scope from aspect ratio, dimensions or private extras.
 */
@RequiresApi(35)
internal class GameProjection(
    private val host: GameLabActivity, private val mode: Mode, private val output: Uri?
) : MediaProjection.Callback() {
    private val handler = Handler(Looper.getMainLooper())
    private val wm = host.windowManager
    private val scope = ScopeCheck()
    private var projection: MediaProjection? = null
    private var display: VirtualDisplay? = null
    private var sink: ImageReader? = null
    private var video: MediaRecorder? = null
    private var file: ParcelFileDescriptor? = null
    private var writing = false
    private var watching = false
    private var closed = false
    private var visible = false
    private var width = 0
    private var height = 0
    private var frame: Bitmap? = null
    private var previousCount = 0L
    private var frameCount = 0L
    private var lastFrame = 0L
    private var startTime = 0L
    private val density = host.resources.configuration.densityDpi
    var view: SurfaceView? = null

    private val exposure = Consumer<Int> { state ->
        if (!closed && state != WindowManager.SCREEN_RECORDING_STATE_NOT_VISIBLE) refuse()
    }
    private fun unlocked() = host.getSystemService(PowerManager::class.java).isInteractive &&
        !host.getSystemService(KeyguardManager::class.java).isKeyguardLocked
    private fun front() = host.hasWindowFocus() && !host.isInMultiWindowMode &&
        host.display?.displayId == Display.DEFAULT_DISPLAY

    fun start(grant: Intent) {
        check(front() && unlocked())
        val mp = checkNotNull(host.getSystemService(MediaProjectionManager::class.java)
            .getMediaProjection(Activity.RESULT_OK, grant))
        projection = mp
        mp.registerCallback(this, handler)
        val state = wm.addScreenRecordingCallback(host.mainExecutor, exposure)
        watching = true
        if (state != WindowManager.SCREEN_RECORDING_STATE_NOT_VISIBLE) return refuse()
        // Let a pending WindowManager callback run before attaching the disposable surface.
        handler.postDelayed({
            if (!closed) runCatching {
                check(front() && unlocked())
                val bounds = wm.maximumWindowMetrics.bounds
                width = bounds.width()
                height = bounds.height()
                // Discard this queue in its entirety. It has no listener and is never acquired,
                // shown, written or recycled into the actual output queue.
                val probe = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
                sink = probe
                display = checkNotNull(mp.createVirtualDisplay("Wut single app trial", width, height, density,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, probe.surface, null, handler))
            }.onFailure { refuse() }
        }, 350)
        handler.postDelayed({
            if (!closed && scope.decision != ScopeCheck.Decision.READY) refuse()
        }, 6000)
    }

    private fun refuse() {
        if (closed) return
        host.finishRun(End.FAILED, host.t("ยืนยันแอปเดียวไม่ได้ ปิดการแชร์แล้ว เลือกเฉพาะแอปและกลับมาที่ Lab แบบเต็มหน้าต่าง",
            "Single app could not be verified. Choose one app and return to the full Lab window."))
    }

    override fun onCapturedContentVisibilityChanged(isVisible: Boolean) {
        if (closed) return
        val probing = scope.decision == ScopeCheck.Decision.WAIT
        if (scope.observe(front(), unlocked(), false, isVisible) != ScopeCheck.Decision.READY) return refuse()
        if (probing) {
            // Keep the unread surface attached while hidden. A display with no surface
            // goes OFF and may never notify us that the selected task returned.
            host.verified()
        }
        if (visible == isVisible) return
        visible = isVisible
        if (!visible) {
            if (writing) {
                host.finishRun(End.HIDDEN)
                return
            }
            host.hidePreview()
            runCatching {
                val old = sink
                val probe = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
                sink = probe
                display?.surface = probe.surface
                old?.close()
                frame = null
            }.onFailure { host.finishRun(End.FAILED) }
            return
        }
        attach()
    }

    override fun onCapturedContentResize(w: Int, h: Int) {
        if (closed || (width == w && height == h)) return
        if (w <= 0 || h <= 0) return refuse()
        if (writing) return host.finishRun(End.RESIZED)
        width = w
        height = h
        if (scope.decision == ScopeCheck.Decision.READY && visible) {
            disconnect()
            host.hidePreview()
            attach()
        }
    }

    private fun attach() {
        runCatching {
            check(unlocked() && scope.decision == ScopeCheck.Decision.READY && visible)
            val vd = checkNotNull(display)
            val old = sink
            vd.resize(width, height, density)
            startTime = SystemClock.elapsedRealtime()
            lastFrame = 0
            if (mode == Mode.APP_MP4) {
                val descriptor = checkNotNull(host.contentResolver.openFileDescriptor(checkNotNull(output), "rwt"))
                file = descriptor
                val recorder = MediaRecorder(host)
                video = recorder
                recorder.setOnErrorListener { _, _, _ -> if (!closed) host.finishRun(End.FAILED) }
                recorder.setOnInfoListener { _, what, _ ->
                    if (!closed && what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) {
                        host.finishRun(End.TIMER)
                    }
                }
                recorder.setVideoSource(MediaRecorder.VideoSource.SURFACE)
                recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264)
                val fps = checkNotNull(host.display).refreshRate.roundToInt()
                recorder.setVideoFrameRate(fps)
                recorder.setVideoSize(width, height)
                recorder.setVideoEncodingBitRate((width.toLong() * height * fps / 7).coerceIn(2_000_000L, 100_000_000L).toInt())
                recorder.setOutputFile(descriptor.fileDescriptor)
                recorder.prepare()
                vd.surface = recorder.surface
                old?.close()
                sink = null
                recorder.start()
                writing = true
            } else {
                val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3)
                sink = reader
                reader.setOnImageAvailableListener({ from ->
                    if (!closed && from === sink && visible) readFrame(from)
                }, handler)
                vd.surface = reader.surface
                old?.close()
            }
            host.beginMeasurement()
        }.onFailure { host.finishRun(End.FAILED) }
    }

    private fun readFrame(from: ImageReader) {
        if (!unlocked()) return host.finishRun(End.LOCKED)
        runCatching {
            from.acquireLatestImage()?.use { image ->
                frameCount++
                lastFrame = SystemClock.elapsedRealtime()
                if (mode == Mode.APP_PNG) {
                    from.setOnImageAvailableListener(null, null)
                    val pixels = copy(image)
                    val cropped = Bitmap.createBitmap(pixels, 0, 0, width, height)
                    host.saveSnapshot(cropped)
                } else {
                    host.frameAvailable()
                    val surface = view?.holder?.surface
                    if (surface != null && surface.isValid && view?.isShown == true) {
                        val pixels = copy(image)
                        val canvas = surface.lockHardwareCanvas()
                        try {
                            canvas.drawColor(Color.BLACK)
                            val scale = minOf(canvas.width.toFloat() / width, canvas.height.toFloat() / height)
                            val x = (canvas.width - width * scale).toInt() / 2
                            val y = (canvas.height - height * scale).toInt() / 2
                            canvas.drawBitmap(pixels, Rect(0, 0, width, height),
                                Rect(x, y, canvas.width - x, canvas.height - y), null)
                        } finally {
                            surface.unlockCanvasAndPost(canvas)
                        }
                    }
                }
            }
        }.onFailure { host.finishRun(End.FAILED) }
    }

    private fun copy(image: Image): Bitmap {
        val plane = image.planes.first()
        require(image.width == width && image.height == height && plane.pixelStride == 4 && plane.rowStride % 4 == 0)
        val stride = plane.rowStride / 4
        val bmp = frame?.takeIf { it.width == stride && it.height == height }
            ?: Bitmap.createBitmap(stride, height, Bitmap.Config.ARGB_8888).also { frame = it }
        val buffer = plane.buffer
        if (buffer.remaining() >= bmp.byteCount) bmp.copyPixelsFromBuffer(buffer)
        else {
            // Some producers omit the final row's padding.
            require(buffer.remaining() >= plane.rowStride * (height - 1) + 4 * width)
            val padded = java.nio.ByteBuffer.allocateDirect(bmp.byteCount)
            padded.put(buffer).rewind()
            bmp.copyPixelsFromBuffer(padded)
        }
        return bmp
    }

    fun sample(base: Reading, delta: Long): Reading {
        val count = frameCount - previousCount
        previousCount = frameCount
        val gap = SystemClock.elapsedRealtime() - (lastFrame.takeIf { it > 0 } ?: startTime)
        val stalled = !visible || gap > 1500
        if (stalled && !writing) host.hidePreview()
        return base.copy(received = if (writing || delta <= 0) null else (1000.0 * count / delta).rounded(),
            width = width, height = height, stalled = if (writing) null else stalled)
    }

    fun stale() = visible && mode == Mode.APP_VIEW && SystemClock.elapsedRealtime() -
        (lastFrame.takeIf { it > 0 } ?: startTime) > 1500

    private fun disconnect() {
        display?.surface = null
        sink?.close()
        sink = null
        frame = null
    }

    override fun onStop() { if (!closed) host.finishRun(End.REVOKED) }

    fun close(): Boolean {
        if (closed) return true
        closed = true
        handler.removeCallbacksAndMessages(null)
        host.hidePreview()
        runCatching { disconnect() }
        runCatching { display?.release() }
        runCatching { projection?.unregisterCallback(this) }
        runCatching { projection?.stop() }
        if (watching) runCatching { wm.removeScreenRecordingCallback(exposure) }
        val success = !writing || runCatching { checkNotNull(video).stop() }.isSuccess
        runCatching { video?.release() }
        runCatching { file?.close() }
        view = null
        return success
    }
}
