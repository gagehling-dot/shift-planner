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
import android.net.Uri;
import android.os.Bundle;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** The home-screen widget: five days from today, with ‹ › to look further. */
public class PlannerWidget extends AppWidgetProvider {
    static final String APP_URL = "https://gagehling-dot.github.io/shift-planner/#day";
    private static final String MOVE = "app.shiftplanner.widget.MOVE", TICK = "app.shiftplanner.widget.TICK";
    private static final int BACK = 21, AHEAD = 170; // the calendar holds 4 weeks back to 6 months ahead

    @Override public void onReceive(Context c, Intent in) {
        String a = in.getAction();
        if (MOVE.equals(a)) {
            int id = in.getIntExtra("id", 0), by = in.getIntExtra("by", 0);
            SharedPreferences p = prefs(c);
            LocalDate today = LocalDate.now();
            int next = by == 0 ? 0 : Math.max(-BACK, Math.min(AHEAD, offset(p, id, today) + by));
            p.edit().putInt("offset" + id, next).putString("day" + id, today.toString()).apply();
            work(() -> show(c, AppWidgetManager.getInstance(c), id));
        } else if (TICK.equals(a)) {
            work(() -> showAll(c));
        } else super.onReceive(c, in);
    }

    // Reading the calendar and drawing happen off the main thread.
    private void work(Runnable r) {
        PendingResult done = goAsync();
        new Thread(() -> { try { r.run(); } finally { if (done != null) done.finish(); } }).start();
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        keepFresh(c);
        work(() -> { for (int id : ids) show(c, m, id); });
    }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { work(() -> show(c, m, id)); }
    @Override public void onDeleted(Context c, int[] ids) {
        SharedPreferences.Editor e = prefs(c).edit();
        for (int id : ids) e.remove("offset" + id).remove("day" + id);
        e.apply();
    }
    @Override public void onDisabled(Context c) {
        c.getSystemService(AlarmManager.class).cancel(tick(c));
        CalendarWatch.stop(c);
    }

    private static PendingIntent tick(Context c) {
        return PendingIntent.getBroadcast(c, 1, new Intent(c, PlannerWidget.class).setAction(TICK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // Redraw about every 15 minutes (only while the phone is awake) and soon after the calendar changes.
    static void keepFresh(Context c) {
        c.getSystemService(AlarmManager.class).setInexactRepeating(AlarmManager.RTC, System.currentTimeMillis() + 60_000, AlarmManager.INTERVAL_FIFTEEN_MINUTES, tick(c));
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
        int off = offset(prefs(c), id, today);
        LocalDate from = today.plusDays(off);
        LocalDate a = (off < 0 ? from : today).minusDays(1), b = today.plusDays(Math.max(off + DayGrid.DAYS, 60));
        PlannerData data = PlannerData.load(c, a, b);

        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        boolean ok = data.problem == null;
        v.setViewVisibility(R.id.message, ok ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.grid, ok ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.footer, ok ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.today, off == 0 ? View.GONE : View.VISIBLE);
        if (ok) {
            v.setTextViewText(R.id.summary, summary(data, today, now));
            Bundle o = m.getAppWidgetOptions(id);
            boolean wide = c.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
            int w = o.getInt(wide ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
            int h = o.getInt(wide ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
            if (w < 150) w = 330;
            if (h < 150) h = 380;
            float dp = c.getResources().getDisplayMetrics().density;
            // What's left for the picture: see the paddings and fixed heights in layout/widget.xml.
            v.setImageViewBitmap(R.id.grid, DayGrid.draw(data, from, now, Math.round((w - 24) * dp), Math.round((h - 86) * dp), dp));
            v.setContentDescription(R.id.grid, spoken(data, from));
            v.setOnClickPendingIntent(R.id.earlier, move(c, id, -1));
            v.setOnClickPendingIntent(R.id.later, move(c, id, 1));
            v.setOnClickPendingIntent(R.id.today, move(c, id, 0));
            Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(APP_URL)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            v.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(c, 2, open, PendingIntent.FLAG_IMMUTABLE));
        } else {
            v.setTextViewText(R.id.summary, "");
            v.setTextViewText(R.id.message, data.problem);
            v.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(c, 3, new Intent(c, SetupActivity.class), PendingIntent.FLAG_IMMUTABLE));
        }
        m.updateAppWidget(id, v);
    }

    private static PendingIntent move(Context c, int id, int by) {
        Intent i = new Intent(c, PlannerWidget.class).setAction(MOVE).setData(Uri.parse("move:" + id + "/" + by)).putExtra("id", id).putExtra("by", by);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // "Tue 22 · 8½h free · next: Nachtdienst in 30h"
    private static CharSequence summary(PlannerData data, LocalDate today, long now) {
        SpannableStringBuilder s = new SpannableStringBuilder();
        strong(s, DateTimeFormatter.ofPattern("EEE d", Locale.UK).format(today));
        s.append(" · ").append(PlannerData.hours(data.free(today))).append(" free");
        PlannerData.Item n = data.nextShift(now);
        if (n != null) {
            s.append(" · next: ");
            long min = (n.begin - now) / 60_000;
            long days = java.time.temporal.ChronoUnit.DAYS.between(today, Instant.ofEpochMilli(n.begin).atZone(data.zone).toLocalDate());
            strong(s, n.title + (min < 60 ? " in " + Math.max(min, 1) + " min" : min < 48 * 60 ? " in " + Math.round(min / 60f) + "h" : " in " + days + " days"));
        }
        return s;
    }

    private static void strong(SpannableStringBuilder s, String t) {
        int a = s.length();
        s.append(t);
        s.setSpan(new StyleSpan(Typeface.BOLD), a, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        s.setSpan(new ForegroundColorSpan(0xff2f3633), a, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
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
