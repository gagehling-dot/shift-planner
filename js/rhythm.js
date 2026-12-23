// Rhythm (Mac and desktop): the whole month, one line per day from 0 to 24, with free time light and the night darker.
// Pick a task or activity on the left and the stretches it fits into light up; a click puts it there.
// Moving and resizing plans stays in Week.
import { getState, update, uid, shiftType, blockType, shiftColor } from './store.js';
import { blocksOn, allDayOn, daySegments, freeGaps, stackPlans, isDayOff, isVacation, isHomeOffice } from './schedule.js';
import { berlinHoliday } from './holidays.js';
import { blockLabel, openDay, openItem } from './week.js';
import { shortDur, shortName, times } from './overview.js';
import { plannedBlock } from './tasks.js';
import { undoPoint } from './undo.js';
import { addDays, endTime, fmtDay, fmtDayNum, fmtDur, fmtMonth, fromMin, iso, isWeekend, parse, startOfWeek, today, toMin } from './dates.js';
import { h } from './ui.js';

const STEP = 15;
const REST = 8 * 60; // this long after a night shift, free time is marked
const DAY = 1440;
// picked: { kind: 'task', id } or { kind: 'act', typeId, id }; at: where the preview is; focus: the day to go back to after adding by keyboard
const view = { month: null, picked: null, at: null, focus: null, day: iso(today()) };

const monthOf = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const minuteOf = (now) => now.getHours() * 60 + now.getMinutes();
const x = (min) => `${min / DAY * 100}%`;

/** Until when a day counts as "after a night shift", in minutes (0: no night shift before it). */
export const restUntil = (segs) => Math.max(0, ...segs.filter((g) => g.kind === 'shift' && g.continued).map((g) => g.end + REST));

/**
 * Free stretches that something of this length fits into, from day `from` to day `to`, nothing before `now`.
 * [{ date, start, end, rest }] in minutes; rest: until when it's "after a night shift", 0 if it isn't.
 */
export function fits(state, from, to, minutes, now = new Date()) {
  const out = [], first = iso(now);
  for (let date = from < first ? first : from; date <= to; date = iso(addDays(parse(date), 1))) {
    const segs = daySegments(state, date), rest = restUntil(segs);
    const early = date === first ? Math.ceil(minuteOf(now) / STEP) * STEP : 0;
    for (const g of freeGaps(state, segs)) {
      const start = Math.max(g.start, early);
      if (g.end - start >= minutes) out.push({ date, start, end: g.end, rest: rest > start ? rest : 0 });
    }
  }
  return out;
}

/** The start nearest to `min` inside a stretch: quarter hours, and flush with either end. */
export function snap(fit, minutes, min) {
  const last = fit.end - minutes;
  const near = Math.round(min / STEP) * STEP;
  const starts = [fit.start, last, near].filter((m) => m >= fit.start && m <= last);
  return starts.reduce((a, b) => (Math.abs(b - min) < Math.abs(a - min) ? b : a));
}

// ----- what can be picked -----
const minutesOf = (m, usual) => Math.min(DAY - STEP, Math.max(STEP, Number(m) || usual));
const openTasks = (s) => s.tasks.filter((t) => !t.done && !plannedBlock(s, t.id))
  .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.time || '99').localeCompare(b.time || '99'));
// A category without activities can be picked itself, for an hour (as in Week).
const activities = (t) => (t.activities?.length ? t.activities : [{ id: '', name: t.name, minutes: 60 }]);

// What's picked, looked up again each time: it may have been changed or deleted since.
// due: only if it's still ahead; for an overdue task every day is late.
function pickedThing(s) {
  const p = view.picked;
  if (!p) return null;
  if (p.kind === 'task') {
    const t = openTasks(s).find((o) => o.id === p.id);
    return t ? { name: t.title, minutes: minutesOf(t.minutes, 30), color: blockType(t.typeId).color, due: t.due >= iso(today()) ? t.due : '', block: { typeId: t.typeId, activityId: '', title: '', note: t.title, taskId: t.id } } : null;
  }
  const type = s.blockTypes.find((t) => t.id === p.typeId);
  const a = type && activities(type).find((o) => o.id === p.id);
  return a ? { name: a.name, minutes: minutesOf(a.minutes, 60), color: type.color, due: '', block: { typeId: type.id, activityId: a.id, title: a.id ? a.name : '', note: '' } } : null;
}

