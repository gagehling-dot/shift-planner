# Progress

Update this at the end of every session: move finished items to Done, keep Next short.

## Done (from git history, newest first)
- Normal days no longer alert (29 Dec 2026), also when you changed the day's hours: they were sent without alert settings, so Google used the calendar's standard alert.
  A reminder you set yourself still works. Other shifts and events without a reminder still get the calendar's standard alert
- Android widget and Battery Saver (29 Dec 2026): Battery Saver was why February's shifts came late. It stops the widget's timer and its redraw, and cuts Google Calendar's internet
  access in the background. The widget's setup screen now shows both and has a button for each. It also asks for new plans the same way as Google Calendar's own refresh.
  Seen in the Pixel's logs; with the widget allowed, its timer is released again. Not yet seen: a sync going through on the Pixel with both allowed
- Mac widget updates by itself (28 Dec 2026) while the app runs (the menu bar icon is enough): it asks macOS to fetch the calendars every 5 minutes, after a change in the
  planner and after waking, and redraws only when plans changed. Seen working on the real calendar: the request starts a sync at once, the widget was redrawn 2 seconds later
- Android widget updates by itself (28 Dec 2026): about every 5 minutes while the phone is awake, and after a tap on a tab or arrow, it asks Android to fetch
  the calendar from Google; before, it waited until Android did that by itself. Changes that come in while it is drawing are no longer missed.
  Needs one step on the phone: open the widget's app and tap "Pick the account". On the Pixel since 28 Dec 2026, account picked, its first request made Google Calendar sync
- Mac app, step 4 (23 Dec 2026), also in the desktop browser: Rhythm (⌘5), the whole month with one line per day; free time is light, the night darker, and green only shows where a picked thing fits. Pick a task or activity on the left,
  the stretches it fits into light up, a click puts it there (15-minute steps, undo). 8 hours after a night shift are marked. This was the last step of the design
  in `mockups/mac-app.html`. Checked with example data at 900–1700 wide, light and dark, mouse and keyboard; free hours equal Week and Overview; phone unchanged
