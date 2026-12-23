// Turns stored shifts and blocks into what a single day looks like:
// busy segments (including night shifts and late events carried over from the day before)
// and the free gaps between them.
import { addDays, endMin, iso, parse, toMin } from './dates.js';
import { berlinHoliday } from './holidays.js';

const crossesMidnight = (s) => endMin(s) >= 1440;

// A month counts as "entered" once it has at least one shift, day off or vacation day.
export const monthEntered = (state, dateStr) => {
  const m = dateStr.slice(0, 7);
  return state.shifts.some((s) => s.date.startsWith(m)) || state.daysOff.some((d) => d.startsWith(m)) || state.vacation.some((d) => d.startsWith(m));
};

export const isVacation = (state, dateStr) => state.vacation.includes(dateStr);
export const isHomeOffice = (state, dateStr) => (state.homeOffice || []).includes(dateStr);
export const toggleHomeOffice = (st, dateStr) => {
  st.homeOffice = isHomeOffice(st, dateStr) ? st.homeOffice.filter((d) => d !== dateStr) : [...(st.homeOffice || []), dateStr];
};
// Off or Urlaub: either way, no automatic normal day.
export const isDayOff = (state, dateStr) => state.daysOff.includes(dateStr) || isVacation(state, dateStr);

// Vacation days that cost leave in a year: Urlaub on Mon–Fri that aren't public holidays.
export function vacationUsed(state, year) {
  return state.vacation.filter((d) => {
    if (!d.startsWith(String(year))) return false;
    const wd = parse(d).getDay();
    return wd >= 1 && wd <= 5 && !berlinHoliday(d);
  }).length;
}

// ----- repeating events -----
const dayDiff = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);

// Does a repeating block happen on this date?
export function occursOn(b, dateStr) {
  if (dateStr === b.date) return !(b.skip || []).includes(dateStr);
  if (!b.repeat || dateStr < b.date) return false;
  if (b.repeat.until && dateStr > b.repeat.until) return false;
  if ((b.skip || []).includes(dateStr)) return false;
  const n = dayDiff(b.date, dateStr);
  switch (b.repeat.every) {
    case 'day': return true;
    case 'week': return n % 7 === 0;
    case '2weeks': return n % 14 === 0;
    case 'month': return dateStr.slice(8) === b.date.slice(8);
    case 'year': return dateStr.slice(5) === b.date.slice(5);
    default: return false;
  }
}

/**
 * Everything planned on a date. Repeats of a series come back as copies with
 * id 'seriesId@date' and seriesId set; the series' own first date keeps its id.
 */
export function blocksOn(state, dateStr) {
  const out = [];
  for (const b of state.blocks) {
    if (!occursOn(b, dateStr)) continue;
    out.push(b.date === dateStr ? b : { ...b, id: `${b.id}@${dateStr}`, date: dateStr, seriesId: b.id });
  }
  return out;
}

// All-day events touching a date.
export const allDayOn = (state, dateStr) => state.allDay.filter((e) => e.start <= dateStr && dateStr <= e.end);

/**
 * The automatic normal working day for a date, or null.
 * Mon–Fri in an entered month gets one unless the day has its own shift,
 * is marked off, is a Berlin public holiday, or is the day after a night
 * shift. (The night shift's own day already has a shift, so it's free too.)
 */
export function autoNormal(state, dateStr) {
  const type = state.shiftTypes.find((t) => t.auto);
  const d = parse(dateStr);
  // Settings: automatic normal days can be switched off, and limited to chosen weekdays (0 = Sun … 6 = Sat).
  if (!type || state.settings.autoNormal === false) return null;
  if (!(state.settings.normalDays || [1, 2, 3, 4, 5]).includes(d.getDay())) return null;
  if (!monthEntered(state, dateStr)) return null;
  if (state.shifts.some((s) => s.date === dateStr)) return null;
  if (isDayOff(state, dateStr) || berlinHoliday(dateStr)) return null;
  const prev = iso(addDays(d, -1));
  if (state.shifts.some((s) => s.date === prev && crossesMidnight(s))) return null;
  return { id: `auto-${dateStr}`, date: dateStr, typeId: type.id, start: type.start, end: type.end, locationId: type.locationId || '', auto: true };
}

// Stored shifts on a day plus the automatic normal day, sorted by start.
export function shiftsOn(state, dateStr) {
  const list = state.shifts.filter((s) => s.date === dateStr);
  const auto = autoNormal(state, dateStr);
  if (auto) list.push(auto);
  return list.sort((a, b) => toMin(a.start) - toMin(b.start));
}

