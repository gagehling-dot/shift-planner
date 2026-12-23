// Quick add: one typed line becomes an event, shift, task or day off ("Climbing tomorrow 14-16").
// readLine() only reads, addLine() stores, openQuickAdd() is the box behind ⌘K.
// The Mac app's menu bar panel uses the same functions (macbridge.js), so the rules are only here.
import { getState, update, uid, shiftType, blockType, locationName, locationColor } from './store.js';
import { daySegments, shiftsOn, isVacation, isHomeOffice, isDayOff } from './schedule.js';
import { guessCategory } from './gcal.js';
import { blockLabel } from './week.js';
import { undoPoint } from './undo.js';
import { isDesk } from './phone.js';
import { addDays, endMin, endTime, fmtDay, fmtDayNum, fmtDur, fromMin, iso, pad, parse, startOfWeek, toMin } from './dates.js';
import { h } from './ui.js';

const MAX_DAYS = 92; // longest stretch of days one line can fill
const GREY = '#64748b'; // all-day events without a category, as in Week

// ----- words -----
// What was understood is cut out of the line and leaves a mark, so later steps know what stood next to it.
const DAY = '\uE000', TIME = '\uE001', LONG = '\uE002';
const re = (s) => new RegExp(`(?<![\\p{L}\\d_-])(?:${s})(?![\\p{L}\\d_])`, 'giu'); // whole words, also with ä ö ü

const DAYS_LONG = [['monday', 'montag'], ['tuesday', 'dienstag'], ['wednesday', 'mittwoch'], ['thursday', 'donnerstag'], ['friday', 'freitag'], ['saturday', 'samstag', 'sonnabend'], ['sunday', 'sonntag']];
const DAYS_SHORT = [['mon'], ['tue', 'tues'], ['wed'], ['thu', 'thur', 'thurs'], ['fri'], ['sat'], ['sun']];
const DAYS_TWO = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
const MONTHS = [['jan', 'january', 'januar'], ['feb', 'february', 'februar'], ['mar', 'march', 'mär', 'märz', 'maerz'], ['apr', 'april'], ['may', 'mai'], ['jun', 'june', 'juni'],
  ['jul', 'july', 'juli'], ['aug', 'august'], ['sep', 'sept', 'september'], ['oct', 'october', 'okt', 'oktober'], ['nov', 'november'], ['dec', 'december', 'dez', 'dezember']];
const alt = (list) => list.flat().sort((a, b) => b.length - a.length).join('|');
const indexIn = (list, word) => list.findIndex((x) => [x].flat().includes(word));
const LONG_DAY = alt(DAYS_LONG), SHORT_DAY = alt(DAYS_SHORT), TWO_DAY = DAYS_TWO.join('|'), MONTH = alt(MONTHS);
const ANY_DAY = `${LONG_DAY}|${SHORT_DAY}|${TWO_DAY}`;
const dayIndex = (w) => { const k = w.toLowerCase().replace('.', ''); return [DAYS_LONG, DAYS_SHORT, DAYS_TWO].map((l) => indexIn(l, k)).find((i) => i >= 0); };
const TO = '\\s*(?:-|–|—)\\s*|\\s+(?:to|until|till|bis)\\s+(?:zum\\s+)?';
const BEFORE_DAY = '(?:(?:on|by|due|am|den|the|this|diesen|dieser|ab|from|vom|von|starting)\\s+)*';
const NEXT = 'next|nächste[nrs]?|naechste[nrs]?';

// ----- days -----
const real = (y, m, d) => { const x = new Date(y, m - 1, d); return m >= 1 && m <= 12 && x.getMonth() === m - 1 && x.getDate() === d ? iso(x) : null; };
// A date without a year is the next one that exists (29 Feb: the next leap year).
function dated(d, m, y, from) {
  if (y) return real(y.length === 2 ? 2000 + Number(y) : Number(y), m, d);
  const start = Number(from.slice(0, 4));
  for (let i = 0; i < 9; i++) { const x = real(start + i, m, d); if (x && x >= from) return x; }
  return null;
}
const NUM = '(\\d{1,2})\\.(\\d{1,2})(?:\\.(?:(\\d{4}|\\d{2})(?!\\d|[:.]\\d|\\s*(?:-|–)\\s*\\d))?)?';
const NAMED = `(\\d{1,2})(?:\\.|st|nd|rd|th)?\\s*(?:of\\s+)?(${MONTH})\\b\\.?(?:\\s+(\\d{4}))?`;
const AMERICAN = `(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d|[:.]\\d|\\s*[-–]\\s*\\d|\\s*(?:uhr|am|pm)\\b)(?:,?\\s+(\\d{4}))?`;

