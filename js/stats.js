// Stats: how often you did each category / activity per week, month or year, plus work time
// and days (Urlaub, home office, days off).
import { getState, locationName, locationColor, shiftType } from './store.js';
import { addDays, fmtDur, fmtMonth, fmtWeekRange, iso, startOfWeek, today, toMin, weekNumber } from './dates.js';
import { shiftsOn, blocksOn, vacationUsed } from './schedule.js';
import { h } from './ui.js';
import { isPhone } from './phone.js';

const TREND = { week: 8, month: 6 }; // how many periods the small bar charts show (a year shows its 12 months)
const view = { mode: 'week', anchor: today(), open: new Set() }; // open: expanded rows on the phone

// ----- periods -----

function periodStart(mode, d) {
  if (mode === 'week') return startOfWeek(d);
  return mode === 'year' ? new Date(d.getFullYear(), 0, 1) : new Date(d.getFullYear(), d.getMonth(), 1);
}
function shiftPeriod(mode, start, n) {
  if (mode === 'week') return addDays(start, 7 * n);
  return mode === 'year' ? new Date(start.getFullYear() + n, 0, 1) : new Date(start.getFullYear(), start.getMonth() + n, 1);
}
function periodDays(mode, start) {
  const end = shiftPeriod(mode, start, 1);
  const out = [];
  for (let d = start; d < end; d = addDays(d, 1)) out.push(iso(d));
  return out;
}
const periodLabel = (mode, start) => (mode === 'week' ? fmtWeekRange(start) : mode === 'year' ? String(start.getFullYear()) : fmtMonth(start));
const shortLabel = (mode, start) =>
  mode === 'week' ? `W${weekNumber(start)}` : start.toLocaleDateString('en-GB', { month: 'short' });

// Everything the cards show for one stretch of days.
function stats(state, mode, start) {
  const days = periodDays(mode, start);
  return { start, label: periodLabel(mode, start), short: shortLabel(mode, start), blocks: blockStats(state, days), shifts: shiftStats(state, days), days: dayStats(state, days) };
}

// ----- numbers -----

const minutesOf = (x) => {
  const st = toMin(x.start);
  let en = toMin(x.end);
  if (en <= st) en += 1440;
  return en - st;
};

function blockStats(state, days) {
  const byType = new Map();
  for (const b of days.flatMap((d) => blocksOn(state, d))) {
    const t = byType.get(b.typeId) || { count: 0, minutes: 0, activities: new Map() };
    t.count += 1;
    t.minutes += minutesOf(b);
    const key = b.activityId || '';
    const a = t.activities.get(key) || { count: 0, minutes: 0 };
    a.count += 1;
    a.minutes += minutesOf(b);
    t.activities.set(key, a);
    byType.set(b.typeId, t);
  }
  return byType;
}

// Urlaub, home office and days off in a stretch of days.
function dayStats(state, days) {
  const set = new Set(days);
  const count = (list) => (list || []).filter((d) => set.has(d)).length;
  return { vacation: count(state.vacation), home: count(state.homeOffice), off: count(state.daysOff) };
}

// Normal days (automatic or painted) aren't counted: only real shifts are.
function shiftStats(state, days) {
  const every = days.flatMap((d) => shiftsOn(state, d));
  const isNormal = (x) => x.auto || shiftType(x.typeId).auto;
  const all = every.filter((x) => !isNormal(x));
  const normalDays = every.length - all.length;
  const byType = new Map();
  const byLocation = new Map();
  for (const x of all) {
    const m = minutesOf(x);
    const t = byType.get(x.typeId) || { count: 0, minutes: 0 };
    t.count += 1; t.minutes += m;
    byType.set(x.typeId, t);
    const l = byLocation.get(x.locationId || '') || { count: 0, minutes: 0 };
    l.count += 1; l.minutes += m;
    byLocation.set(x.locationId || '', l);
  }
  return { count: all.length, minutes: all.reduce((a, x) => a + minutesOf(x), 0), byType, byLocation, normalDays };
}

// ----- pieces -----

// Small column chart of the last few periods. Past periods in a muted grey,
// the selected one in the category colour; hover shows the exact numbers.
function trendBars(points, color, unit) {
  const max = Math.max(1, ...points.map((p) => p.value));
  const tip = h('div', { class: 'trend-tip', hidden: true });
  const cols = points.map((p, i) =>
    h('div', {
      class: `trend-col ${p.current ? 'current' : ''}`,
      onpointerenter: (e) => {
        tip.hidden = false;
        tip.textContent = `${p.label}: ${p.text}`;
        tip.style.left = `${((i + 0.5) / points.length) * 100}%`;
      },
      onpointerleave: () => (tip.hidden = true),
    },
      h('div', { class: 'trend-bar', style: { height: `${(p.value / max) * 100}%`, background: p.current ? color : null } }),
      h('div', { class: 'trend-x' }, p.short))
  );
  return h('div', { class: 'trend', role: 'img', 'aria-label': `${unit} per period: ${points.map((p) => `${p.label} ${p.text}`).join(', ')}` },
    tip, h('div', { class: 'trend-plot' }, cols));
}

