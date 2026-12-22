// Setup: tidy rows you tap to edit in place (no pop-ups).
// Sections: shift types, locations, categories & activities, week view, data.
import { getState, update, uid, replaceAll, resetAll, locationColor, locationName } from './store.js';
import { toMin, fmtDur } from './dates.js';
import { vacationUsed } from './schedule.js';
import { h } from './ui.js';
import { syncStatus, onSyncStatus, connect, syncNow, disconnect, resolveChoice, summary, waitingChanges, staySignedIn } from './sync.js';
import { gcalStatus, enableCalendar, disableCalendar, copyNow, setIncludeNormal, setWidgetDays } from './gcal.js';
import { gtasksStatus, enableTasks, disableTasks, syncTasks } from './gtasks.js';
import { importIcsFile } from './ics.js';
import { removeWithUndo as removeAndOfferUndo } from './undo.js';

// Preset shades: locations stay in one blue-grey family; categories get clear, distinct colours.
const LOCATION_SHADES = ['#34425e', '#4f6a8f', '#7385a3', '#3e5c6e', '#5a5c82', '#94a3b8'];
const CATEGORY_COLORS = ['#475f8a', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#64748b'];

// Which row is open for editing ('shift:<id>', 'loc:<id>', 'cat:<id>').
const ui = { open: null, tab: 'shifts' };
const WEEKDAYS = [[1, 'Mo'], [2, 'Tu'], [3, 'We'], [4, 'Th'], [5, 'Fr'], [6, 'Sa'], [0, 'Su']];
const TABS = [['shifts', 'Shifts'], ['categories', 'Categories'], ['week', 'Week view'], ['backup', 'Sync']];
let rootEl = null;

// Lets other views link straight to a tab (e.g. the week's "Edit…" activities link).
export const openSettingsTab = (tab) => { ui.tab = tab; ui.open = null; };

// Only while Settings is the page on screen (the same #view box holds every page).
const onSettings = () => ['#settings', '#setup'].includes(location.hash);
const rerender = () => rootEl?.isConnected && onSettings() && renderSetup(rootEl);
onSyncStatus(() => { if (ui.tab === 'backup') rerender(); });

// Google Tasks: two-way, shown inside the Google card once you're connected.
function tasksSection(ago) {
  const c = gtasksStatus();
  const head = h('h3', { class: 'gcal-title' }, 'Google Tasks');
  if (!c.on) {
    return h('div', { class: 'gcal' }, head,
      h('p', { class: 'muted small' }, 'Use your “My Tasks” list from Google as the planner’s task list. Changes go both ways: add, rename, tick off or delete a task here or in Google, and the other side follows. The example tasks are removed.'),
      h('div', { class: 'setup-row' },
        h('button', { class: 'btn', disabled: c.working, onclick: () => enableTasks() }, c.working ? 'Connecting…' : '☑ Sync with Google Tasks'),
        c.message ? h('span', { class: 'muted small sync-state error' }, `⚠ ${c.message}`) : null));
  }
  const state = c.working ? 'Syncing…'
    : c.message ? `⚠ ${c.message}`
    : !c.signedIn ? 'Waiting for sign-in — tap “Sync now”'
    : !c.allowed ? 'Not allowed on this device yet'
    : c.at ? `✓ ${c.count} task${c.count === 1 ? '' : 's'} in step · ${ago(c.at)}` : 'Not synced yet';
  return h('div', { class: 'gcal' }, head,
    h('div', { class: 'setting' },
      h('div', {}, h('div', {}, 'Syncing with “My Tasks”'),
        h('div', { class: `muted small sync-state ${c.message ? 'error' : c.at && c.allowed ? 'ok' : 'paused'}` }, state)),
      h('div', { class: 'setup-row' },
        c.signedIn && !c.allowed
          ? h('button', { class: 'btn primary', onclick: () => enableTasks() }, 'Allow on this device')
          : h('button', { class: 'btn', disabled: c.working || !c.signedIn, onclick: () => syncTasks() }, 'Sync tasks'),
        h('button', { class: 'btn', onclick: () => confirm('Stop syncing with Google Tasks? Your tasks stay in the planner and in Google, but changes no longer go across.') && disableTasks() }, 'Stop'))),
    h('p', { class: 'muted small' }, 'Google Tasks only keeps a date, so a task’s time, length and category stay in the planner.'));
}

// Google Calendar copy: shown inside the Google card once you're connected.
function calendarSection(st, ago) {
  const c = gcalStatus();
  const head = h('h3', { class: 'gcal-title' }, 'Google Calendar');
  if (!c.on) {
    return h('div', { class: 'gcal' }, head,
      h('p', { class: 'muted small' }, 'Keep your shifts, events and Urlaub in a separate “Shift Planner” calendar, so they show in Google Calendar and its widget — and so Claude can read and change them. Changes made in that calendar come back to the app. Your other calendars aren’t touched.'),
      h('div', { class: 'setup-row' },
        h('button', { class: 'btn', disabled: c.working, onclick: () => enableCalendar() }, c.working ? 'Linking…' : '📅 Link Google Calendar'),
        c.message ? h('span', { class: 'muted small sync-state error' }, `⚠ ${c.message}`) : null));
  }
  const state = c.working ? 'Syncing…'
    : c.message ? `⚠ ${c.message}`
    : !c.signedIn ? 'Waiting for sign-in — tap “Sync now”'
    : !c.allowed ? 'Not allowed on this device yet'
    : c.at ? `✓ ${c.count} events in sync · ${ago(c.at)}${c.pulled && Date.now() - c.pulled.at < 86400_000 ? ` · ${c.pulled.count} change${c.pulled.count === 1 ? '' : 's'} from Google ${ago(c.pulled.at)}` : ''}` : 'Not synced yet';
  return h('div', { class: 'gcal' }, head,
    h('div', { class: 'setting' },
      h('div', {}, h('div', {}, 'Linked with “Shift Planner” calendar'),
        h('div', { class: `muted small sync-state ${c.message ? 'error' : c.at && c.allowed ? 'ok' : 'paused'}` }, state)),
      h('div', { class: 'setup-row' },
        c.signedIn && !c.allowed
          ? h('button', { class: 'btn primary', onclick: () => enableCalendar() }, 'Allow on this device')
          : h('button', { class: 'btn', disabled: c.working || !c.signedIn, onclick: () => copyNow({ force: true }) }, 'Sync now'),
        h('button', { class: 'btn', onclick: () => confirm('Unlink Google Calendar? The “Shift Planner” calendar stays in Google — you can delete it there.') && disableCalendar() }, 'Stop'))),
    h('div', { class: 'setting' },
      h('div', {}, h('div', {}, 'Include normal days'), h('div', { class: 'muted small' }, 'The automatic 09–15 working days')),
      switchEl(c.normal, () => setIncludeNormal(!c.normal))),
    h('div', { class: 'setting' },
      h('div', {}, h('div', {}, 'Normal days for the phone and Mac widgets'),
        h('div', { class: `muted small ${c.widgetMessage ? 'sync-state error' : ''}` }, c.widgetMessage ? `⚠ ${c.widgetMessage}` : 'A hidden list: no events, no reminders')),
      switchEl(c.widget, () => setWidgetDays(!c.widget))),
    h('p', { class: 'muted small' }, 'Covers 4 weeks back to 6 months ahead. Your changes go to Google a few seconds after you make them; changes made in Google arrive when the app syncs (on opening it, and every 5 minutes while it’s open). If an event was changed on both sides, Google’s version wins.'));
}

// Google account: the same data on every device, via a hidden file in your Google Drive.
function googleCard(s) {
  const st = syncStatus();
  const ago = (t) => {
    if (!t) return '';
    const m = Math.round((Date.now() - t) / 60000);
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
  };
  const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'unknown');
  const line = (sm) => `${sm.shifts} shifts · ${sm.events} events · ${sm.tasks} tasks · last change ${when(sm.at)}`;
  const n = waitingChanges();
  const waiting = n ? `${n} change${n === 1 ? ' is' : 's are'} only on this device` : '';
  const statusText = {
    off: '', syncing: 'Syncing…', ok: `✓ Synced ${ago(st.at)}`, choose: '',
    paused: waiting ? `⚠ ${waiting}. Tap “Sync now” to sign in and send ${n === 1 ? 'it' : 'them'}.` : st.helper ? 'Tap “Sync now” to sign in. After that this device stays signed in.' : 'Google signs you out after about an hour. Tap “Sync now” to sign in again.',
    error: `⚠ ${st.message}${waiting ? ` ${waiting}.` : ''}`,
  }[st.state];

  if (st.choice) {
    const drive = summary(st.choice.remote);
    const here = summary(s);
    return h('section', { class: 'card google-card' },
      h('h2', {}, 'Google account'),
      h('p', {}, 'Your Google Drive already has planner data. Which copy should be kept? The other one is replaced on this device.'),
      h('div', { class: 'sync-choice' },
        h('button', { class: 'btn primary', onclick: () => resolveChoice('drive') }, 'Use Google Drive’s data', h('span', { class: 'muted small' }, line(drive))),
        h('button', { class: 'btn', onclick: () => resolveChoice('device') }, 'Keep this device’s data', h('span', { class: 'muted small' }, line(here)))));
  }
  return h('section', { class: 'card google-card' },
    h('h2', {}, 'Google account'),
    st.connected
      ? [h('div', { class: 'setting' },
          h('div', {}, h('div', {}, st.email || 'Connected'), h('div', { class: `muted small sync-state ${st.state}` }, statusText)),
          h('div', { class: 'setup-row' },
            h('button', { class: 'btn', disabled: st.state === 'syncing', onclick: () => connect() }, 'Sync now'),
            h('button', { class: 'btn', onclick: () => confirm('Stop syncing on this device? Your data stays here and in Google Drive.') && disconnect() }, 'Disconnect'))),
        h('p', { class: 'muted small' }, 'Changes sync automatically on every device where you’re connected. Your data is kept in a hidden file in your own Google Drive that only this app can see.'),
        st.stays ? h('p', { class: 'muted small' }, '🔒 This device stays signed in. Lost a device? ',
          h('a', { href: 'https://myaccount.google.com/connections', target: '_blank', rel: 'noopener' }, 'Remove the app’s access in Google'), ' to sign out everywhere.')
          : st.helper ? h('div', { class: 'setup-row' },
            h('button', { class: 'btn primary', disabled: st.state === 'syncing', onclick: () => staySignedIn() }, 'Stay signed in on this device'),
            h('span', { class: 'muted small' }, 'Sign in to Google once more, then no longer every hour.')) : null,
        tasksSection(ago),
        calendarSection(st, ago)]
      : [h('p', { class: 'muted' }, 'Connect your Google account to have the same shifts, events and tasks on your phone and computer.'),
        h('div', { class: 'setup-row' },
          h('button', { class: 'btn primary', disabled: st.state === 'syncing', onclick: () => connect() }, st.state === 'syncing' ? 'Connecting…' : 'Connect Google'),
          st.message ? h('span', { class: 'muted small sync-state error' }, `⚠ ${st.message}`) : null),
        h('p', { class: 'muted small' }, 'Google may say it “hasn’t verified this app” — that’s expected for your own app: tap Continue.')]
  );
}

