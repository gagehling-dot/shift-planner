# Shift Planner

Personal shift + free-time planner (installable web app / PWA). Work shifts at Berlin locations,
free-time blocks by category, tasks, stats. Used on Mac and phone.

## Stack
- Plain HTML/CSS + vanilla JavaScript ES modules. **No framework, no build step, no npm.**
- All state in the browser (`localStorage`), synced across devices via a hidden file in the
  user's Google Drive (appdata). No backend server, except a tiny optional sign-in helper (`helper/worker.js`)
  that only renews the Google sign-in. It stores nothing and never sees planner data.
- Google APIs called directly from the browser. Sign-in: with the helper once per device, without it Google's
  small window (Identity Services token model) every hour.
- Repo: github.com/gagehling-dot/shift-planner, branch `main`. The live site is served from GitHub;
  `sw.js` gives offline support there (not on localhost).

## Run
- `python3 serve.py` → http://localhost:5317 (sends no-cache headers; just reload after edits).
- No tests and no linter. Check changes in the browser, at desktop width and at phone width (≤700px).

## Files
- `index.html` – shell: sidebar (desktop), bottom tabs (phone), `#view` container. A short script sets `html.desk` / `html.mac` before anything is drawn.
- `privacy.html` – the privacy page Google asks for; keep it true when the app's Google access or the helper changes.
- `js/app.js` – hash router: `#overview #day #week #month #rhythm #tasks #stats #settings` (old links `#roster`, `#setup`
  still work). `#day/2026-12-24` or `#day/today` opens that day (used by the widgets), `#week/…` its week. No hash opens Overview on desktop, Day on phone (`#overview` and `#rhythm` there open Day too). Phone: Stats and Settings sit in the ☰ menu.
  A phone turned sideways (`body.landscape`, see `phone.js`) gets a left rail, a compact toolbar and the
  full week grid; `isPhone()` is false there.
- `js/store.js` – **the only place state lives.** Defaults, `migrate()`, `update()`, `subscribe()`,
  safe lookups (`shiftType`, `blockType`, `locationColor` …).
- `js/schedule.js` – turns stored data into what a day looks like: shifts on a day, automatic
  normal days, repeating blocks, free gaps, lane layout.
  `layoutLanes()` = side by side (phone), `stackPlans()` = on top of each other (Overview and Week on Mac and desktop).
- `js/dates.js` – date/time helpers. `js/holidays.js` – Berlin public holidays.
- `js/overview.js` – desktop start screen (week, small month like the phone widget's, what's next) and the sidebar's next shift. View only.
  `placePlans()` places plans in px and fits their text, redone on every resize.
- `js/rhythm.js` – desktop only: the month hour by hour, one line per day, and "What I want to do" (open tasks and activities). `fits()` gives the free stretches
  something fits into, a click adds it there. Moving and resizing stays in Week. Overlaps come from `stackPlans()` with left/right instead of top/bottom.