function pickList(s, redraw) {
  const pick = (p) => { const same = JSON.stringify(p) === JSON.stringify(view.picked); view.picked = same ? null : p; view.at = null; redraw(); };
  const item = (p, name, color, detail, minutes, warn) => {
    const on = JSON.stringify(p) === JSON.stringify(view.picked);
    return h('button', { class: `rh-want ${on ? 'on' : ''}`, 'aria-pressed': String(on), dataset: { pick: JSON.stringify(p) }, style: { '--c': color }, title: name, onclick: () => pick(p) },
      h('b', {}, name), h('span', { class: 'rh-len' }, fmtDur(minutes)), detail ? h('span', { class: `rh-due ${warn ? 'late' : ''}` }, detail) : null);
  };
  const now = iso(today()), monday = startOfWeek(today());
  const tasks = openTasks(s);
  const dueText = (d) => (!d ? '' : d < now ? `was due ${fmtDayNum(parse(d))}` : d === now ? 'due today' : d === iso(addDays(today(), 1)) ? 'due tomorrow' : `due ${fmtDay(parse(d))} ${fmtDayNum(parse(d))}`);
  const thisWeek = (id) => Array.from({ length: 7 }, (_, i) => blocksOn(s, iso(addDays(monday, i)))).flat().filter((b) => b.typeId === id).length;
  return h('section', { class: 'rh-wants' },
    h('div', { class: 'ov-head' }, h('h2', {}, 'What I want to do')),
    h('div', { class: 'rh-list' },
      h('h3', {}, 'Tasks'),
      tasks.length ? tasks.map((t) => item({ kind: 'task', id: t.id }, t.title, blockType(t.typeId).color, dueText(t.due), minutesOf(t.minutes, 30), t.due && t.due < now))
        : h('p', { class: 'muted' }, 'No open tasks to plan.'),
      s.blockTypes.map((t) => [
        h('h3', {}, t.name, t.goal ? h('span', { class: 'rh-goal', title: `Planned this week: ${thisWeek(t.id)} of ${t.goal}` }, `${thisWeek(t.id) >= t.goal ? '✓ ' : ''}${thisWeek(t.id)}/${t.goal} this week`) : null),
        activities(t).map((a) => item({ kind: 'act', typeId: t.id, id: a.id }, a.name, t.color, '', minutesOf(a.minutes, 60)))])));
}

// ----- the month -----
function dayLine(s, d, thing, places, redraw) {
  const now = new Date(), ds0 = iso(now), date = parse(d), segs = daySegments(s, d), gaps = freeGaps(s, segs);
  const free = gaps.reduce((a, g) => a + g.end - g.start, 0), rest = restUntil(segs);
  const off = isVacation(s, d) ? 'Urlaub' : isDayOff(s, d) ? 'Off' : '';
  const allDay = allDayOn(s, d), holiday = berlinHoliday(d), home = isHomeOffice(s, d);
  const plans = segs.map((g) => {
    const it = g.item, shift = g.kind === 'shift', name = shift ? shiftType(it.typeId).name : blockLabel(it);
    const el = h('button', { class: `rh-plan ${shift ? 'is-shift' : ''}`, title: `${name} ${times(it)}`, style: { '--c': shift ? shiftColor(it) : blockType(it.typeId).color }, tabindex: thing ? '-1' : null,
      onclick: () => openItem(shift ? 'shift' : 'ev', it.id, d, g.start) }, h('b', {}, shift ? shortName(name) : name));
    el.plan = { el, shift, from0: g.start, to0: g.end };
    return el;
  });
  const bar = h('div', { class: 'rh-bar' },
    [3, 6, 9, 12, 15, 18, 21].map((hr) => h('hr', { style: { left: x(hr * 60) } })),
    // Shown behind the plans: what's free. The hours after a night shift are in between.
    gaps.map((g) => [
      h('i', { class: 'rh-free', style: { left: x(g.start), width: x(g.end - g.start) } }),
      rest > g.start ? h('i', { class: 'rh-rest', style: { left: x(g.start), width: x(Math.min(g.end, rest) - g.start) } }) : null]),
    places.map((f) => placeButton(f, thing, redraw)),
    plans,
    allDay.length ? h('u', { class: 'rh-allday', title: allDay.map((e) => e.title || 'Untitled').join(', '), style: { '--c': allDay[0].typeId ? blockType(allDay[0].typeId).color : '#64748b' } }) : null,
    d === ds0 ? h('div', { class: 'rh-now', style: { left: x(minuteOf(now)) } }) : null);
  const cls = ['rh-row', d === ds0 && 'today', d < ds0 && 'past', isWeekend(date) && 'weekend', date.getDay() === 1 && 'mon', thing && 'picking', thing?.due && d > thing.due && 'late'];
  return h('div', { class: cls.filter(Boolean).join(' '), dataset: { date: d } },
    h('button', { class: 'rh-day', tabindex: thing ? '-1' : null, title: [`${fmtDay(date)} ${fmtDayNum(date)}: open in Week`, holiday, home && 'Home office', ...allDay.map((e) => e.title || 'Untitled')].filter(Boolean).join('\n'), onclick: () => openDay(d, 'week') },
      fmtDay(date), h('b', {}, date.getDate()), holiday ? h('small', {}, '★') : home ? h('small', {}, '🏠') : null),
    bar, h('span', { class: `rh-sum ${off ? 'muted' : ''}`, title: off ? `${off}, ${fmtDur(free)} free` : `${fmtDur(free)} free` }, off || shortDur(free)));
}

