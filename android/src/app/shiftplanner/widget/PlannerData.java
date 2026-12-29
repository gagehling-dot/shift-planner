package app.shiftplanner.widget;

import android.Manifest;
import android.accounts.Account;
import android.accounts.AccountManager;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.CalendarContract;
import android.provider.CalendarContract.Calendars;
import android.provider.CalendarContract.Events;
import android.provider.CalendarContract.Instances;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** What the widget shows, read from the phone's own copy of the two Shift Planner calendars. */
final class PlannerData {
    static final String CALENDAR = "Shift Planner";
    static final String LIST_CALENDAR = "Shift Planner – normal days";
    static final String LIST_EVENT = "Normal days (for the widget)";
    private static final int GREY = 0xff9aa5b5; // shifts without a known place

    static final class Item {
        String title = "";
        String place = "";
        long begin, end;         // milliseconds
        LocalDate first, last;   // all-day items
        boolean allDay, shift, normal;
        boolean busy = true;     // takes up free time
        int color;
    }

    final ZoneId zone = ZoneId.systemDefault();
    final List<Item> items = new ArrayList<>();
    final Set<String> holidays = new HashSet<>();
    String problem;              // why there's nothing to show, or null
    int listDays = -1;           // normal days in the hidden list, -1 = no list found
    String listTo = "";
    int freeStart = 7 * 60, freeEnd = 23 * 60, minGap = 30;

    private final Set<String> shiftNames = new HashSet<>();
    private final Map<String, Integer> places = new HashMap<>();
    private final Map<String, Integer> cats = new HashMap<>();
    private final Map<String, String> codes = new HashMap<>();
    private JSONObject list;

    static boolean allowed(Context c) {
        return c.checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED;
    }

    static PlannerData load(Context c, LocalDate from, LocalDate to) {
        PlannerData d = new PlannerData();
        if (!allowed(c)) { d.problem = "Tap to let the widget read your calendar"; return d; }
        try {
            List<Long> main = d.calendars(c, CALENDAR);
            d.readList(c);
            if (main.isEmpty()) {
                d.problem = "The “Shift Planner” calendar isn’t on this phone yet. Tap for help";
                return d;
            }
            d.readEvents(c, main, from, to);
            d.addNormalDays(from, to);
            d.items.sort(Comparator.comparingLong((Item i) -> i.begin).thenComparingLong(i -> -i.end));
        } catch (RuntimeException e) {
            d.problem = "Couldn’t read the calendar. Tap for help";
        }
        return d;
    }

    /** The accounts the two calendars belong to (normally one, Google's). */
    static Set<Account> accounts(Context c) {
        Set<Account> found = new HashSet<>();
        try (Cursor q = c.getContentResolver().query(Calendars.CONTENT_URI, new String[] { Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE },
                Calendars.CALENDAR_DISPLAY_NAME + " IN (?,?) AND " + Calendars.SYNC_EVENTS + "=1 AND " + Calendars.ACCOUNT_TYPE + "<>'" + CalendarContract.ACCOUNT_TYPE_LOCAL + "'",
                new String[] { CALENDAR, LIST_CALENDAR }, null)) {
            while (q != null && q.moveToNext()) found.add(new Account(q.getString(0), q.getString(1)));
        }
        return found;
    }

    /** Whether the user has picked this account for the widget (SetupActivity). Until then Android silently ignores requests to sync it. */
    static boolean picked(Context c, Account a) { return Arrays.asList(AccountManager.get(c).getAccountsByType(a.type)).contains(a); }

    /** Asks Android to fetch the calendar from Google now, at most once a minute. What's new comes in through CalendarWatch.
     *  Left alone, Android can take very long. Asks the way Google Calendar's own refresh does ("manual"): an ordinary request
     *  may be put off or dropped. Manual also ignores the user's sync switches, so those are checked here. */
    static void askGoogle(Context c) {
        long now = System.currentTimeMillis(), last = PlannerWidget.prefs(c).getLong("asked", 0);
        if (!allowed(c) || now >= last && now - last < 60_000) return;
        try {
            Bundle soon = new Bundle();
            soon.putBoolean(ContentResolver.SYNC_EXTRAS_MANUAL, true);
            soon.putBoolean(ContentResolver.SYNC_EXTRAS_EXPEDITED, true);
            soon.putBoolean(ContentResolver.SYNC_EXTRAS_DO_NOT_RETRY, true); // the next request comes in a few minutes anyway
            if (!ContentResolver.getMasterSyncAutomatically()) return;
            for (Account a : accounts(c)) if (picked(c, a) && ContentResolver.getSyncAutomatically(a, CalendarContract.AUTHORITY)) {
                PlannerWidget.prefs(c).edit().putLong("asked", now).apply();
                ContentResolver.requestSync(a, CalendarContract.AUTHORITY, soon);
            }
        } catch (RuntimeException e) {
            android.util.Log.w("ShiftWidget", "Couldn't ask for a sync", e); // the widget still shows what's on the phone
        }
    }

