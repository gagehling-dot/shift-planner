// Calendar repeat rules (RRULE, from Google Calendar and .ics files) → the planner's own repeats.
import { addDays, iso, parse, startOfWeek } from './dates.js';
import { occursOn } from './schedule.js';

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/**
 * rule: the text after "RRULE:"; start: 'YYYY-MM-DD' of the first date.
 * Returns one { date, repeat } per series needed (Mon/Wed/Fri gives three weekly ones),
 * or null when the planner has no matching repeat (e.g. "every 3 days" or "2nd Tuesday").
 */
export function readRule(rule, start) {
  const p = Object.fromEntries(rule.trim().split(';').map((kv) => kv.split('=')));
  const n = Number(p.INTERVAL || 1);
  const days = p.BYDAY ? p.BYDAY.split(',') : [];
  if (p.BYSETPOS || p.BYWEEKNO || p.BYYEARDAY || days.some((d) => !DAYS.includes(d))) return null;
  if (p.BYMONTH && !(p.FREQ === 'YEARLY' && Number(p.BYMONTH) === Number(start.slice(5, 7)))) return null;
  if (p.BYMONTHDAY && !(['MONTHLY', 'YEARLY'].includes(p.FREQ) && Number(p.BYMONTHDAY) === Number(start.slice(8)))) return null;

  let every = null;
  let dates = [start];
  if (p.FREQ === 'WEEKLY' || (p.FREQ === 'DAILY' && days.length)) {
    if (n > 2 || (p.FREQ === 'DAILY' && n !== 1)) return null;
    if (n === 2 && p.WKST === 'SU' && days.includes('SU')) return null; // weeks starting on Sunday pair up differently
    every = n === 2 ? '2weeks' : 'week';
    if (days.length) {
      const monday = startOfWeek(parse(start));
      dates = days.map((d) => {
        const first = addDays(monday, DAYS.indexOf(d));
        return iso(iso(first) < start ? addDays(first, 7 * n) : first);
      }).sort();
    }
  } else if (!days.length && n === 1) every = { DAILY: 'day', MONTHLY: 'month', YEARLY: 'year' }[p.FREQ] || null;
  if (!every) return null;

  let until = p.UNTIL ? `${p.UNTIL.slice(0, 4)}-${p.UNTIL.slice(4, 6)}-${p.UNTIL.slice(6, 8)}` : '';
  const series = dates.map((date) => ({ date, repeat: { every, until: '' } }));
  if (!until && Number(p.COUNT) > 0) {
    // "5 times" → the date of the 5th one.
    let left = Number(p.COUNT);
    for (let i = 0; i < 40000 && left; i++) {
      const d = iso(addDays(parse(start), i));
      if (series.some((x) => occursOn(x, d))) { left--; until = d; }
    }
  }
  return series.map((x) => ({ date: x.date, repeat: { every, until } })).filter((x) => !until || x.date <= until);
}
