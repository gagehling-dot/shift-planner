package app.shiftplanner.widget;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Draws the Month tab: a roster with shift codes, Urlaub, home office and dots for other plans. */
final class MonthGrid extends Pen {
    private static final int URLAUB = 0xff14b8a6;

    private MonthGrid(Canvas c, float dp, Palette pal) { super(c, dp, pal); }

    static LocalDate firstCell(YearMonth m) { return m.atDay(1).minusDays(m.atDay(1).getDayOfWeek().getValue() - 1); }
    static LocalDate lastCell(YearMonth m) { return m.atEndOfMonth().plusDays(7 - m.atEndOfMonth().getDayOfWeek().getValue()); }

    static Bitmap draw(PlannerData data, YearMonth month, LocalDate today, int w, int h, long now, float dp, Palette pal) {
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        new MonthGrid(new Canvas(bmp), dp, pal).paint(data, month, today, w, h, now);
        return bmp;
    }

    private void paint(PlannerData data, YearMonth month, LocalDate today, int w, int h, long now) {
        LocalDate first = firstCell(month), last = lastCell(month);
        int rows = (int) ((last.toEpochDay() - first.toEpochDay() + 1) / 7);
        float gap = 3 * dp, top = 38 * dp, cw = (w - 6 * gap - 2 * dp) / 7;
        List<PlannerData.Item> plans = plans(data, month, now);
        float[] tall = heights(data, month, first, rows, h - top - dp - (rows - 1) * gap, plans.size());
        float[] tops = new float[rows + 1];
        tops[0] = top;
        for (int k = 0; k < rows; k++) tops[k + 1] = tops[k] + tall[k] + gap;
        String title = DateTimeFormatter.ofPattern(month.getYear() == today.getYear() ? "MMMM" : "MMMM yyyy", Locale.UK).format(month);
        write(title, 2 * dp, 14 * dp, 14, pal.ink, true, Paint.Align.LEFT, w);
        for (int n = 0; n < 7; n++) write("MTWTFSS".substring(n, n + 1), dp + n * (cw + gap) + cw / 2, 32 * dp, 10, pal.muted, false, Paint.Align.CENTER, cw);

        for (LocalDate d = first; !d.isAfter(last); d = d.plusDays(1)) {
            int n = (int) (d.toEpochDay() - first.toEpochDay());
            float x = dp + n % 7 * (cw + gap), y = tops[n / 7], ch = tall[n / 7];
            if (!YearMonth.from(d).equals(month)) {
                write(String.valueOf(d.getDayOfMonth()), x + 4 * dp, y + 12 * dp, 10.5f, pal.pale, false, Paint.Align.LEFT, cw);
                continue;
            }
            RectF box = new RectF(x, y, x + cw, y + ch);
            fill.setColor(data.holidays.contains(d.toString()) ? pal.holiday : pal.column);
            c.drawRoundRect(box, 7 * dp, 7 * dp, fill);
            boolean isToday = d.equals(today);
            if (isToday) {
                fill.setStyle(Paint.Style.STROKE);
                fill.setStrokeWidth(2 * dp);
                fill.setColor(pal.accent);
                c.drawRoundRect(box, 7 * dp, 7 * dp, fill);
                fill.setStyle(Paint.Style.FILL);
            }
            write(String.valueOf(d.getDayOfMonth()), x + 4 * dp, y + 12 * dp, 10.5f, isToday ? pal.sageInk : pal.ink, isToday, Paint.Align.LEFT, cw);

            // Only what starts on this day: a night shift belongs to its first day.
            List<PlannerData.Item> shifts = new ArrayList<>();
            List<Integer> dots = new ArrayList<>();
            long a = data.millis(d, 0);
            boolean urlaub = data.allDay("🌴 Urlaub", d), home = data.allDay("🏠 Home office", d);
            for (PlannerData.Item i : data.on(d)) {
                if (i.begin < a) continue;
                if (i.shift) shifts.add(i); else if (dots.size() < (cw < 42 * dp ? 2 : 3) - (home ? 1 : 0)) dots.add(i.color);
            }
            for (int k = 0; k < dots.size(); k++) {
                fill.setColor(pal.dark ? mix(dots.get(k), 0xffffffff, .75f) : mix(dots.get(k), pal.card, .85f));
                c.drawCircle(x + cw - 6 * dp - (dots.size() - 1 - k) * 6.5f * dp, y + 8.5f * dp, 2.6f * dp, fill);
            }
            // Home office: a small house next to the date.
            if (home) write("🏠", x + 5 * dp + width(String.valueOf(d.getDayOfMonth()), 10.5f, isToday ? BOLD : PLAIN), y + 12 * dp, 9, pal.ink, false, Paint.Align.LEFT, cw);
            float left = x + 2 * dp, right = x + cw - 2 * dp, low = y + ch - 2 * dp, one = 14 * dp;
            // Two shifts: one above the other, the earlier on top; a bit flatter if the cell is low.
            float two = Math.min(one, (ch - 17 * dp) / 2);
            boolean stacked = shifts.size() > 1 && !urlaub && two >= 9 * dp;
            if (urlaub) chip("🌴", URLAUB, left, right, low - one, one);
            else if (stacked) {
                chip(data.code(shifts.get(0)), shifts.get(0).color, left, right, low - 2 * two - dp, two);
                chip(data.code(shifts.get(1)), shifts.get(1).color, left, right, low - two, two);
            } else if (shifts.size() > 1) { // no room for two rows
                float mid = x + cw / 2;
                chip(data.code(shifts.get(0)), shifts.get(0).color, left, mid - dp / 2, low - one, one);
                chip(data.code(shifts.get(1)), shifts.get(1).color, mid + dp / 2, right, low - one, one);
            } else if (!shifts.isEmpty()) chip(data.code(shifts.get(0)), shifts.get(0).color, left, right, low - one, one);
        }
        list(data, plans, tops[rows] + 4 * dp, w, h);
    }

