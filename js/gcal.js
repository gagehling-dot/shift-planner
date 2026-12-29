// Google Calendar link (two way).
// Shifts, events, all-day events, Urlaub and home office days from 4 weeks ago to 6 months ahead are mirrored
// into a calendar called "Shift Planner" that this app creates. Your other calendars are never
// touched — the permission used only covers calendars this app made.
//
// Changes made in that calendar (by you or by Claude) come back: edited events update the planner
// item, deleted ones are deleted here, and new ones become planner items (a shift if the name is a
// shift type, Urlaub if it says Urlaub, a home office day if it says Home office, otherwise an event with a guessed category). If an item was
// changed on both sides, Google's version wins. A copy of the data is kept before applying.
//
// Each planner item gets a fixed Google event id (derived from its own id), so running the copy
// twice — or from two devices at once — updates the same events instead of duplicating them.
//
// Reminders become Google Calendar alerts on the item's event, so the phone notifies even when the
// app is closed. A task with reminders that isn't on the calendar gets a small "☑" event for them.
//
// For the Android widget, normal days can also go into a second calendar, as a list inside one event
// dated last month: the widget can read it, but no normal days show up in Google Calendar or on the
// phone's home screen, and nothing sends a reminder. That list only goes to Google, never back.
import { getState, update, uid, shiftType, blockType, locationName, locationColor } from './store.js';
import { api, hasScope, requestScope, onScopeAnswer, CAL_SCOPE, onSynced, tokenValid, notifyStatus } from './sync.js';
import { autoNormal, shiftsOn, blocksOn, isVacation, isHomeOffice } from './schedule.js';
import { addDays, endMin, endTime, iso, parse, today, toMin, fromMin } from './dates.js';
import { berlinHoliday } from './holidays.js';
import { googleReminders } from './reminders.js';
import { readRule } from './rrule.js';

const BASE = 'https://www.googleapis.com/calendar/v3';
const TZ = 'Europe/Berlin';
const PAST_DAYS = 28;
const AHEAD_DAYS = 183;
const LOCAL_KEY = 'shiftplanner.gcal'; // this device's last run: { at, count, sig, message }