// Every change shows a quiet "Saved ✓" in the corner.
function flashSaved() {
  const el = document.querySelector('.saved-flag');
  if (!el) return;
  el.classList.remove('show');
  void el.offsetWidth; // restart the fade
  el.classList.add('show');
}
const save = (fn) => { update(fn); flashSaved(); };
const saveQuiet = (fn) => { update(fn, { quiet: true }); flashSaved(); };

// Delete with an Undo note instead of an "Are you sure?" question.
const removeWithUndo = (label, fn) => { ui.open = null; removeAndOfferUndo(label, fn); };

const toggleOpen = (key) => { ui.open = ui.open === key ? null : key; rerender(); };
const durationOf = (t) => { const d = (toMin(t.end) - toMin(t.start) + 1440) % 1440; return d || 1440; };
const overnight = (t) => toMin(t.end) <= toMin(t.start);

const relTime = (isoStr) => {
  if (!isoStr) return 'never';
  const days = Math.floor((Date.now() - new Date(isoStr).getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(isoStr).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

// ---- small building blocks ----
const field = (label, input) => h('label', { class: 'ed-field' }, h('span', { class: 'ed-label' }, label), input);

const swatches = (colors, current, onPick) =>
  h('div', { class: 'swatches' }, colors.map((c) =>
    h('button', {
      class: `swatch ${c.toLowerCase() === (current || '').toLowerCase() ? 'on' : ''}`,
      style: { '--c': c }, title: c, 'aria-label': `Colour ${c}`,
      onclick: () => onPick(c),
    })));

const stepper = (minutes, onChange, { min = 15, step = 15 } = {}) =>
  h('div', { class: 'stepper' },
    h('button', { class: 'tb-btn', title: `${step} min shorter`, onclick: () => onChange(Math.max(min, minutes - step)) }, '−'),
    h('span', { class: 'stepper-val' }, fmtDur(minutes)),
    h('button', { class: 'tb-btn', title: `${step} min longer`, onclick: () => onChange(minutes + step) }, '+'));

const locationChips = (current, onPick) =>
  h('div', { class: 'chip-row' },
    getState().locations.map((l) => h('button', {
      class: `loc-chip ${l.id === current ? 'on' : ''}`, style: { '--c': l.color },
      onclick: () => onPick(l.id),
    }, h('span', { class: 'dot' }), l.name)),
    h('button', { class: `loc-chip ${!current ? 'on' : ''}`, style: { '--c': '#cbd5e1' }, onclick: () => onPick('') }, 'None'));

const doneBar = (onDelete, deleteLabel = 'Delete') =>
  h('div', { class: 'ed-actions' },
    onDelete ? h('button', { class: 'btn danger small-btn', onclick: onDelete }, deleteLabel) : null,
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn primary small-btn', onclick: () => { ui.open = null; save(() => {}); } }, 'Done'));

// A tidy summary row that opens its editor right below when tapped.
function row(key, { color, main, sub, badges = [], onDelete, editor, cls = '' }) {
  const open = ui.open === key;
  return h('div', { class: `srow-wrap ${open ? 'open' : ''} ${cls}` },
    h('div', { class: 'srow', role: 'button', tabindex: 0, onclick: () => toggleOpen(key),
      onkeydown: (e) => { if (e.key === 'Enter') toggleOpen(key); } },
      h('span', { class: 'srow-bar', style: { '--c': color } }),
      h('div', { class: 'srow-text' },
        h('div', { class: 'srow-main' }, main, badges),
        sub ? h('div', { class: 'srow-sub' }, sub) : null),
      onDelete && !open ? h('button', { class: 'icon-btn srow-del', title: 'Delete', onclick: (e) => { e.stopPropagation(); onDelete(); } }, '✕') : null,
      h('span', { class: 'srow-chev' }, open ? '▴' : '▾')),
    open ? h('div', { class: 'editor', onclick: (e) => e.stopPropagation() }, editor()) : null);
}

// ---- Shift types ----
function shiftEditor(t) {
  const set = (k) => (e) => saveQuiet((st) => (st.shiftTypes.find((x) => x.id === t.id)[k] = e.target.value));
  const setTime = (k) => (e) => { if (e.target.value) set(k)(e); rerender(); }; // a cleared time keeps the old one
  const del = t.auto ? null : () => deleteShiftType(t);
  return [
    h('div', { class: 'ed-grid' },
      field('Name', h('input', { type: 'text', value: t.name, onchange: set('name') })),
      field('Short', h('input', { type: 'text', value: t.short, maxlength: 3, class: 'short', onchange: set('short') })),
      field('Starts', h('input', { type: 'time', value: t.start, step: 300, onchange: setTime('start') })),
      field('Ends', h('input', { type: 'time', value: t.end, step: 300, onchange: setTime('end') }))),
    overnight(t) ? h('p', { class: 'ed-note' }, '↪ Ends the next morning (overnight).') : null,
    field('Usually at', locationChips(t.locationId, (id) => save((st) => (st.shiftTypes.find((x) => x.id === t.id).locationId = id)))),
    doneBar(del, 'Delete shift type'),
  ];
}

function deleteShiftType(t) {
  const used = getState().shifts.filter((x) => x.typeId === t.id).length;
  removeWithUndo(used ? `Deleted ${t.name} and its ${used} shift${used > 1 ? 's' : ''}` : `Deleted ${t.name}`, (st) => {
    st.shiftTypes = st.shiftTypes.filter((x) => x.id !== t.id);
    st.shifts = st.shifts.filter((x) => x.typeId !== t.id);
  });
}

function shiftRow(t) {
  const where = locationName(t.locationId);
  return row(`shift:${t.id}`, {
    color: locationColor(t.locationId),
    main: [h('b', {}, t.name), h('span', { class: 'short-badge' }, t.short)],
    badges: overnight(t) ? [h('span', { class: 'badge' }, '↪ overnight')] : [],
    sub: `${t.start}–${t.end} · ${fmtDur(durationOf(t))}${where ? ` · ${where}` : ''}`,
    onDelete: t.auto ? null : () => deleteShiftType(t),
    editor: () => shiftEditor(t),
  });
}

// ---- Locations ----
function locationRow(l) {
  const s = getState();
  const count = s.shifts.filter((x) => x.locationId === l.id).length;
  const del = () => removeWithUndo(`Deleted ${l.name}`, (st) => {
    st.locations = st.locations.filter((x) => x.id !== l.id);
    st.shiftTypes.forEach((t) => { if (t.locationId === l.id) t.locationId = ''; });
    st.shifts.forEach((x) => { if (x.locationId === l.id) x.locationId = ''; });
  });
  const edit = (fn) => (v) => save((st) => fn(st.locations.find((x) => x.id === l.id), v));
  return row(`loc:${l.id}`, {
    color: l.color,
    main: h('b', {}, l.name),
    sub: count ? `${count} shift${count > 1 ? 's' : ''} entered` : 'No shifts entered yet',
    onDelete: del,
    editor: () => [
      field('Name', h('input', { type: 'text', value: l.name, onchange: (e) => saveQuiet((st) => (st.locations.find((x) => x.id === l.id).name = e.target.value)) })),
      field('Shade', swatches(LOCATION_SHADES, l.color, edit((x, c) => (x.color = c)))),
      doneBar(del, 'Delete location'),
    ],
  });
}

// ---- Categories & activities ----
function categoryRow(t) {
  const s = getState();
  const used = s.blocks.filter((x) => x.typeId === t.id).length;
  const cat = (st) => st.blockTypes.find((x) => x.id === t.id);
  const del = () => removeWithUndo(used ? `Deleted ${t.name} and its ${used} event${used > 1 ? 's' : ''}` : `Deleted ${t.name}`, (st) => {
    st.blockTypes = st.blockTypes.filter((x) => x.id !== t.id);
    st.blocks = st.blocks.filter((x) => x.typeId !== t.id);
  });
  const addActivity = () => {
    const id = uid();
    save((st) => cat(st).activities.push({ id, name: 'New activity', minutes: 60 }));
    rootEl.querySelector(`[data-act="${id}"]`)?.select();
  };

  return row(`cat:${t.id}`, {
    color: t.color,
    cls: 'cat-row',
    main: h('b', {}, t.name),
    badges: t.goal ? [h('span', { class: 'badge goal' }, `🎯 ${t.goal}× a week`)] : [],
    sub: t.activities.length
      ? h('div', { class: 'act-chips' }, t.activities.map((a) => h('span', { class: 'act-chip' }, a.name, h('span', { class: 'muted' }, ` ${fmtDur(a.minutes)}`))))
      : h('span', { class: 'muted' }, 'No quick activities yet'),
    onDelete: del,
    editor: () => [
      h('div', { class: 'ed-grid two' },
        field('Name', h('input', { type: 'text', value: t.name, onchange: (e) => saveQuiet((st) => (cat(st).name = e.target.value)) })),
        field('Colour', swatches(CATEGORY_COLORS, t.color, (c) => save((st) => (cat(st).color = c))))),
      field('Weekly goal', h('div', { class: 'goal-ctl' },
        h('div', { class: 'stepper' },
          h('button', { class: 'tb-btn', title: 'Less often', onclick: () => save((st) => (cat(st).goal = Math.max(0, (cat(st).goal || 0) - 1))) }, '−'),
          h('span', { class: 'stepper-val goal-val' }, t.goal ? `${t.goal}× a week` : 'No goal'),
          h('button', { class: 'tb-btn', title: 'More often', onclick: () => save((st) => (cat(st).goal = Math.min(14, (cat(st).goal || 0) + 1))) }, '+')),
        h('span', { class: 'muted small' }, 'Shown on the week and in Stats'))),
      h('div', { class: 'ed-label' }, 'Quick activities · tapping one on the week places it with this length'),
      h('div', { class: 'act-edit' },
        t.activities.map((a) => {
          const act = (st) => cat(st).activities.find((x) => x.id === a.id);
          return h('div', { class: 'act-edit-row' },
            h('input', { type: 'text', value: a.name, dataset: { act: a.id }, 'aria-label': 'Activity name',
              onchange: (e) => saveQuiet((st) => (act(st).name = e.target.value)) }),
            stepper(a.minutes, (m) => save((st) => (act(st).minutes = m))),
            h('button', { class: 'icon-btn', title: 'Delete activity',
              onclick: () => removeWithUndo(`Deleted ${a.name}`, (st) => { cat(st).activities = cat(st).activities.filter((x) => x.id !== a.id); }) }, '✕'));
        }),
        h('button', { class: 'btn small-btn', onclick: addActivity }, '+ Add activity')),
      doneBar(del, 'Delete category'),
    ],
  });
}

// ---- Week view ----
const segmented = (options, current, onPick) =>
  h('div', { class: 'segmented setting-seg' }, options.map(([v, label]) =>
    h('button', { class: v === current ? 'active' : '', onclick: () => onPick(v) }, label)));

function switchEl(on, onclick) {
  return h('button', { class: 'setting-switch', role: 'switch', 'aria-checked': String(on), onclick },
    h('span', { class: `switch ${on ? 'on' : ''}` }));
}

export function renderSetup(root) {
  rootEl = root;
  const s = getState();

  const addAndOpen = (prefix, fn) => {
    const id = uid();
    ui.open = `${prefix}:${id}`;
    save((st) => fn(st, id));
    rootEl.querySelector('.srow-wrap.open input')?.select();
  };

  // --- Backup ---
  const exportData = () => {
    saveQuiet((st) => (st.settings.lastBackup = new Date().toISOString()));
    const blob = new Blob([JSON.stringify(getState(), null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `shift-planner-backup-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    URL.revokeObjectURL(a.href);
    rerender();
  };
  const importInput = h('input', {
    type: 'file', accept: 'application/json', hidden: true,
    onchange: async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data.shifts) || !Array.isArray(data.shiftTypes)) throw new Error('Not a backup file');
        if (confirm('Replace everything in this browser with this backup?')) replaceAll(data);
      } catch (err) {
        alert(`Could not import: ${err.message}`);
      }
    },
  });

  const normal = s.shiftTypes.find((t) => t.auto);
  const autoOn = s.settings.autoNormal !== false;
  const normalDays = s.settings.normalDays || [1, 2, 3, 4, 5];
  const others = s.shiftTypes.filter((t) => !t.auto);
  const gapOptions = [0, 15, 30, 45, 60, 90];
  const gapSelect = h('select', { onchange: (e) => save((st) => (st.settings.minGap = Number(e.target.value))) },
    gapOptions.map((m) => h('option', { value: m }, m ? fmtDur(m) : 'show all gaps')));
  gapSelect.value = String(gapOptions.includes(s.settings.minGap) ? s.settings.minGap : 30);
  const timeInput = (key) => h('input', { type: 'time', value: s.settings[key], step: 900, onchange: (e) => {
    if (!e.target.value) e.target.value = s.settings[key]; // cleared: keep the old time
    else save((st) => (st.settings[key] = e.target.value));
  } });

  const tabs = {
    shifts: () => [
      h('section', { class: 'card' },
        h('h2', {}, 'Shift types'),
        normal ? h('div', { class: 'auto-box' },
          row(`shift:${normal.id}`, {
            color: locationColor(normal.locationId),
            main: [h('b', {}, normal.name), h('span', { class: 'badge auto' }, 'automatic')],
            sub: `${normal.start}–${normal.end} · ${fmtDur(durationOf(normal))}${normal.locationId ? ` · ${locationName(normal.locationId)}` : ''}`,
            editor: () => shiftEditor(normal),
          }),
          h('div', { class: 'auto-settings' },
            h('div', { class: 'auto-line' },
              switchEl(autoOn, () => save((st) => (st.settings.autoNormal = !autoOn))),
              h('span', {}, autoOn ? 'Fill in automatically on' : 'Automatic normal days are off'),
              autoOn ? h('div', { class: 'day-chips' }, WEEKDAYS.map(([n, label]) => h('button', {
                class: `day-chip ${normalDays.includes(n) ? 'on' : ''}`, 'aria-pressed': String(normalDays.includes(n)),
                onclick: () => save((st) => {
                  const cur = st.settings.normalDays || [1, 2, 3, 4, 5];
                  st.settings.normalDays = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n].sort();
                }),
              }, label))) : null),
            autoOn ? h('p', { class: 'auto-rule' }, 'When nothing else is entered that day — except a night shift’s day and the day after, days off and Berlin holidays, and only in months you’ve entered shifts.') : null)) : null,
        h('div', { class: 'srows' }, others.map(shiftRow)),
        h('button', { class: 'btn add-btn', onclick: () => addAndOpen('shift', (st, id) => st.shiftTypes.push({ id, name: 'New shift', short: 'X', start: '09:00', end: '17:00', color: '#475569', locationId: '' })) }, '+ Add shift type')
      ),
      h('section', { class: 'card' },
        h('h2', {}, 'Locations'),
        h('p', { class: 'muted' }, 'Shifts are coloured by where they are.'),
        h('div', { class: 'srows' }, s.locations.map(locationRow)),
        h('button', { class: 'btn add-btn', onclick: () => addAndOpen('loc', (st, id) => st.locations.push({ id, name: 'New location', color: LOCATION_SHADES.find((c) => !st.locations.some((l) => l.color === c)) || LOCATION_SHADES[0] })) }, '+ Add location')
      ),
      h('section', { class: 'card' },
        h('h2', {}, 'Vacation'),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Urlaub days per year'),
            h('div', { class: 'muted small' }, `${vacationUsed(s, new Date().getFullYear())} used in ${new Date().getFullYear()} · paint 🌴 Urlaub in Month → Edit shifts`)),
          h('div', { class: 'stepper' },
            h('button', { class: 'tb-btn', onclick: () => save((st) => (st.settings.vacationDays = Math.max(0, (Number(st.settings.vacationDays) || 0) - 1))) }, '−'),
            h('span', { class: 'stepper-val' }, `${Number(s.settings.vacationDays) || 0} days`),
            h('button', { class: 'tb-btn', onclick: () => save((st) => (st.settings.vacationDays = (Number(st.settings.vacationDays) || 0) + 1)) }, '+')))
      ),
    ],
    categories: () => [
      h('section', { class: 'card' },
        h('h2', {}, 'Categories & activities'),
        h('p', { class: 'muted' }, 'What you plan into your week. Tap one to change its colour or quick activities.'),
        h('div', { class: 'srows' }, s.blockTypes.map(categoryRow)),
        h('button', { class: 'btn add-btn', onclick: () => addAndOpen('cat', (st, id) => st.blockTypes.push({ id, name: 'New category', color: CATEGORY_COLORS.find((c) => !st.blockTypes.some((b) => b.color === c)) || CATEGORY_COLORS[0], activities: [] })) }, '+ Add category')
      ),
    ],
    week: () => [
      h('section', { class: 'card' },
        h('h2', {}, 'Week view'),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Free time window'), h('div', { class: 'muted small' }, 'Only this part of the day counts as free time')),
          h('div', { class: 'setting-ctl' }, timeInput('freeStart'), h('span', { class: 'muted' }, '–'), timeInput('freeEnd'))),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Ignore gaps shorter than'), h('div', { class: 'muted small' }, 'Tiny gaps between things aren’t counted as free')),
          h('div', { class: 'setting-ctl' }, gapSelect)),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Grid density'), h('div', { class: 'muted small' }, 'How tall an hour is in the week')),
          segmented([['compact', 'Compact'], ['normal', 'Normal'], ['roomy', 'Roomy']], s.settings.density || 'normal',
            (v) => save((st) => (st.settings.density = v)))),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Snap to'), h('div', { class: 'muted small' }, 'Step for placing, moving and resizing events')),
          segmented([[5, '5 min'], [15, '15 min'], [30, '30 min']], Number(s.settings.snap) || 15,
            (v) => save((st) => (st.settings.snap = v)))),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Night hours'), h('div', { class: 'muted small' }, `Show ${s.settings.freeEnd}–${s.settings.freeStart} in the week`)),
          switchEl(!s.settings.hideNight, () => save((st) => (st.settings.hideNight = !st.settings.hideNight)))),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Free time labels'), h('div', { class: 'muted small' }, 'Show how many hours each gap has')),
          switchEl(s.settings.showFree !== false, () => save((st) => (st.settings.showFree = st.settings.showFree === false))))
      ),
    ],
    backup: () => [
      googleCard(s),
      h('section', { class: 'card' },
        h('h2', {}, 'Import calendar file'),
        h('p', { class: 'muted' }, 'Add events from an .ics file (from Outlook, Apple Calendar, Google Calendar, a booking email …). You choose which ones before anything is added.'),
        h('div', { class: 'setup-row' },
          h('button', { class: 'btn', onclick: importIcsFile }, '⤒ Choose .ics file'))),
      h('section', { class: 'card' },
        h('h2', {}, 'Backup'),
        h('p', { class: 'muted' }, 'A file with all your data, to keep somewhere safe or to move it by hand.'),
        h('div', { class: 'setup-row' },
          h('button', { class: 'btn', onclick: exportData }, '⤓ Export backup'),
          h('button', { class: 'btn', onclick: () => importInput.click() }, '⤒ Import backup'),
          importInput,
          h('span', { class: `muted small backup-age ${!s.settings.lastBackup ? 'never' : ''}` }, `Last backup: ${relTime(s.settings.lastBackup)}`))
      ),
      h('section', { class: 'danger-zone' },
        h('div', {}, h('b', {}, 'Reset everything'), h('div', { class: 'muted small' }, 'Deletes all shifts, events, tasks and settings in this browser. This can’t be undone.')),
        h('button', { class: 'btn danger', onclick: () => confirm('Delete all shifts, events, tasks and settings? This can’t be undone.') && resetAll() }, 'Reset…')
      ),
    ],
  };

  root.replaceChildren(
    h('div', { class: 'setup' },
      h('nav', { class: 'segmented setup-tabs', role: 'tablist' },
        TABS.map(([id, label]) => h('button', {
          class: ui.tab === id ? 'active' : '', role: 'tab', 'aria-selected': String(ui.tab === id),
          onclick: () => { ui.tab = id; ui.open = null; rerender(); },
        }, label))),
      tabs[ui.tab](),
      h('div', { class: 'saved-flag', 'aria-live': 'polite' }, 'Saved ✓')
    )
  );
}
