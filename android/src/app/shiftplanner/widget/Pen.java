package app.shiftplanner.widget;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.text.TextPaint;
import android.text.TextUtils;

/** Colours and text drawing shared by the pictures of the 5 days and Month tabs. */
class Pen {
    static final int INK = 0xff2f3633, MUTED = 0xff69716c, SURFACE = 0xfffbfaf7, BG = 0xfff4f2ee, SAGE_INK = 0xff3f6553, ACCENT = 0xff5b8a72;
    static final Typeface BOLD = Typeface.create(Typeface.SANS_SERIF, 600, false);

    final Canvas c;
    final float dp;
    final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    final TextPaint text = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);

    Pen(Canvas c, float dp) { this.c = c; this.dp = dp; }

    // a of colour x, the rest of y
    static int mix(int x, int y, float a) {
        int out = 0xff;
        for (int s = 16; s >= 0; s -= 8) out = out << 8 | Math.round((x >> s & 255) * a + (y >> s & 255) * (1 - a));
        return out;
    }

    void write(String s, float x, float base, float size, int color, boolean bold, Paint.Align align, float max) {
        text.setTypeface(bold ? BOLD : Typeface.SANS_SERIF);
        text.setTextSize(size * dp);
        text.setColor(color);
        text.setTextAlign(align);
        // Cut rather than "…": in a narrow column every letter counts.
        CharSequence t = s;
        if (text.measureText(s) > max) {
            int n = Math.max(1, text.breakText(s, true, max, null));
            t = TextUtils.substring(s, 0, n);
        }
        c.drawText(t.toString(), x, base, text);
    }
}