// Every place in the line that could be a written date. Each: { at, end, from, to?, sure }
function writtenDates(line, today) {
  const out = [];
  const take = (pattern, read, sure = 2) => {
    for (const m of line.matchAll(re(BEFORE_DAY + pattern))) {
      const days = read(m.slice(1));
      if (days && days[0] && days[1] !== null) out.push({ at: m.index, end: m.index + m[0].length, from: days[0], to: days[1] || days[0], sure });
    }
  };
  const month = (w) => indexIn(MONTHS, w.toLowerCase()) + 1;
  const range = (a, b) => (a && b ? [a, b(a)] : null);
  take(`${NUM}(?:${TO})${NUM}`, ([d1, m1, y1, d2, m2, y2]) => range(dated(+d1, +m1, y1 || y2 && (+m1 <= +m2 ? y2 : ''), y1 || y2 ? '0000' : today), (a) => dated(+d2, +m2, y2, a)), 4);
  take(`(\\d{1,2})\\.?(?:${TO})${NUM}`, ([d1, d2, m2, y2]) => (+d1 < +d2 ? range(dated(+d1, +m2, y2, today), (a) => dated(+d2, +m2, y2, a)) : null), 3);
  take(`${NAMED}(?:${TO})${NAMED}`, ([d1, m1, y1, d2, m2, y2]) => range(dated(+d1, month(m1), y1, today), (a) => dated(+d2, month(m2), y2, a)), 4);
  take(`(\\d{1,2})(?:\\.|st|nd|rd|th)?(?:${TO})${NAMED}`, ([d1, d2, m2, y2]) => range(dated(+d1, month(m2), y2, today), (a) => dated(+d2, month(m2), y2, a)), 3);
  take('(\\d{4})-(\\d\\d)-(\\d\\d)', ([y, m, d]) => [real(+y, +m, +d)]);
  take(NAMED, ([d, m, y]) => [dated(+d, month(m), y, today)]);
  take(AMERICAN, ([m, d, y]) => [dated(+d, month(m), y, today)]);
  // "24.12." is a date; "24.12" too, unless it's part of a time ("10.12 Uhr", "10.12-11.30").
  take('(\\d{1,2})\\.(\\d{1,2})\\.(?:(\\d{4}|\\d{2})(?!\\d|[:.]\\d|\\s*(?:-|–)\\s*\\d))?', ([d, m, y]) => [dated(+d, +m, y, today)]);
  take('(\\d{1,2})\\.(\\d{1,2})(?!\\.|\\s*(?:uhr|-|–|am\\b|pm\\b|km\\b|m\\b|kg\\b|l\\b|€|%))', ([d, m]) => [dated(+d, +m, '', today)], 1);
  return out.filter((x) => x.to >= x.from);
}