function deltaText(now, before, mode) {
  const d = now - before;
  if (!d) return `same as last ${mode}`;
  return `${d > 0 ? '+' : '−'}${Math.abs(d)} vs last ${mode}`;
}

// Weekly goal: how many of the weeks in the period reached it.
function goalLine(state, t, ctx) {
  if (!t.goal) return null;
  const countIn = (start) => periodDays('week', start).flatMap((d) => blocksOn(state, d)).filter((b) => b.typeId === t.id).length;
  let weeks;
  let text;
  if (view.mode === 'week') {
    weeks = ctx.trend.map((p) => p.start);
    const now = countIn(ctx.cur.start);
    text = now >= t.goal ? `Goal reached ✓ (${t.goal}× a week)` : `${now} of ${t.goal} this week · ${t.goal - now} to go`;
  } else {
    // Weeks that start in this month / year.
    const m = ctx.cur.start;
    const end = shiftPeriod(view.mode, m, 1);
    weeks = [];
    let d = startOfWeek(m);
    if (d < m) d = addDays(d, 7);
    for (; d < end; d = addDays(d, 7)) weeks.push(d);
    text = `Goal: ${t.goal}× a week`;
  }
  const past = weeks.filter((w) => addDays(w, 7) <= today()); // finished weeks only
  const hit = past.filter((w) => countIn(w) >= t.goal).length;
  return h('div', { class: 'goal-line' },
    h('span', {}, '🎯 ', text),
    past.length ? h('span', { class: 'muted small' }, view.mode === 'week'
      ? `Reached in ${hit} of the last ${past.length} weeks`
      : `Reached in ${hit} of ${past.length} week${past.length > 1 ? 's' : ''}`) : null);
}

function categoryCard(state, t, ctx) {
  const cur = ctx.cur.blocks.get(t.id) || { count: 0, minutes: 0, activities: new Map() };
  const prev = ctx.prev ? ctx.prev.blocks.get(t.id)?.count || 0 : null;

  const rows = [...cur.activities.entries()]
    .map(([id, a]) => ({ name: t.activities.find((x) => x.id === id)?.name || `Other ${t.name.toLowerCase()}`, ...a }))
    .sort((a, b) => b.count - a.count || b.minutes - a.minutes);

  return h('section', { class: 'card stat-card', style: { '--c': t.color } },
    h('div', { class: 'stat-head' }, h('span', { class: 'swatch' }), h('h3', {}, t.name)),
    h('div', { class: 'stat-hero' },
      h('span', { class: 'stat-value' }, `${cur.count}×`),
      h('span', { class: 'stat-sub' }, cur.minutes ? fmtDur(cur.minutes) : 'nothing planned')),
    prev != null ? h('div', { class: 'stat-delta muted small' }, deltaText(cur.count, prev, view.mode)) : null,
    goalLine(state, t, ctx),
    trendBars(ctx.trend.map((p) => {
      const v = p.blocks.get(t.id) || { count: 0, minutes: 0 };
      return { value: v.count, text: `${v.count}× · ${fmtDur(v.minutes)}`, label: p.label, short: p.short, current: p.current };
    }), t.color, 'Times'),
    rows.length
      ? h('ul', { class: 'stat-list' }, rows.map((r) =>
        h('li', {}, h('span', { class: 'stat-name' }, r.name), h('span', { class: 'stat-num' }, `${r.count}×`), h('span', { class: 'muted small' }, fmtDur(r.minutes)))))
      : null
  );
}

