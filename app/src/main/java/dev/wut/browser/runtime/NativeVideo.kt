package dev.wut.browser.runtime

import android.os.SystemClock
import dev.wut.browser.host.WebRtcRuntime
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import livekit.org.webrtc.*

/** Receive only. No camera, microphone, data channel, shared surface or third-party ICE service. */
internal class NativeVideo(private val surface: SurfaceViewRenderer) : AutoCloseable {
    private var egl: EglBase? = null
    private var factory: PeerConnectionFactory? = null
    private var pc: PeerConnection? = null
    private var initialized = false
    private val gathered = CompletableDeferred<Unit>()
    private val received = CompletableDeferred<Unit>()
    @Volatile private var closed = false
    @Volatile private var failed = false
    @Volatile private var latest = 0L
    @Volatile private var audio: AudioTrack? = null
    @Volatile private var sound = false
    @Volatile var size = 0 to 0
        private set
    val playing get() = !failed && !closed && latest > 0 && SystemClock.elapsedRealtime() - latest < 10_000
    val hasAudio get() = audio != null

    fun unmute(enabled: Boolean) {
        sound = enabled
        if (!closed) audio?.setEnabled(enabled)
    }

    private val observer = object : PeerConnection.Observer {
        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) {
            if (state == PeerConnection.IceGatheringState.COMPLETE) gathered.complete(Unit)
        }
        override fun onConnectionChange(state: PeerConnection.PeerConnectionState) {
            if (state == PeerConnection.PeerConnectionState.FAILED || state == PeerConnection.PeerConnectionState.CLOSED) failed = true
        }
        override fun onTrack(transceiver: RtpTransceiver) {
            if (closed) return
            when (val track = transceiver.receiver.track()) {
                is VideoTrack -> track.addSink { frame ->
                    if (!closed) {
                        latest = SystemClock.elapsedRealtime()
                        if (size.first != frame.rotatedWidth || size.second != frame.rotatedHeight)
                            size = frame.rotatedWidth to frame.rotatedHeight
                        surface.onFrame(frame)
                        received.complete(Unit)
                    }
                }
                is AudioTrack -> { audio = track; track.setEnabled(sound) }
            }
        }
        override fun onSignalingChange(state: PeerConnection.SignalingState) {}
        override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {}
        override fun onIceConnectionReceivingChange(receiving: Boolean) {}
        override fun onIceCandidate(candidate: IceCandidate) {}
        override fun onIceCandidatesRemoved(candidates: Array<IceCandidate>) {}
        override fun onAddStream(stream: MediaStream) {}
        override fun onRemoveStream(stream: MediaStream) {}
        override fun onDataChannel(channel: DataChannel) { failed = true }
        override fun onRenegotiationNeeded() {}
    }

    private suspend fun describe(apply: (SdpObserver) -> Unit) {
        val done = CompletableDeferred<Unit>()
        apply(object : SdpObserver {
            override fun onSetSuccess() { done.complete(Unit) }
            override fun onSetFailure(reason: String) { done.completeExceptionally(IllegalStateException("SDP")) }
            override fun onCreateSuccess(sdp: SessionDescription) {}
            override fun onCreateFailure(reason: String) = onSetFailure(reason)
        })
        withTimeout(5000) { done.await() }
    }

    suspend fun start(session: NativeSession) {
        WebRtcRuntime.initialize(surface.context)
        val root = EglBase.create().also { egl = it }
        surface.init(root.eglBaseContext, null)
        initialized = true
        surface.setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FIT)
        val factory = PeerConnectionFactory.builder()
            .setVideoDecoderFactory(DefaultVideoDecoderFactory(root.eglBaseContext))
            .createPeerConnectionFactory().also { factory = it }
        val config = PeerConnection.RTCConfiguration(emptyList()).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            tcpCandidatePolicy = PeerConnection.TcpCandidatePolicy.DISABLED
        }
        val connection = checkNotNull(factory.createPeerConnection(config, observer)).also { pc = it }
        val recv = RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY)
        connection.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO, recv)
        // The WUT2 publisher validates exactly one video m-line. Never widen that grant.
        if (!session.peer) connection.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO, recv)
        describe { connection.setLocalDescription(it) }
        withTimeoutOrNull(3000) { gathered.await() }
        val offer = checkNotNull(connection.localDescription).description
        val answer = withContext(Dispatchers.IO) { session.negotiate(offer) }
        describe { connection.setRemoteDescription(it, SessionDescription(SessionDescription.Type.ANSWER, answer)) }
        withTimeout(6000) { received.await() }
        check(playing)
    }

    override fun close() {
        if (closed) return
        closed = true
        audio = null
        pc?.dispose()
        factory?.dispose()
        if (initialized) surface.release()
        egl?.release()
    }
}