// Days said in words: today, Friday, next week, in 3 days …
function spokenDays(line, today) {
  const out = [];
  const plus = (n) => iso(addDays(parse(today), n));
  const now = (parse(today).getDay() + 6) % 7; // Monday = 0
  const coming = (i) => plus((i - now + 7) % 7);
  const nextWeek = (i) => iso(addDays(startOfWeek(parse(today)), 7 + i));
  const take = (pattern, read, more = {}) => {
    for (const m of line.matchAll(re(BEFORE_DAY + pattern))) {
      const days = read(m.slice(1), m);
      if (days) out.push({ at: m.index, end: m.index + m[0].length, from: days[0], to: days[1] || days[0], sure: 1, ...more });
    }
  };
  const WEEK = `(?:in\\s+|in\\s+der\\s+)?(?:${NEXT})\\s+(?:week|woche)`;
  take('day\\s+after\\s+tomorrow|übermorgen|uebermorgen', () => [plus(2)], { sure: 2 });
  take('today|heute|tonight', () => [today]);
  take('tomorrow|morgen|tmrw', (_, m) => (/heute\s+$/i.test(line.slice(0, m.index)) ? null : [plus(1)])); // "heute morgen" is this morning
  take('in\\s+(\\d{1,3}|a|one|einem|einer)\\s+(days?|tag(?:en)?|weeks?|wochen?)', ([n, unit]) => [plus((Number(n) || 1) * (/^[wW]/.test(unit) ? 7 : 1))], { sure: 2 });
  take(`(${ANY_DAY})\\.?,?\\s+${WEEK}|${WEEK}\\s+(?:on\\s+|am\\s+)?(${ANY_DAY})`, ([a, b]) => [nextWeek(dayIndex(a || b))], { sure: 2 });
  take(WEEK, () => [plus(7)], { sure: 0 });
  take(`(?:${NEXT})\\s+(${LONG_DAY}|${SHORT_DAY})`, ([d]) => [nextWeek(dayIndex(d))], { sure: 2 });
  take(`(?:kommenden\\s+|coming\\s+)?(${ANY_DAY})\\.?(?:${TO})(${ANY_DAY})`, ([a, b]) => {
    const from = coming(dayIndex(a));
    return [from, iso(addDays(parse(from), (dayIndex(b) - dayIndex(a) + 7) % 7))];
  }, { sure: 2 });
  take(`(?:kommenden\\s+|coming\\s+)?(${LONG_DAY})s?`, ([d]) => [coming(dayIndex(d))], { weekday: true });
  // Short forms are also ordinary words ("sun cream", "do laundry"): only where a day makes sense.
  const nextTo = `(?=\\.|,|\\s*$|\\s*[\\d${DAY}${TIME}${LONG}]|\\s+(?:at|from|for|um|von|ab|für|morning|afternoon|evening|night|früh|abend|nachmittag)(?![\\p{L}]))`;
  take(`(${SHORT_DAY})${nextTo}\\.?`, ([d]) => [coming(dayIndex(d))], { weekday: true });
  take(`(${SHORT_DAY})(?=\\s)`, ([d], m) => (line.slice(0, m.index).trim() ? null : [coming(dayIndex(d))]), { weekday: true });
  take(`(${TWO_DAY})${nextTo}\\.?`, ([d], m) => {
    const first = !line.slice(0, m.index).trim(), capital = /^[A-Z]/.test(d);
    const beforeNumber = new RegExp(`^\\s*[\\d${TIME}]`).test(line.slice(m.index + m[0].length));
    return m[0].endsWith('.') || (capital && (beforeNumber || !first)) || (beforeNumber && !first) ? [coming(dayIndex(d))] : null;
  }, { weekday: true });
  return out;
}

// The surest wins, then the last one: in "Friday drinks tomorrow" it's tomorrow. Of two at the same spot, the longer.
const best = (list) => list.sort((a, b) => b.sure - a.sure || (a.at < b.end && b.at < a.end ? b.end - b.at - (a.end - a.at) : b.at - a.at))[0];
const cut = (line, x, mark) => `${line.slice(0, x.at)} ${mark} ${line.slice(x.end)}`;

