package app.shiftplanner.widget;

import android.Manifest;
import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.time.LocalDate;
import java.util.List;

/** The app's only screen: asks for the calendar permission and says whether everything was found. */
public class SetupActivity extends Activity {
    private LinearLayout box;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        int p = dp(24);
        box.setPadding(p, p, p, p);
        ScrollView s = new ScrollView(this);
        s.setFillViewport(true);
        s.setBackgroundColor(0xfff4f2ee);
        s.setFitsSystemWindows(true);
        s.addView(box);
        setContentView(s);
        int dark = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
        getWindow().getInsetsController().setSystemBarsAppearance(dark, dark);
        if (!PlannerData.allowed(this)) ask();
    }

    @Override protected void onResume() { super.onResume(); show(); }
    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) { show(); }

    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private void ask() { requestPermissions(new String[] { Manifest.permission.READ_CALENDAR }, 1); }

    private void show() {
        box.removeAllViews();
        line("Shift Planner widget", 22, true);
        if (!PlannerData.allowed(this)) {
            line("The widget reads your shifts from the calendar on this phone. It has no internet access, so nothing leaves the phone.", 16, false);
            button("Allow calendar access", v -> { if (shouldShowRequestPermissionRationale(Manifest.permission.READ_CALENDAR)) ask(); else settings(); });
            return;
        }
        LocalDate today = LocalDate.now();
        PlannerData d = PlannerData.load(this, today, today.plusDays(30));
        long events = d.items.stream().filter(i -> !i.normal).count();
        line(d.problem == null ? "✓ “Shift Planner” calendar found: " + events + " entries in the next 30 days"
            : "✗ “Shift Planner” calendar not found. In Google Calendar → Settings, open it and turn on Sync.", 16, false);
        line(d.listDays >= 0 ? "✓ Normal days found: " + d.listDays + " (up to " + d.listTo + ")"
            : "✗ Normal days not found. In Google Calendar → Settings, open “Shift Planner – normal days” (maybe under Show more) and turn on Sync.", 16, false);
        for (Account a : PlannerData.accounts(this)) {
            if (PlannerData.picked(this, a)) line("✓ Asks Google for new plans every few minutes", 16, false);
            else {
                line("✗ New plans can arrive late. Pick the account " + a.name + " so the widget may ask your phone to fetch new plans. The widget itself still has no internet access.", 16, false);
                button("Pick the account", v -> startActivityForResult(AccountManager.newChooseAccountIntent(a, List.of(a), new String[] { a.type }, null, null, null, null), 2));
            }
        }
        AppWidgetManager m = AppWidgetManager.getInstance(this);
        ComponentName w = new ComponentName(this, PlannerWidget.class);
        if (m.getAppWidgetIds(w).length > 0) {
            line("✓ The widget is on your home screen", 16, false);
            PlannerWidget.keepFresh(this);
            new Thread(() -> { PlannerWidget.showAll(getApplicationContext()); PlannerData.askGoogle(getApplicationContext()); }).start();
        } else if (m.isRequestPinAppWidgetSupported()) button("Add the widget to the home screen", v -> m.requestPinAppWidget(w, null, null));
    }

    private void settings() { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null))); }

    private void line(String t, int size, boolean bold) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(size);
        v.setTextColor(0xff2f3633);
        if (bold) v.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        v.setPadding(0, 0, 0, dp(16));
        box.addView(v);
    }

    private void button(String t, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setOnClickListener(l);
        box.addView(b);
    }
}
