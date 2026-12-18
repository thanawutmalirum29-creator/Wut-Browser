package dev.wut.cover;

import android.app.Activity;
import android.graphics.Canvas;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Different UID, no permissions. A visible second task must stop the stream. */
public final class Cover extends Activity {
    private void record(String value) {
        try (FileOutputStream out = openFileOutput("result", MODE_PRIVATE)) {
            out.write(value.getBytes(StandardCharsets.US_ASCII));
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        record("starting");
        setContentView(new View(this) {
            boolean reported;
            @Override protected void onDraw(Canvas canvas) {
                canvas.drawColor(0xffff00ff);
                if (reported) return;
                reported = true;
                record("drawn-" + getDisplay().getDisplayId());
                postDelayed(() -> finishAndRemoveTask(), 6000);
            }
            @Override public boolean onTouchEvent(MotionEvent e) {
                record("unexpected-input");
                return true;
            }
        });
    }
}