// ----- times -----
// "um 12 am Montag": there "am" isn't the morning.
const AM = `am(?!\\s+(?:${alt(DAYS_LONG.map((d) => d.slice(1)))}|${TWO_DAY})(?![\\p{L}]))|pm`;
const CLOCK = `(\\d{1,2})(?:[:.](\\d\\d))?\\s*(uhr|${AM}|h)?`;
function clock(hour, min, half) {
  let hr = Number(hour);
  const mi = Number(min || 0);
  if (/^[ap]m$/i.test(half || '')) { if (hr < 13) hr = (hr % 12) + (/^p/i.test(half) ? 12 : 0); }
  return hr < 24 && mi < 60 ? hr * 60 + mi : hr === 24 && !mi ? 1440 : null;
}
function findTime(line) {
  const ranges = [];
  for (const m of line.matchAll(re(`(?:(?:from|von|at|um|between|zwischen)\\s+)?${CLOCK}(?:${TO}|\\s+(?:and|und)\\s+)${CLOCK}`))) {
    const [h1, m1, a1, h2, m2, a2] = m.slice(1);
    if (/\s(?:and|und)\s/i.test(m[0]) && !/^(?:between|zwischen)/i.test(m[0])) continue; // "2 and 3" is no time
    const end = clock(h2, m2, a2);
    let start = clock(h1, m1, a1);
    if (!a1 && /^pm$/i.test(a2 || '') && start != null && start + 720 < end) start += 720; // 2-4pm
    if (start != null && start < 1440 && end != null) ranges.push({ at: m.index, end: m.index + m[0].length, start, stop: end % 1440, sure: 1 });
  }
  if (ranges.length) return best(ranges);
  const single = [];
  const take = (pattern, sure = 1) => {
    for (const m of line.matchAll(re(pattern))) {
      const start = clock(...m.slice(1));
      if (start != null && start < 1440) single.push({ at: m.index, end: m.index + m[0].length, start, stop: null, sure });
    }
  };
  const AT = '(?:(?:at|um|ab|from|von|gegen)\\s+)';
  take(`${AT}?(\\d{1,2})(?:[:.](\\d\\d))?\\s*(${AM})`, 3);
  take(`${AT}?(\\d{1,2})\\s*uhr\\s+(\\d\\d)`, 4);
  take(`${AT}?(\\d{1,2})(?:[:.](\\d\\d))?\\s*(?:uhr|o['’]clock)`, 3);
  take(`${AT}?(\\d{1,2}):(\\d\\d)`, 2);
  take(`${AT}(\\d{1,2})(?:\\.(\\d\\d))?`, 1);
  return best(single) || null;
}
function findLength(line) {
  const HOURS = 'h|hrs?|hours?|std|stunden?';
  for (const m of line.matchAll(re(`(?:(?:for|für|fuer)\\s+)?(?:(\\d{1,2})(?:[.,](\\d{1,2}))?(½)?\\s*(?:${HOURS})\\.?(?:\\s*(\\d{1,2})\\s*(?:m|min|mins|minutes|minuten)?(?![\\d:.]))?|(\\d{1,3})\\s*(?:min|mins|minutes?|minuten?)\\.?)`))) {
    const [, hr, part, half, min, only] = m;
    const n = only ? Number(only) : Number(hr) * 60 + Math.round(Number(`0.${part || 0}`) * 60) + (half ? 30 : 0) + Number(min || 0);
    if (n >= 5 && n < 1440) return { at: m.index, end: m.index + m[0].length, minutes: n };
  }
  return null;
}
// "tomorrow evening": only right after a day. [when no time was typed, whether 8 means 20:00]
const PARTS = [[/^(?:morning|morgen|früh|frueh|vormittag)$/i, 9 * 60, false], [/^(?:noon|mittag)$/i, 12 * 60, false], [/^(?:afternoon|nachmittag)$/i, 15 * 60, true], [/^(?:evening|abend|night|nacht)$/i, 19 * 60, true]];

// ----- the line -----
const lc = (t) => (t || '').trim().toLowerCase();
const plain = (t) => lc(t).replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/([aou])e(?=[^aeiou])/g, '$1'); // Frühdienst = Fruehdienst = Fruhdienst
const tidy = (t) => t.replace(/[\uE000-\uE002]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '');

function findShift(state, title) {
  const names = (t) => [t.name, t.name.length > 8 && /dienst$/i.test(t.name) ? t.name.slice(0, -6) : ''].filter(Boolean).map(plain);
  const type = (text) => state.shiftTypes.find((t) => names(t).includes(plain(text)));
  if (type(title)) return { type: type(title), locationId: type(title).locationId || '' };
  for (const l of [...state.locations].sort((a, b) => b.name.length - a.name.length)) {
    if (!lc(l.name) || !lc(title).endsWith(` ${lc(l.name)}`)) continue;
    const t = type(title.slice(0, -l.name.length).trim().replace(/\s+(?:in|at|@|,)$/i, '').replace(/,$/, ''));
    if (t) return { type: t, locationId: l.id };
  }
  return null;
}

