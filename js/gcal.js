// Google Calendar copy (one way: planner → Google).
// Shifts, events, all-day events and Urlaub days from 4 weeks ago to 6 months ahead are mirrored
// into a calendar called "Shift Planner" that this app creates. Your other calendars are never
// touched — the permission used only covers calendars this app made.
//
// Each planner item gets a fixed Google event id (derived from its own id), so running the copy
// twice — or from two devices at once — updates the same events instead of duplicating them.
import { getState, update, shiftType, blockType, locationName } from './store.js';
import { api, hasScope, requestScope, CAL_SCOPE, onSynced, tokenValid, notifyStatus } from './sync.js';
import { shiftsOn, blocksOn, isVacation } from './schedule.js';
import { addDays, iso, parse, today, toMin } from './dates.js';

const BASE = 'https://www.googleapis.com/calendar/v3';
const TZ = 'Europe/Berlin';
const PAST_DAYS = 28;
const AHEAD_DAYS = 183;
const LOCAL_KEY = 'shiftplanner.gcal'; // this device's last run: { at, count, sig, message }

let local = (() => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || {}; } catch { return {}; } })();
let working = false;
const saveLocal = () => localStorage.setItem(LOCAL_KEY, JSON.stringify(local));

export const gcalStatus = () => {
  const s = getState();
  return {
    on: !!s.settings.gcalOn,
    allowed: hasScope(CAL_SCOPE),
    signedIn: tokenValid(),
    working,
    at: local.at || null,
    count: local.count || 0,
    message: local.message || '',
    normal: s.settings.gcalNormal !== false,
  };
};

// ----- what Google Calendar should contain -----
// Google's event colours; each category gets the closest one. Shifts are grey.
const GOOGLE_COLORS = { 1: '#7986cb', 2: '#33b679', 3: '#8e24aa', 4: '#e67c73', 5: '#f6bf26', 6: '#f4511e', 7: '#039be5', 8: '#616161', 9: '#3f51b5', 10: '#0b8043', 11: '#d50000' };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function nearestColor(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return '8';
  const [r, g, b] = rgb(hex);
  let best = '8';
  let bestD = Infinity;
  for (const [id, c] of Object.entries(GOOGLE_COLORS)) {
    const [r2, g2, b2] = rgb(c);
    const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}
const timed = (date, hm) => ({ dateTime: `${date}T${hm}:00`, timeZone: TZ });
const nextDay = (d) => iso(addDays(parse(d), 1));
const blockLabel = (b) => {
  const t = blockType(b.typeId);
  return b.note || t.activities?.find((a) => a.id === b.activityId)?.name || b.title || t.name;
};

function windowDays() {
  const from = addDays(today(), -PAST_DAYS);
  return Array.from({ length: PAST_DAYS + AHEAD_DAYS + 1 }, (_, i) => iso(addDays(from, i)));
}

function desiredEvents(s) {
  const out = new Map();
  const days = windowDays();
  const first = days[0];
  const last = days[days.length - 1];
  for (const ds of days) {
    for (const x of shiftsOn(s, ds)) {
      if (x.auto && s.settings.gcalNormal === false) continue;
      const overnight = toMin(x.end) <= toMin(x.start);
      out.set(`s:${x.id}`, {
        summary: shiftType(x.typeId).name,
        location: locationName(x.locationId) || '',
        description: x.auto ? 'Normal working day (added automatically by Shift Planner)' : '',
        start: timed(ds, x.start), end: timed(overnight ? nextDay(ds) : ds, x.end),
        colorId: '8',
      });
    }
    for (const b of blocksOn(s, ds)) {
      const overnight = toMin(b.end) <= toMin(b.start);
      out.set(`b:${b.id}`, {
        summary: blockLabel(b),
        location: b.place || '',
        description: b.info || '',
        start: timed(ds, b.start), end: timed(overnight ? nextDay(ds) : ds, overnight ? '00:00' : b.end),
        colorId: nearestColor(blockType(b.typeId).color),
      });
    }
    if (isVacation(s, ds)) {
      out.set(`v:${ds}`, { summary: '🌴 Urlaub', start: { date: ds }, end: { date: nextDay(ds) }, transparency: 'transparent', colorId: '7' });
    }
  }
  for (const e of s.allDay) {
    if (e.end < first || e.start > last) continue;
    out.set(`a:${e.id}`, {
      summary: e.title || 'Untitled', start: { date: e.start }, end: { date: nextDay(e.end) }, transparency: 'transparent',
      ...(e.typeId ? { colorId: nearestColor(blockType(e.typeId).color) } : {}),
    });
  }
  return out;
}

// Google event ids may only use 0-9 and a-v: the planner key, written as hex, fits.
const eventId = (key) => `sp${Array.from(new TextEncoder().encode(key), (b) => b.toString(16).padStart(2, '0')).join('')}`;
function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// ----- talking to Google -----
const json = (body) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(url, opts = {}, tries = 4) {
  const res = await api(url, { ...opts, raw: true });
  if ((res.status === 403 || res.status === 429 || res.status >= 500) && tries > 1) {
    await wait((5 - tries) * 1500 + Math.random() * 500); // Google asks us to slow down: wait and retry
    return call(url, opts, tries - 1);
  }
  return res;
}

async function ensureCalendar() {
  const id = getState().settings.gcalId;
  if (id) {
    const r = await call(`${BASE}/calendars/${encodeURIComponent(id)}`);
    if (r.ok) return id;
    if (r.status !== 404 && r.status !== 403) throw new Error(`Google Calendar error ${r.status}`);
  }
  // First time (or the calendar was deleted in Google): make a new one.
  const r = await call(`${BASE}/calendars`, { method: 'POST', ...json({ summary: 'Shift Planner', description: 'Shifts and events copied from the Shift Planner app.', timeZone: TZ }) });
  if (!r.ok) throw new Error(`Couldn’t create the calendar (${r.status})`);
  const created = (await r.json()).id;
  update((st) => (st.settings.gcalId = created)); // shared through Drive, so other devices use the same calendar
  return created;
}

async function existingEvents(calId) {
  const days = windowDays();
  const timeMin = new Date(`${days[0]}T00:00:00`).toISOString();
  const timeMax = new Date(`${nextDay(days[days.length - 1])}T00:00:00`).toISOString();
  const found = new Map();
  let page = '';
  do {
    const r = await call(`${BASE}/calendars/${encodeURIComponent(calId)}/events?maxResults=2500&showDeleted=false&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&fields=items(id,extendedProperties),nextPageToken${page ? `&pageToken=${page}` : ''}`);
    if (!r.ok) throw new Error(`Google Calendar error ${r.status}`);
    const j = await r.json();
    for (const it of j.items || []) found.set(it.id, it.extendedProperties?.private?.h || '');
    page = j.nextPageToken || '';
  } while (page);
  return found;
}

// A few requests at a time, so a first copy of a few hundred events stays quick but polite.
async function pool(tasks, size = 4) {
  let i = 0;
  const errors = [];
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < tasks.length) {
      const t = tasks[i++];
      try { await t(); } catch (e) { errors.push(e); if (e.expired) throw e; }
    }
  }));
  if (errors.length) throw errors[0];
}

