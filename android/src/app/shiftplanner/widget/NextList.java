package app.shiftplanner.widget;

import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** The Next tab: what's coming up, by day. Normal days are left out. */
final class NextList {
    private static final int DAYS = 30;
    private static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm"), DAY = DateTimeFormatter.ofPattern("EEE d MMM", Locale.UK);

    /** The rows, or null if nothing is planned. */
    static RemoteViews.RemoteCollectionItems rows(Context c, PlannerData data, LocalDate today, long now) {
        RemoteViews.RemoteCollectionItems.Builder out = new RemoteViews.RemoteCollectionItems.Builder().setViewTypeCount(2);
        PlannerData.Item next = data.nextShift(now);
        long id = 0;
        for (int n = 0; n < DAYS; n++) {
            LocalDate d = today.plusDays(n);
            boolean named = false;
            for (PlannerData.Item i : data.items) {
                String when, details;
                if (i.allDay) {
                    // Several days in a row (Urlaub): one row, on the first day.
                    if (d.isBefore(i.first) || d.isAfter(i.last) || i.title.startsWith("🏠")) continue;
                    if (n > 0 && data.allDay(i.title, d.minusDays(1))) continue;
                    LocalDate end = d;
                    while (end.isBefore(today.plusDays(DAYS + 28)) && data.allDay(i.title, end.plusDays(1))) end = end.plusDays(1);
                    when = "";
                    details = end.equals(d) ? "All day" : "Until " + DAY.format(end);
                } else {
                    if (i.normal || i.end <= now) continue;
                    boolean running = i.begin <= now;
                    LocalDate start = Instant.ofEpochMilli(i.begin).atZone(data.zone).toLocalDate();
                    if (!(running && n == 0) && !(start.equals(d) && !running)) continue;
                    when = HM.format(Instant.ofEpochMilli(i.begin).atZone(data.zone));
                    String until = HM.format(Instant.ofEpochMilli(i.end).atZone(data.zone));
                    details = (running ? "until " + until : when + "–" + until) + (i.place.isEmpty() ? "" : " · " + i.place);
                }
                if (!named) {
                    RemoteViews h = new RemoteViews(c.getPackageName(), R.layout.next_day);
                    h.setTextViewText(R.id.day, (n == 0 ? "Today · " : n == 1 ? "Tomorrow · " : "") + DAY.format(d) + (data.allDay("🏠 Home office", d) ? "  🏠" : ""));
                    h.setOnClickFillInIntent(R.id.day, new Intent().putExtra(OpenDay.DAY, d.toString()));
                    out.addItem(id++, h);
                    named = true;
                }
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.next_item);
                v.setTextViewText(R.id.time, when);
                v.setTextViewText(R.id.title, i.title);
                v.setTextViewText(R.id.details, details);
                v.setColorInt(R.id.title, "setTextColor", i.shift ? Pen.LIGHT.onShift() : Pen.LIGHT.title(i.color), i.shift ? Pen.DARK.onShift() : Pen.DARK.title(i.color));
                v.setColorInt(R.id.details, "setTextColor", Pen.LIGHT.detail, i.shift ? Pen.DARK.onShiftDetail() : Pen.DARK.detail);
                v.setColorStateList(R.id.card, "setBackgroundTintList", ColorStateList.valueOf(i.shift ? Pen.LIGHT.shift(i.color) : Pen.LIGHT.event(i.color)),
                    ColorStateList.valueOf(i.shift ? Pen.DARK.shift(i.color) : Pen.DARK.event(i.color)));
                v.setColorInt(R.id.edge, "setBackgroundColor", i.shift ? 0 : Pen.LIGHT.edge(i.color), i.shift ? 0 : Pen.DARK.edge(i.color));
                boolean count = i == next || (i.shift && i.begin <= now);
                v.setViewVisibility(R.id.count, count ? View.VISIBLE : View.GONE);
                if (count) v.setTextViewText(R.id.count, i == next ? PlannerWidget.in(i.begin - now, today, data, i) : PlannerWidget.left(i.end - now));
                v.setOnClickFillInIntent(R.id.row, new Intent().putExtra(OpenDay.DAY, d.toString()));
                out.addItem(id++, v);
            }
        }
        return id == 0 ? null : out.build();
    }
}
