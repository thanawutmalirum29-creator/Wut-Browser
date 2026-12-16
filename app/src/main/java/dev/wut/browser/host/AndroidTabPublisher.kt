package dev.wut.browser.host

import android.content.Context
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Surface
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import livekit.org.webrtc.DataChannel
import livekit.org.webrtc.EglBase
import livekit.org.webrtc.HardwareVideoEncoderFactory
import livekit.org.webrtc.IceCandidate
import livekit.org.webrtc.Logging
import livekit.org.webrtc.MediaStream
import livekit.org.webrtc.PeerConnection
import livekit.org.webrtc.PeerConnectionFactory
import livekit.org.webrtc.SdpObserver
import livekit.org.webrtc.SessionDescription
import livekit.org.webrtc.SurfaceTextureHelper
import livekit.org.webrtc.VideoCodecInfo
import livekit.org.webrtc.VideoEncoderFactory
import livekit.org.webrtc.VideoFrame
import livekit.org.webrtc.VideoSource
import livekit.org.webrtc.VideoTrack

internal object WebRtcRuntime {
    private var initialized = false

    @Synchronized fun initialize(context: Context) {
        if (initialized) return
        PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context.applicationContext)
            .setInjectableLogger({ _, _, _ -> }, Logging.Severity.LS_NONE)
            .createInitializationOptions())
        initialized = true
    }
}

/** Outgoing video only. The sole producer is the existing tab's OWN_CONTENT_ONLY display.
 * No projection permission, audio track, camera, data channel or external ICE service.
 */
