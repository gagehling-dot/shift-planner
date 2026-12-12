// "Plan the week": a side panel beside the week view for a short weekly planning moment.
// It shows how the week's goals stand, where the free time is, tasks due that week,
// and tasks left over from before, each with a one-click way to act on it.
import { getState, update, blockType } from './store.js';
import { addDays, iso, parse, fmtDay, fmtDayNum, fmtDur, fromMin, today, weekNumber, fmtWeekRange } from './dates.js';
import { blocksOn, daySegments, freeGaps, allDayOn, isVacation, isDayOff } from './schedule.js';
import { plannedBlock } from './tasks.js';
import { h } from './ui.js';

export function planPanel({ weekStart, onPickCategory, onPlaceTask, onReplan, onOpenTasks, onClose }) {
  const s = getState();
  const days = Array.from({ length: 7 }, (_, i) => iso(addDays(weekStart, i)));
  const first = days[0];
  const last = days[6];
  const weekKey = iso(weekStart);
  const planned = s.settings.plannedWeek === weekKey;

  // --- goals ---
  const weekBlocks = days.flatMap((d) => blocksOn(s, d));
  const goals = s.blockTypes.filter((t) => t.goal).map((t) => ({ t, n: weekBlocks.filter((b) => b.typeId === t.id).length }));

  // --- free time per day ---
  const dayRows = days.map((d) => {
    const gaps = freeGaps(s, daySegments(s, d));
    const total = gaps.reduce((a, g) => a + g.end - g.start, 0);
    const longest = gaps.reduce((best, g) => (!best || g.end - g.start > best.end - best.start ? g : best), null);
    return { d, total, longest, allDay: allDayOn(s, d), vac: isVacation(s, d), off: isDayOff(s, d) };
  });
  const maxFree = Math.max(1, ...dayRows.map((r) => r.total));

  // --- tasks ---
  const open = s.tasks.filter((t) => !t.done);
  const dueThisWeek = open.filter((t) => t.due && t.due >= first && t.due <= last && !plannedBlock(s, t.id));
  const leftOver = open.filter((t) => {
    const b = plannedBlock(s, t.id);
    return b ? b.date < first : t.due && t.due < first;
  });
  const undated = open.filter((t) => !t.due && !plannedBlock(s, t.id)).length;

  const taskRow = (t, action) => h('li', { class: 'plan-task', style: { '--c': blockType(t.typeId).color } },
    h('span', { class: 'dot' }),
    h('span', { class: 'plan-task-title' }, t.title,
      h('span', { class: 'muted small' }, t.due ? ` · ${fmtDay(parse(t.due))} ${fmtDayNum(parse(t.due))}${t.time ? ' ' + t.time : ''}` : '')),
    action);

  const section = (title, ...children) => h('section', { class: 'plan-sec' }, h('h4', {}, title), ...children);

  return h('aside', { class: 'task-panel plan-panel', onpointerdown: (e) => e.stopPropagation() },
    h('div', { class: 'task-head' },
      h('h3', {}, 'Plan the week'),
      h('span', { class: 'muted small' }, `W${weekNumber(weekStart)} · ${fmtWeekRange(weekStart)}`),
      h('span', { class: 'spacer' }),
      h('button', { class: 'icon-btn', title: 'Close', onclick: onClose }, '✕')),
    planned ? h('div', { class: 'plan-done-note' }, '✓ You planned this week') : h('p', { class: 'muted small plan-intro' }, 'A couple of minutes: check your goals, see where the free time is, and put tasks on the calendar.'),

    section('Goals',
      goals.length
        ? h('ul', { class: 'plan-list' }, goals.map(({ t, n }) => h('li', { class: 'plan-goal', style: { '--c': t.color } },
          h('span', { class: 'dot' }),
          h('span', { class: 'plan-goal-name' }, t.name),
          h('span', { class: `plan-goal-count ${n >= t.goal ? 'met' : ''}` }, n >= t.goal ? `✓ ${n}/${t.goal}` : `${n}/${t.goal}`),
          n < t.goal ? h('button', { class: 'tb-btn wide', title: `Pick ${t.name}, then tap a free spot in the week`, onclick: () => onPickCategory(t.id) }, `+ Plan ${t.goal - n}`) : null)))
        : h('p', { class: 'muted small' }, 'No weekly goals yet. ', h('a', { href: '#settings', class: 'link-btn' }, 'Set them in Settings → Categories'))),

    section('Free time',
      h('ul', { class: 'plan-list' }, dayRows.map((r) => h('li', { class: 'plan-day' },
        h('span', { class: 'plan-day-name' }, fmtDay(parse(r.d)), ' ', h('b', {}, parse(r.d).getDate())),
        h('span', { class: 'plan-day-bar' }, h('span', { style: { width: `${(r.total / maxFree) * 100}%` } })),
        h('span', { class: 'plan-day-free' }, r.total ? fmtDur(r.total) : '—'),
        h('span', { class: 'plan-day-note muted small' },
          r.vac ? '🌴 Urlaub' : r.off ? 'Off' : r.longest && r.longest.end - r.longest.start >= 60 ? `longest ${fromMin(r.longest.start)}–${fromMin(r.longest.end)}` : '',
          r.allDay.length ? ` · ${r.allDay.map((e) => e.title || 'event').join(', ')}` : ''))))),

    section(`Due this week${dueThisWeek.length ? ` (${dueThisWeek.length})` : ''}`,
      dueThisWeek.length
        ? h('ul', { class: 'plan-list' }, dueThisWeek.map((t) => taskRow(t,
          h('button', { class: 'task-place', title: 'Put on the calendar', onclick: () => onPlaceTask(t) }, '📅'))))
        : h('p', { class: 'muted small' }, 'Nothing due that isn’t planned yet.')),

    leftOver.length ? section(`Left over (${leftOver.length})`,
      h('ul', { class: 'plan-list' }, leftOver.map((t) => taskRow(t,
        h('button', { class: 'tb-btn wide', title: 'Move it to the same weekday this week', onclick: () => onReplan(t) }, 'Move here'))))) : null,

    undated ? h('button', { class: 'link-btn plan-undated', onclick: onOpenTasks }, `${undated} task${undated > 1 ? 's' : ''} without a date → open Tasks`) : null,

    h('div', { class: 'plan-foot' },
      planned
        ? h('button', { class: 'btn', onclick: () => update((st) => { delete st.settings.plannedWeek; }) }, 'Mark as not planned')
        : h('button', { class: 'btn primary', onclick: () => { update((st) => (st.settings.plannedWeek = weekKey)); } }, '✓ Done planning'))
  );
}

// Fri–Sun: is next week still unplanned? (Used to show a small dot on the Plan button.)
export function nextWeekNeedsPlan(state, currentWeekStart) {
  const wd = today().getDay();
  if (wd !== 5 && wd !== 6 && wd !== 0) return false;
  return state.settings.plannedWeek !== iso(addDays(currentWeekStart, 7));
}
