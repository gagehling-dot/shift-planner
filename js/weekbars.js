// Phone Week tab: one bar per day across the free-time window, so the whole week
// fits on one screen. Empty track = free time. Tap a day to open it in the Day tab.
import { getState, blockType, shiftColor } from './store.js';
import { addDays, iso, today, startOfWeek, fmtDay, fmtDur, fmtWeekRange, weekNumber, toMin } from './dates.js';
import { daySegments, freeGaps, blocksOn, isVacation, isDayOff, isHomeOffice } from './schedule.js';
import { berlinHoliday } from './holidays.js';
import { openDay, hoursToggle } from './week.js';
import { h } from './ui.js';

const view = { weekStart: startOfWeek(today()) };

export function renderWeekBars(root) {
  const s = getState();
  const ws = view.weekStart;
  const days = Array.from({ length: 7 }, (_, i) => iso(addDays(ws, i)));
  // Same 24h switch as the Day tab: the whole day, or only your useful hours.
  const a = s.settings.hideNight ? toMin(s.settings.freeStart) : 0;
  const b = s.settings.hideNight ? toMin(s.settings.freeEnd) || 1440 : 1440;
  const pct = (m) => ((Math.min(Math.max(m, a), b) - a) / (b - a)) * 100;
  const now = iso(today());
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();

  let weekFree = 0;
  let shiftMin = 0;
  const rows = days.map((ds) => {
    const segs = daySegments(s, ds);
    const free = freeGaps(s, segs).reduce((sum, g) => sum + g.end - g.start, 0);
    weekFree += free;
    for (const x of segs) if (x.kind === 'shift') shiftMin += x.end - x.start;
    const d = addDays(ws, days.indexOf(ds));
    const tag = isVacation(s, ds) ? '🌴' : isDayOff(s, ds) ? 'Off' : berlinHoliday(ds) ? '★' : isHomeOffice(s, ds) ? '🏠' : '';
    return h('button', { class: `wrow ${ds === now ? 'today' : ''}`, onclick: () => openDay(ds), title: berlinHoliday(ds) || undefined },
      h('span', { class: 'wrow-day' }, fmtDay(d), h('b', {}, d.getDate()), tag ? h('i', {}, tag) : null),
      h('span', { class: 'wrow-track' },
        segs.filter((x) => x.end > a && x.start < b).map((x) => h('span', {
          class: `wrow-seg ${x.kind}`,
          style: {
            '--c': x.kind === 'shift' ? shiftColor(x.item) : blockType(x.item.typeId).color,
            left: `${pct(x.start)}%`, width: `${Math.max(pct(x.end) - pct(x.start), 1.5)}%`,
          },
        })),
        ds === now && nowMin > a && nowMin < b ? h('span', { class: 'wrow-now', style: { left: `${pct(nowMin)}%` } }) : null),
      h('span', { class: 'wrow-free' }, free ? fmtDur(free) : '—'));
  });

  const ticks = [];
  for (let m = Math.ceil(a / 240) * 240; m < b || (m === b && b < 1440); m += 240) ticks.push(m);
  const weekBlocks = days.flatMap((d) => blocksOn(s, d));
  const goals = s.blockTypes.filter((t) => t.goal).map((t) => ({ t, n: weekBlocks.filter((x) => x.typeId === t.id).length }));

  root.replaceChildren(h('div', { class: 'wbars' },
    h('div', { class: 'toolbar day-toolbar' },
      h('button', { class: 'btn', onclick: () => { view.weekStart = addDays(ws, -7); renderWeekBars(root); } }, '‹'),
      h('h2', { class: 'toolbar-title' }, fmtWeekRange(ws), h('span', { class: 'muted small' }, ` · W${weekNumber(ws)}`)),
      h('button', { class: 'btn', onclick: () => { view.weekStart = addDays(ws, 7); renderWeekBars(root); } }, '›'),
      h('span', { class: 'spacer' }),
      hoursToggle(s),
      h('button', { class: 'btn', onclick: () => { view.weekStart = startOfWeek(today()); renderWeekBars(root); } }, 'Today')),
    h('div', { class: 'wbars-body' },
      h('div', { class: 'wrow wrow-scale' }, h('span', { class: 'wrow-day' }),
        h('span', { class: 'wrow-track' }, ticks.map((m) => h('span', { style: { left: `${pct(m)}%` } }, String(Math.floor(m / 60) % 24).padStart(2, '0')))),
        h('span', { class: 'wrow-free muted' }, 'free')),
      rows,
      h('p', { class: 'muted small wbars-hint' }, 'Empty = free time · tap a day to open it'),
      h('div', { class: 'card wbars-sum' },
        h('div', {}, h('b', {}, `${fmtDur(weekFree)} free`), h('span', { class: 'muted' }, ` · ${fmtDur(shiftMin)} of shifts`)),
        goals.length ? h('div', { class: 'wbars-goals' }, goals.map(({ t, n }) =>
          h('span', { class: `goal-chip ${n >= t.goal ? 'met' : ''}`, style: { '--c': t.color } }, `${n >= t.goal ? '✓ ' : ''}${t.name} ${n}/${t.goal}`))) : null,
        h('a', { href: '#stats', class: 'link-btn small' }, 'See stats ›')))
  ));
}
