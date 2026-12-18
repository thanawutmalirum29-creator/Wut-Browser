package dev.wut.nativehost;

import android.graphics.*;
import android.hardware.display.VirtualDisplay;
import android.media.*;
import android.os.*;
import android.view.Surface;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.function.BooleanSupplier;
import org.json.JSONObject;

/** Keep the display and its resolution stable even with no receivers. */
final class Video {
    private static final String AVC = MediaFormat.MIMETYPE_VIDEO_AVC;
    private final int width, height;
    private final ImageReader reader;
    private final BooleanSupplier allowed;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaCodec codec;
    private Surface encoderSurface;
    private byte[] headers;
    // The callbacks and configuration changes all run on the bridge looper.
    // Keep at most one pair per active JPEG stream, never across pauses.
    private Bitmap raw, scaled;
    private final Paint filter = new Paint(Paint.FILTER_BITMAP_FLAG);
    private int target, fps;
    private long next, generation;

    Video(int width, int height, BooleanSupplier allowed) {
        this.width=width;
        this.height=height;
        this.allowed=allowed;
        reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3);
        reader.setOnImageAvailableListener(this::image, handler);
    }

    Surface surface() { return reader.getSurface(); }
    boolean active() { return target > 0; }

    private static MediaCodecInfo hardware() {
        if (Build.VERSION.SDK_INT < 29) return null;
        for (MediaCodecInfo info : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
            if (!info.isEncoder() || !info.isHardwareAccelerated()) continue;
            for (String mime : info.getSupportedTypes()) if (AVC.equalsIgnoreCase(mime)) return info;
        }
        return null;
    }

    static int hardwareLimit() {
        try {
            MediaCodecInfo info = hardware();
            if (info != null) return info.getCapabilitiesForType(AVC).getMaxSupportedInstances();
        } catch (RuntimeException unavailable) { /* report unavailable */ }
        return 0;
    }

    private void releaseImages() {
        if (raw != null) raw.recycle();
        if (scaled != null) scaled.recycle();
        raw = scaled = null;
    }

    void pause(VirtualDisplay display) {
        target = 0;
        releaseImages();
        if (codec == null) return;
        display.setSurface(surface());
        MediaCodec old = codec;
        codec = null;
        old.release();
        if (encoderSurface!=null) encoderSurface.release();
        encoderSurface=null;
        headers=null;
    }

    private void image(ImageReader source) {
        try (Image img = source.acquireLatestImage()) {
            long now = SystemClock.elapsedRealtime();
            if (img==null || codec!=null || target==0 || now<next || !allowed.getAsBoolean()) return;
            next=now+1000/fps;
            Image.Plane plane = img.getPlanes()[0];
            if (plane.getPixelStride()!=4) return;
            int stride = plane.getRowStride()/4;
            if (raw==null || raw.getWidth()!=stride || scaled==null || scaled.getHeight()!=target) {
                releaseImages();
                raw = Bitmap.createBitmap(stride,height,Bitmap.Config.ARGB_8888);
                scaled = Bitmap.createBitmap(Math.max(2, Math.round((float)target*width/height/2)*2),
                    target, Bitmap.Config.ARGB_8888);
            }
            raw.copyPixelsFromBuffer(plane.getBuffer());
            // Transparent pixels must never expose content from the previous frame.
            scaled.eraseColor(Color.BLACK);
            new Canvas(scaled).drawBitmap(raw, new Rect(0,0,width,height),
                new Rect(0,0,scaled.getWidth(),target),filter);
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            if (scaled.compress(Bitmap.CompressFormat.JPEG,78,bytes) && allowed.getAsBoolean())
                Bridge.send(new JSONObject().put("generation",generation).put("format","jpeg"),bytes.toByteArray());
        } catch (Exception lost) { target=0; releaseImages(); }
    }

    void play(VirtualDisplay display, int requested, int rate, boolean useHardware, long request) throws Exception {
        generation = request;
        pause(display);
        target=Math.min(height,requested);
        fps=rate;
        next=0;
        if (useHardware && target==height) {
            try {
                MediaCodecInfo encoder=hardware();
                if (encoder!=null && encoder.getCapabilitiesForType(AVC).getVideoCapabilities()
                    .areSizeAndRateSupported(width,height,fps)) {
                    encode(display, encoder.getName());
                    return;
                }
            } catch (Exception exhausted) {
                pause(display);
                target=height;
            }
        }
        fps = Math.min(fps, 15);
        Bridge.send(new JSONObject().put("generation",generation).put("encoder","jpeg").put("height",target).put("fps",fps),null);
    }

    private void encode(VirtualDisplay display, String name) throws Exception {
        MediaFormat format=MediaFormat.createVideoFormat(AVC,width,height);
        format.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
        format.setInteger(MediaFormat.KEY_PROFILE,MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline);
        format.setInteger(MediaFormat.KEY_BIT_RATE,Math.max(300000,width*height*fps/7));
        format.setInteger(MediaFormat.KEY_FRAME_RATE,fps);
        if (Build.VERSION.SDK_INT >= 29) format.setFloat(MediaFormat.KEY_MAX_FPS_TO_ENCODER,fps);
        format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
        codec=MediaCodec.createByCodecName(name);
        codec.setCallback(new MediaCodec.Callback() {
            @Override public void onInputBufferAvailable(MediaCodec c,int i) {}
            @Override public void onOutputFormatChanged(MediaCodec c,MediaFormat f) {}
            @Override public void onError(MediaCodec c,MediaCodec.CodecException error) {
                if (c==codec) try { play(display,height,fps,false,generation); } catch (Exception lost) { pause(display); }
            }
            @Override public void onOutputBufferAvailable(MediaCodec c,int index,MediaCodec.BufferInfo info) {
                if (c!=codec) return;
                try {
                    ByteBuffer data=c.getOutputBuffer(index);
                    if (data==null || info.size==0) return;
                    boolean config=(info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG)!=0;
                    boolean sync=(info.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME)!=0;
                    if (!config && !allowed.getAsBoolean()) return;
                    int prefix = sync && headers!=null ? headers.length : 0;
                    byte[] bytes=new byte[prefix+info.size];
                    if (prefix>0) System.arraycopy(headers,0,bytes,0,prefix);
                    data.get(bytes,prefix,info.size);
                    if (config) headers=bytes;
                    else Bridge.send(new JSONObject().put("generation",generation).put("format","h264").put("sync",sync),bytes);
                } catch (Exception lost) { onError(c,null); }
                finally { if (c==codec) c.releaseOutputBuffer(index,false); }
            }
        },handler);
        codec.configure(format,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);
        encoderSurface=codec.createInputSurface();
        codec.start();
        display.setSurface(encoderSurface);
        Bridge.send(new JSONObject().put("generation",generation).put("encoder","h264").put("height",height).put("fps",fps),null);
    }

    void close() {
        releaseImages();
        if (codec!=null) codec.release();
        if (encoderSurface!=null) encoderSurface.release();
        reader.close();
    }
}