internal class AndroidTabPublisher(
    private val context: Context,
    private val plan: VideoPlan,
    private val crop: Rect,
    private val setSurface: (Surface?) -> Unit,
) : TabPublisher {
    companion object {
        // Serialize creation and native disposal, including across a quick tab switch.
        private val worker = Dispatchers.IO.limitedParallelism(1)
    }

    private val main = Handler(Looper.getMainLooper())
    @Volatile override var closed = false
        private set
    @Volatile private var preparing: Job? = null
    @Volatile private var lastDraw = -3000L
    override val moving get() = SystemClock.elapsedRealtime() - lastDraw < 2500
    private var attached = false
    private var egl: EglBase? = null
    private var factory: PeerConnectionFactory? = null
    private var peer: PeerConnection? = null
    private var source: VideoSource? = null
    private var track: VideoTrack? = null
    private var texture: SurfaceTextureHelper? = null
    private var surface: Surface? = null
    private val firstRoute = CompletableDeferred<Unit>()
    private val gathered = CompletableDeferred<Unit>()

    private val observer = object : PeerConnection.Observer {
        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) {
            if (state == PeerConnection.IceGatheringState.COMPLETE) gathered.complete(Unit)
        }
        override fun onConnectionChange(state: PeerConnection.PeerConnectionState) {
            if (state == PeerConnection.PeerConnectionState.FAILED ||
                state == PeerConnection.PeerConnectionState.CLOSED) main.post { close() }
        }
        override fun onSignalingChange(state: PeerConnection.SignalingState) {}
        override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {}
        override fun onIceConnectionReceivingChange(receiving: Boolean) {}
        override fun onIceCandidate(candidate: IceCandidate) {
            if (candidate.sdp.isNotBlank()) firstRoute.complete(Unit)
        }
        override fun onIceCandidatesRemoved(candidates: Array<IceCandidate>) {}
        override fun onAddStream(stream: MediaStream) {}
        override fun onRemoveStream(stream: MediaStream) {}
        override fun onDataChannel(channel: DataChannel) { main.post { close() } }
        override fun onRenegotiationNeeded() {}
    }

    private suspend fun setDescription(start: (SdpObserver) -> Unit) {
        val done = CompletableDeferred<Unit>()
        start(object : SdpObserver {
            override fun onSetSuccess() { done.complete(Unit) }
            override fun onCreateSuccess(sdp: SessionDescription) {}
            override fun onSetFailure(error: String) { done.completeExceptionally(HostRejection("unsupported")) }
            override fun onCreateFailure(error: String) = onSetFailure(error)
        })
        done.await()
    }

    private fun encoders(egl: EglBase): VideoEncoderFactory {
        val hardware = HardwareVideoEncoderFactory(egl.eglBaseContext, false, false) { codec ->
            plan.encoders.any { it.name == codec.name }
        }
        val codecs = hardware.supportedCodecs.filter { info ->
            plan.encoders.any { it.format.replace(".", "").equals(info.name, ignoreCase = true) }
        }.toTypedArray()
        require(codecs.isNotEmpty())
        return object : VideoEncoderFactory {
            override fun getSupportedCodecs() = codecs
            override fun createEncoder(info: VideoCodecInfo) =
                if (codecs.any { it.name == info.name }) hardware.createEncoder(info) else null
        }
    }

    override suspend fun answer(offer: String): String = try {
        withContext(worker) {
            preparing = coroutineContext[Job]
            check(!closed)
            WebRtcRuntime.initialize(context)
            val root = EglBase.create().also { egl = it }
            val engine = PeerConnectionFactory.builder().setVideoEncoderFactory(encoders(root))
                .createPeerConnectionFactory().also { factory = it }
            val config = PeerConnection.RTCConfiguration(emptyList()).apply {
                sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
                tcpCandidatePolicy = PeerConnection.TcpCandidatePolicy.DISABLED
                continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
            }
            ensureActive()
            val pc = checkNotNull(engine.createPeerConnection(config, observer)).also { peer = it }
            val video = engine.createVideoSource(true).also { source = it }
            val size = plan.size
            video.adaptOutputFormat(size.width, size.height, plan.fps)
            val output = engine.createVideoTrack("tab-video", video).also { track = it }
            val sender = pc.addTrack(output, listOf("tab"))
            setDescription { pc.setRemoteDescription(it, SessionDescription(SessionDescription.Type.OFFER, offer)) }
            // Unified Plan generates the answer when the remote offer is set.
            setDescription { pc.setLocalDescription(it) }
            val params = sender.parameters
            params.encodings.single().apply {
                maxFramerate = plan.fps
                maxBitrateBps = if (size.height <= 360) 1_200_000 else 3_000_000
            }
            check(sender.setParameters(params))
            // Android can complete an initial scan before it reports a usable
            // interface. Wait for a real route within the existing negotiation
            // deadline, then briefly collect sibling interfaces for our one answer.
            firstRoute.await()
            withTimeoutOrNull(350) { gathered.await() }
            ensureActive()
            val answer = checkNotNull(pc.localDescription).description
            require(answer.contains("a=sendonly") && answer.contains("a=candidate:"))
            val helper = checkNotNull(SurfaceTextureHelper.create("Tab frames", root.eglBaseContext))
                .also { texture = it }
            helper.setTextureSize(HostViewport.display.width, HostViewport.display.height)
            val target = Surface(helper.surfaceTexture).also { surface = it }
            val sink = video.capturerObserver
            sink.onCapturerStarted(true)
            helper.startListening { frame ->
                if (closed) return@startListening
                val buffer = frame.buffer.cropAndScale(crop.left, crop.top, crop.width(), crop.height(),
                    size.width, size.height)
                val scaled = VideoFrame(buffer, 0, frame.timestampNs)
                try {
                    if (!closed) {
                        sink.onFrameCaptured(scaled)
                        lastDraw = SystemClock.elapsedRealtime()
                    }
                } finally { scaled.release() }
            }
            withContext(Dispatchers.Main.immediate) {
                check(!closed)
                attached = true
                setSurface(target)
            }
            preparing = null
            answer
        }
    } catch (_: LinkageError) {
        // A missing native ABI must not take down the other tab sessions.
        throw HostRejection("unsupported")
    }

    override fun close() {
        if (closed) return
        closed = true
        preparing?.cancel()
        // Cut off the private display on Main before native teardown. The
        // observer never destroys a PeerConnection from its signaling thread.
        if (attached) runCatching { setSurface(null) }
        CoroutineScope(worker).launch {
            runCatching { texture?.stopListening() }
            runCatching { source?.capturerObserver?.onCapturerStopped() }
            runCatching { peer?.dispose() }
            runCatching { track?.dispose() }
            runCatching { source?.dispose() }
            runCatching { surface?.release() }
            runCatching { texture?.dispose() }
            runCatching { factory?.dispose() }
            runCatching { egl?.release() }
        }
    }
}
