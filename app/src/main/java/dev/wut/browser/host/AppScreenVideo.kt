package dev.wut.browser.host

import android.annotation.TargetApi
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.projection.MediaProjection
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.view.Surface

/** Continuous AVC encoder. Creation alone cannot access the display:
 * the caller must pass a live, local-owner-approved MediaProjection. No audio,
 * recording to disk, exported surface, or persistent projection capability.
 */
@TargetApi(34)
internal class AppScreenVideo(
    private val projection: MediaProjection,
    initialWidth: Int,
    initialHeight: Int,
    density: Int,
    maxEdge: Int,
    requestedFps: Int,
    private val onClosed: (String) -> Unit,
) : AutoCloseable {
    var sourceWidth=initialWidth
        private set
    var sourceHeight=initialHeight
        private set
    val grant=PeerWire.token()
    data class Plan(val width:Int,val height:Int,val fps:Int,val codecName:String)
    @Volatile var plan:Plan = choose(sourceWidth,sourceHeight,maxEdge,requestedFps)
        private set
    @Volatile var epoch = PeerWire.token()
        private set
    var requestedEdge=maxEdge
        private set
    var requestedRate=requestedFps
        private set
    private val displayDensity=density
    val buffer = AppVideoBuffer(4*1024*1024,1_200_000)
    private val main=Handler(Looper.getMainLooper())
    private val thread=HandlerThread("Wut app AVC")
    private var worker:Handler?=null
    @Volatile private var codec:MediaCodec?=null
    private var surface:Surface?=null
    private var display:VirtualDisplay?=null
    private var started=false
    private var lastKeyRequest=-1000L
    private var lastDisplayRefresh=SystemClock.elapsedRealtime()
    @Volatile var closed=false
        private set
    @Volatile private var lastFrame=0L
    val moving get()= !closed && SystemClock.elapsedRealtime()-lastFrame<2500
    val lastFrameTime get()=lastFrame
    private val callback=object:MediaProjection.Callback(){
        override fun onStop(){closeWithReason("projection-ended")}
        override fun onCapturedContentResize(width:Int,height:Int){
            if(closed || (width==sourceWidth && height==sourceHeight))return
            if(width<2||height<2||width>8192||height>8192){closeWithReason("display-size");return}
            // Default-display consent follows the same physical display during
            // a rotation (settings portrait -> landscape game). Never create
            // a second virtual display from the same grant.
            sourceWidth=width;sourceHeight=height
            val next=runCatching{choose(width,height,requestedEdge,requestedRate)}.getOrNull()
            if(next==null || !replaceOutput(next,requestedEdge,requestedRate))closeWithReason("display-size")
        }
        override fun onCapturedContentVisibilityChanged(isVisible:Boolean){
            if(!isVisible)closeWithReason("projection-hidden")
        }
    }

    init {
        require(Looper.myLooper()==Looper.getMainLooper())
        try {
            thread.start()
            val handler=Handler(thread.looper).also{worker=it}
            projection.registerCallback(callback,main)
            val input=createEncoder(handler)
            display=checkNotNull(projection.createVirtualDisplay("Wut authorized video",plan.width,plan.height,density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,input,null,main))
        }catch(e:Exception){
            closeWithReason("encoder-start")
            throw e
        }
    }

    private fun createEncoder(handler:Handler):Surface {
            val format=MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC,plan.width,plan.height).apply{
                setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_FRAME_RATE,plan.fps)
                setInteger(MediaFormat.KEY_BIT_RATE,(plan.width.toLong()*plan.height*plan.fps/6L).coerceIn(1_000_000L,20_000_000L).toInt())
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1)
                setInteger(MediaFormat.KEY_PROFILE,MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline)
                setInteger(MediaFormat.KEY_MAX_B_FRAMES,0)
            }
            val encoder=MediaCodec.createByCodecName(plan.codecName).also{codec=it}
            encoder.setCallback(object:MediaCodec.Callback(){
                override fun onInputBufferAvailable(c:MediaCodec,index:Int) {}
                override fun onOutputFormatChanged(c:MediaCodec,format:MediaFormat){
                    if(closed||codec!==c)return
                    runCatching{
                        val csd=(0..1).mapNotNull{i->format.getByteBuffer("csd-$i")?.duplicate()?.let{b->
                            ByteArray(b.remaining()).also{b.get(it)}
                        }}
                        if(csd.isNotEmpty())synchronized(buffer){if(codec===c&&!closed)buffer.configuration(csd.fold(ByteArray(0)){all,b->all+b})}
                    }.onFailure{main.post{if(codec===c)closeWithReason("encoder-error")}}
                }
                override fun onOutputBufferAvailable(c:MediaCodec,index:Int,info:MediaCodec.BufferInfo){
                    try{
                        if(closed||codec!==c||info.size<=0||info.size>1_200_000)return
                        val view=c.getOutputBuffer(index)?.duplicate()?:return
                        val end=info.offset.toLong()+info.size
                        if(info.offset<0||end>view.capacity())return
                        view.position(info.offset);view.limit(end.toInt())
                        val data=ByteArray(info.size);view.get(data)
                        if(info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG!=0){
                            synchronized(buffer){if(codec===c&&!closed)buffer.configuration(data)}
                        }else{
                            synchronized(buffer){
                                if(codec===c&&!closed){
                                    buffer.append(data,info.presentationTimeUs,info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME!=0)
                                    lastFrame=SystemClock.elapsedRealtime()
                                }
                            }
                        }
                    }catch(_:Exception){main.post{if(codec===c)closeWithReason("encoder-error")}}
                    finally{runCatching{c.releaseOutputBuffer(index,false)}}
                }
                override fun onError(c:MediaCodec,error:MediaCodec.CodecException){main.post{if(codec===c)closeWithReason("encoder-error")}}
            },handler)
            encoder.configure(format,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE)
            val input=encoder.createInputSurface().also{surface=it}
            encoder.start();started=true
            return input

    }

    /** Change output parameters on the same consent and virtual display.
     * Stop the old encoder before attaching the new one. Epoch changes force
     * the receiver to discard old decoder state and wait for a genuine key.
     */
    fun change(edge:Int,fps:Int):Boolean{
        require(Looper.myLooper()==Looper.getMainLooper())
        if(closed)return false
        val next=runCatching{choose(sourceWidth,sourceHeight,edge,fps)}.getOrNull()?:return false
        if(next==plan){requestedEdge=edge;requestedRate=fps;return true}
        return replaceOutput(next,edge,fps)
    }

    fun resetForDisplayChange():Boolean= !closed && replaceOutput(plan,requestedEdge,requestedRate)

    // The encoder may stop output on a static launcher. Refresh its Surface
    // on the existing consent; never manufacture a fresh timestamp for old pixels.
    fun refreshStaticOutput():Boolean {
        val now=SystemClock.elapsedRealtime()
        if(closed)return false
        if(now-lastDisplayRefresh<3500 || lastFrame>0 && now-lastFrame<3500)return true
        return replaceOutput(plan,requestedEdge,requestedRate)
    }

    private fun replaceOutput(next:Plan,edge:Int,fps:Int):Boolean {
        return try{
            val vd=checkNotNull(display)
            val handler=checkNotNull(worker)
            vd.surface=null
            val oldCodec=codec
            val oldSurface=surface
            // Invalidate callbacks from the previous codec before stopping it.
            codec=null
            surface=null
            if(started)runCatching{oldCodec?.stop()}
            started=false
            runCatching{oldCodec?.release()}
            runCatching{oldSurface?.release()}
            buffer.clear()
            plan=next;requestedEdge=edge;requestedRate=fps;epoch=PeerWire.token()
            lastFrame=0L;lastDisplayRefresh=SystemClock.elapsedRealtime()
            vd.resize(plan.width,plan.height,displayDensity)
            vd.surface=createEncoder(handler)
            true
        }catch(_:Exception){closeWithReason("encoder-reconfigure");false}
    }

    fun requestKey() {
        val now=SystemClock.elapsedRealtime()
        if(closed||now-lastKeyRequest<500)return
        lastKeyRequest=now
        worker?.post {
            if(!closed) runCatching {
                codec?.setParameters(Bundle().apply{putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME,0)})
            }
        }
    }

    override fun close()=closeWithReason("stopped")

    private fun closeWithReason(reason:String){
        if(closed)return
        closed=true
        buffer.clear()
        runCatching{display?.release()}
        display=null
        runCatching{projection.unregisterCallback(callback)}
        runCatching{projection.stop()}
        val current=codec
        val input=surface
        val handler=worker
        val dispose={
            if(started)runCatching{current?.stop()}
            runCatching{current?.release()}
            runCatching{input?.release()}
            thread.quitSafely()
            Unit
        }
        if(handler!=null)handler.post{dispose()}else dispose()
        onClosed(reason)
    }

    companion object{
        /** Highest requested, supported encoder rate; do not pretend that an
         * unavailable encoder is fast. Report the exact negotiated result. */
        fun choose(w:Int,h:Int,maxEdge:Int,requestedFps:Int):Plan{
            require(w in 2..8192&&h in 2..8192&&maxEdge in listOf(640,960,1280,1920)&&requestedFps in listOf(15,30,60))
            val scale=minOf(1.0,maxEdge.toDouble()/maxOf(w,h))
            val encoders=MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter{it.isEncoder&&!it.isAlias&&
                MediaFormat.MIMETYPE_VIDEO_AVC in it.supportedTypes}.sortedByDescending{it.isHardwareAccelerated}
            // Redfinger may only expose a software encoder. Prefer hardware,
            // but still offer genuine continuous AVC there when supported.
            for(hardware in listOf(true,false))for(rate in listOf(60,30,15).filter{it<=requestedFps})
                for(info in encoders.filter{it.isHardwareAccelerated==hardware}){
                    val candidate=runCatching{
                        val caps=info.getCapabilitiesForType(MediaFormat.MIMETYPE_VIDEO_AVC)
                        val va=caps.videoCapabilities ?: return@runCatching null
                        val width=((w*scale).toInt()/va.widthAlignment*va.widthAlignment).coerceAtLeast(va.widthAlignment)
                        val height=((h*scale).toInt()/va.heightAlignment*va.heightAlignment).coerceAtLeast(va.heightAlignment)
                        if(width>w||height>h||maxOf(width,height)>maxEdge||
                            MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface !in caps.colorFormats||
                            !va.areSizeAndRateSupported(width,height,rate.toDouble()))null
                        else Plan(width,height,rate,info.name)
                    }.getOrNull()
                    if(candidate!=null)return candidate
                }
            throw IllegalStateException("No compatible AVC encoder")
        }
    }
}