    // Weeks are only as tall as they need to be: one row of codes, or two if a day has two shifts.
    // What's left shows the next plans (LINE each); anything beyond that makes the weeks a little taller.
    private static final int ONE = 33, TWO = 48, LINE = 17, LINES = 4;
    private float[] heights(PlannerData data, YearMonth month, LocalDate first, int rows, float room, int plans) {
        float[] out = new float[rows];
        float sum = 0;
        for (int k = 0; k < rows; k++) {
            out[k] = ONE * dp;
            for (int n = 0; n < 7; n++) {
                LocalDate d = first.plusDays(k * 7L + n);
                long a = data.millis(d, 0);
                if (YearMonth.from(d).equals(month) && !data.allDay("🌴 Urlaub", d) && data.on(d).stream().filter(i -> i.shift && i.begin >= a).count() > 1) out[k] = TWO * dp;
            }
            sum += out[k];
        }
        float left = room - sum;
        if (left < 0) { // a flat widget: all weeks the same, as tall as they can be
            java.util.Arrays.fill(out, room / rows);
            return out;
        }
        int lines = Math.min(Math.min(plans, LINES), (int) ((left - 6 * dp) / (LINE * dp)));
        if (lines > 0) left -= lines * LINE * dp + 6 * dp;
        for (int k = 0; k < rows; k++) out[k] += Math.min(left / rows, 10 * dp);
        return out;
    }

    // Still to come in this month, without normal days.
    private static List<PlannerData.Item> plans(PlannerData data, YearMonth month, long now) {
        long a = Math.max(now, data.millis(month.atDay(1), 0)), b = data.millis(month.atEndOfMonth().plusDays(1), 0);
        List<PlannerData.Item> out = new ArrayList<>();
        for (PlannerData.Item i : data.items) if (!i.allDay && !i.normal && i.begin >= a && i.begin < b) out.add(i);
        return out;
    }

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE d", Locale.UK), HM = DateTimeFormatter.ofPattern("HH:mm");
    private void list(PlannerData data, List<PlannerData.Item> plans, float y, int w, int h) {
        for (int k = 0; k < Math.min(plans.size(), LINES) && y + LINE * dp <= h + dp; k++, y += LINE * dp) {
            PlannerData.Item i = plans.get(k);
            var t = java.time.Instant.ofEpochMilli(i.begin).atZone(data.zone);
            fill.setColor(pal.edge(i.color));
            c.drawRoundRect(new RectF(3 * dp, y + 2.5f * dp, 6 * dp, y + LINE * dp - 2.5f * dp), 1.5f * dp, 1.5f * dp, fill);
            float base = y + 12.2f * dp;
            write(DAY.format(t), 11 * dp, base, 11, pal.muted, false, Paint.Align.LEFT, 44 * dp);
            write(HM.format(t), 54 * dp, base, 11, pal.muted, false, Paint.Align.LEFT, 36 * dp);
            write(i.title, 90 * dp, base, 11.5f, pal.ink, true, Paint.Align.LEFT, w - 92 * dp);
        }
    }

    private void chip(String s, int color, float left, float right, float top, float height) {
        fill.setColor(pal.shift(color));
        c.drawRoundRect(new RectF(left, top, right, top + height), 4.5f * dp, 4.5f * dp, fill);
        float size = Math.min(10, height / dp * .75f);
        write(s, (left + right) / 2, top + height / 2 + size * .36f * dp, size, pal.onShift(), true, Paint.Align.CENTER, right - left);
    }

    /** The month in words, for screen readers. */
    static String spoken(PlannerData data, YearMonth m) {
        StringBuilder s = new StringBuilder(DateTimeFormatter.ofPattern("MMMM yyyy", Locale.UK).format(m)).append(". ");
        for (LocalDate d = m.atDay(1); YearMonth.from(d).equals(m); d = d.plusDays(1)) {
            long a = data.millis(d, 0);
            for (PlannerData.Item i : data.on(d)) if (i.shift && i.begin >= a) s.append(d.getDayOfMonth()).append(": ").append(i.title).append(". ");
        }
        return s.toString();
    }
}
