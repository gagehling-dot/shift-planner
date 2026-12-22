package app.shiftplanner.widget;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.text.TextPaint;
import android.text.TextUtils;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Draws the five day columns as one picture (widgets can't have views of their own). */
final class DayGrid {
    static final int DAYS = 5;
    private static final int FROM = 6 * 60, TO = 24 * 60; // hours shown
    private static final int INK = 0xff2f3633, MUTED = 0xff69716c, SURFACE = 0xfffbfaf7, BG = 0xfff4f2ee;
    private static final int COLUMN = 0xfff3f1ec, COLUMN_TODAY = 0xffe7ece5, LINE = 0xffe6e2da, SAGE_INK = 0xff3f6553, NOW = 0xffc0675e;
    private static final DateTimeFormatter WD = DateTimeFormatter.ofPattern("EEE", Locale.UK);
    private static final Typeface BOLD = Typeface.create(Typeface.SANS_SERIF, 600, false);

    private final Canvas c;
    private final float dp;
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TextPaint text = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);

    private DayGrid(Canvas c, float dp) { this.c = c; this.dp = dp; }

    static Bitmap draw(PlannerData data, LocalDate from, long now, int w, int h, float dp) {
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        new DayGrid(new Canvas(bmp), dp).paint(data, from, now, w, h);
        return bmp;
    }

    private void paint(PlannerData data, LocalDate from, long now, int w, int h) {
        LocalDate today = java.time.Instant.ofEpochMilli(now).atZone(data.zone).toLocalDate();
        float left = 18 * dp, gap = 4 * dp, col = (w - left - gap * (DAYS - 1)) / DAYS;
        boolean labels = false;
        for (int n = 0; n < DAYS; n++) labels |= !data.dayLabel(from.plusDays(n)).isEmpty();
        float top = (labels ? 47 : 34) * dp, bottom = h - 18 * dp;

        for (int hour = 9; hour < 24; hour += 3) write(String.valueOf(hour), left - 5 * dp, y(hour * 60, top, bottom) + 3.4f * dp, 9.5f, MUTED, false, Paint.Align.RIGHT, 99 * dp);

        for (int n = 0; n < DAYS; n++) {
            LocalDate d = from.plusDays(n);
            boolean isToday = d.equals(today);
            float x = left + n * (col + gap), mid = x + col / 2;
            write(WD.format(d), mid, 10 * dp, 10.5f, isToday ? SAGE_INK : MUTED, isToday, Paint.Align.CENTER, col);
            write(String.valueOf(d.getDayOfMonth()), mid, 26 * dp, 14.5f, isToday ? SAGE_INK : INK, true, Paint.Align.CENTER, col);
            String label = data.dayLabel(d);
            if (!label.isEmpty()) write(label, mid, 41 * dp, 9.5f, MUTED, false, Paint.Align.CENTER, col);

            RectF box = new RectF(x, top, x + col, bottom);
            c.save();
            Path clip = new Path();
            clip.addRoundRect(box, 8 * dp, 8 * dp, Path.Direction.CW);
            fill.setColor(isToday ? COLUMN_TODAY : COLUMN);
            c.drawPath(clip, fill);
            c.clipPath(clip);
            fill.setColor(LINE);
            for (int m : new int[] { 12 * 60, 18 * 60 }) c.drawRect(x, y(m, top, bottom), x + col, y(m, top, bottom) + dp, fill);
            items(data, d, x, col, top, bottom);
            if (isToday) {
                int m = data.minuteOn(d, now);
                if (m >= FROM) {
                    float ny = y(m, top, bottom);
                    fill.setColor(NOW);
                    c.drawRect(x, ny - dp, x + col, ny + dp, fill);
                    c.drawCircle(x + 3 * dp, ny, 3 * dp, fill);
                }
            }
            c.restore();
            write(PlannerData.hours(data.free(d)), mid, h - 4 * dp, 11, SAGE_INK, true, Paint.Align.CENTER, col);
        }
    }

    private static float y(int minute, float top, float bottom) {
        return top + (bottom - top) * (minute - FROM) / (TO - FROM);
    }

    private static final class Placed { PlannerData.Item item; int start, end, lane, lanes; }

    private void items(PlannerData data, LocalDate d, float x, float col, float top, float bottom) {
        List<Placed> all = new ArrayList<>(), group = new ArrayList<>();
        int groupEnd = -1;
        for (PlannerData.Item i : data.on(d)) {
            Placed p = new Placed();
            p.item = i;
            p.start = Math.max(data.minuteOn(d, i.begin), FROM);
            p.end = data.minuteOn(d, i.end);
            if (p.end <= FROM) continue; // over before the hours shown
            p.end = Math.max(p.end, p.start + 15);
            if (p.start >= groupEnd) { lanes(group); group = new ArrayList<>(); }
            groupEnd = Math.max(groupEnd, p.end);
            group.add(p);
            all.add(p);
        }
        lanes(group);
        for (Placed p : all) {
            float lw = (col - 2 * dp) / p.lanes, lx = x + dp + p.lane * lw;
            float a = y(p.start, top, bottom), b = Math.min(Math.max(y(p.end, top, bottom), a + 5 * dp), bottom);
            boolean before = data.millis(d, 0) > p.item.begin, after = p.item.end > data.millis(d.plusDays(1), 0);
            RectF r = new RectF(lx, a + .5f * dp, lx + lw - (p.lane < p.lanes - 1 ? dp : 0), b - .5f * dp);
            float rt = before ? 0 : 6 * dp, rb = after ? 0 : 6 * dp;
            Path shape = new Path();
            shape.addRoundRect(r, new float[] { rt, rt, rt, rt, rb, rb, rb, rb }, Path.Direction.CW);
            int col1 = p.item.color;
            c.save();
            c.clipPath(shape);
            c.drawColor(p.item.shift ? mix(col1, BG, .34f) : mix(col1, SURFACE, .15f));
            if (!p.item.shift) { fill.setColor(mix(col1, SURFACE, .55f)); c.drawRect(r.left, r.top, r.left + 2.5f * dp, r.bottom, fill); }
            float tx = r.left + (p.item.shift ? 4 : 5.5f) * dp, tw = r.right - tx - dp;
            if (r.height() >= 10 * dp && tw > 12 * dp) {
                float base = r.top + Math.min(11 * dp, r.height() / 2 + 3.6f * dp);
                String name = shortName(p.item);
                int ink = p.item.shift ? INK : mix(col1, INK, .45f);
                // A long name goes on a second line if there's room, split at a space.
                text.setTypeface(BOLD);
                text.setTextSize(10.5f * dp);
                int cut = r.height() >= 36 * dp && text.measureText(name) > tw ? name.lastIndexOf(' ', text.breakText(name, true, tw, null)) : -1;
                if (cut > 0) {
                    write(name.substring(0, cut), tx, base, 10.5f, ink, true, Paint.Align.LEFT, tw);
                    base += 11.5f * dp;
                    name = name.substring(cut + 1);
                }
                write(name, tx, base, 10.5f, ink, true, Paint.Align.LEFT, tw);
                String when = before ? "to " + clock(data.minuteOn(d, p.item.end)) : after ? "from " + clock(p.start)
                    : clock(data.minuteOn(d, p.item.begin)) + "–" + clock(data.minuteOn(d, p.item.end));
                if (r.height() >= 24 * dp) write(when, tx, base + 11 * dp, 9.5f, 0xff3c4542, false, Paint.Align.LEFT, tw);
            }
            c.restore();
        }
    }

    // Side by side when plans overlap.
    private static void lanes(List<Placed> group) {
        List<Integer> ends = new ArrayList<>();
        for (Placed p : group) {
            int lane = 0;
            while (lane < ends.size() && ends.get(lane) > p.start) lane++;
            if (lane == ends.size()) ends.add(p.end); else ends.set(lane, p.end);
            p.lane = lane;
        }
        for (Placed p : group) p.lanes = ends.size();
    }

    // "Nachtdienst" → "Nacht": the columns are narrow.
    private static String shortName(PlannerData.Item i) {
        return i.shift && i.title.length() > 8 && i.title.endsWith("dienst") ? i.title.substring(0, i.title.length() - 6) : i.title;
    }

    private static String clock(int m) {
        return m % 60 == 0 ? String.format(Locale.UK, "%02d", m / 60) : String.format(Locale.UK, "%d:%02d", m / 60, m % 60);
    }

    // a of colour x, the rest of y
    private static int mix(int x, int y, float a) {
        int out = 0xff;
        for (int s = 16; s >= 0; s -= 8) out = out << 8 | Math.round((x >> s & 255) * a + (y >> s & 255) * (1 - a));
        return out;
    }

    private void write(String s, float x, float base, float size, int color, boolean bold, Paint.Align align, float max) {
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
