// Public holidays in Berlin (gesetzliche Feiertage).
import { addDays, iso } from './dates.js';

// Easter Sunday (Gregorian), anonymous algorithm.
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

const cache = new Map();

function holidaysFor(year) {
  if (cache.has(year)) return cache.get(year);
  const e = easter(year);
  const list = {
    [`${year}-01-01`]: 'Neujahr',
    [`${year}-03-08`]: 'Frauentag',
    [iso(addDays(e, -2))]: 'Karfreitag',
    [iso(addDays(e, 1))]: 'Ostermontag',
    [`${year}-05-01`]: 'Tag der Arbeit',
    [iso(addDays(e, 39))]: 'Christi Himmelfahrt',
    [iso(addDays(e, 50))]: 'Pfingstmontag',
    [`${year}-10-03`]: 'Tag der Deutschen Einheit',
    [`${year}-12-25`]: '1. Weihnachtstag',
    [`${year}-12-26`]: '2. Weihnachtstag',
  };
  cache.set(year, list);
  return list;
}

// Returns the holiday name for a "YYYY-MM-DD" date, or null.
export const berlinHoliday = (dateStr) => holidaysFor(Number(dateStr.slice(0, 4)))[dateStr] || null;
