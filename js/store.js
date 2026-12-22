// App state and persistence.
// Everything is saved in this browser (localStorage). The rest of the app only
// talks to this module. sync.js copies the state to Google Drive so every
// device sees the same data.

const KEY = 'shiftplanner.v1';
export const NO_LOCATION_COLOR = '#9aa5b5'; // shifts without a location

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

const act = (id, name, minutes) => ({ id, name, minutes });

function defaultBlockTypes() {
  return [
    { id: 'work', name: 'Work', color: '#475f8a', activities: [
      act('exam', 'Patient examination', 90),
      act('gutachten', 'Working on Gutachten', 120),
    ] },
    { id: 'sport', name: 'Exercise', color: '#16a34a', activities: [
      act('gym', 'Gym', 90),
      act('dance', 'Dance class', 60),
      act('run', 'Running', 45),
    ] },
    { id: 'social', name: 'Social', color: '#db2777', activities: [
      act('lunch', 'Lunch', 90),
      act('friend', 'Meeting a friend', 120),
      act('party', 'Party', 240),
    ] },
    { id: 'errands', name: 'Errands', color: '#ea580c', activities: [
      act('cooking', 'Cooking', 60),
      act('home', 'Organizing home', 60),
      act('shopping', 'Shopping', 60),
    ] },
  ];
}

// Example tasks so the Tasks panel has something to show before Google Tasks is connected.
function exampleTasks() {
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const t = (id, title, due, time, minutes, typeId) => ({ id: `demo-${id}`, title, due, time, minutes, typeId, done: false, demo: true });
  return [
    t('insurance', 'Call insurance', day(1), '16:30', 15, 'errands'),
    t('gutachten', 'Finish Gutachten draft', day(3), '', 120, 'work'),
    t('present', 'Buy birthday present', day(5), '18:00', 15, 'errands'),
    t('dentist', 'Book dentist appointment', day(2), '08:15', 15, 'errands'),
    t('trip', 'Plan weekend trip with friends', '', '', 15, 'social'),
  ];
}

function defaults() {
  const loc = [
    // Shifts are coloured by location: shades of the same blue-grey.
    { id: 'buch', name: 'Buch', color: '#4f6a8f' },
    { id: 'lichtenrade', name: 'Lichtenrade', color: '#34425e' },
    { id: 'reinickendorf', name: 'Reinickendorf', color: '#7385a3' },
  ];
  return {
    version: 12,
    settings: {
      freeStart: '07:00',
      freeEnd: '23:00',
      minGap: 30, // minutes; shorter gaps aren't shown as free time
      vacationDays: 30, // Urlaub allowance per year
    },
    locations: loc,
    shiftTypes: [
      // auto: added on weekdays without a shift instead of being painted (see schedule.js)
      { id: 'normal', name: 'Normal day', short: 'N', start: '09:00', end: '15:00', color: '#8391a7', locationId: 'reinickendorf', auto: true },
      { id: 'frueh', name: 'Frühdienst', short: 'F', start: '08:00', end: '12:00', color: '#5b6b85', locationId: 'lichtenrade' },
      { id: 'spaet', name: 'Spätdienst', short: 'S', start: '12:00', end: '20:00', color: '#4a5872', locationId: 'lichtenrade' },
      { id: 'nacht', name: 'Nachtdienst', short: 'Na', start: '20:00', end: '08:00', color: '#2f3a52', locationId: 'lichtenrade' },
      { id: 'tag', name: 'Tagedienst', short: 'T', start: '08:00', end: '20:00', color: '#3d4a63', locationId: 'lichtenrade' },
    ],
    // Work is kept in one blue-grey family; these categories bring the colour.
    // Each category has quick activities with a standard length (minutes).
    blockTypes: defaultBlockTypes(),
    // { id, date: 'YYYY-MM-DD', typeId, start: 'HH:MM', end: 'HH:MM', locationId, reminders? }
    // reminders (shifts, events, tasks): [{ min: minutes before } | { at: 'HH:MM' that day }]; see reminders.js
    // end <= start means the shift runs past midnight into the next day.
    shifts: [],
    // { id, date, typeId, title, start, end, repeat?: { every: 'day'|'week'|'2weeks'|'month'|'year', until: '' }, skip?: ['YYYY-MM-DD'] }
    // A block with `repeat` is a series: it shows on every matching date from `date` on, except `skip`.
    // Like shifts, end <= start runs past midnight into the next day; always under 24 hours (00:00–00:00 is a whole day).
    // Optional: place, info, taskId, reminders, icsUid (UID from an imported calendar file, to skip it next time).
    blocks: [],
    // All-day / multi-day events: { id, title, start: 'YYYY-MM-DD', end: 'YYYY-MM-DD', typeId: '' | category id }
    allDay: [],
    // 'YYYY-MM-DD' vacation (Urlaub) days: like days off, and counted against settings.vacationDays.
    vacation: [],
    // 'YYYY-MM-DD' weekdays marked as off (vacation, sick…): no automatic normal day.
    daysOff: [],
    // 'YYYY-MM-DD' home office days: just a marker; shifts and hours stay as they are.
    homeOffice: [],
    // { id, title, due: 'YYYY-MM-DD' | '', time: 'HH:MM' | '', minutes, typeId, notes?, reminders?, done, demo }
    // Local for now; Google Tasks will feed this list once connected.
    tasks: exampleTasks(),
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return migrate({ ...defaults(), ...JSON.parse(raw) });
  } catch (e) {
    console.warn('Could not read saved data, starting fresh', e);
  }
  return defaults();
}

