package app.shiftplanner.widget;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.text.TextPaint;

/** Colours and text drawing shared by the pictures of the 5 days and Month tabs. */
class Pen {
    /** One set of colours for light mode and one for dark (the rest is in res/values and res/values-night). */
    static final class Palette {
        final boolean dark;
        final int card, ink, muted, pale, detail, sageInk, accent, column, columnToday, holiday, line, now;

        private Palette(boolean dark, int... c) {
            this.dark = dark;
            card = c[0]; ink = c[1]; muted = c[2]; pale = c[3]; detail = c[4]; sageInk = c[5]; accent = c[6];
            column = c[7]; columnToday = c[8]; holiday = c[9]; line = c[10]; now = c[11];
        }

        // Dark mode: shifts are bright bars with dark letters, events dark tints with bright letters.
        private static int lift(int c) {
            float[] hsv = new float[3];
            android.graphics.Color.colorToHSV(c, hsv);
            hsv[1] = Math.min(1, hsv[1] * 1.25f);
            return mix(android.graphics.Color.HSVToColor(hsv), 0xffffffff, .54f);
        }
        int shift(int c) { return dark ? lift(c) : mix(c, 0xfff4f2ee, .34f); }
        int event(int c) { return dark ? mix(c, card, .5f) : mix(c, card, .15f); }
        int edge(int c) { return dark ? lift(c) : mix(c, card, .55f); }
        int title(int c) { return dark ? mix(c, 0xffffffff, .12f) : mix(c, ink, .45f); }
        int onShift() { return dark ? 0xff10151f : ink; }
        int onShiftDetail() { return dark ? 0xff1c2433 : detail; }
    }

    static final Palette LIGHT = new Palette(false, 0xfffbfaf7, 0xff2f3633, 0xff69716c, 0xffa9aea9, 0xff3c4542, 0xff3f6553, 0xff5b8a72,
        0xfff3f1ec, 0xffe7ece5, 0xffe6e2da, 0xffe6e2da, 0xffc0675e);
    static final Palette DARK = new Palette(true, 0xff242b3b, 0xfff4f6fa, 0xffb4bccb, 0xff868fa0, 0xffdfe4ee, 0xffb3ccff, 0xff8ab4f8,
        0xff333c50, 0xff3d4a66, 0xff4f5a74, 0xff495469, 0xffff9d8f);

    static final Typeface PLAIN = Typeface.SANS_SERIF, BOLD = Typeface.create(Typeface.SANS_SERIF, 600, false),
        NARROW = Typeface.create(Typeface.create("sans-serif-condensed", Typeface.NORMAL), 600, false);

    final Canvas c;
    final float dp;
    final Palette pal;
    final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    final TextPaint text = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);

    Pen(Canvas c, float dp, Palette pal) { this.c = c; this.dp = dp; this.pal = pal; }

    // a of colour x, the rest of y
    static int mix(int x, int y, float a) {
        int out = 0xff;
        for (int s = 16; s >= 0; s -= 8) out = out << 8 | Math.round((x >> s & 255) * a + (y >> s & 255) * (1 - a));
        return out;
    }

    void write(String s, float x, float base, float size, int color, boolean bold, Paint.Align align, float max) {
        write(s, x, base, size, color, bold ? BOLD : PLAIN, align, max);
    }

    void write(String s, float x, float base, float size, int color, Typeface face, Paint.Align align, float max) {
        boolean fits = width(s, size, face) <= max;
        text.setColor(color);
        text.setTextAlign(align);
        // Cut rather than "…": in a narrow column every letter counts.
        c.drawText(fits ? s : s.substring(0, Math.max(1, text.breakText(s, true, max, null))), x, base, text);
    }

    float width(String s, float size, Typeface face) {
        text.setTypeface(face);
        text.setTextSize(size * dp);
        return text.measureText(s);
    }

    /**
     * A name in a narrow box, from the top: normal size if it fits, else on two lines if there's room,
     * else smaller and narrower letters. Returns the baseline of the last line.
     */
    float name(String s, float x, float top, float height, int color, float max) {
        float size = 10.5f;
        if (width(s, size, BOLD) > max && height >= 25 * dp) {
            int space = s.lastIndexOf(' ', s.length() - 2);
            while (space > 0 && width(s.substring(0, space), 9, NARROW) > max) space = s.lastIndexOf(' ', space - 1);
            if (space > 0) {
                String one = s.substring(0, space), two = s.substring(space + 1);
                String longer = width(one, size, BOLD) > width(two, size, BOLD) ? one : two; // both lines get its size
                line(one, longer, x, top, 12 * dp, color, max);
                return line(two, longer, x, top + 11 * dp, 12 * dp, color, max);
            }
        }
        return line(s, s, x, top, height, color, max);
    }

    private float line(String s, String fit, float x, float top, float height, int color, float max) {
        float size = 10.5f;
        while (size > 9 && width(fit, size, BOLD) > max) size -= .5f;
        Typeface face = BOLD;
        if (width(fit, size, BOLD) > max) {
            face = NARROW;
            for (size = 10; size > 8.5f && width(fit, size, NARROW) > max; ) size -= .5f;
        }
        float base = top + Math.min(11 * dp, height / 2 + size * .35f * dp);
        write(s, x, base, size, color, face, Paint.Align.LEFT, max);
        return base;
    }
}