export function daySegments(state, dateStr) {
  const prev = iso(addDays(parse(dateStr), -1));
  const segs = [];
  // What runs past midnight fills this day to the end and the next one from 0:00 on.
  const add = (kind, item) => {
    const end = endMin(item);
    if (item.date === dateStr) segs.push({ kind, item, start: toMin(item.start), end: Math.min(end, 1440), continues: end > 1440 });
    else if (end > 1440) segs.push({ kind, item, start: 0, end: end - 1440, continued: true });
  };
  for (const d of [prev, dateStr]) {
    for (const s of shiftsOn(state, d)) add('shift', s);
    for (const b of blocksOn(state, d)) add('block', b);
  }

  return segs.sort((a, b) => a.start - b.start || b.end - a.end);
}

export function freeGaps(state, segs) {
  const fs = toMin(state.settings.freeStart);
  const fe = toMin(state.settings.freeEnd) || 1440;
  const gaps = [];
  let cur = fs;
  for (const s of segs) {
    if (s.end <= cur) continue;
    if (s.start >= fe) break;
    if (s.start > cur) gaps.push({ start: cur, end: s.start });
    cur = Math.max(cur, s.end);
    if (cur >= fe) break;
  }
  if (cur < fe) gaps.push({ start: cur, end: fe });
  return gaps.filter((g) => g.end - g.start >= state.settings.minGap);
}

// Places overlapping segments side by side: returns segments with lane/lanes.
export function layoutLanes(segs) {
  const out = [];
  let cluster = [];
  let clusterEnd = -1;

  const flush = () => {
    const laneEnds = [];
    for (const s of cluster) {
      let lane = laneEnds.findIndex((e) => e <= s.start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(0);
      }
      laneEnds[lane] = s.end;
      s.lane = lane;
    }
    cluster.forEach((s) => (s.lanes = laneEnds.length));
    out.push(...cluster);
    cluster = [];
  };

  for (const s of segs) {
    const seg = { ...s };
    if (cluster.length && seg.start >= clusterEnd) flush();
    cluster.push(seg);
    clusterEnd = cluster.length === 1 ? seg.end : Math.max(clusterEnd, seg.end);
  }
  if (cluster.length) flush();
  return out;
}

// Mac and desktop: plans at the same time lie on top of each other, as in the phone widget. A shift fills the day and events
// lie on it, a little moved in. An event that begins while another one runs lies on top of that one too; only when both
// begin together (no room for the first one's name) they sit side by side.
// plans: { start, end, shift, … } with start and end in px; name: px a name needs. Adds where each one goes (left, width, z, over,
// split, part of parts) and the part nothing covers, for its text (from, to; covered: whether anything lies on it).
export function stackPlans(plans, name) {
  const sorted = plans.map((p) => ({ ...p })).sort((a, b) => a.start - b.start || b.end - a.end);
  const meet = (a, b) => a.start < b.end - 1 && b.start < a.end - 1;
  const shifts = layoutLanes(sorted.filter((p) => p.shift)).map((p) => Object.assign(p, { z: 1, left: `calc(${p.lane / p.lanes * 100}% + 2px)`, width: `calc(${100 / p.lanes}% - 4px)` }));
  const groups = []; // events that begin together
  for (const p of sorted) {
    if (p.shift) continue;
    const g = groups.find((q) => p.start - q[0].start < name && q.some((o) => meet(p, o)));
    if (g) g.push(p); else groups.push([p]);
  }
  groups.forEach((g, k) => {
    const under = groups.slice(0, k).filter((q) => q.some((o) => g.some((p) => meet(p, o))));
    g.depth = under.length ? Math.max(...under.map((q) => q.depth)) + 1 : shifts.some((o) => g.some((p) => meet(p, o))) ? 1 : 0;
    const at = `min(45%, ${2 + g.depth * 16}px)`;
    g.forEach((p, i) => Object.assign(p, { z: k + 2, over: g.depth > 0, split: g.length > 1, part: i, parts: g.length, left: `calc(${at} + (100% - 2px - ${at}) * ${i / g.length})`, width: `calc((100% - 2px - ${at}) / ${g.length} - ${i < g.length - 1 ? 2 : 0}px)` }));
  });
  const all = [...shifts, ...groups.flat()];
  for (const p of all) {
    const on = all.filter((o) => o.z > p.z && meet(p, o)).sort((a, b) => a.start - b.start);
    Object.assign(p, { from: p.start, to: p.end, covered: on.length > 0 });
    for (const o of on) { if (o.start - p.from >= name - 1) { p.to = o.start; break; } p.from = Math.max(p.from, o.end + 1); }
    p.from = Math.min(p.from, p.end);
  }
  return all;
}
