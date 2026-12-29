package dev.wut.browser.host

import android.annotation.TargetApi
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** One local Android consent, one virtual display, one in-memory picture.
 * No persisted screenshot or permission, no accessibility screen capture. */
@TargetApi(34)
internal class FullDisplaySnapshot(
    private val projection: MediaProjection,
    initialWidth: Int,
    initialHeight: Int,
    private val density: Int,
    private val edge: Int,
    private val onClosed: (String) -> Unit,
): AutoCloseable {
    data class Picture(val jpeg: String, val time: Long, val width: Int, val height: Int)
    private val main=Handler(Looper.getMainLooper())
    private val thread=HandlerThread("Wut display JPEG").apply {
        require(edge in listOf(720,960) && initialWidth in 2..8192 && initialHeight in 2..8192)
        require(Looper.myLooper()==Looper.getMainLooper());start()
    }
    private val worker=Handler(thread.looper)
    private val lock=Any()
    private var display:VirtualDisplay?=null
    private var reader:ImageReader?=null
    private var lastRefresh=SystemClock.elapsedRealtime()
    @Volatile private var newest:Bitmap?=null
    @Volatile private var newestAt=0L
    @Volatile private var readerEpoch=0
    @Volatile var width=initialWidth
        private set
    @Volatile var height=initialHeight
        private set
    @Volatile var closed=false
        private set
    private val callback=object:MediaProjection.Callback(){
        override fun onStop(){finish("projection-ended")}
        override fun onCapturedContentVisibilityChanged(isVisible:Boolean){if(!isVisible)finish("projection-hidden")}
        override fun onCapturedContentResize(w:Int,h:Int){
            if(closed||w==width&&h==height)return
            if(w !in 2..8192||h !in 2..8192){finish("display-size");return}
            width=w;height=h
            try{
                val vd=checkNotNull(display)
                vd.surface=null
                val old=reader
                try {
                    val next=makeReader()
                    vd.resize(next.width,next.height,density)
                    vd.surface=next.surface
                }finally{old?.close()}
            }catch(_:Exception){finish("display-size")}
        }
    }
    init{
        require(edge in listOf(720,960) && width in 2..8192 && height in 2..8192)
        require(Looper.myLooper()==Looper.getMainLooper())
        try{
            projection.registerCallback(callback,main)
            val input=makeReader()
            display=checkNotNull(projection.createVirtualDisplay("Wut authorized display JPEG",input.width,input.height,density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,input.surface,null,main))
        }catch(e:Exception){finish("encoder-start");throw e}
    }
    private fun makeReader():ImageReader{
        val scale=minOf(1.0,edge.toDouble()/maxOf(width,height))
        val w=(width*scale).roundToInt().coerceAtLeast(2)
        val h=(height*scale).roundToInt().coerceAtLeast(2)
        val next=ImageReader.newInstance(w,h,PixelFormat.RGBA_8888,2)
        val epoch=++readerEpoch
        synchronized(lock){newest?.recycle();newest=null;newestAt=0}
        var last=-1000L
        next.setOnImageAvailableListener({source->
            runCatching{
                source.acquireLatestImage()?.use { image->
                    val now=SystemClock.elapsedRealtime()
                    if(closed||epoch!=readerEpoch||now-last<67)return@use
                    val plane=image.planes.single()
                    if(plane.pixelStride!=4)return@use
                    val padded=plane.rowStride/4
                    if(padded<w||padded>w+1024)return@use
                    val storage=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888)
                    try{
                        val rows=java.nio.ByteBuffer.allocate(w*h*4)
                        val buffer=plane.buffer.duplicate()
                        for(y in 0 until h){
                            val start=y*plane.rowStride
                            if(start+w*4>buffer.capacity())return@use
                            buffer.limit(start+w*4);buffer.position(start)
                            rows.put(buffer)
                        }
                        rows.rewind();storage.copyPixelsFromBuffer(rows)
                        val owned=checkNotNull(storage.copy(Bitmap.Config.ARGB_8888,false))
                        synchronized(lock){
                            if(closed||epoch!=readerEpoch)owned.recycle()
                            else{newest?.recycle();newest=owned;newestAt=now;last=now}
                        }
                    }finally{storage.recycle()}
                }
            }.onFailure{main.post{if(!closed&&epoch==readerEpoch)finish("encoder-error")}}
        },worker)
        reader=next
        return next
    }
    /** Android may stop delivering ImageReader frames on an unchanged screen.
     * Reattach a fresh surface to the original virtual display (never a new
     * projection) when its last real frame ages out. Do not re-date old pixels. */
    fun ensureFreshAfter(minTime:Long){
        require(Looper.myLooper()==Looper.getMainLooper())
        val now=SystemClock.elapsedRealtime()
        if(closed||now-lastRefresh<1500||
            newestAt>=minTime&&now-newestAt in 0..3000)return
        lastRefresh=now
        try{
            val vd=checkNotNull(display)
            vd.surface=null
            val previous=reader
            try { vd.surface=makeReader().surface } finally { previous?.close() }
        }catch(_:Exception){finish("display-refresh")}
    }
    // A fresh frame is copied for encoding off the main thread. No old frame
    // is returned as a new one after its original capture deadline.
    suspend fun picture(maxEdge:Int):Picture?=withContext(Dispatchers.Default){
        val captured=synchronized(lock){
            val image=newest
            if(closed||image==null||SystemClock.elapsedRealtime()-newestAt !in 0..4500)null
            else Triple(checkNotNull(image.copy(Bitmap.Config.ARGB_8888,false)),newestAt,readerEpoch)
        }?:return@withContext null
        val (bitmap,time,epoch)=captured
        try{
            val scale=minOf(1.0,maxEdge.toDouble()/maxOf(bitmap.width,bitmap.height))
            val fitted=Bitmap.createScaledBitmap(bitmap,(bitmap.width*scale).roundToInt().coerceAtLeast(2),
                (bitmap.height*scale).roundToInt().coerceAtLeast(2),true)
            try{
                val bytes=ByteArrayOutputStream()
                if(!fitted.compress(Bitmap.CompressFormat.JPEG,70,bytes)||bytes.size()>1024*1024||
                    closed||readerEpoch!=epoch)return@withContext null
                Picture(Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP),time,width,height)
            }finally{if(fitted!==bitmap)fitted.recycle()}
        }finally{bitmap.recycle()}
    }
    override fun close(){finish("stopped")}
    private fun finish(reason:String){
        if(closed)return
        closed=true;readerEpoch++
        runCatching{display?.release()};display=null
        runCatching{reader?.close()};reader=null
        synchronized(lock){newest?.recycle();newest=null;newestAt=0}
        thread.quitSafely()
        runCatching{projection.unregisterCallback(callback)}
        runCatching{projection.stop()}
        onClosed(reason)
    }
}
