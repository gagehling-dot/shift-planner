package app.shiftplanner.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Bundle;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** The home-screen widget: three tabs (Next, 5 days, Month), with ‹ › to look further. */
public class PlannerWidget extends AppWidgetProvider {
    private static final String MOVE = "app.shiftplanner.widget.MOVE", TICK = "app.shiftplanner.widget.TICK", TAB = "app.shiftplanner.widget.TAB", NOTHING = "app.shiftplanner.widget.NOTHING";
    private static final int NEXT = 0, FIVE = 1, MONTH = 2;
    private static final int[] TABS = { R.id.tab_next, R.id.tab_days, R.id.tab_month };
    private static final int[] QUIET = { R.id.summary, R.id.tabs, R.id.footer, R.id.guard_top, R.id.guard_bottom }; // taps here do nothing
    private static final String[] NAMES = { "Next", "5 days", "Month" };
    private static final long EVERY = 5 * 60_000;
    private static final int BACK = 21, AHEAD = 170; // the calendar holds 4 weeks back to 6 months ahead

    @Override public void onReceive(Context c, Intent in) {
        String a = in.getAction();
        if (MOVE.equals(a)) {
            int id = in.getIntExtra("id", 0), by = in.getIntExtra("by", 0);
            SharedPreferences p = prefs(c);
            LocalDate today = LocalDate.now();
            boolean month = p.getInt("tab" + id, FIVE) == MONTH;
            int next = by == 0 ? 0 : Math.max(month ? 0 : -BACK, Math.min(month ? 5 : AHEAD, offset(p, id, today) + by));
            p.edit().putInt("offset" + id, next).putString("day" + id, today.toString()).apply();
            work(() -> { show(c, AppWidgetManager.getInstance(c), id); PlannerData.askGoogle(c); });
        } else if (TAB.equals(a)) {
            int id = in.getIntExtra("id", 0);
            // Remembered for good; each tab starts at today again.
            prefs(c).edit().putInt("tab" + id, in.getIntExtra("tab", FIVE)).putInt("offset" + id, 0).apply();
            work(() -> { show(c, AppWidgetManager.getInstance(c), id); PlannerData.askGoogle(c); });
        } else if (TICK.equals(a)) {
            work(() -> { showAll(c); PlannerData.askGoogle(c); });
        } else super.onReceive(c, in);
    }

    // Reading the calendar and drawing happen off the main thread.
    private void work(Runnable r) {
        PendingResult done = goAsync();
        new Thread(() -> { try { r.run(); } finally { if (done != null) done.finish(); } }).start();
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        keepFresh(c);
        work(() -> { for (int id : ids) show(c, m, id); PlannerData.askGoogle(c); });
    }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { work(() -> show(c, m, id)); }
    @Override public void onDeleted(Context c, int[] ids) {
        SharedPreferences.Editor e = prefs(c).edit();
        for (int id : ids) e.remove("offset" + id).remove("day" + id).remove("tab" + id);
        e.apply();
    }
    @Override public void onDisabled(Context c) {
        c.getSystemService(AlarmManager.class).cancel(tick(c));
        CalendarWatch.stop(c);
    }

