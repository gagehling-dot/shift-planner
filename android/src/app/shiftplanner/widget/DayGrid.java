package app.shiftplanner.widget;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Draws the five day columns as one picture (widgets can't have views of their own). */
final class DayGrid extends Pen {
    static final int DAYS = 5, LEFT = 18; // LEFT: room for the hours
    private static final int FROM = 6 * 60, TO = 24 * 60; // hours shown
    private static final DateTimeFormatter WD = DateTimeFormatter.ofPattern("EEE", Locale.UK);

    private DayGrid(Canvas c, float dp, Palette pal) { super(c, dp, pal); }

    static Bitmap draw(PlannerData data, LocalDate from, long now, int w, int h, float dp, Palette pal) {
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        new DayGrid(new Canvas(bmp), dp, pal).paint(data, from, now, w, h);
        return bmp;
    }

    private void paint(PlannerData data, LocalDate from, long now, int w, int h) {
        LocalDate today = java.time.Instant.ofEpochMilli(now).atZone(data.zone).toLocalDate();
        float left = LEFT * dp, gap = 4 * dp, col = (w - left - gap * (DAYS - 1)) / DAYS;
        boolean labels = false;
        for (int n = 0; n < DAYS; n++) labels |= !data.dayLabel(from.plusDays(n)).isEmpty();
        float top = (labels ? 47 : 34) * dp, bottom = h - 18 * dp;

        for (int hour = 9; hour < 24; hour += 3) write(String.valueOf(hour), left - 5 * dp, y(hour * 60, top, bottom) + 3.4f * dp, 9.5f, pal.muted, false, Paint.Align.RIGHT, 99 * dp);

        for (int n = 0; n < DAYS; n++) {
            LocalDate d = from.plusDays(n);
            boolean isToday = d.equals(today);
            float x = left + n * (col + gap), mid = x + col / 2;
            write(WD.format(d), mid, 10 * dp, 10.5f, isToday ? pal.sageInk : pal.muted, isToday, Paint.Align.CENTER, col);
            write(String.valueOf(d.getDayOfMonth()), mid, 26 * dp, 14.5f, isToday ? pal.sageInk : pal.ink, true, Paint.Align.CENTER, col);
            String label = data.dayLabel(d);
            if (!label.isEmpty()) write(label, mid, 41 * dp, 9.5f, pal.muted, false, Paint.Align.CENTER, col);

            RectF box = new RectF(x, top, x + col, bottom);
            c.save();
            Path clip = new Path();
            clip.addRoundRect(box, 8 * dp, 8 * dp, Path.Direction.CW);
            fill.setColor(isToday ? pal.columnToday : pal.column);
            c.drawPath(clip, fill);
            c.clipPath(clip);
            fill.setColor(pal.line);
            for (int m : new int[] { 12 * 60, 18 * 60 }) c.drawRect(x, y(m, top, bottom), x + col, y(m, top, bottom) + dp, fill);
            items(data, d, x, col, top, bottom);
            if (isToday) {
                int m = data.minuteOn(d, now);
                if (m >= FROM) {
                    float ny = y(m, top, bottom);
                    fill.setColor(pal.now);
                    c.drawRect(x, ny - dp, x + col, ny + dp, fill);
                    c.drawCircle(x + 3 * dp, ny, 3 * dp, fill);
                }
            }
            c.restore();
            write(PlannerData.hours(data.free(d)), mid, h - 4 * dp, 11, pal.sageInk, true, Paint.Align.CENTER, col);
        }
    }

    private static float y(int minute, float top, float bottom) {
        return top + (bottom - top) * (minute - FROM) / (TO - FROM);
    }

    private static final class Placed { PlannerData.Item item; int start, end, lane, lanes; float top, bottom; }

    // Shifts fill the column; events lie on top of them, so neither gets squeezed.
    private void items(PlannerData data, LocalDate d, float x, float col, float top, float bottom) {
        List<Placed> shifts = place(data, d, true, top, bottom), events = place(data, d, false, top, bottom);
        for (Placed p : shifts) {
            float lw = (col - 2 * dp) / p.lanes, left = x + dp + p.lane * lw;
            RectF r = box(data, d, p, left, left + lw - (p.lane < p.lanes - 1 ? dp : 0), pal.shift(p.item.color));
            // The name goes in the first part that no event covers.
            float from = r.top, to = r.bottom;
            for (Placed e : events) {
                if (e.bottom <= from || e.top >= r.bottom) continue;
                if (e.top - from >= 12 * dp) { to = e.top; break; }
                from = e.bottom + dp;
            }
            label(data, d, p, r.left + 4 * dp, from, Math.max(to, from), r.right - r.left - 5 * dp, pal.onShift());
        }
        for (Placed p : events) {
            boolean over = shifts.stream().anyMatch(s -> s.top < p.bottom && s.bottom > p.top);
            float start = x + (over ? 4 : 1) * dp, lw = (x + col - dp - start) / p.lanes, left = start + p.lane * lw;
            float right = left + lw - (p.lane < p.lanes - 1 ? dp : 0);
            if (over) { // a thin rim keeps it apart from the shift underneath
                fill.setColor(pal.card);
                c.drawRoundRect(new RectF(left - dp, p.top - dp, right + dp, p.bottom + dp), 6 * dp, 6 * dp, fill);
            }
            RectF r = box(data, d, p, left, right, pal.event(p.item.color));
            label(data, d, p, r.left + 5 * dp, r.top, r.bottom, r.right - r.left - 5.5f * dp, pal.title(p.item.color));
        }
    }

    private List<Placed> place(PlannerData data, LocalDate d, boolean shifts, float top, float bottom) {
        List<Placed> all = new ArrayList<>(), group = new ArrayList<>();
        int least = shifts ? 15 : (int) Math.ceil(12 * dp * (TO - FROM) / (bottom - top)); // an event is always tall enough for its name
        int groupEnd = -1;
        for (PlannerData.Item i : data.on(d)) {
            if (i.shift != shifts || data.minuteOn(d, i.end) <= FROM) continue; // over before the hours shown
            Placed p = new Placed();
            p.item = i;
            p.start = Math.min(Math.max(data.minuteOn(d, i.begin), FROM), TO - least);
            p.end = Math.max(data.minuteOn(d, i.end), p.start + least);
            p.top = y(p.start, top, bottom) + .5f * dp;
            p.bottom = y(p.end, top, bottom) - .5f * dp;
            if (p.start >= groupEnd) { lanes(group); group = new ArrayList<>(); }
            groupEnd = Math.max(groupEnd, p.end);
            group.add(p);
            all.add(p);
        }
        lanes(group);
        return all;
    }

    private static boolean before(PlannerData data, LocalDate d, Placed p) { return p.item.begin < data.millis(d, 0); }
    private static boolean after(PlannerData data, LocalDate d, Placed p) { return p.item.end > data.millis(d.plusDays(1), 0); }

    private RectF box(PlannerData data, LocalDate d, Placed p, float left, float right, int color) {
        RectF r = new RectF(left, p.top, right, p.bottom);
        float rt = before(data, d, p) ? 0 : 5 * dp, rb = after(data, d, p) ? 0 : 5 * dp;
        Path shape = new Path();
        shape.addRoundRect(r, new float[] { rt, rt, rt, rt, rb, rb, rb, rb }, Path.Direction.CW);
        c.save();
        c.clipPath(shape);
        c.drawColor(color);
        if (!p.item.shift) { fill.setColor(pal.edge(p.item.color)); c.drawRect(r.left, r.top, r.left + 2.5f * dp, r.bottom, fill); }
        c.restore();
        return r;
    }

    private void label(PlannerData data, LocalDate d, Placed p, float x, float top, float bottom, float max, int color) {
        if (bottom - top < 9 * dp || max < 10 * dp) return;
        float base = name(shortName(p.item), x, top, bottom - top, color, max);
        if (bottom - base < 12.5f * dp) return;
        String when = before(data, d, p) ? "to " + clock(data.minuteOn(d, p.item.end)) : after(data, d, p) ? "from " + clock(data.minuteOn(d, p.item.begin))
            : clock(data.minuteOn(d, p.item.begin)) + "–" + clock(data.minuteOn(d, p.item.end));
        write(when, x, base + 11 * dp, width(when, 9.5f, PLAIN) > max ? 8.5f : 9.5f, p.item.shift ? pal.onShiftDetail() : pal.detail, PLAIN, Paint.Align.LEFT, max);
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
}