let local = (() => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || {}; } catch { return {}; } })();
let working = false;
let again = false; // something asked for a copy while one was running: run once more afterwards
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
    widget: !!s.settings.gcalWidget,
    widgetMessage: local.widgetMessage || '',
    pulled: local.pulled || null, // { count, at }: last time changes came in from Google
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
// Alerts for an item (only added once it has ever had reminders, so other events stay as they are).
const alerts = (list, start) => { const r = googleReminders(list, toMin(start)); return r ? { reminders: r } : {}; };
// A normal working day only alerts when you gave it a reminder yourself. Without this, Google adds the
// calendar's standard alert, also to a normal day you changed (then it's stored as a shift).
const shiftAlerts = (x) => alerts(x.reminders ?? (x.auto || shiftType(x.typeId).auto ? [] : undefined), x.start);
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
      const overnight = endMin(x) >= 1440;
      out.set(`s:${x.id}`, {
        summary: shiftType(x.typeId).name,
        location: locationName(x.locationId) || '',
        description: x.auto ? 'Normal working day (added automatically by Shift Planner)' : '',
        start: timed(ds, x.start), end: timed(overnight ? nextDay(ds) : ds, x.end),
        colorId: '8',
        ...shiftAlerts(x),
      });
    }
    for (const b of blocksOn(s, ds)) {
      const end = endMin(b);
      // A planned task's event takes the task's reminders unless it has its own.
      const rem = b.reminders ?? (b.taskId ? s.tasks.find((t) => t.id === b.taskId)?.reminders : undefined);
      out.set(`b:${b.id}`, {
        summary: blockLabel(b),
        location: b.place || '',
        description: b.info || '',
        start: timed(ds, b.start), end: timed(end >= 1440 ? nextDay(ds) : ds, endTime(end)),
        colorId: nearestColor(blockType(b.typeId).color),
        ...alerts(rem, b.start),
      });
    }
    if (isVacation(s, ds)) {
      out.set(`v:${ds}`, { summary: '🌴 Urlaub', start: { date: ds }, end: { date: nextDay(ds) }, transparency: 'transparent', colorId: '7' });
    }
    if (isHomeOffice(s, ds)) {
      out.set(`h:${ds}`, { summary: '🏠 Home office', start: { date: ds }, end: { date: nextDay(ds) }, transparency: 'transparent', colorId: '5' });
    }
  }
  // Tasks with reminders that aren't on the calendar: a small event just to carry the alerts.
  // (One way only: changing it in Google does nothing here.)
  for (const t of s.tasks) {
    if (t.done || t.demo || !t.due || !t.time || !t.reminders?.length || t.due < first || t.due > last) continue;
    if (s.blocks.some((b) => b.taskId === t.id)) continue;
    const end = Math.min(toMin(t.time) + Math.max(Number(t.minutes) || 15, 15), 1439);
    out.set(`t:${t.id}`, {
      summary: `☑ ${t.title}`, description: 'Task reminder from Shift Planner',
      start: timed(t.due, t.time), end: timed(t.due, fromMin(end)), transparency: 'transparent',
      colorId: nearestColor(blockType(t.typeId).color),
      ...alerts(t.reminders, t.time),
    });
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

// ----- reading Google's side -----
// Berlin wall-clock date and time of an event's start or end.
const berlinFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function edge(x) {
  if (!x) return { date: '', hm: null };
  if (x.date) return { date: x.date, hm: null };
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(x.dateTime)) return { date: x.dateTime.slice(0, 10), hm: x.dateTime.slice(11, 16) };
  const p = Object.fromEntries(berlinFmt.formatToParts(new Date(x.dateTime)).map((q) => [q.type, q.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
}
const edgeKey = (e) => (e.hm ? `${e.date} ${e.hm}` : e.date);
// What counts as "the same event" on both sides: name, place, notes and times (not colour).
// Alert times only count when there are some, so events fingerprinted before reminders existed still match.
const alertKey = (ev) => (ev.reminders?.useDefault === false && ev.reminders.overrides?.length
  ? [ev.reminders.overrides.map((o) => o.minutes).sort((a, b) => a - b).join(',')] : []);
const norm = (ev) => hash(JSON.stringify([(ev.summary || '').trim(), (ev.location || '').trim(), (ev.description || '').trim(), edgeKey(edge(ev.start)), edgeKey(edge(ev.end)), ...alertKey(ev)]));

async function remoteEvents(calId) {
  const days = windowDays();
  const timeMin = new Date(`${days[0]}T00:00:00`).toISOString();
  const timeMax = new Date(`${nextDay(days[days.length - 1])}T00:00:00`).toISOString();
  const found = new Map();
  found.cancelled = []; // single dates removed from a repeating event
  let page = '';
  do {
    const r = await call(`${BASE}/calendars/${encodeURIComponent(calId)}/events?maxResults=2500&showDeleted=false&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&fields=items(id,status,summary,location,description,start,end,colorId,recurrence,recurringEventId,originalStartTime,reminders,extendedProperties),nextPageToken${page ? `&pageToken=${page}` : ''}`);
    if (!r.ok) throw new Error(`Google Calendar error ${r.status}`);
    const j = await r.json();
    for (const it of j.items || []) if (it.status !== 'cancelled') found.set(it.id, it); else found.cancelled.push(it);
    page = j.nextPageToken || '';
  } while (page);
  return found;
}

// ----- turning Google events into planner items -----
const lc = (t) => (t || '').trim().toLowerCase();
const isUrlaub = (title) => /urlaub|vacation|🌴/i.test(title || '');
const isHomeTitle = (title) => /home ?office|homeoffice|🏠/i.test(title || '');
const dayBefore = (d) => iso(addDays(parse(d), -1));
// Reminders set in Google, or null if the event uses the calendar's defaults.
const remindersFrom = (g) => (g.reminders?.useDefault === false ? (g.reminders.overrides || []).map((o) => ({ min: o.minutes })) : null);
// Takes Google's reminders onto an item when they differ from what it has (keeps "7:30 that day" if it still matches).
// current: what the event was sent with (a planned task's event uses the task's reminders).
function takeReminders(item, g, current = item.reminders) {
  const theirs = remindersFrom(g);
  if (!theirs) return;
  const mine = googleReminders(current || [], toMin(item.start)).overrides.map((o) => o.minutes).join(',');
  if (mine !== theirs.map((r) => r.min).sort((a, b) => a - b).join(',')) item.reminders = theirs;
}

function matchLocation(st, text) {
  const t = lc(text);
  if (!t) return '';
  return st.locations.find((l) => lc(l.name) === t)?.id ?? st.locations.find((l) => t.includes(lc(l.name)))?.id ?? null; // null: unknown place
}
const matchShiftType = (st, title) => st.shiftTypes.find((t) => lc(t.name) === lc(title)) || null;

// Category for a new event: by activity name, then category name, then Google colour.
export function guessCategory(st, g) {
  const title = lc(g.summary);
  for (const t of st.blockTypes) {
    const a = t.activities?.find((x) => lc(x.name) === title);
    if (a) return { typeId: t.id, activity: a };
  }
  const byName = st.blockTypes.find((t) => title && title.split(/\W+/).includes(lc(t.name)));
  if (byName) return { typeId: byName.id };
  if (g.colorId && g.colorId !== '8' && GOOGLE_COLORS[g.colorId] && st.blockTypes.length) {
    const [r, gg, b] = rgb(GOOGLE_COLORS[g.colorId]);
    let best = null;
    let bestD = Infinity;
    for (const t of st.blockTypes) {
      if (!/^#[0-9a-f]{6}$/i.test(t.color || '')) continue;
      const [r2, g2, b2] = rgb(t.color);
      const d = (r - r2) ** 2 + (gg - g2) ** 2 + (b - b2) ** 2;
      if (d < bestD) { bestD = d; best = t; }
    }
    if (best) return { typeId: best.id };
  }
  const fallback = st.blockTypes.find((t) => /other|errands/i.test(t.name)) || st.blockTypes[0];
  return { typeId: fallback?.id || '' };
}

// A repeating event made in Google → the planner series it becomes, or null if the planner can't
// hold it (all-day repeats, repeating shifts, rules like "2nd Tuesday").
function seriesFrom(st, g) {
  const lines = g.recurrence || [];
  const rules = lines.filter((x) => x.startsWith('RRULE:'));
  if (g.start?.date || rules.length !== 1 || lines.some((x) => x.startsWith('RDATE')) || matchShiftType(st, (g.summary || '').trim())) return null;
  return readRule(rules[0].slice(6), edge(g.start).date);
}
// Dates taken out of a repeat inside the event itself (EXDATE lines).
const exDates = (g) => (g.recurrence || []).filter((x) => x.startsWith('EXDATE'))
  .flatMap((x) => x.slice(x.indexOf(':') + 1).split(','))
  .map((v) => v.replace(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/, (_, y, m, d, hh, mi, ss, z) => (hh ? `${y}-${m}-${d}T${hh}:${mi}:${ss}${z}` : `${y}-${m}-${d}`)))
  .map((v) => edge(v.includes('T') ? { dateTime: v } : { date: v }).date);

// Start/end as planner times. Both may run past midnight; an event of 24 hours or more is cut at its first
// midnight, and one without a length gets 15 minutes (the same start and end would mean 24 hours).
function times(g, shift = false) {
  const a = edge(g.start);
  const b = edge(g.end);
  let end = '00:00';
  if (b.date === a.date) end = shift || b.hm > a.hm ? b.hm : endTime(toMin(a.hm) + 15);
  else if (b.date === nextDay(a.date) && (shift || b.hm < a.hm)) end = b.hm;
  return { date: a.date, start: a.hm, end };
}

// A brand-new event made in Google Calendar (by you or Claude).
// id: fixed for events straight from Google, so an interrupted run doesn't add them twice.
// skip: dates of a repeating event that were changed or removed.
function importNew(st, g, id = uid(), skip = []) {
  const title = (g.summary || '').trim();
  if (g.start?.date) {
    const start = g.start.date;
    const end = g.end?.date ? dayBefore(g.end.date) : start;
    if (isUrlaub(title)) {
      for (let d = start; d <= end; d = nextDay(d)) if (!st.vacation.includes(d)) st.vacation.push(d);
      return;
    }
    if (isHomeTitle(title)) {
      for (let d = start; d <= end; d = nextDay(d)) if (!st.homeOffice.includes(d)) st.homeOffice.push(d);
      return;
    }
    const cat = g.colorId ? guessCategory(st, g).typeId : '';
    st.allDay.push({ id, title: title || 'Untitled', start, end: end < start ? start : end, typeId: cat });
    return;
  }
  const type = matchShiftType(st, title);
  if (type) {
    const t = times(g, true);
    const rem = remindersFrom(g);
    st.shifts.push({ id, date: t.date, typeId: type.id, start: t.start, end: t.end, locationId: matchLocation(st, g.location) ?? type.locationId ?? '', ...(rem ? { reminders: rem } : {}) });
    return;
  }
  const t = times(g);
  const { typeId, activity } = guessCategory(st, g);
  const item = {
    id, date: t.date, typeId, activityId: activity?.id || '', title: activity?.name || '', note: activity ? '' : title,
    start: t.start, end: t.end, place: g.location || '', info: g.description || '',
    ...(remindersFrom(g) ? { reminders: remindersFrom(g) } : {}),
  };
  const series = g.recurrence ? seriesFrom(st, g) : null;
  if (!series) return st.blocks.push(item);
  // Mon/Wed/Fri becomes one weekly series per weekday.
  series.forEach((x, i) => st.blocks.push({ ...item, id: i ? `${id}-${i}` : id, ...x, ...(skip.length ? { skip: [...skip] } : {}) }));
}

const [kindOf, idOf] = [(key) => key.slice(0, 1), (key) => key.slice(2)];

// Deleted in Google → deleted here.
function applyDelete(st, key) {
  const id = idOf(key);
  switch (kindOf(key)) {
    case 's':
      if (id.startsWith('auto-')) { const d = id.slice(5); if (!st.daysOff.includes(d)) st.daysOff.push(d); }
      else st.shifts = st.shifts.filter((x) => x.id !== id);
      break;
    case 'b': {
      const [sid, date] = id.split('@');
      const b = st.blocks.find((x) => x.id === sid);
      if (!b) break;
      if (date || b.repeat) (b.skip ||= []).push(date || b.date); // one date of a series
      else st.blocks = st.blocks.filter((x) => x.id !== sid);
      break;
    }
    case 'a': st.allDay = st.allDay.filter((x) => x.id !== id); break;
    case 'v': st.vacation = st.vacation.filter((d) => d !== id); break;
    case 'h': st.homeOffice = st.homeOffice.filter((d) => d !== id); break;
    // 't' (task reminder event): deleting it in Google changes nothing here
  }
}

// Changed in Google → change it here (keeping what Google can't hold, like the category).
function applyChange(st, key, g) {
  const id = idOf(key);
  const kind = kindOf(key);
  const allDayNow = !!g.start?.date;
  const title = (g.summary || '').trim();
  if (kind === 't') return; // task reminder events only go one way
  if (kind === 's' && !allDayNow) {
    const t = times(g, true);
    const type = matchShiftType(st, title);
    const loc = matchLocation(st, g.location);
    if (id.startsWith('auto-')) {
      const date = id.slice(5);
      const auto = st.shiftTypes.find((x) => x.auto);
      const ty = type || auto;
      if (t.date !== date && !st.daysOff.includes(date)) st.daysOff.push(date);
      const made = { id: uid(), date: t.date, typeId: ty?.id || '', start: t.start, end: t.end, locationId: loc ?? ty?.locationId ?? '' };
      takeReminders(made, g);
      st.shifts.push(made);
      return;
    }
    const x = st.shifts.find((y) => y.id === id);
    if (!x) return;
    Object.assign(x, { date: t.date, start: t.start, end: t.end }, type ? { typeId: type.id } : {}, loc !== null ? { locationId: loc } : {});
    takeReminders(x, g);
    return;
  }
  if (kind === 'b' && !allDayNow) {
    const [sid, date] = id.split('@');
    let b = st.blocks.find((x) => x.id === sid);
    if (!b) return;
    if (date || b.repeat) {
      // One date of a series changed: take it out of the series as its own event.
      const on = date || b.date;
      (b.skip ||= []).push(on);
      const { repeat, skip, ...single } = b;
      b = { ...single, id: uid(), date: on };
      st.blocks.push(b);
    }
    const t = times(g);
    const label = b.note || blockType(b.typeId).activities?.find((a) => a.id === b.activityId)?.name || b.title || blockType(b.typeId).name;
    Object.assign(b, { date: t.date, start: t.start, end: t.end, place: g.location || '', info: g.description || '' });
    if (title !== label) b.note = title;
    takeReminders(b, g, b.reminders ?? (b.taskId ? st.tasks.find((x) => x.id === b.taskId)?.reminders : undefined));
    return;
  }
  if (kind === 'a' && allDayNow && !isUrlaub(title) && !isHomeTitle(title)) {
    const x = st.allDay.find((y) => y.id === id);
    if (!x) return;
    const end = g.end?.date ? dayBefore(g.end.date) : g.start.date;
    Object.assign(x, { title: title || 'Untitled', start: g.start.date, end: end < g.start.date ? g.start.date : end });
    return;
  }
  // Became something else (e.g. timed ↔ all-day, Urlaub moved): replace it.
  applyDelete(st, key);
  importNew(st, g);
}

const hexToKey = (id) => {
  try { return new TextDecoder().decode(new Uint8Array(id.slice(2).match(/../g).map((x) => parseInt(x, 16)))); } catch { return ''; }
};

/**
 * Brings changes made in Google Calendar into the planner. Returns how many were applied
 * and which Google events must not be deleted afterwards.
 * synced: for each event id, the fingerprint both sides had after the last complete run.
 */
function pullChanges(remote, synced) {
  const s = getState();
  const first = windowDays()[0];
  const mine = new Map([...desiredEvents(s)].map(([key, b]) => [eventId(key), { key, b }]));
  const ops = [];
  const keep = new Set();
  const deletes = [];
  for (const [id, last] of Object.entries(synced)) {
    const m = mine.get(id);
    if (!m) continue; // deleted here: Google's copy goes
    const g = remote.get(id);
    if (!g) {
      if (norm(m.b) === last) deletes.push(m.key); // untouched here, gone in Google
      continue;
    }
    // Edited in Google: wins over an edit here. What this app wrote itself (a copy that was cut off
    // before the bookkeeping) or what's already the same here is not an edit.
    const now = norm(g);
    if (now !== last && now !== g.extendedProperties?.private?.n && now !== norm(m.b)) ops.push((st) => applyChange(st, m.key, g));
  }
  // Changed or removed dates of repeating events made in Google, by the event they belong to.
  const exceptions = new Map();
  for (const g of [...remote.values(), ...(remote.cancelled || [])]) {
    if (!g.recurringEventId) continue;
    exceptions.set(g.recurringEventId, [...(exceptions.get(g.recurringEventId) || []), edge(g.originalStartTime).date]);
  }
  const have = new Set([...s.blocks, ...s.shifts, ...s.allDay].map((x) => x.id));
  for (const [id, g] of remote) {
    if (id.startsWith('sp') && hexToKey(id).match(/^[sbavht]:/)) {
      if (edge(g.start).date < first) keep.add(id); // started before the window: leave alone
      continue;
    }
    // Repeats the planner can't hold stay in Google as they are (importing would lose the rest).
    const whole = g.recurringEventId ? remote.get(g.recurringEventId) : g;
    if (whole?.recurrence && !seriesFrom(s, whole)) { keep.add(id); continue; }
    if (have.has(`g-${id}`)) continue; // already taken in by a run that was cut off; the original goes now
    // Made in Google: becomes a planner item, and Google gets the planner's copy.
    ops.push((st) => importNew(st, g, `g-${id}`, [...exDates(g), ...(exceptions.get(id) || [])]));
  }
  // Safety: a mass disappearance (calendar emptied, wrong account…) is not applied.
  if (deletes.length > 15 && deletes.length > Object.keys(synced).length / 3) deletes.length = 0;
  for (const key of deletes) ops.push((st) => applyDelete(st, key));
  if (!ops.length) return { count: 0, keep };
  localStorage.setItem('shiftplanner.backup-before-gcal', JSON.stringify(s));
  update((st) => { for (const op of ops) op(st); });
  return { count: ops.length, keep };
}

// The id of a calendar this app made, or a new one the first time (or if it was deleted in Google).
async function findOrCreate(id, summary, description) {
  if (id) {
    const r = await call(`${BASE}/calendars/${encodeURIComponent(id)}`);
    if (r.ok) return id;
    if (r.status !== 404 && r.status !== 403) throw new Error(`Google Calendar error ${r.status}`);
  }
  const r = await call(`${BASE}/calendars`, { method: 'POST', ...json({ summary, description, timeZone: TZ }) });
  if (!r.ok) throw new Error(`Couldn’t create the calendar (${r.status})`);
  return (await r.json()).id;
}

async function ensureCalendar() {
  const id = getState().settings.gcalId;
  const created = await findOrCreate(id, 'Shift Planner', 'Shifts and events from the Shift Planner app. Changes made here are copied back to the app.');
  if (created === id) return { calId: id, fresh: false };
  update((st) => { st.settings.gcalId = created; st.gcalSynced = {}; }); // shared through Drive, so other devices use the same calendar
  return { calId: created, fresh: true };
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

const bodiesFor = (s) => new Map([...desiredEvents(s)].map(([key, body]) => {
  const h = hash(JSON.stringify(body));
  // n: what this app wrote, to tell its own writes from edits made in Google.
  return [eventId(key), { ...body, id: eventId(key), extendedProperties: { private: { h, n: norm(body) } }, h }];
}));

// ----- normal days for the Android and Mac widgets -----
// One event, dated the first of last month, whose notes hold the list as JSON:
// { v, from, to, name, start, end, place, color, days: ['YYYY-MM-DD', …] }, plus what the widget needs
// to look like the app: names and short codes of the shift types, colours by place and by Google event colour (the
// category it stands for), the free-time settings and the public holidays.
// For the Mac widget, which can't see an event's own colour: the categories and the colour of each event name.
function normalDaysEvent(s) {
  const window = windowDays();
  const days = window.map((d) => autoNormal(s, d)).filter(Boolean);
  const x = days[0]; // every automatic normal day has the same type, times and place
  const list = {
    v: 1, from: window[0], to: window[window.length - 1],
    ...(x ? { name: shiftType(x.typeId).name, start: x.start, end: x.end, place: locationName(x.locationId) || '', color: locationColor(x.locationId) } : {}),
    days: days.map((d) => d.date),
    shifts: s.shiftTypes.map((t) => t.name),
    codes: Object.fromEntries(s.shiftTypes.map((t) => [t.name, t.short || ''])),
    places: Object.fromEntries(s.locations.map((l) => [l.name, l.color])),
    cats: Object.fromEntries([...s.blockTypes].reverse().map((t) => [nearestColor(t.color), t.color])),
    free: [s.settings.freeStart, s.settings.freeEnd, s.settings.minGap],
    holidays: window.filter((d) => berlinHoliday(d)),
    kinds: s.blockTypes.map((t) => [t.name, t.color]),
    titles: {},
  };
  // Coming events first: Google allows 8192 characters of notes, so names that don't fit are left out.
  const now0 = iso(today());
  let room = 7800 - JSON.stringify(list).length;
  for (const d of [...window.filter((x) => x >= now0), ...window.filter((x) => x < now0).reverse()]) {
    for (const b of blocksOn(s, d)) {
      const name = blockLabel(b).trim();
      const size = JSON.stringify([name, blockType(b.typeId).color]).length;
      if (Object.hasOwn(list.titles, name) || size > room) continue;
      list.titles[name] = blockType(b.typeId).color;
      room -= size;
    }
  }
  const now = today();
  const date = iso(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  return {
    id: eventId('w:normal'), summary: 'Normal days (for the widget)', description: JSON.stringify(list),
    start: { date }, end: { date: nextDay(date) }, transparency: 'transparent',
    reminders: { useDefault: false, overrides: [] },
  };
}

async function copyNormalDays() {
  const s = getState();
  if (!s.settings.gcalWidget) return;
  const calId = await findOrCreate(s.settings.gcalWidgetId, 'Shift Planner – normal days', 'For the Shift Planner widget on your phone. You can hide this calendar, but keep it synced.');
  if (calId !== s.settings.gcalWidgetId) update((st) => (st.settings.gcalWidgetId = calId));
  const body = normalDaysEvent(getState());
  const url = `${BASE}/calendars/${encodeURIComponent(calId)}/events`;
  let r = await call(`${url}/${body.id}`);
  if (r.ok) {
    const g = await r.json();
    if (g.status !== 'cancelled' && g.description === body.description && g.start?.date === body.start.date) return;
  } else if (r.status !== 404 && r.status !== 410) throw new Error(`Google Calendar error ${r.status}`);
  r = r.status === 404 ? await call(url, { method: 'POST', ...json(body) }) : { status: 409 };
  if (r.status === 409) r = await call(`${url}/${body.id}`, { method: 'PUT', ...json({ ...body, status: 'confirmed' }) });
  if (!r.ok) throw new Error(`Google Calendar error ${r.status}`);
}

// Changes whenever something Google should have changes.
const signature = (s, bodies) => hash([...bodies.values()].map((b) => b.id + b.h).sort().join('|')
  + (s.settings.gcalId || '') + (s.settings.gcalWidget ? normalDaysEvent(s).description : ''));

// Two-way: first take in what changed in Google, then make Google match the planner.
export async function copyNow({ force = false } = {}) {
  const s = getState();
  if (!s.settings.gcalOn || !hasScope(CAL_SCOPE)) return;
  // A change made while a copy is running would otherwise wait for the next sync (minutes, or
  // until the app is opened again).
  if (working) { again = true; return; }
  const sig = signature(s, bodiesFor(s));
  // Nothing changed here and Google was checked a moment ago: skip.
  if (!force && local.sig === sig && Date.now() - (local.at || 0) < 60_000) return;

  working = true;
  local.message = '';
  notifyStatus();
  try {
    const { calId, fresh } = await ensureCalendar();
    const remote = await remoteEvents(calId);
    const pulled = fresh ? { count: 0, keep: new Set() } : pullChanges(remote, getState().gcalSynced || {});
    if (pulled.count) local.pulled = { count: pulled.count, at: Date.now() };

    const bodies = bodiesFor(getState());
    const url = `${BASE}/calendars/${encodeURIComponent(calId)}/events`;
    const tasks = [];
    for (const [id, b] of bodies) {
      const { h, ...body } = b;
      const g = remote.get(id);
      if (!g) {
        tasks.push(async () => {
          let r = await call(url, { method: 'POST', ...json(body) });
          if (r.status === 409) r = await call(`${url}/${id}`, { method: 'PUT', ...json({ ...body, status: 'confirmed' }) }); // was deleted before: bring it back
          if (!r.ok) throw new Error(`Google Calendar error ${r.status}`);
        });
      } else if (g.extendedProperties?.private?.h !== h || norm(g) !== norm(body)) {
        tasks.push(async () => {
          const r = await call(`${url}/${id}`, { method: 'PUT', ...json(body) });
          if (!r.ok) throw new Error(`Google Calendar error ${r.status}`);
        });
      }
    }
    for (const id of remote.keys()) {
      if (!bodies.has(id) && !pulled.keep.has(id)) {
        tasks.push(async () => {
          const r = await call(`${url}/${id}`, { method: 'DELETE' });
          if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google Calendar error ${r.status}`);
        });
      }
    }
    await pool(tasks);
    // Both sides now match: remember each event's fingerprint (shared with your other devices).
    const synced = Object.fromEntries([...bodies].map(([id, b]) => [id, norm(b)]));
    if (JSON.stringify(synced) !== JSON.stringify(getState().gcalSynced || {})) update((st) => (st.gcalSynced = synced), { quiet: true });
    // The widget's list has its own message: a problem there doesn't hold up shifts and events.
    local.widgetMessage = '';
    try { await copyNormalDays(); } catch (e) { if (e.expired) throw e; local.widgetMessage = e.message; }
    local = { ...local, at: Date.now(), count: bodies.size, sig: local.widgetMessage ? '' : signature(getState(), bodies), message: '' };
  } catch (e) {
    local.message = e.expired ? '' : e.message;
  } finally {
    working = false;
    saveLocal();
    notifyStatus();
    if (again) { again = false; setTimeout(() => copyNow(), 300); }
  }
}


// What would be copied (for checking), without contacting Google.
export const previewEvents = () => [...desiredEvents(getState())].map(([key, b]) => ({ id: eventId(key), ...b }));

function refused() {
  local.message = 'Google Calendar access wasn’t allowed.';
  saveLocal();
  notifyStatus();
}
// Settings buttons (from a tap).
export async function enableCalendar() {
  try {
    if (!hasScope(CAL_SCOPE) && !(await requestScope(CAL_SCOPE))) return refused();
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

export function setWidgetDays(on) {
  update((st) => (st.settings.gcalWidget = on));
  local.widgetMessage = '';
  saveLocal();
  if (on) copyNow({ force: true });
}

// Back from Google's page after asking for this permission.
onScopeAnswer(CAL_SCOPE, (granted) => (granted ? enableCalendar() : refused()));

// After every Drive sync (i.e. after changes, on opening the app, every few minutes).
let timer = null;
// Right away when the app is being left, so a last change still reaches Google.
onSynced(() => {
  clearTimeout(timer);
  if (document.visibilityState === 'hidden') { timer = null; copyNow(); return; }
  timer = setTimeout(() => { timer = null; copyNow(); }, 800);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && timer) { clearTimeout(timer); timer = null; copyNow(); }
});

// For checking the two-way logic without contacting Google.
export const _test = { normalDaysEvent, pullChanges, bodiesFor, norm, eventId };