    private static PendingIntent tick(Context c) {
        return PendingIntent.getBroadcast(c, 1, new Intent(c, PlannerWidget.class).setAction(TICK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // About every 5 minutes, only while the phone is awake (or as soon as it wakes up): redraw and ask Google for changes.
    // Also redraw soon after the phone's calendar changes.
    static void keepFresh(Context c) {
        c.getSystemService(AlarmManager.class).setInexactRepeating(AlarmManager.RTC, System.currentTimeMillis() + 60_000, EVERY, tick(c));
        CalendarWatch.start(c);
    }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("widget", Context.MODE_PRIVATE); }

    // A new day starts again at today.
    private static int offset(SharedPreferences p, int id, LocalDate today) {
        return today.toString().equals(p.getString("day" + id, "")) ? p.getInt("offset" + id, 0) : 0;
    }

    static void showAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, PlannerWidget.class))) show(c, m, id);
    }

    static void show(Context c, AppWidgetManager m, int id) {
        long now = System.currentTimeMillis();
        LocalDate today = LocalDate.now();
        int tab = prefs(c).getInt("tab" + id, FIVE), off = offset(prefs(c), id, today);
        LocalDate from = today.plusDays(tab == FIVE ? off : 0);
        YearMonth month = YearMonth.from(today).plusMonths(tab == MONTH ? off : 0);
        LocalDate a = from.isBefore(today) ? from : today, b = from.plusDays(DayGrid.DAYS);
        if (tab == MONTH) {
            if (month.atDay(1).isBefore(a)) a = month.atDay(1);
            b = month.atEndOfMonth();
        }
        if (b.isBefore(today.plusDays(60))) b = today.plusDays(60); // always enough to find the next shift
        PlannerData data = PlannerData.load(c, a.minusDays(1), b);

        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        boolean ok = data.problem == null;
        RemoteViews.RemoteCollectionItems rows = ok && tab == NEXT ? NextList.rows(c, data, today, now) : null;
        boolean empty = ok && tab == NEXT && rows == null;
        visible(v, R.id.message, !ok || empty);
        visible(v, R.id.next, rows != null);
        visible(v, R.id.grid, ok && tab != NEXT);
        visible(v, R.id.tabs, ok);
        visible(v, R.id.footer, ok && tab != NEXT);
        visible(v, R.id.zones, ok && tab != NEXT);
        visible(v, R.id.guard_top, ok && tab != NEXT);
        visible(v, R.id.guard_bottom, ok && tab != NEXT);
        visible(v, R.id.bottom_space, !ok || tab == NEXT);
        visible(v, R.id.today, off != 0);
        if (ok) {
            v.setTextViewText(R.id.summary, summary(data, today, now));
            for (int t = 0; t < TABS.length; t++) {
                SpannableStringBuilder name = new SpannableStringBuilder(NAMES[t]);
                if (t == tab) name.setSpan(new StyleSpan(Typeface.BOLD), 0, name.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                v.setTextViewText(TABS[t], name);
                v.setColor(TABS[t], "setTextColor", t == tab ? R.color.ink : R.color.muted);
                v.setInt(TABS[t], "setBackgroundResource", t == tab ? R.drawable.tab_on : R.drawable.tab_off);
                v.setContentDescription(TABS[t], NAMES[t] + (t == tab ? ", selected" : ""));
                Intent go = new Intent(c, PlannerWidget.class).setAction(TAB).setData(Uri.parse("tab:" + id + "/" + t)).putExtra("id", id).putExtra("tab", t);
                v.setOnClickPendingIntent(TABS[t], PendingIntent.getBroadcast(c, 0, go, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            }
            v.setOnClickPendingIntent(android.R.id.background, OpenDay.link(c, "today"));
            PendingIntent nothing = PendingIntent.getBroadcast(c, 4, new Intent(c, PlannerWidget.class).setAction(NOTHING), PendingIntent.FLAG_IMMUTABLE);
            for (int view : QUIET) v.setOnClickPendingIntent(view, nothing);
            if (empty) v.setTextViewText(R.id.message, "Nothing planned in the next 30 days");
            if (rows != null) {
                v.setRemoteAdapter(R.id.next, rows);
                v.setPendingIntentTemplate(R.id.next, OpenDay.forList(c));
            }
            if (tab != NEXT) picture(c, m, id, v, data, tab, from, month, today, now);
        } else {
            v.setTextViewText(R.id.summary, "");
            v.setTextViewText(R.id.message, data.problem);
            PendingIntent setup = PendingIntent.getActivity(c, 3, new Intent(c, SetupActivity.class), PendingIntent.FLAG_IMMUTABLE);
            v.setOnClickPendingIntent(android.R.id.background, setup);
            v.setOnClickPendingIntent(R.id.summary, setup);
        }
        m.updateAppWidget(id, v);
    }

    private static void visible(RemoteViews v, int view, boolean on) { v.setViewVisibility(view, on ? View.VISIBLE : View.GONE); }

    private static void picture(Context c, AppWidgetManager m, int id, RemoteViews v, PlannerData data, int tab, LocalDate from, YearMonth month, LocalDate today, long now) {
        Bundle o = m.getAppWidgetOptions(id);
        boolean wide = c.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int w = o.getInt(wide ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int h = o.getInt(wide ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        if (w < 150) w = 330;
        if (h < 200) h = 380;
        float dp = c.getResources().getDisplayMetrics().density;
        // What's left for the picture: see the paddings and fixed heights in layout/widget.xml.
        int pw = Math.round((w - 24) * dp), ph = Math.round((h - 128) * dp);
        // Both versions go along, so the widget switches together with the phone's dark mode.
        Icon[] both = new Icon[2];
        for (int k = 0; k < 2; k++) {
            Pen.Palette pal = k == 0 ? Pen.LIGHT : Pen.DARK;
            both[k] = Icon.createWithBitmap(tab == MONTH ? MonthGrid.draw(data, month, today, pw, ph, dp, pal) : DayGrid.draw(data, from, now, pw, ph, dp, pal));
        }
        v.setIcon(R.id.grid, "setImageIcon", both[0], both[1]);
        v.setContentDescription(R.id.grid, tab == MONTH ? MonthGrid.spoken(data, month) : spoken(data, from));
        zones(c, v, data, tab, from, month, ph, dp);
        v.setTextViewText(R.id.note, tab == MONTH ? "dots: your other plans" : "free hours per day");
        v.setOnClickPendingIntent(R.id.earlier, move(c, id, -1));
        v.setOnClickPendingIntent(R.id.later, move(c, id, 1));
        v.setOnClickPendingIntent(R.id.today, move(c, id, 0));
    }

    // Tapping a day opens the app on it: invisible areas over the picture, one per day.
    private static void zones(Context c, RemoteViews v, PlannerData data, int tab, LocalDate from, YearMonth month, int ph, float dp) {
        v.removeAllViews(R.id.zones);
        int px = TypedValue.COMPLEX_UNIT_PX;
        if (tab == FIVE) {
            v.setViewPadding(R.id.zones, Math.round((DayGrid.LEFT - 2) * dp), 0, 0, 0);
            v.addView(R.id.zones, days(c, from, DayGrid.DAYS));
            return;
        }
        v.setViewPadding(R.id.zones, 0, Math.round((MonthGrid.TOP - 1) * dp), 0, 0);
        float[] tops = MonthGrid.weeks(data, month, ph, dp)[0];
        for (int k = 0; k + 1 < tops.length; k++) {
            RemoteViews week = days(c, MonthGrid.firstCell(month).plusDays(k * 7L), 7);
            week.setViewLayoutHeight(R.id.zone_row, tops[k + 1] - tops[k], px);
            v.addView(R.id.zones, week);
        }
    }

    private static RemoteViews days(Context c, LocalDate first, int count) {
        RemoteViews row = new RemoteViews(c.getPackageName(), R.layout.zone_row);
        for (int n = 0; n < count; n++) {
            LocalDate d = first.plusDays(n);
            RemoteViews day = new RemoteViews(c.getPackageName(), R.layout.zone_day);
            day.setOnClickPendingIntent(R.id.zone_day, OpenDay.link(c, d.toString()));
            day.setContentDescription(R.id.zone_day, "Open " + DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.UK).format(d));
            row.addView(R.id.zone_row, day);
        }
        return row;
    }

    private static PendingIntent move(Context c, int id, int by) {
        Intent i = new Intent(c, PlannerWidget.class).setAction(MOVE).setData(Uri.parse("move:" + id + "/" + by)).putExtra("id", id).putExtra("by", by);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // "Tue 22 · 3½h free left · next: Nachtdienst in 30h"
    private static CharSequence summary(PlannerData data, LocalDate today, long now) {
        SpannableStringBuilder s = new SpannableStringBuilder();
        strong(s, DateTimeFormatter.ofPattern("EEE d", Locale.UK).format(today));
        int left = data.free(today, data.minuteOn(today, now));
        s.append(" · ").append(left < 15 ? "no free time left" : PlannerData.hours(left) + " free left");
        PlannerData.Item n = data.nextShift(now);
        if (n != null) {
            s.append(" · next: ");
            strong(s, n.title + " " + in(n.begin - now, today, data, n));
        }
        return s;
    }

    static String in(long ms, LocalDate today, PlannerData data, PlannerData.Item i) {
        long min = ms / 60_000;
        if (min < 60) return "in " + Math.max(min, 1) + " min";
        if (min < 48 * 60) return "in " + Math.round(min / 60f) + "h";
        return "in " + java.time.temporal.ChronoUnit.DAYS.between(today, Instant.ofEpochMilli(i.begin).atZone(data.zone).toLocalDate()) + " days";
    }

    static String left(long ms) {
        long min = Math.max(ms / 60_000, 1);
        return min < 60 ? min + " min left" : Math.round(min / 60f) + "h left";
    }

    private static void strong(SpannableStringBuilder s, String t) {
        int a = s.length();
        s.append(t);
        s.setSpan(new StyleSpan(Typeface.BOLD), a, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    // The picture in words, for screen readers.
    private static String spoken(PlannerData data, LocalDate from) {
        StringBuilder s = new StringBuilder();
        DateTimeFormatter day = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.UK), hm = DateTimeFormatter.ofPattern("HH:mm");
        for (int n = 0; n < DayGrid.DAYS; n++) {
            LocalDate d = from.plusDays(n);
            s.append(day.format(d)).append(": ");
            for (PlannerData.Item i : data.on(d)) s.append(i.title).append(' ').append(hm.format(Instant.ofEpochMilli(i.begin).atZone(data.zone))).append(" to ").append(hm.format(Instant.ofEpochMilli(i.end).atZone(data.zone))).append(", ");
            s.append(PlannerData.hours(data.free(d))).append(" free. ");
        }
        return s.toString();
    }
}