// Bring older saved data up to date.
function migrate(s) {
  if (!Array.isArray(s.daysOff)) s.daysOff = [];
  if (!s.shiftTypes.some((t) => t.auto)) {
    const normal = s.shiftTypes.find((t) => t.id === 'normal');
    if (normal) normal.auto = true;
  }
  if ((s.version || 1) < 2) {
    // v2: work shifts share one colour family; categories are Exercise, Social, Errands.
    const fresh = defaults();
    for (const t of s.shiftTypes) {
      const d = fresh.shiftTypes.find((x) => x.id === t.id);
      if (d) t.color = d.color;
    }
    const sport = s.blockTypes.find((t) => t.id === 'sport');
    if (sport && sport.name === 'Sport') sport.name = 'Exercise';
    if (!s.blocks.some((b) => b.typeId === 'personal')) s.blockTypes = s.blockTypes.filter((t) => t.id !== 'personal');
    s.version = 2;
  }
  if (s.version < 3) {
    // v3: a Work category, and quick activities with standard lengths per category.
    const fresh = defaultBlockTypes();
    for (const t of s.blockTypes) {
      if (!Array.isArray(t.activities)) t.activities = fresh.find((x) => x.id === t.id)?.activities || [];
    }
    if (!s.blockTypes.some((t) => t.id === 'work')) s.blockTypes.unshift(fresh[0]);
    s.version = 3;
  }
  if (s.version < 4) {
    // v4: shifts are coloured by location; normal days default to Reinickendorf,
    // the other shifts to Lichtenrade; shifts without a location get their type's default.
    const fresh = defaults();
    for (const l of s.locations) if (!l.color) l.color = fresh.locations.find((x) => x.id === l.id)?.color || NO_LOCATION_COLOR;
    for (const t of s.shiftTypes) {
      const d = fresh.shiftTypes.find((x) => x.id === t.id);
      if (d && !t.locationId) t.locationId = d.locationId;
    }
    for (const x of s.shifts) if (!x.locationId) x.locationId = s.shiftTypes.find((t) => t.id === x.typeId)?.locationId || '';
    s.version = 4;
  }
  if (s.version < 5) {
    // v5: a task list (examples until Google Tasks is connected).
    if (!Array.isArray(s.tasks)) s.tasks = exampleTasks();
    s.version = 5;
  }
  if (s.version < 6) s.version = 6; // v6: repeating events, all-day events, vacation days
  if (s.version < 7) { // v7: home office days
    if (!Array.isArray(s.homeOffice)) s.homeOffice = [];
    s.version = 7;
  }
  if (s.version < 8) s.version = 8; // v8: optional reminders on shifts, events and tasks (nothing to convert)
  if (s.version < 9) s.version = 9; // v9: events can repeat yearly (nothing to convert)
  if (s.version < 10) s.version = 10; // v10: optional gcalWidget / gcalWidgetId, normal days for the phone widget (nothing to convert)
  if (s.version < 11) {
    // v11: events may run past midnight (end at or before start). The same start and end used to mean "until midnight".
    // Only those are changed: a sync with an older device can run this step again on newer data.
    s.blocks.forEach((b) => { if (b.start === b.end) b.end = '00:00'; });
    s.version = 11;
  }
  if (s.version < 12) s.version = 12; // v12: optional settings.sideFolded, the narrow sidebar on the Mac (nothing to convert)
  if (!s.settings.freeStart) s.settings.freeStart = '07:00'; // could be cleared by mistake before
  if (!s.settings.freeEnd) s.settings.freeEnd = '23:00';
  if (!Array.isArray(s.homeOffice)) s.homeOffice = [];
  if (!Array.isArray(s.tasks)) s.tasks = [];
  if (!Array.isArray(s.allDay)) s.allDay = [];
  if (!Array.isArray(s.vacation)) s.vacation = [];
  if (s.settings.vacationDays == null) s.settings.vacationDays = 30;
  s.tasks.forEach((t) => { if (t.time == null) t.time = ''; });
  s.blockTypes.forEach((t) => { if (!Array.isArray(t.activities)) t.activities = []; });
  return s;
}

