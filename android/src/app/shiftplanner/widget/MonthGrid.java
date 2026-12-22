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

    static Bitmap draw(PlannerData data, YearMonth month, LocalDate today, int w, int h, float dp, Palette pal) {
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        new MonthGrid(new Canvas(bmp), dp, pal).paint(data, month, today, w, h);
        return bmp;
    }

    static final int TOP = 38, GAP = 3; // above the weeks: month name and weekdays

    /** Where each week starts (one more at the end) and how tall it is; also used for the tap areas. */
    static float[][] weeks(PlannerData data, YearMonth month, int h, float dp) {
        LocalDate first = firstCell(month);
        int rows = (int) ((lastCell(month).toEpochDay() - first.toEpochDay() + 1) / 7);
        float gap = GAP * dp, room = h - TOP * dp - dp - (rows - 1) * gap, spare = room;
        float[] tall = heights(data, month, first, rows, room, dp), tops = new float[rows + 1];
        for (float t : tall) spare -= t;
        // A little room left over goes between the weeks.
        float between = gap + Math.max(0, Math.min(spare / (rows - 1), 3 * dp));
        tops[0] = TOP * dp;
        for (int k = 0; k < rows; k++) tops[k + 1] = tops[k] + tall[k] + between;
        return new float[][] { tops, tall };
    }

    private void paint(PlannerData data, YearMonth month, LocalDate today, int w, int h) {
        LocalDate first = firstCell(month), last = lastCell(month);
        float gap = GAP * dp, cw = (w - 6 * gap - 2 * dp) / 7;
        float[][] weeks = weeks(data, month, h, dp);
        float[] tops = weeks[0], tall = weeks[1];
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
    }

    // Weeks are a bit lower than an even share of the room, so days don't look empty;
    // a week in which a day has two shifts is taller.
    private static final int ONE = 33, TWO = 48;
    private static float[] heights(PlannerData data, YearMonth month, LocalDate first, int rows, float room, float dp) {
        boolean[] two = new boolean[rows];
        int twos = 0;
        for (int k = 0; k < rows; k++) {
            for (int n = 0; n < 7; n++) {
                LocalDate d = first.plusDays(k * 7L + n);
                long a = data.millis(d, 0);
                if (YearMonth.from(d).equals(month) && !data.allDay("🌴 Urlaub", d) && data.on(d).stream().filter(i -> i.shift && i.begin >= a).count() > 1) two[k] = true;
            }
            if (two[k]) twos++;
        }
        float[] out = new float[rows];
        float low = Math.min(room / rows * .9f, 54 * dp), high = Math.max(low * 1.15f, TWO * dp);
        if (twos < rows) low = Math.min(low, (room - twos * high) / (rows - twos));
        boolean even = low < ONE * dp || twos * high > room; // a flat widget: all weeks the same
        for (int k = 0; k < rows; k++) out[k] = even ? room / rows : two[k] ? high : low;
        return out;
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