    private List<Long> calendars(Context c, String name) {
        List<Long> ids = new ArrayList<>();
        try (Cursor q = c.getContentResolver().query(Calendars.CONTENT_URI, new String[] { Calendars._ID },
                Calendars.CALENDAR_DISPLAY_NAME + "=? AND " + Calendars.SYNC_EVENTS + "=1", new String[] { name }, null)) {
            while (q != null && q.moveToNext()) ids.add(q.getLong(0));
        }
        return ids;
    }

    // The list the app keeps in one event's notes (see normalDaysEvent in js/gcal.js).
    private void readList(Context c) {
        for (long id : calendars(c, LIST_CALENDAR)) {
            try (Cursor q = c.getContentResolver().query(Events.CONTENT_URI, new String[] { Events.DESCRIPTION },
                    Events.CALENDAR_ID + "=? AND " + Events.TITLE + "=? AND " + Events.DELETED + "=0",
                    new String[] { String.valueOf(id), LIST_EVENT }, null)) {
                while (q != null && q.moveToNext()) {
                    try {
                        JSONObject o = new JSONObject(q.getString(0));
                        if (list == null || o.optString("to").compareTo(listTo) > 0) { list = o; listTo = o.optString("to"); }
                    } catch (org.json.JSONException | NullPointerException e) { /* not readable: as if it weren't there */ }
                }
            }
        }
        if (list == null) return;
        JSONArray days = list.optJSONArray("days");
        listDays = days == null ? 0 : days.length();
        JSONArray names = list.optJSONArray("shifts");
        for (int i = 0; names != null && i < names.length(); i++) shiftNames.add(names.optString(i));
        JSONArray hol = list.optJSONArray("holidays");
        for (int i = 0; hol != null && i < hol.length(); i++) holidays.add(hol.optString(i));
        JSONObject short_ = list.optJSONObject("codes");
        for (String n : shiftNames) if (short_ != null && !short_.optString(n).isEmpty()) codes.put(n, short_.optString(n));
        colors(list.optJSONObject("places"), places);
        colors(list.optJSONObject("cats"), cats);
        JSONArray free = list.optJSONArray("free");
        if (free != null) {
            freeStart = minutes(free.optString(0), freeStart);
            freeEnd = minutes(free.optString(1), freeEnd);
            if (freeEnd == 0) freeEnd = 1440;
            minGap = free.optInt(2, minGap);
        }
    }

    private static void colors(JSONObject from, Map<String, Integer> into) {
        if (from == null) return;
        for (java.util.Iterator<String> k = from.keys(); k.hasNext();) {
            String key = k.next();
            Integer col = color(from.optString(key));
            if (col != null) into.put(key, col);
        }
    }

    private static Integer color(String hex) {
        try { return Color.parseColor(hex); } catch (RuntimeException e) { return null; }
    }

    static int minutes(String hm, int otherwise) {
        try { return LocalTime.parse(hm).toSecondOfDay() / 60; } catch (RuntimeException e) { return otherwise; }
    }

    private void readEvents(Context c, List<Long> calendars, LocalDate from, LocalDate to) {
        Uri.Builder uri = Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(uri, millis(from, 0));
        ContentUris.appendId(uri, millis(to.plusDays(1), 0));
        String[] cols = { Instances.CALENDAR_ID, Instances.TITLE, Instances.EVENT_LOCATION, Instances.BEGIN, Instances.END, Instances.ALL_DAY,
            Instances.START_DAY, Instances.END_DAY, Instances.EVENT_COLOR_KEY, Instances.DISPLAY_COLOR, Instances.AVAILABILITY };
        try (Cursor q = c.getContentResolver().query(uri.build(), cols, null, null, null)) {
            while (q != null && q.moveToNext()) {
                if (!calendars.contains(q.getLong(0))) continue;
                Item i = new Item();
                i.title = q.isNull(1) ? "Untitled" : q.getString(1).trim();
                i.place = q.isNull(2) ? "" : q.getString(2).trim();
                i.begin = q.getLong(3);
                i.end = q.getLong(4);
                i.allDay = q.getInt(5) == 1;
                i.first = LocalDate.ofEpochDay(q.getInt(6) - 2440588L); // Julian day → date
                i.last = LocalDate.ofEpochDay(q.getInt(7) - 2440588L);
                String key = q.isNull(8) ? "" : q.getString(8);
                i.busy = !i.allDay && q.getInt(10) != Events.AVAILABILITY_FREE;
                // Shifts are Google's grey (8); categories never replace a known shift name.
                i.shift = !i.allDay && (shiftNames.isEmpty() ? key.equals("8") : shiftNames.contains(i.title));
                i.normal = i.shift && list != null && i.title.equals(list.optString("name"));
                i.color = i.shift ? places.getOrDefault(i.place, GREY) : cats.getOrDefault(key, q.getInt(9) | 0xff000000);
                items.add(i);
            }
        }
    }