let state = load();
const listeners = new Set();

export const getState = () => state;

// quiet: save without re-rendering (used while typing in the setup forms,
// so the input you're in doesn't get replaced under you).
// fromSync: the change came from Google Drive, so it isn't a local edit to upload.
const changeListeners = new Set();
export function update(fn, { quiet = false, fromSync = false } = {}) {
  fn(state);
  // When this device last edited anything; always later than before, even if a device's clock is off.
  if (!fromSync) state.updatedAt = Math.max(Date.now(), (state.updatedAt || 0) + 1);
  localStorage.setItem(KEY, JSON.stringify(state));
  if (!quiet) listeners.forEach((l) => l(state));
  if (!fromSync) changeListeners.forEach((l) => l(state));
}
// Called after every local edit (Google Drive sync uses it to upload).
export const onLocalChange = (fn) => changeListeners.add(fn);

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function replaceAll(next, { fromSync = false } = {}) {
  update((s) => {
    Object.keys(s).forEach((k) => delete s[k]);
    Object.assign(s, migrate({ ...defaults(), ...next }));
  }, { fromSync });
}

export const resetAll = () => replaceAll(defaults());

// Lookups with safe fallbacks, so deleted types/locations don't break rendering.
export const shiftType = (id) =>
  state.shiftTypes.find((t) => t.id === id) || { id, name: 'Unknown shift', short: '?', color: '#9ca3af' };
export const blockType = (id) =>
  state.blockTypes.find((t) => t.id === id) || { id, name: 'Block', color: '#9ca3af', activities: [] }; // e.g. a deleted category
export const locationName = (id) => state.locations.find((l) => l.id === id)?.name || '';

export const locationColor = (id) => state.locations.find((l) => l.id === id)?.color || NO_LOCATION_COLOR;
// A shift's colour comes from where it is, not what kind of shift it is.
export const shiftColor = (shift) => locationColor(shift.locationId);