- `js/week.js` – desktop week grid + phone Day view (biggest file: drag, resize, stamp bar, toolbars).
- `js/weekbars.js` – phone Week tab. `js/roster.js` – Month view + shift painting.
- `js/stats.js` (week / month / year), `js/plan.js` (weekly planning panel), `js/tasks.js` (task panel + task dialog).
- `js/setup.js` – Settings page (tabs: Shifts, Categories, Week view, Sync; the Sync tab's id is `backup`).
- `js/merge.js` – combines two devices' changes item by item. `js/rrule.js` – calendar repeat rules → planner repeats.
- `js/signin.js` – staying signed in: Google's sign-in page and back, renewing through the helper. `HELPER_URL` is the
  helper's address; `''` switches it off (always off on localhost).
- `helper/worker.js` – the sign-in helper, one file, pasted by hand into the Cloudflare Worker `shift-planner-signin` (GitHub Pages can't run it;
  pushing doesn't update it). Its secrets `GOOGLE_SECRET`, `LOCK_KEY`, `ALLOWED_EMAIL` live only there, never in the repo.
- `js/sync.js` – Google sign-in + Drive sync. `js/gcal.js` – two-way Google Calendar link,
  plus the hidden normal-days list for the phone widget (one way).
  `js/gtasks.js` – two-way Google Tasks sync. `js/ics.js` – import .ics files (Settings → Sync).
- `js/reminders.js` – 🔔 button + reminder window; reminders reach the phone as Google Calendar alerts (no server).
- `js/undo.js` – "Deleted … · Undo" note. Every delete the user makes goes through `removeWithUndo()` (or `undoPoint()`).
- `js/quickadd.js` – Quick add (⌘K, Mac and desktop only): `readLine()` turns a typed line into an event, shift, task or day off without changing anything,
  `describeLine()` words the preview, `addLine()` stores it, `openQuickAdd()` is the box. English and German words.
- `js/macbridge.js` – only inside the Mac app: sends the next plans to the menu bar panel after every change and answers it (`window.plannerApp`).
- `js/ui.js` – `h()` DOM helper and `formDialog()`. `js/phone.js` – phone breakpoint.
- `css/styles.css` – all styles ("Nordic calm": sand, sage, soft tints).
  **Mac and desktop look different from the phone:** `html.desk` (`isDesk()` in `phone.js`) is set when it is neither the phone nor the sideways phone.
  Desktop styles sit under `html.desk`, dark mode under `html.desk` + `prefers-color-scheme: dark`; the phone is always light.
  Colours are variables in `:root` (the phone's values), `html.desk` overrides them: use those, no new fixed colours. The Mac widget has the phone widget's colours instead (`mac/Widget/Look.swift`).
  Variables made from an item's own `--c` go on `html.desk [style*="--c"]`. `html.mac` = inside the Mac app (26px left free at the top), `html.folded` = narrow sidebar.
- `android/` – the phone's home-screen widget, a small separate Android app (plain Java, no Gradle, no libraries, no internet
  permission). It only reads the two Shift Planner calendars on the phone. `PlannerData.java` reads, `DayGrid.java` and `MonthGrid.java` draw
  those tabs as pictures (shared helpers and light/dark colours in `Pen.java`), `NextList.java` makes the Next list,
  `PlannerWidget.java` is the widget, `OpenDay.java` opens the app on
  the tapped day, `SetupActivity.java` the permission screen.
  `askGoogle()` in `PlannerData.java` asks Android to sync the calendar (every 5 minutes while awake). It asks as a "manual" sync, like Google Calendar's own refresh, and only if syncing is on. Android silently ignores that unless the manifest has
  the `<queries>` entry and the user has picked the account in `SetupActivity`; `CalendarWatch.java` then redraws when something changed. Battery Saver blocks all of this unless both the widget and Google Calendar are exempt from battery limits (`SetupActivity` shows both; when blocked, `dumpsys alarm` shows `battery_saver=+364d`, `dumpsys netpolicy` `BATTERY_SAVER`). `android/build.sh` makes
  `android/build/shift-widget.apk`; the signing key is `~/Library/Android/shift-widget.keystore` (updates need the same key).
  `android/test/seed.py` fills a test emulator (`shift-test`) with example events.
- `mac/` – the Mac app (Swift, needs Xcode, no libraries): the planner in its own window, plus the desktop widget.
  `App/PlannerWindow.swift` shows the live site in a web view, so pushed changes arrive without a new build; it adds file dialogs, confirm boxes and
  a strip at the top to drag the window, says `ShiftPlannerMac/2` in its browser name, and
  opens outside links in the browser. `App/ShiftPlannerApp.swift` has the menus (⌘1 Overview, ⌘2 Week, ⌘3 Month, ⌘4 Stats, ⌘5 Rhythm, ⌘T Today, ⌘K Quick add, ⌘, Settings), Open at Login, and the `shiftplanner://` links (`day/…`, `help`, `signin`).
  `App/MenuBar.swift` is the icon at the top right of the screen and its panel. It shows what `js/macbridge.js` sends (not the Mac's calendar) and keeps the last plans for
  when there is no connection. The page keeps running while its window is closed. What is typed there is read and added by the page, so the rules are only in `js/quickadd.js`.
  `App/CalendarWatch.swift` keeps the widget fresh while the app runs: asks macOS to fetch the calendars (every 5 minutes, after a change in the planner, after waking)
  and redraws the widget only when its plans changed, as macOS limits redraws.
  Google sign-in happens in the browser and comes back through `shiftplanner://signin` (see `inMacApp` in `js/signin.js`).
  Testing: `mac/build.sh only`, then open the app with `--args -site http://127.0.0.1:5317/` (there the sign-in helper counts as on; `localhost` has it off).
  The widget is view only. It reads the two Shift Planner calendars from the Mac's Calendar app. `Widget/PlannerData.swift` reads (same rules as `PlannerData.java`), `Look.swift` has the colours, `Views.swift` the sizes,
  `State.swift` the clicks (tabs, days, month), `mac/build.sh` builds and installs it in
  `~/Applications` (macOS then asks for calendar access again); `mac/build.sh test` draws example pictures in `mac/build/`.
  Speed after a click: only one picture is drawn and the calendar isn't read again; every `Button` costs about 5 ms, so keep them few (Month has two a week; its day boxes are drawn as one shape).
  The widget is modelled on the phone's: colours from `Pen.java`, layout from `DayGrid.java`, `MonthGrid.java`, `NextList.java`. The small month in `js/overview.js` follows it too: change them together.
  Sizes with buttons are widgets of their own: a click redraws all placed sizes of a widget, and one that fails blocks the others.
  Never take a size away from a widget kind in use.
  Never rename or move the app: macOS keeps looking for the widget in the old place until `killall chronod` (or logging out and in).
  `BENCH=BENCH mac/build.sh` installs a version with example data for timing (no calendar access needed).
  Apps can't see an event's own colour on the Mac, so the hidden list also carries `titles` (event name → colour) and `kinds` (categories).
- `mockups/` – design experiments, git-ignored. Don't edit unless asked.

## Data model (see comments in `store.js`)
- Dates are local `"YYYY-MM-DD"` strings, times `"HH:MM"`; maths in minutes since midnight.
  Weeks start Monday. Locale `en-GB`. Google Calendar uses time zone `Europe/Berlin`.
- **Shift with `end <= start` runs past midnight** into the next day (e.g. Nachtdienst 20:00–08:00).
  Events (blocks) do the same, always under 24 hours. Use `endMin()` / `endTime()` from `dates.js`, never compare ends by hand.
  `daySegments()` gives both parts (`continues` / `continued`); an event counts in stats and Month on the day it starts.
  The day after a night shift gets no automatic normal day.
- **Automatic normal day**: Mon–Fri in a month that has entries, unless the day has its own shift,
  is off/Urlaub, is a Berlin holiday, or follows a night shift. Normal days are never stored.
  Settings can switch them off (`settings.autoNormal`) or pick other weekdays (`settings.normalDays`);
  the shift type marked `auto` gives the times.
- Shifts are coloured by **location** (blue-grey family); blocks by **category**.
- Repeating blocks: one series with `repeat` + `skip`; repeats appear as id `seriesId@date`.
- `homeOffice` is a list of dates: only a marker, shifts and hours stay as they are.
- `reminders` on shifts, blocks and tasks: `[{ min }]` (minutes before) or `[{ at: 'HH:MM' }]` (that day).
  Only sent to Google once an item has had reminders; without them Google uses the calendar's standard alert.
  Exception: normal days (automatic or stored) without reminders are sent as "no alerts" (`shiftAlerts()` in `gcal.js`).
- `state.version` is the schema version (currently 12). **Any change to the stored shape needs a step in `migrate()`
  and a version bump**, so data already on the phone and in Drive keeps working.
- Device-only settings (not synced): `showTasks, showPlan, dayCount, lastBackup, sideFolded` (`DEVICE_SETTINGS`
  in `sync.js`). `gcal.js` and `gtasks.js` keep their own per-device run info in `localStorage`
  (`shiftplanner.gcal`, `shiftplanner.gtasks`); that is bookkeeping, not app state.

## Rules
- Views never touch `localStorage` directly; read with `getState()`, write with `update()`.
- Lookups must survive deleted types/locations (use the safe lookup helpers).
- Google: only use scopes already in `sync.js` (`drive.appdata`, `userinfo.email`, `calendar.app.created`,
  `tasks`). Calendar and Tasks scopes are asked for only when switched on in Settings.
  Never touch the user's other calendars. Conflicts: Google's version wins for Calendar/Tasks.
- `sw.js` is network-first and always asks for fresh files, so normal edits need nothing. Bump
  `VERSION` in `sw.js` only when `sw.js` itself changes, so phones pick up the new worker.
- Keep UI text in English, short and plain. Keep code comments in the same plain style.
- Commit after each finished change with a short message describing what the user will notice.

## Session routine
1. Read `progress.md` first.
2. Plan in plan mode for anything bigger than a small fix.
3. Before ending: update `progress.md` (done / next / known issues) and commit.
