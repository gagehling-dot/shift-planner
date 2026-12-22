package app.shiftplanner.widget;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.provider.CalendarContract;

/** Runs shortly after something changes in the phone's calendar, and redraws the widget. */
public class CalendarWatch extends JobService {
    private static final int ID = 1;

    static void start(Context c) {
        JobInfo job = new JobInfo.Builder(ID, new ComponentName(c, CalendarWatch.class))
            .addTriggerContentUri(new JobInfo.TriggerContentUri(CalendarContract.CONTENT_URI, JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS))
            .setTriggerContentUpdateDelay(2_000).setTriggerContentMaxDelay(20_000).build();
        c.getSystemService(JobScheduler.class).schedule(job);
    }

    static void stop(Context c) { c.getSystemService(JobScheduler.class).cancel(ID); }

    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            try { PlannerWidget.showAll(this); } finally {
                jobFinished(p, false);
                start(this); // a job like this fires once: wait for the next change
            }
        }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { start(this); return false; }
}
