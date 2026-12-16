package dev.wut.chartfixture;

import android.app.Activity;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;

/** Standalone synthetic source for the disposable emulator. No permissions, input or storage. */
public final class Chart extends Activity {
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        setContentView(new View(this) {
            final Paint paint = new Paint();
            @Override protected void onDraw(Canvas canvas) {
                canvas.drawColor(Color.rgb(18, 55, 104));
                paint.setColor(Color.rgb(40, 220, 170));
                float x = getWidth() * ((SystemClock.uptimeMillis() % 3000) / 3000f);
                canvas.drawCircle(x, getHeight() / 2f, 45, paint);
                postInvalidateOnAnimation();
            }
        });
    }
}