function shiftCard(state, ctx) {
  const cur = ctx.cur.shifts;
  const prevMin = ctx.prev ? ctx.prev.shifts.minutes : null;
  const hours = (m) => Math.round(m / 6) / 10;

  const typeRows = state.shiftTypes
    .map((t) => ({ t, ...(cur.byType.get(t.id) || { count: 0, minutes: 0 }) }))
    .filter((r) => r.count);
  const locRows = [...cur.byLocation.entries()].sort((a, b) => b[1].minutes - a[1].minutes);

  return h('section', { class: 'card stat-card', style: { '--c': '#475569' } },
    h('div', { class: 'stat-head' }, h('span', { class: 'swatch' }), h('h3', {}, 'Shifts')),
    h('div', { class: 'stat-hero' },
      h('span', { class: 'stat-value' }, fmtDur(cur.minutes) || '0h'),
      h('span', { class: 'stat-sub' }, `${cur.count} shift${cur.count === 1 ? '' : 's'}`)),
    prevMin != null
      ? h('div', { class: 'stat-delta muted small' }, prevMin === cur.minutes ? `same as last ${view.mode}` : `${cur.minutes > prevMin ? '+' : '−'}${fmtDur(Math.abs(cur.minutes - prevMin))} vs last ${view.mode}`)
      : null,
    cur.normalDays ? h('div', { class: 'muted small' }, `Not counting ${cur.normalDays} normal day${cur.normalDays === 1 ? '' : 's'}`) : null,
    trendBars(ctx.trend.map((p) => ({
      value: p.shifts.minutes, text: `${hours(p.shifts.minutes)}h · ${p.shifts.count} shifts`, label: p.label, short: p.short, current: p.current,
    })), '#475569', 'Hours worked'),
    typeRows.length
      ? h('ul', { class: 'stat-list' }, typeRows.map((r) =>
        h('li', {}, h('span', { class: 'stat-name' }, r.t.name), h('span', { class: 'stat-num' }, `${r.count}×`), h('span', { class: 'muted small' }, fmtDur(r.minutes)))))
      : null,
    locRows.length
      ? h('ul', { class: 'stat-list locs' }, locRows.map(([id, r]) =>
        h('li', {}, h('span', { class: 'stat-name' }, h('span', { class: 'swatch', style: { background: locationColor(id) } }), locationName(id) || 'No location'),
          h('span', { class: 'stat-num' }, `${r.count}×`), h('span', { class: 'muted small' }, fmtDur(r.minutes)))))
      : null
  );
}

// Days: Urlaub (with what's left of the year's allowance), home office days and days off.
function daysCard(state, ctx) {
  const d = ctx.cur.days;
  const year = ctx.cur.start.getFullYear();
  const allowance = Number(state.settings.vacationDays) || 0;
  const used = vacationUsed(state, year);
  const rows = [
    ['🌴 Urlaub', d.vacation, '#14b8a6'],
    ['🏠 Home office', d.home, '#b08d57'],
    ['Off', d.off, '#cbd5e1'],
  ];
  return h('section', { class: 'card stat-card', style: { '--c': '#14b8a6' } },
    h('div', { class: 'stat-head' }, h('span', { class: 'swatch' }), h('h3', {}, 'Days')),
    h('div', { class: 'stat-hero' },
      h('span', { class: 'stat-value' }, `${d.vacation}`),
      h('span', { class: 'stat-sub' }, `Urlaub day${d.vacation === 1 ? '' : 's'} · ${d.home} home office`)),
    allowance || used ? h('div', { class: 'stat-delta muted small', title: 'Urlaub on weekdays that aren’t public holidays counts against the allowance (Settings → Shifts).' },
      `${year}: ${used} of ${allowance} Urlaub days used · ${Math.max(0, allowance - used)} left`) : null,
    trendBars(ctx.trend.map((p) => ({
      value: p.days.vacation + p.days.home, text: `🌴 ${p.days.vacation} · 🏠 ${p.days.home}`, label: p.label, short: p.short, current: p.current,
    })), '#14b8a6', 'Urlaub and home office days'),
    h('ul', { class: 'stat-list' }, rows.map(([name, n, c]) =>
      h('li', {}, h('span', { class: 'stat-name' }, h('span', { class: 'swatch', style: { background: c } }), name), h('span', { class: 'stat-num' }, `${n}`), h('span', { class: 'muted small' }, n === 1 ? 'day' : 'days'))))
  );
}