// One stretch the picked thing fits into. The mouse or the arrow keys move the preview, a click or Return adds it there.
function placeButton(fit, thing, redraw) {
  const { minutes } = thing;
  let start = fit.start;
  const btn = h('button', { class: 'rh-fit', style: { left: x(fit.start), width: x(fit.end - fit.start) } });
  const ghost = h('div', { class: 'rh-ghost', style: { '--c': thing.color, width: x(minutes) } }, h('b', {}, thing.name));
  const tip = h('div', { class: 'rh-tip' });
  const label = () => `${fromMin(start)}–${endTime(start + minutes)}${start < fit.rest ? ' · after a night shift' : ''}${thing.due && fit.date > thing.due ? ' · after it’s due' : ''}`;
  const name = () => btn.setAttribute('aria-label', `${thing.name}, ${fmtDay(parse(fit.date))} ${fmtDayNum(parse(fit.date))} ${label()}. Free ${fromMin(fit.start)}–${fromMin(fit.end)}`);
  const show = (at) => {
    start = snap(fit, minutes, at);
    const bar = btn.parentNode;
    if (ghost.parentNode !== bar) { document.querySelectorAll('.rh-ghost, .rh-tip').forEach((e) => e.remove()); bar.append(ghost, tip); }
    ghost.style.left = x(start);
    tip.textContent = label();
    const half = tip.offsetWidth / 2, mid = (start + minutes / 2) / DAY * bar.clientWidth;
    tip.style.left = `${Math.min(bar.clientWidth - half, Math.max(half, mid))}px`; // stays within the line
    const box = bar.closest('.rh-days').getBoundingClientRect();
    tip.classList.toggle('below', bar.getBoundingClientRect().top - box.top < 30);
    view.at = `${fit.date} ${start}`;
    name();
  };
  const hide = () => { if (ghost.parentNode && document.activeElement !== btn) { ghost.remove(); tip.remove(); view.at = null; } };
  const under = (e) => { const r = btn.parentNode.getBoundingClientRect(); return (e.clientX - r.left) / r.width * DAY - minutes / 2; }; // the pointer holds its middle
  btn.addEventListener('pointermove', (e) => show(under(e)));
  btn.addEventListener('pointerleave', hide);
  btn.addEventListener('focus', () => { if (btn.matches(':focus-visible')) show(start); });
  btn.addEventListener('blur', () => { ghost.remove(); tip.remove(); view.at = null; });
  btn.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -STEP, ArrowRight: STEP }[e.key];
    if (!by) return;
    e.preventDefault();
    // To the next quarter hour, also from an uneven start.
    show(by > 0 ? Math.floor(start / STEP) * STEP + STEP : Math.ceil(start / STEP) * STEP - STEP);
  });
  btn.addEventListener('click', (e) => {
    const byKey = e.detail === 0;
    if (!byKey) show(under(e));
    view.at = null;
    view.focus = byKey ? fit.date : null;
    const done = undoPoint();
    update((st) => st.blocks.push({ id: uid(), date: fit.date, start: fromMin(start), end: endTime(start + minutes), ...thing.block }));
    done(`Added ${thing.name}, ${fmtDay(parse(fit.date))} ${fmtDayNum(parse(fit.date))} ${fromMin(start)}`);
  });
  name();
  return btn;
}