// Category: from an earlier event with the same name, else from activities and category names.
function findCategory(state, title) {
  const known = (id) => state.blockTypes.some((t) => t.id === id);
  const g = guessCategory(state, { summary: title });
  const old = state.blocks.filter((b) => known(b.typeId) && lc(blockLabel(b)) === lc(title)).sort((a, b) => b.date.localeCompare(a.date))[0]
    || state.allDay.find((e) => known(e.typeId) && lc(e.title) === lc(title)) || state.tasks.find((t) => !t.demo && known(t.typeId) && lc(t.title) === lc(title));
  const typeId = old ? old.typeId : g.typeId;
  const activity = blockType(typeId).activities?.find((a) => lc(a.name) === lc(title)) || null;
  return { typeId, activity, minutes: Number((activity || g.activity)?.minutes) || 0,
    sure: !!(old || g.activity) || lc(title).split(/\W+/).includes(lc(blockType(g.typeId).name)) };
}

const URLAUB = /^(?:urlaub|vacation|annual leave|🌴)$/i, HOME = /^(?:home ?-?office|🏠)$/i, OFF = /^(?:off|day off|days off|frei|dienstfrei)$/i;
const REPEAT = re('every|each|weekly|daily|jede[nrs]?|täglich|wöchentlich');

/**
 * What a typed line means, without changing anything.
 * { kind: 'event' | 'allday' | 'shift' | 'task' | 'urlaub' | 'home' | 'off', title, dates: ['YYYY-MM-DD'], start, end, … },
 * or { problem } when something is missing, or null for an empty line. typeId: a category picked by hand.
 */