// Phone: one compact row per card (count, goal, tiny trend); tap to open the full card.
function sparkline(values, color) {
  const max = Math.max(1, ...values);
  return h('span', { class: 'spark', 'aria-hidden': 'true' },
    values.map((v, i) => h('i', { style: { height: `${Math.max(8, (v / max) * 100)}%`, background: i === values.length - 1 ? color : null } })));
}
function phoneRow(key, { name, color, value, sub, trend }, card, rerender) {
  const open = view.open.has(key);
  return h('section', { class: `card stat-row ${open ? 'open' : ''}`, style: { '--c': color } },
    h('button', { class: 'stat-row-head', 'aria-expanded': String(open), onclick: () => { open ? view.open.delete(key) : view.open.add(key); rerender(); } },
      h('span', { class: 'swatch' }),
      h('span', { class: 'stat-row-text' }, h('b', {}, name), h('span', { class: 'muted small' }, sub)),
      sparkline(trend, color),
      h('span', { class: 'stat-row-value' }, value),
      h('span', { class: 'stat-row-chev' }, open ? '▾' : '▸')),
    open ? h('div', { class: 'stat-row-body' }, card) : null);
}
function phoneRows(s, ctx, rerender) {
  const cats = s.blockTypes.map((t) => {
    const cur = ctx.cur.blocks.get(t.id) || { count: 0, minutes: 0 };
    const weekNow = view.mode === 'week' && t.goal ? cur.count : null;
    const sub = weekNow != null
      ? (weekNow >= t.goal ? `✓ goal ${t.goal}× reached` : `${weekNow} of ${t.goal} · ${t.goal - weekNow} to go`)
      : cur.minutes ? fmtDur(cur.minutes) : 'nothing planned';
    return phoneRow(`cat:${t.id}`, {
      name: t.name, color: t.color, value: `${cur.count}×`, sub,
      trend: ctx.trend.map((p) => p.blocks.get(t.id)?.count || 0),
    }, categoryCard(s, t, ctx), rerender);
  });
  const sh = ctx.cur.shifts;
  const shifts = phoneRow('shifts', {
    name: 'Shifts', color: '#475569', value: fmtDur(sh.minutes) || '0h', sub: `${sh.count} shift${sh.count === 1 ? '' : 's'}`,
    trend: ctx.trend.map((p) => p.shifts.minutes),
  }, shiftCard(s, ctx), rerender);
  const dd = ctx.cur.days;
  const days = phoneRow('days', {
    name: 'Days', color: '#14b8a6', value: `🌴 ${dd.vacation}`, sub: `🏠 ${dd.home} home office · ${dd.off} off`,
    trend: ctx.trend.map((p) => p.days.vacation + p.days.home),
  }, daysCard(s, ctx), rerender);
  return [shifts, days, ...cats];
}

// ----- page -----

export function renderStats(root) {
  const s = getState();
  const mode = view.mode;
  const selected = periodStart(mode, view.anchor);
  const n = TREND[mode];

  // Week / month: the selected period is last in the trend, so the bars show how you got here.
  // Year: the whole year's totals, with the 12 months as the trend.
  let ctx;
  if (mode === 'year') {
    const now = today();
    const trend = Array.from({ length: 12 }, (_, i) => {
      const m = new Date(selected.getFullYear(), i, 1);
      return { ...stats(s, 'month', m), short: m.toLocaleDateString('en-GB', { month: 'narrow' }), current: m.getFullYear() === now.getFullYear() && i === now.getMonth() };
    });
    ctx = { cur: stats(s, 'year', selected), prev: stats(s, 'year', shiftPeriod('year', selected, -1)), trend };
  } else {
    const trend = Array.from({ length: n }, (_, i) => ({ ...stats(s, mode, shiftPeriod(mode, selected, i - (n - 1))), current: i === n - 1 }));
    ctx = { cur: trend[n - 1], prev: trend[n - 2], trend };
  }

  const go = (k) => { view.anchor = shiftPeriod(mode, selected, k); renderStats(root); };
  const setMode = (m) => { view.mode = m; renderStats(root); };

  const phone = isPhone();
  const toolbar = phone ? h('div', { class: 'toolbar day-toolbar' },
    h('button', { class: 'btn', onclick: () => go(-1) }, '‹'),
    h('h2', { class: 'toolbar-title', title: 'Back to now', onclick: () => { view.anchor = today(); renderStats(root); } },
      mode === 'week' ? `W${weekNumber(selected)} · ${fmtWeekRange(selected)}` : periodLabel(mode, selected)),
    h('button', { class: 'btn', onclick: () => go(1) }, '›'),
    h('span', { class: 'spacer' }),
    h('div', { class: 'seg-toggle' },
      ['week', 'month', 'year'].map((m) => h('button', { class: mode === m ? 'on' : '', onclick: () => setMode(m) }, m[0].toUpperCase())))) : h('div', { class: 'toolbar' },
    h('div', { class: 'segmented' },
      ['week', 'month', 'year'].map((m) => h('button', { class: mode === m ? 'active' : '', onclick: () => setMode(m) }, m[0].toUpperCase() + m.slice(1)))),
    h('button', { class: 'btn', onclick: () => go(-1) }, '‹'),
    h('button', { class: 'btn', onclick: () => { view.anchor = today(); renderStats(root); } }, `This ${mode}`),
    h('button', { class: 'btn', onclick: () => go(1) }, '›'),
    h('h2', { class: 'toolbar-title' }, periodLabel(mode, selected))
  );

  const anything = ctx.cur.blocks.size || ctx.cur.shifts.count || ctx.cur.days.vacation || ctx.cur.days.home || ctx.cur.days.off;

  root.replaceChildren(h('div', { class: 'stats' },
    toolbar,
    anything ? null : h('p', { class: 'muted stats-empty' }, `Nothing planned this ${mode} yet.`),
    phone
      ? h('div', { class: 'stat-rows' }, phoneRows(s, ctx, () => renderStats(root)))
      : h('div', { class: 'stat-grid' },
        shiftCard(s, ctx),
        daysCard(s, ctx),
        s.blockTypes.map((t) => categoryCard(s, t, ctx)))
  ));
}