// Places the plans of one line and shows a name where it fits. The time runs from left to right here,
// so what stackPlans() calls top and bottom is left and right.
const NAME = 26; // px a name needs at least
function layLine(bar) {
  const W = bar.clientWidth;
  if (!W) return;
  const plans = [...bar.querySelectorAll('.rh-plan')].map(({ plan }) => ({ ...plan, start: plan.from0 / DAY * W, end: Math.max(plan.to0 / DAY * W, plan.from0 / DAY * W + 5) }));
  for (const p of stackPlans(plans, NAME)) {
    const [part, parts] = p.shift ? [p.lane, p.lanes] : [p.part, p.parts];
    const top = p.over ? 2 : 0; // on top of something: a little lower, so that shows above it
    const room = p.to - p.from;
    p.el.classList.toggle('over', !!p.over);
    Object.assign(p.el.style, { left: `${p.start}px`, width: `${p.end - p.start - 1}px`, zIndex: p.z, paddingLeft: `${p.from - p.start + 7}px`,
      top: `calc(${top}px + (100% - ${top}px) * ${part / parts})`, height: `calc((100% - ${top}px) / ${parts}${part < parts - 1 ? ' - 1px' : ''})` });
    Object.assign(p.el.firstChild.style, { visibility: room < NAME || parts > 1 ? 'hidden' : '', maxWidth: `${Math.max(0, room - 9)}px` });
  }
}
const size = new ResizeObserver(([e]) => e.target.querySelectorAll('.rh-bar').forEach(layLine));

export function renderRhythm(root) {
  const s = getState();
  const now = iso(today());
  if (view.day !== now) { if (view.month && iso(view.month) === iso(monthOf(parse(view.day)))) view.month = null; view.day = now; } // midnight has passed
  const m = view.month || monthOf(today());
  const redraw = () => renderRhythm(root);
  const thing = pickedThing(s);
  if (!thing) view.picked = null; // planned, done or deleted
  const go = (n) => { view.month = n ? new Date(m.getFullYear(), m.getMonth() + n, 1) : null; view.at = null; view.toToday = !n; redraw(); };
  const days = Array.from({ length: new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate() }, (_, i) => iso(addDays(m, i)));
  const places = thing ? fits(s, days[0], days[days.length - 1], thing.minutes) : [];
  const hint = !thing ? 'Light is free time' : places.length ? `Click where “${thing.name}” should go (${fmtDur(thing.minutes)}) · Esc to stop` : `No free stretch of ${fmtDur(thing.minutes)} left in ${fmtMonth(m)}`;
  // Lists keep their place and the keyboard its spot when redrawn.
  const keep = ['.rh-list', '.rh-days'].map((q) => root.querySelector(q)?.scrollTop || 0);
  const opened = !root.querySelector('.rh-days');
  const hadPick = root.contains(document.activeElement) ? document.activeElement.dataset?.pick : null;
  root.replaceChildren(h('div', { class: 'ov-page rh-page' }, pickList(s, redraw),
    h('section', { class: 'rh-month' },
      h('div', { class: 'ov-head' }, h('h2', {}, fmtMonth(m)), h('span', { class: `rh-hint ${thing ? 'on' : ''}`, role: 'status', title: hint }, hint), h('span', { class: 'spacer' }),
        h('button', { class: 'btn', title: 'Month before', onclick: () => go(-1) }, '‹'), h('button', { class: 'btn', onclick: () => go(0) }, 'Today'), h('button', { class: 'btn', title: 'Month after', onclick: () => go(1) }, '›')),
      h('div', { class: 'rh-days' },
        h('div', { class: 'rh-row rh-axis' }, h('span'), h('div', {}, [0, 3, 6, 9, 12, 15, 18, 21, 24].map((hr) => h('span', { style: { left: x(hr * 60) } }, hr))), h('span', { class: 'rh-sum muted' }, 'free')),
        days.map((d) => dayLine(s, d, thing, places.filter((f) => f.date === d), redraw))))));
  ['.rh-list', '.rh-days'].forEach((q, i) => { root.querySelector(q).scrollTop = keep[i]; });
  root.querySelectorAll('.rh-bar').forEach(layLine);
  size.disconnect();
  size.observe(root.querySelector('.rh-days'));
  if (opened || view.toToday) root.querySelector('.rh-row.today')?.scrollIntoView({ block: 'center' }); // a low window doesn't show the whole month
  view.toToday = false;
  if (hadPick) [...root.querySelectorAll('.rh-want')].find((b) => b.dataset.pick === hadPick)?.focus();
  if (view.focus) {
    const rows = [...root.querySelectorAll('.rh-fit')];
    (rows.find((b) => b.closest('.rh-row').dataset.date >= view.focus) || root.querySelector('.rh-want'))?.focus();
    view.focus = null;
  }
}

// Every minute, for the time line; not while a preview is showing.
export const tickRhythm = (root) => { if (!view.at) renderRhythm(root); };

window.addEventListener('keydown', (e) => {
  const page = document.querySelector('.rh-page');
  if (e.key !== 'Escape' || !view.picked || !page || document.querySelector('dialog[open]')) return;
  view.picked = null;
  view.at = null;
  renderRhythm(page.parentNode);
});
