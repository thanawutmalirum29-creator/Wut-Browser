package dev.wut.fixture;

import android.app.Activity;
import android.app.Dialog;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.os.Bundle;
import android.view.*;
import java.util.UUID;

/** No network or external storage. Each profile gets a persistent random marker. */
public final class Counter extends Activity {
    private SharedPreferences prefs;
    private int frames;
    private String marker;
    private int stripe;
    private final String launch = UUID.randomUUID().toString().substring(0,8);

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("probe", MODE_PRIVATE);
        marker = prefs.getString("marker", UUID.randomUUID().toString());
        // A small machine-readable copy of part of the storage marker. A black
        // or crossed JPEG must not count as a picture from this installation.
        stripe = 0x10000 | Integer.parseInt(marker.substring(0,4), 16);
        prefs.edit().putString("marker", marker).putString("launch", launch)
            .putInt("resumed", 0).putInt("focused", 0).putInt("secureDraws", 0).putInt("peak", 0)
            .putInt("frames", 0).putInt("contacts", 0).putInt("keys", 0).apply();
        setContentView(new View(this) {
            final Paint ink = new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas c) {
                int w = getWidth(), h = getHeight();
                c.drawColor(0xff102630);
                for (int bit=0; bit<18; bit++) {
                    ink.setColor((stripe & (1 << bit)) == 0 ? 0xff000000 : 0xffffffff);
                    c.drawRect(w*bit/18f, h*.10f, w*(bit+1)/18f, h*.22f, ink);
                }
                ink.setColor(0xff8ce6bf);
                ink.setTextSize(w / 13f);
                c.drawText(marker.substring(0,8), 24, h*.3f, ink);
                c.drawText("Run " + launch, 24, h*.42f, ink);
                c.drawText("Taps " + prefs.getInt("taps",0), 24, h*.54f, ink);
                c.drawText("Frame " + ++frames, 24, h*.66f, ink);
                c.drawCircle(frames*5 % w, h*.8f, 16, ink);
                if (frames % 10 == 1) prefs.edit().putInt("frames", frames).apply();
                postInvalidateDelayed(64);
            }
            @Override public boolean onTouchEvent(MotionEvent e) {
                int action = e.getActionMasked();
                SharedPreferences.Editor change = prefs.edit();
                if (action == MotionEvent.ACTION_DOWN) change.putInt("taps", prefs.getInt("taps",0)+1);
                int count = action == MotionEvent.ACTION_CANCEL ? 0 : e.getPointerCount()
                    - ((action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_POINTER_UP) ? 1 : 0);
                change.putInt("contacts",count).putInt("peak",Math.max(count,prefs.getInt("peak",0))).apply();
                return true;
            }
        });
    }
    @Override protected void onResume() {
        super.onResume();
        prefs.edit().putInt("resumed", 1).apply();
    }

    @Override protected void onPause() {
        prefs.edit().putInt("resumed", 0).apply();
        super.onPause();
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        prefs.edit().putInt("focused", hasFocus ? 1 : 0).apply();
    }

    // One self-contained privacy probe. Its magenta surface must never be
    // visible to the non-secure ImageReader. Never request a secure display.
    private void showProtectedWindow() {
        Dialog overlay = new Dialog(this, android.R.style.Theme_Material_NoActionBar_Fullscreen);
        overlay.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        overlay.setContentView(new View(this) {
            boolean drawn;
            @Override protected void onDraw(Canvas canvas) {
                canvas.drawColor(0xffff00ff);
                if (drawn) return;
                drawn = true;
                prefs.edit().putInt("secureDraws", 1).apply();
                postDelayed(() -> {
                    overlay.dismiss();
                    prefs.edit().putInt("secureDraws", 2).apply();
                }, 4000);
            }
        });
        overlay.show();
    }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        if (e.getKeyCode() == KeyEvent.KEYCODE_F12 && e.getAction() == KeyEvent.ACTION_UP)
            showProtectedWindow();
        prefs.edit().putInt("keys", e.getAction()==KeyEvent.ACTION_UP ? 0 : 1).apply();
        return true;
    }
}