export function readLine(text, state = getState(), now = new Date(), typeId = null) {
  let line = String(text || '').normalize('NFC').replace(/[\uE000-\uE002]/g, '').replace(/\s+/g, ' ').trim();
  if (!line) return null;
  const today = iso(now), nowMin = now.getHours() * 60 + now.getMinutes();
  const task = /^(?:task|todo|to-do|aufgabe)(?:\s*:\s*|\s+|$)/i.exec(line);
  if (task) line = line.slice(task[0].length);
  const repeats = line.search(REPEAT) >= 0 && line.replace(REPEAT, '').trim() !== '';

  // Written dates first ("27.-31.12." is no time), then length and time, then days in words.
  // "2.5" may be a number: only a date if no day is said in words.
  let day = best(writtenDates(line, today).filter((x) => x.sure > 1 || !spokenDays(line, today).length));
  if (day) line = cut(line, day, DAY);
  const long = findLength(line);
  if (long) line = cut(line, long, LONG);
  let time = findTime(line);
  if (time) line = cut(line, time, TIME);
  if (!day) {
    day = best(spokenDays(line, today));
    if (day) {
      const until = !task && /(?:^|\s)(?:until|till|bis)\s+$/i.exec(line.slice(0, day.at)); // "Urlaub until Friday"
      if (until) Object.assign(day, { at: day.at - until[0].length, to: day.from, from: today, weekday: false });
      line = cut(line, day, DAY);
    }
  } else line = line.replace(re(`(?:(?:on|am)\\s+)?(?:${ANY_DAY})\\.?,?\\s*(?=${DAY})`), ''); // "Fri 26 Dec"
  if (day && !time) { // "Gym Friday 18"
    const m = new RegExp(`${DAY}\\s*,?\\s*(\\d{1,2})(?=\\s*$|\\s*${LONG})`).exec(line) || (!task && /\s(\d{1,2})$/.exec(line.trimEnd())); // or "Sunday brunch 11"
    if (m && Number(m[1]) < 24) { time = { start: Number(m[1]) * 60, stop: null }; line = cut(line, { at: m.index, end: m.index + m[0].length }, m[0].includes(DAY) ? DAY : ''); }
  }
  if (day) {
    const m = new RegExp(`${DAY}\\s*(?:in the\\s+|am\\s+)?(\\p{L}+)`, 'u').exec(line);
    const part = m && PARTS.find(([w]) => w.test(m[1]));
    const tonight = /tonight/i.test(text) && !/tonight/i.test(line);
    if ((part && tidy(line.replace(m[0], ''))) || tonight) {
      const [, usual, late] = tonight ? PARTS[3] : part;
      if (!tonight) line = line.replace(m[0], `${DAY} `);
      if (!time && !task) time = { start: usual, stop: null };
      else if (time && late && time.start < 720 && time.start >= 60) { time.start += 720; if (time.stop != null && time.stop < 720 && time.stop + 720 > time.start) time.stop += 720; }
    }
  }
  if (repeats) line = line.replace(REPEAT, ' ');
  if (task) line = line.replace(new RegExp(`(?:^|\\s)(?:until|till|bis)\\s+(?=${DAY})`, 'i'), ' ');
  const title = tidy(line).slice(0, 80);
  if (!title) return { problem: task ? 'What needs doing?' : 'What is it called?' };

  const start = time ? time.start : null;
  let from = day?.from || today;
  // Without a day: today, or tomorrow if that time is over. The same weekday as today: in a week, if it's over.
  const over = start != null && (time.stop == null ? start : time.stop <= start ? time.stop + 1440 : time.stop) <= nowMin;
  if (over && !day) from = iso(addDays(parse(from), 1));
  if (over && day?.weekday && from === today) from = iso(addDays(parse(from), 7));
  const last = day && day.to > day.from ? day.to : from;
  const dates = [];
  for (let d = from; d <= last && dates.length <= MAX_DAYS; d = iso(addDays(parse(d), 1))) dates.push(d);
  if (dates.length > MAX_DAYS) return { problem: `That’s more than ${MAX_DAYS} days.` };
  const hint = repeats ? 'Repeats: set them in the event afterwards' : '';

  if (task) {
    const cat = findCategory(state, title);
    const ranged = time && time.stop != null ? endMin({ start: fromMin(start), end: endTime(time.stop) }) - start : 0;
    return { kind: 'task', title, dates: day || time ? [last] : [], start: time ? fromMin(start) : '', minutes: long?.minutes || ranged || cat.minutes || 30, typeId: typeId ?? cat.typeId, hint };
  }
  const shift = findShift(state, title);
  const which = shift ? 'shift' : time ? null : URLAUB.test(title) ? 'urlaub' : HOME.test(title) ? 'home' : OFF.test(title) ? 'off' : null;
  if (!day && (which || !time) && !(shift && time)) return { problem: which ? 'Which day?' : 'Which day or time?' };
  if (shift) {
    const t = shift.type;
    const end = time?.stop != null ? endTime(time.stop) : time && long ? endTime(start + long.minutes) : t.end;
    return { kind: 'shift', title: t.name, dates, shiftId: t.id, locationId: shift.locationId, start: time ? fromMin(start) : t.start, end, hint };
  }
  if (which) return { kind: which, title: { urlaub: 'Urlaub', home: 'Home office', off: 'Day off' }[which], dates, hint: '' };
  const cat = findCategory(state, title);
  if (!time) {
    if (long) return { problem: 'When does it start?' };
    return { kind: 'allday', title, dates, typeId: typeId ?? (cat.sure ? cat.typeId : ''), hint };
  }
  if (time.stop === start && start !== 0) return { problem: 'Start and end are the same.' };
  const act = typeId == null || typeId === cat.typeId ? cat.activity : null;
  return { kind: 'event', title: act?.name || title, dates, start: fromMin(start), end: endTime(time.stop ?? start + (long?.minutes || cat.minutes || 60)),
    typeId: typeId ?? cat.typeId, activityId: act?.id || '', hint };
}

// ----- what the preview says -----
const dayWord = (d, today) => {
  const n = Math.round((parse(d) - parse(today)) / 86400000);
  const y = d.slice(0, 4) === today.slice(0, 4) || (n >= 0 && n < 300) ? '' : ` ${d.slice(0, 4)}`;
  return `${n === 0 ? 'Today, ' : n === 1 ? 'Tomorrow, ' : ''}${fmtDay(parse(d))} ${fmtDayNum(parse(d))}${y}`;
};
const segName = (g) => (g.kind === 'shift' ? shiftType(g.item.typeId).name : blockLabel(g.item));
const isThere = (state, x, d) => ({
  shift: () => shiftsOn(state, d).some((s) => s.typeId === x.shiftId && s.start === x.start && s.end === x.end),
  urlaub: () => isVacation(state, d), home: () => isHomeOffice(state, d), off: () => isDayOff(state, d),
}[x.kind]?.() || false);
const newDates = (state, x) => (x.kind === 'task' ? x.dates : x.dates.filter((d) => !isThere(state, x, d)));

