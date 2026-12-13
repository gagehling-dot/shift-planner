// Stats: how often you did each category / activity per week or month, plus work time.
import { getState, locationName, locationColor } from './store.js';
import { addDays, fmtDur, fmtMonth, fmtWeekRange, iso, startOfWeek, today, toMin, weekNumber } from './dates.js';
import { shiftsOn, blocksOn } from './schedule.js';
import { h } from './ui.js';
import { isPhone } from './phone.js';

const TREND = { week: 8, month: 6 }; // how many periods the small bar charts show
const view = { mode: 'week', anchor: today(), open: new Set() }; // open: expanded rows on the phone

// ----- periods -----

function periodStart(mode, d) {
  return mode === 'week' ? startOfWeek(d) : new Date(d.getFullYear(), d.getMonth(), 1);
}
function shiftPeriod(mode, start, n) {
  return mode === 'week' ? addDays(start, 7 * n) : new Date(start.getFullYear(), start.getMonth() + n, 1);
}
function periodDays(mode, start) {
  const n = mode === 'week' ? 7 : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => iso(addDays(start, i)));
}
const periodLabel = (mode, start) => (mode === 'week' ? fmtWeekRange(start) : fmtMonth(start));
const shortLabel = (mode, start) =>
  mode === 'week' ? `W${weekNumber(start)}` : start.toLocaleDateString('en-GB', { month: 'short' });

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

