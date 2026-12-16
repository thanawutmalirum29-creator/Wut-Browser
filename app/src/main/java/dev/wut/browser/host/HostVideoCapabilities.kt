package dev.wut.browser.host

import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.os.Build

/** A declared format does not mean a live encoder or WebRTC session exists. */
internal class HostVideoCapabilities(
    private val candidates: List<Candidate> = emptyList(),
) {
    internal class Candidate(
        val format: String,
        val name: String = format,
        val accepts: (width: Int, height: Int, fps: Int) -> Boolean,
    )

    internal data class Mode(val format: String, val fps: Int)

    fun encoders(size: HostViewport, rate: Int): List<Candidate> {
        if (size.width !in 2..1280 || size.height !in 2..720 ||
            size.width % 2 != 0 || size.height % 2 != 0 || rate !in listOf(15, 30)) return emptyList()
        return candidates.filter { codec ->
            runCatching { codec.accepts(size.width, size.height, rate) }.getOrDefault(false)
        }
    }

    fun best(size: HostViewport): Mode? = listOf(30, 15).firstNotNullOfOrNull { rate ->
        encoders(size, rate).firstOrNull()?.let { Mode(it.format, rate) }
    }

    companion object {
        fun installed(): Boolean = dev.wut.browser.BuildConfig.WUT_HOST_VIDEO ||
            (HostVideoCapabilities::class.java.classLoader as? dalvik.system.BaseDexClassLoader)
                ?.findLibrary("jingle_peerconnection_so") != null

        /** Query once off the UI thread. No encoder, image, screen capture or network access. */
        fun discover(): HostVideoCapabilities {
            // Older Android versions cannot attest hardware acceleration. Avoid name heuristics.
            if (!installed() || Build.VERSION.SDK_INT < 29) return HostVideoCapabilities()
            val devices = runCatching { MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos }
                .getOrNull() ?: return HostVideoCapabilities()
            val candidates = mutableListOf<Candidate>()
            for ((mime, label) in listOf(MediaFormat.MIMETYPE_VIDEO_AVC to "H.264",
                    MediaFormat.MIMETYPE_VIDEO_VP8 to "VP8")) {
                for (device in devices) {
                    val caps = runCatching {
                        if (!device.isEncoder || device.isAlias || device.isSoftwareOnly ||
                            !device.isHardwareAccelerated || mime !in device.supportedTypes) null
                        else device.getCapabilitiesForType(mime)
                    }.getOrNull() ?: continue
                    if (MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface !in caps.colorFormats) continue
                    val video = caps.videoCapabilities ?: continue
                    candidates.add(Candidate(label, device.name) { width, height, fps ->
                        video.areSizeAndRateSupported(width, height, fps.toDouble())
                    })
                }
            }
            return HostVideoCapabilities(candidates)
        }
    }
}