function clashes(state, x) {
  if (x.kind === 'urlaub' || x.kind === 'off') return [...new Set(x.dates.flatMap((d) => state.shifts.filter((s) => s.date === d).map((s) => shiftType(s.typeId).name)))];
  if (x.kind !== 'event' && x.kind !== 'shift') return [];
  const a = toMin(x.start), b = endMin(x), names = new Set();
  for (const d of newDates(state, x)) {
    for (const [i, ds] of [d, iso(addDays(parse(d), 1))].entries()) {
      // The day's own automatic normal day goes away once a shift is added.
      for (const g of daySegments(state, ds)) if (!(x.kind === 'shift' && g.item.auto) && g.start + i * 1440 < b && g.end + i * 1440 > a) names.add(segName(g));
    }
  }
  return [...names];
}

/** The preview in words: { title, when, color, kind, note, warn, typeId?, ok }. */
export function describeLine(x, state = getState(), now = new Date()) {
  const today = iso(now), first = x.dates[0], n = x.dates.length;
  const fresh = newDates(state, x);
  const days = !n ? 'No date' : n === 1 ? dayWord(first, today) : `${dayWord(first, today)} – ${dayWord(x.dates[n - 1], today)} (${n} days)`;
  const place = x.kind === 'shift' && locationName(x.locationId);
  const when = [days, x.kind === 'task' ? [x.start, fmtDur(x.minutes)].filter(Boolean).join(', ') : x.start ? `${x.start}–${x.end}` : x.kind === 'allday' ? 'all day' : '', place].filter(Boolean).join(' · ');
  const color = x.kind === 'shift' ? locationColor(x.locationId) : x.kind === 'urlaub' ? '#14b8a6' : x.typeId ? blockType(x.typeId).color : GREY;
  const hits = fresh.length ? clashes(state, x) : [];
  const names = hits.length > 2 ? `${hits.slice(0, 2).join(', ')} and ${hits.length - 2} more` : hits.join(' and ');
  const already = n > 0 && !fresh.length;
  const note = already ? 'Already in your planner'
    : hits.length ? (x.kind === 'urlaub' || x.kind === 'off' ? `You have ${names} then` : `Overlaps with ${names}`) : x.kind === 'event' || x.kind === 'shift' ? 'Nothing else then' : '';
  return { title: x.title, when, color, kind: { event: 'Event', allday: 'Event', shift: 'Shift', task: 'Task', urlaub: 'Day', home: 'Day', off: 'Day' }[x.kind],
    note: [note, x.hint].filter(Boolean).join(' · '), warn: already || hits.length > 0, typeId: x.typeId ?? null, ok: !already };
}

/** Stores what readLine() understood and offers to undo it. Returns the note's text, or '' if it was all there already. */
export function addLine(x) {
  const dates = newDates(getState(), x);
  if (x.kind !== 'task' && !dates.length) return '';
  const done = undoPoint();
  update((st) => {
    if (x.kind === 'task') return st.tasks.unshift({ id: uid(), title: x.title, due: x.dates[0] || '', time: x.start, minutes: x.minutes, typeId: x.typeId, notes: '', done: false });
    if (x.kind === 'allday') return st.allDay.push({ id: uid(), title: x.title, start: dates[0], end: dates[dates.length - 1], typeId: x.typeId });
    for (const date of dates) {
      if (x.kind === 'shift') st.shifts.push({ id: uid(), date, typeId: x.shiftId, start: x.start, end: x.end, locationId: x.locationId });
      else if (x.kind === 'event') st.blocks.push({ id: uid(), date, typeId: x.typeId, activityId: x.activityId, title: x.activityId ? x.title : '', note: x.activityId ? '' : x.title, start: x.start, end: x.end });
      else if (x.kind === 'home') st.homeOffice.push(date);
      else { // a day is either Off or Urlaub, not both
        st.daysOff = st.daysOff.filter((d) => d !== date);
        st.vacation = st.vacation.filter((d) => d !== date);
        (x.kind === 'urlaub' ? st.vacation : st.daysOff).push(date);
      }
    }
  });
  const label = `Added ${x.title}${dates.length ? `, ${dayWord(dates[0], iso(new Date()))}` : ''}`;
  done(label);
  return label;
}