function shiftStats(state, days) {
  const all = days.flatMap((d) => shiftsOn(state, d));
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
  return { count: all.length, minutes: all.reduce((a, x) => a + minutesOf(x), 0), byType, byLocation };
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

// Weekly goal: how many of the given weeks reached it.
function goalLine(state, t, periods, idx) {
  if (!t.goal) return null;
  const countIn = (start) => {
    return periodDays('week', start).flatMap((d) => blocksOn(state, d)).filter((b) => b.typeId === t.id).length;
  };
  let weeks;
  let text;
  if (view.mode === 'week') {
    weeks = periods.map((p) => p.start);
    const now = countIn(periods[idx].start);
    text = now >= t.goal ? `Goal reached ✓ (${t.goal}× a week)` : `${now} of ${t.goal} this week · ${t.goal - now} to go`;
  } else {
    // Weeks that start in this month.
    const m = periods[idx].start;
    weeks = [];
    let d = startOfWeek(m);
    if (d < m) d = addDays(d, 7);
    for (; d.getMonth() === m.getMonth(); d = addDays(d, 7)) weeks.push(d);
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

function categoryCard(state, t, periods, idx) {
  const cur = periods[idx].blocks.get(t.id) || { count: 0, minutes: 0, activities: new Map() };
  const prev = idx > 0 ? periods[idx - 1].blocks.get(t.id)?.count || 0 : null;

  const rows = [...cur.activities.entries()]
    .map(([id, a]) => ({ name: t.activities.find((x) => x.id === id)?.name || `Other ${t.name.toLowerCase()}`, ...a }))
    .sort((a, b) => b.count - a.count || b.minutes - a.minutes);

  return h('section', { class: 'card stat-card', style: { '--c': t.color } },
    h('div', { class: 'stat-head' }, h('span', { class: 'swatch' }), h('h3', {}, t.name)),
    h('div', { class: 'stat-hero' },
      h('span', { class: 'stat-value' }, `${cur.count}×`),
      h('span', { class: 'stat-sub' }, cur.minutes ? fmtDur(cur.minutes) : 'nothing planned')),
    prev != null ? h('div', { class: 'stat-delta muted small' }, deltaText(cur.count, prev, view.mode)) : null,
    goalLine(state, t, periods, idx),
    trendBars(periods.map((p, i) => {
      const v = p.blocks.get(t.id) || { count: 0, minutes: 0 };
      return { value: v.count, text: `${v.count}× · ${fmtDur(v.minutes)}`, label: p.label, short: p.short, current: i === idx };
    }), t.color, 'Times'),
    rows.length
      ? h('ul', { class: 'stat-list' }, rows.map((r) =>
        h('li', {}, h('span', { class: 'stat-name' }, r.name), h('span', { class: 'stat-num' }, `${r.count}×`), h('span', { class: 'muted small' }, fmtDur(r.minutes)))))
      : null
  );
}

function shiftCard(state, periods, idx) {
  const cur = periods[idx].shifts;
  const prevMin = idx > 0 ? periods[idx - 1].shifts.minutes : null;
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
    trendBars(periods.map((p, i) => ({
      value: p.shifts.minutes, text: `${hours(p.shifts.minutes)}h · ${p.shifts.count} shifts`, label: p.label, short: p.short, current: i === idx,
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
function phoneRows(s, periods, idx, rerender) {
  const cats = s.blockTypes.map((t) => {
    const cur = periods[idx].blocks.get(t.id) || { count: 0, minutes: 0 };
    const weekNow = view.mode === 'week' && t.goal ? cur.count : null;
    const sub = weekNow != null
      ? (weekNow >= t.goal ? `✓ goal ${t.goal}× reached` : `${weekNow} of ${t.goal} · ${t.goal - weekNow} to go`)
      : cur.minutes ? fmtDur(cur.minutes) : 'nothing planned';
    return phoneRow(`cat:${t.id}`, {
      name: t.name, color: t.color, value: `${cur.count}×`, sub,
      trend: periods.map((p) => p.blocks.get(t.id)?.count || 0),
    }, categoryCard(s, t, periods, idx), rerender);
  });
  const sh = periods[idx].shifts;
  const shifts = phoneRow('shifts', {
    name: 'Shifts', color: '#475569', value: fmtDur(sh.minutes) || '0h', sub: `${sh.count} shift${sh.count === 1 ? '' : 's'}`,
    trend: periods.map((p) => p.shifts.minutes),
  }, shiftCard(s, periods, idx), rerender);
  return [shifts, ...cats];
}

// ----- page -----

export function renderStats(root) {
  const s = getState();
  const mode = view.mode;
  const selected = periodStart(mode, view.anchor);
  const n = TREND[mode];

  // The selected period is last in the trend, so the bars show how you got here.
  const periods = Array.from({ length: n }, (_, i) => {
    const start = shiftPeriod(mode, selected, i - (n - 1));
    const days = periodDays(mode, start);
    return { start, label: periodLabel(mode, start), short: shortLabel(mode, start), blocks: blockStats(s, days), shifts: shiftStats(s, days) };
  });
  const idx = n - 1;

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
      ['week', 'month'].map((m) => h('button', { class: mode === m ? 'on' : '', onclick: () => setMode(m) }, m === 'week' ? 'W' : 'M')))) : h('div', { class: 'toolbar' },
    h('div', { class: 'segmented' },
      ['week', 'month'].map((m) => h('button', { class: mode === m ? 'active' : '', onclick: () => setMode(m) }, m === 'week' ? 'Week' : 'Month'))),
    h('button', { class: 'btn', onclick: () => go(-1) }, '‹'),
    h('button', { class: 'btn', onclick: () => { view.anchor = today(); renderStats(root); } }, mode === 'week' ? 'This week' : 'This month'),
    h('button', { class: 'btn', onclick: () => go(1) }, '›'),
    h('h2', { class: 'toolbar-title' }, periodLabel(mode, selected))
  );

  const anything = periods[idx].blocks.size || periods[idx].shifts.count;

  root.replaceChildren(h('div', { class: 'stats' },
    toolbar,
    anything ? null : h('p', { class: 'muted stats-empty' }, `Nothing planned this ${mode} yet.`),
    phone
      ? h('div', { class: 'stat-rows' }, phoneRows(s, periods, idx, () => renderStats(root)))
      : h('div', { class: 'stat-grid' },
        s.blockTypes.map((t) => categoryCard(s, t, periods, idx)),
        shiftCard(s, periods, idx))
  ));
}