- Mac app, step 3 (23 Dec 2026): Quick add (⌘K or the sidebar's button, also in the desktop browser) takes a typed line in English or German and adds an event, shift, task,
  Urlaub, home office or day off, with preview and undo. An icon in the Mac's menu bar with free time left, the next 4 plans and the same typed line. "Open at Login" switch, off at first.
  Checked with 117 typed lines and example data, light and dark, without connection; the phone's screens are the same as before.
  Not tried: Open at Login for real, and whether it survives a new build (if not: add the app by hand in System Settings → General → Login Items)
- Mac widget like the phone's (23 Dec 2026), all sizes: its colours, summary line, round tabs, soft days, events with a solid edge, times beside Next,
  Today and arrows at the bottom. Two shifts in a day lie one above the other and that week is taller, in the widget and in the Overview's month.
- Mac widget, Month (23 Dec 2026): looks like the month in the app (a box for each day, shift bars, dots, today outlined). Extra large is narrow, so its dots
  sit below the date and two shifts below each other. Drawing takes about 0.5 ms longer. Installed 23 Dec 2026
- Week on Mac and desktop (23 Dec 2026): plans at the same time overlap there too, also while dragging (phone unchanged).
  Fixed: a selected event couldn't be dragged to the next day when its own edit panel was in the way
- Overview, calmer (23 Dec 2026): two columns instead of three, wider days, no tasks (they are in Week), What's next under the month;
  plans at the same time overlap as in the phone widget, and the month has outlined days with shift bars. Checked with example data at 800–1700 wide, light and dark
- Mac app, step 2 (23 Dec 2026), also in the desktop browser, phone unchanged: sidebar with the next shift, Overview as the start screen, the widget's softer look,
  dark mode with the Mac, one + Add button in Week, Month fills the window and shows names, shortcuts ⌘1–⌘4. Checked with example data in light and dark at 900–1700 wide;
  every phone screen compared with the old version, no differences. Not tried in the app: dragging the window by its top strip, the .ics file dialog, copy and paste
- Mac app, step 1: "Shift Planner" in ~/Applications replaces "Shift Planner Widget": own window, menus (⌘1 Week, ⌘2 Month, ⌘3 Stats, ⌘T Today),
  widget clicks open it, sign-in through the browser, works offline. Tested with example data: files, undo, day links, offline start, data kept after a rebuild
- Mac widget: clicks on tabs, arrows and days redraw in 0.1–0.2 seconds (was about 3); the large size is its own widget now ("Shift Planner with tabs"); only plans in Next and the small ↗ open the planner, other clicks do nothing
- Mac widget (`mac/`): Extra large with Next, 5 days and Month side by side, Large with tabs, Medium, two Small; light, dark and macOS's clear style.
  Signed for this Mac only, no Apple account needed. Checked with example data; the hidden list now also carries event colours for it
- Events can run past midnight (22:00–01:00): shown on both days, End + and new 3h/4h buttons go past midnight, real end kept in Google Calendar and .ics imports. Events of 24 hours or more from Google are still cut at the first midnight. Checked on the real account and the widget (22 Dec 2026)
- Android widget: tapping a day (5 days, Month) or an entry (Next) opens the app on that day
- Clearer sync status: an amber button in the header says how many changes are only on this device (“3 not synced”, “Offline · 1 waiting”), or that Google Calendar wasn't updated; Settings → Sync says the same. Tested with a fake Google
- Android widget: bigger tap areas for tabs and arrows; near misses around them do nothing instead of opening the app
- Android widget: two shifts on one day are stacked in Month, only that week is taller (a list of next plans below was tried and disliked); dark mode with the phone (blue-grey, bright shift bars; a green-grey version and a border were disliked), events lie on top of shifts, longer names fit, the top line counts the free time still left today
- Android widget with three tabs: Next (30 days, without normal days), 5 days (free hours, now line), Month (roster with codes and dots); follows calendar changes. Tested on an emulator
- The hidden normal-days list also carries the widget's colours, shift codes, holidays and free-time hours
- Normal days for the phone widget: a switch in Settings → Sync saves them as a hidden list in a second Google calendar (one event dated last month), without events or reminders
- Sideways phone: about 2 more hours on screen (one-line day headers, no empty All day row); tap a day's header to add a shift, home office or all-day event
- Bigger tap areas in the Tasks list on the phone; deleting a task there is in its own window
- Undo after every delete (events, repeats, shifts, all-day events, tasks, days cleared in Month, Settings), 8 seconds, also Cmd/Ctrl+Z; changes made in between stay
- Full check (21 Dec 2026), nine bugs fixed: calendar copies cut off halfway no longer undo changes or split a series; two devices' changes are combined; Google Tasks off/on no longer doubles tasks; Google repeats come in right (incl. Yearly); Delete/Esc only act in Week/Day; reminders on a normal day; repeat off from a later date; cleared times
- Event panel: Length chips (15m 30m 45m 1h 1½h 2h) set how long an event is in one tap
- Phone: holding an event or shift always moves it; grab bars only on a selected event tall enough (short ones: −/+ in the panel); short events drawn taller
- Google Calendar: a change made while a copy was running is sent right after it; leaving the app sends waiting changes at once
- Stats: a Year view (12-month charts) and a Days card: Urlaub (allowance left), home office, days off
- Phone turned sideways: side rail, compact toolbar, full week grid, 1/3/5 days
- Reminders behind a 🔔 button (30 min, 7:30 that day, 1 day, 1 week, custom) as Google Calendar alerts
- Import .ics calendar files (Settings → Sync), no duplicates on re-import
- Task window: date, time, length, category, notes, reminders, put on calendar
- Home office days: Month view paint + 🏠 in the add-shift panel; synced to Google Calendar
- Smoother dragging: neighbours make room live, drop lands where shown
- Google Calendar: two-way sync with the app's own "Shift Planner" calendar
- Location opens Google Maps; readable text on selected events
- Reminders on days, easier resizing on touch, event stays above the edit panel
- 24h toggle for night hours (Day and Week views)
- Month view: swipe between months on the phone
- Day swipe follows the finger and shows neighbouring days
- "Nordic calm" style: sand, sage and soft tints
- Offline helper (service worker) always checks for new files
- Month swipe: smoother, no long-press selection
- Phone: hold to drag, swipe between days, compact Stats
- Google Tasks two-way sync; first Google Calendar copy
- Google Drive sync: same data on every device
- Phone layout: bottom tabs, Day (1/3 days), week bars, Tasks tab
- Week view no longer crashes on events whose category was deleted
- Initial version: shift-aware week, month and stats views

## In progress
- Sign-in helper, so Google sign-in lasts longer than an hour: running on Cloudflare (`shift-planner-signin`, secrets set), Google app is
  "In production", app side switched on. Signed in on the phone and the Mac (22 Dec 2026).
  Still to do: check after more than an hour that it syncs without a tap, and again after 30 Dec. If it fails: set `HELPER_URL` in `js/signin.js` to `''`

## Next up
- Pixel: set Google Calendar to "Unrestricted" (button in the widget's app), then check in `adb shell dumpsys content` that the widget's syncs go through with Battery Saver on
- Check that a change made in the planner on one device shows up in the other device's widget within about 10 minutes, without refreshing by hand
- Mac widget: sign-in and clicks work (23 Dec 2026). Use it a few days and collect what bothers
- Mac app: all four steps of the design are done. Use it a few days and collect what bothers
- Add a shift / home office day from the phone's Day tab
- Android widget (`android/`), on the Pixel 9a since 22 Dec 2026 (installed over Wi-Fi: Wireless debugging, already paired): use it a few
  days and collect what bothers. After that the other looks (see-through, wallpaper colours) and a + button
  Decided: three tabs Next · 5 days · Month; normal days show in 5 days and Month, but not in Next or its countdown.
  Suggested, not decided: a small 2 × 2 that changes with the day
- Check on the phone that At a Glance stays free of normal days
- Check reminders arrive as alerts on the phone (needs Calendar sync on and a real account)
- Display settings kept per device (24h toggle, days shown, density, show free time/plan/tasks); now all shared
- Let Claude see normal days without showing them in At a Glance (the hidden widget list may be enough)
- "Copy for Claude" button that copies a text summary of plans
- Readable summary file in Google Drive for Claude
- Dedicated Claude connector for the app (adds goals and tasks; needs its own server)
- iPhone version (maybe later)

## Known issues / notes
- Mac widget: if clicks do nothing after an install, macOS has lost the widget's click action; `mac/build.sh` now opens the app and registers it again at the end (23 Dec 2026)
- Mac widget: two events with the same name but different categories get the same colour; while the app is closed, changes can take long (Google → Calendar app → widget)
- Repeats made in Google that the planner can't hold (all-day repeats, repeating shifts, "2nd Tuesday", every 3 days) stay in Google and don't show in the planner
- Sync fixes and the hidden normal-days list were tested with a fake Google in the browser, not the real account
- The widget only shows what's in the Shift Planner calendar; its “now” line can be about 15 minutes behind
- No automated tests; everything is checked by hand in the browser.
- Old links `#roster` and `#setup` still route to Month and Settings; keep them working.
- Two-way Calendar sync not yet confirmed through the real account; test event "Test from Claude" (Sat 19 Dec 2026, 11:00) may still be in the calendar
- On a selected short event (about 1 h), the bottom drag handle can cover the location line
- Changes made in Google Calendar only arrive while the app is open (on opening, then every 5 min); the first sync after an update only sends to Google
- Category of events made in Google Calendar is guessed and can be wrong
- If more than about a third of events vanish from Google at once, those deletions are ignored on purpose (also blocks a real large clean-up in Google)
- The Mac's Google sign-in had expired, so Mac changes weren't syncing until signing in again
- Reminders only work with Google Calendar sync switched on; task reminders need a date and a time
- A "7:30 that day" reminder on an event before 7:30 fires at 7:30 the day before
- Reminders edited in Google come back only as "minutes before"; task reminder events (☑) are one way
- .ics import: complex repeat rules (several weekdays, "2nd Tuesday") import only the first date
- Landscape layout is chosen by screen shape (short and wide), not by touch; a very short desktop window gets it too
- `mockups/` folder (design styles, widget designs) isn't in git or on GitHub; it exists only on this Mac
