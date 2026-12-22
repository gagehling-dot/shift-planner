// Small date/time helpers. Dates are stored as local "YYYY-MM-DD" strings,
// times as "HH:MM" strings; calculations use minutes since midnight.

export const pad = (n) => String(n).padStart(2, '0');

export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parse = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (d, n) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
};

export const today = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
};

// Weeks start on Monday.
export const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7));

export const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;

export const toMin = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export const fromMin = (m) => (m >= 1440 ? '24:00' : `${pad(Math.floor(m / 60))}:${pad(m % 60)}`);

// End of a shift or event in minutes. At or before its start means the next day, so it counts on past 1440.
export const endMin = (x) => (toMin(x.end) <= toMin(x.start) ? toMin(x.end) + 1440 : toMin(x.end));
// The other way round: minutes, also past midnight, as "HH:MM".
export const endTime = (m) => fromMin(m % 1440);

export const fmtDur = (m) => {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
};

const LOCALE = 'en-GB';
export const fmtDay = (d) => d.toLocaleDateString(LOCALE, { weekday: 'short' });
export const fmtDayNum = (d) => d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
export const fmtMonth = (d) => d.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });

export const fmtWeekRange = (start) => {
  const end = addDays(start, 6);
  const sameMonth = start.getMonth() === end.getMonth();
  const a = start.toLocaleDateString(LOCALE, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' });
  const b = end.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${a} – ${b}`;
};

// ISO-8601 week number, handy for the week header.
export const weekNumber = (d) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
};