    private void addNormalDays(LocalDate from, LocalDate to) {
        JSONArray days = list == null ? null : list.optJSONArray("days");
        if (days == null || days.length() == 0) return;
        String name = list.optString("name", "Normal day");
        int start = minutes(list.optString("start"), 540);
        int end = minutes(list.optString("end"), 900);
        Integer col = color(list.optString("color"));
        for (int n = 0; n < days.length(); n++) {
            LocalDate d;
            try { d = LocalDate.parse(days.optString(n)); } catch (RuntimeException e) { continue; }
            if (d.isBefore(from) || d.isAfter(to)) continue;
            Item i = new Item();
            i.title = name;
            i.place = list.optString("place");
            i.begin = millis(d, start);
            i.end = end > start ? millis(d, end) : millis(d.plusDays(1), end);
            i.shift = i.normal = true;
            i.color = col == null ? GREY : col;
            // Also copied as a normal event ("Include normal days" is on): show it once.
            if (items.stream().noneMatch(x -> x.begin == i.begin && x.title.equals(name))) items.add(i);
        }
    }

    long millis(LocalDate d, int minute) {
        return minute >= 1440 ? d.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
            : d.atTime(minute / 60, minute % 60).atZone(zone).toInstant().toEpochMilli();
    }

    /** Minutes since that day's midnight by the clock, kept within 0–1440. */
    int minuteOn(LocalDate d, long ms) {
        var t = Instant.ofEpochMilli(ms).atZone(zone);
        if (t.toLocalDate().isBefore(d)) return 0;
        if (t.toLocalDate().isAfter(d)) return 1440;
        return t.getHour() * 60 + t.getMinute();
    }

    /** Timed items that touch a day. */
    List<Item> on(LocalDate d) {
        List<Item> out = new ArrayList<>();
        long a = millis(d, 0), b = millis(d.plusDays(1), 0);
        for (Item i : items) if (!i.allDay && i.begin < b && (i.end > a || i.begin >= a)) out.add(i);
        return out;
    }

    /** All-day label for a day: Urlaub first, then home office, a public holiday or another all-day event. */
    String dayLabel(LocalDate d) {
        String other = holidays.contains(d.toString()) ? "Holiday" : "";
        boolean home = false;
        for (Item i : items) {
            if (!i.allDay || d.isBefore(i.first) || d.isAfter(i.last)) continue;
            if (i.title.startsWith("🌴")) return "🌴";
            if (i.title.startsWith("🏠")) home = true;
            else if (other.isEmpty()) other = i.title;
        }
        return home ? "🏠" : other;
    }

    /** Free minutes on a day, counted like the app: gaps between plans, leaving out very short ones. */
    int free(LocalDate d) { return free(d, 0); }

    /** The same, counting only from a minute of the day on. */
    int free(LocalDate d, int from) {
        int cur = Math.max(freeStart, from), sum = 0;
        for (Item i : on(d)) { // sorted by start
            if (!i.busy) continue;
            int s = minuteOn(d, i.begin), e = minuteOn(d, i.end);
            if (e <= cur) continue;
            if (s >= freeEnd) break;
            if (s - cur >= minGap) sum += s - cur;
            cur = Math.max(cur, e);
        }
        if (freeEnd - cur >= minGap) sum += freeEnd - cur;
        return sum;
    }

    /** The next shift that isn't a normal day, or null. */
    Item nextShift(long now) {
        for (Item i : items) if (i.shift && !i.normal && i.begin > now) return i;
        return null;
    }

    /** A shift's short code in the Month tab: from the app, or made up from its name. */
    String code(Item i) {
        String c = codes.get(i.title);
        return c != null ? c : i.title.startsWith("Nacht") ? "Na" : i.title.isEmpty() ? "?" : i.title.substring(0, 1);
    }

    /** Is an all-day entry with this title on a day? */
    boolean allDay(String title, LocalDate d) {
        for (Item i : items) if (i.allDay && i.title.equals(title) && !d.isBefore(i.first) && !d.isAfter(i.last)) return true;
        return false;
    }

    static String hours(int min) {
        int half = Math.round(min / 30f);
        return (half / 2 == 0 && half % 2 == 1 ? "" : String.valueOf(half / 2)) + (half % 2 == 1 ? "½" : "") + "h";
    }
}
