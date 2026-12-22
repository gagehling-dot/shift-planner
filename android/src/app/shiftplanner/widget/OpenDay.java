package app.shiftplanner.widget;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/** Opens the Shift Planner on one day. As an (invisible) activity it's only for the Next list, whose rows can't have links of their own. */
public class OpenDay extends Activity {
    static final String DAY = "day";
    private static final String APP_URL = "https://gagehling-dot.github.io/shift-planner/#day/";

    // CLEAR_TOP: without it Android only brings the app back as it was if it was first opened with the same day.
    private static Intent open(String day) {
        return new Intent(Intent.ACTION_VIEW, Uri.parse(APP_URL + day)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    }

    /** For a tap on a day ("2026-12-24"), or "today". */
    static PendingIntent link(Context c, String day) { return PendingIntent.getActivity(c, 6, open(day), PendingIntent.FLAG_IMMUTABLE); }

    /** For the list: each row adds its day. */
    static PendingIntent forList(Context c) {
        return PendingIntent.getActivity(c, 5, new Intent(c, OpenDay.class), PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        String day = getIntent().getStringExtra(DAY);
        startActivity(open(day != null && day.matches("\\d{4}-\\d\\d-\\d\\d") ? day : "today"));
        finish();
    }
}