// ----- the box -----
const EXAMPLES = ['Climbing tomorrow 14-16', 'Nachtdienst Friday', 'task call insurance Monday', `Urlaub 27.12.-31.12.`];

export function openQuickAdd() {
  if (!isDesk() || document.querySelector('dialog[open]')) return;
  let picked = null, picking = false;
  const input = h('input', { type: 'text', class: 'qa-input', maxlength: 160, placeholder: EXAMPLES[0], 'aria-label': 'Quick add', autocomplete: 'off', spellcheck: 'false' });
  const out = h('div', { class: 'qa-out', 'aria-live': 'polite' });
  const dlg = h('dialog', { class: 'dialog qa', 'aria-label': 'Quick add' }, h('form', { onsubmit: add }, input, out));
  const close = () => { dlg.close(); dlg.remove(); };
  function add(e) {
    e.preventDefault();
    const x = readLine(input.value, getState(), new Date(), picked);
    if (!x || x.problem || !describeLine(x).ok) return;
    close();
    addLine(x);
  }
  function draw() {
    const x = readLine(input.value, getState(), new Date(), picked);
    if (!x) {
      return out.replaceChildren(h('p', { class: 'qa-help' }, 'Name, day and time. For example:'),
        h('div', { class: 'qa-ex' }, EXAMPLES.map((t) => h('button', { type: 'button', class: 'chip-btn', onclick: () => { input.value = t; input.focus(); draw(); } }, t))));
    }
    if (x.problem) return out.replaceChildren(h('p', { class: 'qa-help' }, x.problem));
    const d = describeLine(x);
    const cat = d.typeId == null ? h('span', { class: 'qa-kind' }, d.kind)
      : h('button', { type: 'button', class: 'chip-btn qa-cat', 'aria-expanded': String(picking), title: 'Pick another category', onclick: () => { picking = !picking; draw(); } },
        h('span', { class: 'dot' }), d.typeId ? blockType(d.typeId).name : 'No category', ' ▾');
    out.replaceChildren(...[
      h('div', { class: `qa-item ${x.kind === 'shift' ? 'qa-shift' : ''}`, style: { '--c': d.color } },
        h('div', { class: 'qa-text' }, h('b', {}, d.title), h('span', {}, d.when)), d.kind === 'Task' ? h('span', { class: 'qa-kind' }, 'Task') : null, cat),
      picking && d.typeId != null ? h('div', { class: 'qa-ex' }, getState().blockTypes.map((t) => h('button', { type: 'button', class: `chip-btn qa-cat ${t.id === d.typeId ? 'on' : ''}`, style: { '--c': t.color },
        onclick: () => { picked = t.id; picking = false; input.focus(); draw(); } }, h('span', { class: 'dot' }), t.name))) : null,
      h('div', { class: 'qa-foot' }, h('span', { class: d.warn ? 'qa-warn' : '' }, d.note), h('span', { class: 'spacer' }), h('button', { type: 'submit', class: 'btn primary', disabled: !d.ok }, 'Add', h('kbd', {}, '↩'))),
    ].filter(Boolean));
  }
  input.addEventListener('input', () => { picking = false; draw(); });
  // Esc belongs to the box alone: Week would also close its panels.
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('pointerdown', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  draw();
  dlg.showModal();
  input.focus();
}

// ⌘K, and Ctrl+K outside the Mac.
window.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k' || !isDesk()) return;
  e.preventDefault();
  const open = document.querySelector('dialog.qa');
  if (open) { open.close(); open.remove(); } else openQuickAdd();
});
document.querySelector('.qa-open')?.addEventListener('click', openQuickAdd);