export async function copyNow({ force = false } = {}) {
  const s = getState();
  if (working || !s.settings.gcalOn || !hasScope(CAL_SCOPE)) return;
  const want = desiredEvents(s);
  const bodies = new Map([...want].map(([key, body]) => {
    const h = hash(JSON.stringify(body));
    return [eventId(key), { ...body, id: eventId(key), extendedProperties: { private: { h } }, h }];
  }));
  const sig = hash([...bodies.values()].map((b) => b.id + b.h).sort().join('|') + (s.settings.gcalId || ''));
  // Nothing changed since this device's last copy (and it's recent): skip.
  if (!force && local.sig === sig && Date.now() - (local.at || 0) < 6 * 3600_000) return;

  working = true;
  local.message = '';
  notifyStatus();
  try {
    const calId = await ensureCalendar();
    const have = await existingEvents(calId);
    const url = `${BASE}/calendars/${encodeURIComponent(calId)}/events`;
    const tasks = [];
    for (const [id, b] of bodies) {
      const { h, ...body } = b;
      if (!have.has(id)) {
        tasks.push(async () => {
          let r = await call(url, { method: 'POST', ...json(body) });
          if (r.status === 409) r = await call(`${url}/${id}`, { method: 'PUT', ...json({ ...body, status: 'confirmed' }) }); // was deleted before: bring it back
          if (!r.ok) throw new Error(`Google Calendar error ${r.status}`);
        });
      } else if (have.get(id) !== h) {
        tasks.push(async () => {
          const r = await call(`${url}/${id}`, { method: 'PUT', ...json(body) });
          if (!r.ok) throw new Error(`Google Calendar error ${r.status}`);
        });
      }
    }
    for (const id of have.keys()) {
      if (!bodies.has(id)) {
        tasks.push(async () => {
          const r = await call(`${url}/${id}`, { method: 'DELETE' });
          if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google Calendar error ${r.status}`);
        });
      }
    }
    await pool(tasks);
    local = { at: Date.now(), count: bodies.size, sig, message: '' };
  } catch (e) {
    local.message = e.expired ? '' : e.message;
  } finally {
    working = false;
    saveLocal();
    notifyStatus();
  }
}

// What would be copied (for checking), without contacting Google.
export const previewEvents = () => [...desiredEvents(getState())].map(([key, b]) => ({ id: eventId(key), ...b }));

// Settings buttons (from a tap).
export async function enableCalendar() {
  try {
    if (!hasScope(CAL_SCOPE) && !(await requestScope(CAL_SCOPE))) {
      local.message = 'Google Calendar access wasn’t allowed.';
      saveLocal();
      return notifyStatus();
    }
    update((st) => (st.settings.gcalOn = true));
    await copyNow({ force: true });
  } catch (e) {
    local.message = e.message;
    saveLocal();
    notifyStatus();
  }
}
export function disableCalendar() {
  update((st) => (st.settings.gcalOn = false));
  local = {};
  saveLocal();
  notifyStatus();
}
export function setIncludeNormal(on) {
  update((st) => (st.settings.gcalNormal = on));
}

// After every Drive sync (i.e. after changes, on opening the app, every few minutes).
let timer = null;
onSynced(() => {
  clearTimeout(timer);
  timer = setTimeout(() => copyNow(), 2500);
});
