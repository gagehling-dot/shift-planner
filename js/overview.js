// Overview (Mac and desktop): today and what's next, the week, a small month and the open tasks on one page.
// View only, apart from tasks: a click on a day or plan opens it in Week.
import { getState, shiftType, blockType, locationName, shiftColor } from './store.js';
import { shiftsOn, blocksOn, allDayOn, daySegments, freeGaps, layoutLanes, isDayOff, isVacation, isHomeOffice } from './schedule.js';
import { berlinHoliday } from './holidays.js';
import { blockLabel, dueReminders, openDay, openItem, placeTaskAndOpen } from './week.js';
import { dueLabel, openTasks, setTaskDone, taskDialog } from './tasks.js';
import { addDays, endMin, endTime, fmtDay, fmtDayNum, fmtDur, fmtMonth, fmtWeekRange, iso, isWeekend, parse, startOfWeek, today, toMin, weekNumber } from './dates.js';
import { h } from './ui.js';

const LIST_DAYS = 30; // how far "what's next" looks ahead
const view = { week: startOfWeek(today()), month: null, day: iso(today()) };

const monthOf = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const nowMin = () => new Date().getHours() * 60 + new Date().getMinutes();
const sum = (gaps) => gaps.reduce((a, g) => a + g.end - g.start, 0);
const times = (x) => `${x.start}–${endTime(endMin(x))}`;
const isNormal = (x) => x.auto || !!shiftType(x.typeId).auto;

// Short forms for the narrow week columns, as in the widget: "Nacht", "9–15".
const shortName = (n) => (n.length > 8 && n.endsWith('dienst') ? n.slice(0, -6) : n);
const shortTime = (t) => t.replace(/^0(?=\d)/, '').replace(':00', '');
const shortDur = (m) => (!m ? '–' : m % 60 === 30 ? `${m > 30 ? Math.floor(m / 60) : ''}½h` : fmtDur(m)); // "8½h"
const shortTimes = (x) => `${shortTime(x.start)}–${shortTime(endTime(endMin(x)))}`;

// "now", "in 2h 15m", "tomorrow", "in 3 days"
function wait(date, startMin) {
  const days = Math.round((parse(date) - today()) / 86400000);
  const min = days * 1440 + startMin - nowMin();
  if (min <= 0) return 'now';
  return days === 0 || min <= 6 * 60 ? `in ${min < 180 ? fmtDur(min) : `${Math.round(min / 60)}h`}` : days === 1 ? 'tomorrow' : `in ${days} days`;
}
const dayName = (ds) => {
  const days = Math.round((parse(ds) - today()) / 86400000);
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${fmtDay(parse(ds))} ${fmtDayNum(parse(ds))}`;
};

// What's coming up, without normal days (as in the widget). Something still running counts too.
function upcoming(s) {
  const out = [];
  const now = nowMin();
  for (let i = -1; i <= LIST_DAYS; i++) {
    const ds = iso(addDays(today(), i));
    const left = (x) => i > 0 || endMin(x) + i * 1440 > now;
    if (i >= 0) {
      for (const e of allDayOn(s, ds)) if (e.start === ds || i === 0) out.push({ date: ds, start: -1, name: e.title || 'Untitled', detail: e.end > ds ? `until ${fmtDay(parse(e.end))} ${fmtDayNum(parse(e.end))}` : 'all day', color: e.typeId ? blockType(e.typeId).color : '#64748b', kind: 'ev' });
    }
    for (const x of shiftsOn(s, ds)) {
      if (isNormal(x) || !left(x)) continue;
      const loc = locationName(x.locationId);
      out.push({ date: ds, start: toMin(x.start), name: shiftType(x.typeId).name, detail: times(x) + (loc ? ` · ${loc}` : ''), color: shiftColor(x), kind: 'shift', id: x.id });
    }
    for (const b of blocksOn(s, ds)) if (left(b)) out.push({ date: ds, start: toMin(b.start), name: blockLabel(b), detail: times(b), color: blockType(b.typeId).color, kind: 'ev', id: b.id });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
}

// The sidebar's card: the next shift that isn't a normal day.
export function nextShiftCard() {
  const s = getState();
  for (let i = 0; i <= 60; i++) {
    const ds = iso(addDays(today(), i));
    const x = shiftsOn(s, ds).find((y) => !isNormal(y) && (i > 0 || toMin(y.start) > nowMin()));
    if (!x) continue;
    const loc = locationName(x.locationId);
    return h('button', { class: 'next-card', title: 'Open it in Week', onclick: () => openItem('shift', x.id, ds, toMin(x.start)) },
      h('span', { class: 'muted' }, 'Next shift'), h('strong', {}, wait(ds, toMin(x.start))),
      h('span', {}, shiftType(x.typeId).name), h('span', { class: 'muted' }, `${dayName(ds)} ${x.start}${loc ? ` · ${loc}` : ''}`));
  }
  return null;
}

// ----- left: today and what's next -----
function todayPart(s) {
  const ds = iso(today());
  const now = nowMin();
  const segs = daySegments(s, ds);
  const left = sum(freeGaps(s, segs).map((g) => ({ ...g, start: Math.max(g.start, now) })).filter((g) => g.end > g.start));
  const from = 6 * 60;
  const x = (m) => `${(Math.max(m, from) - from) / (1440 - from) * 100}%`;
  const w = (a, b) => `${(b - Math.max(a, from)) / (1440 - from) * 100}%`;
  const holiday = berlinHoliday(ds);
  const marks = [isVacation(s, ds) ? '🌴 Urlaub' : isDayOff(s, ds) ? 'Off' : '', holiday || '', isHomeOffice(s, ds) ? '🏠 Home office' : ''].filter(Boolean).join(' · ');

  let last = '';
  const list = upcoming(s).slice(0, 40).map((it) => [
    // What began yesterday and still runs belongs under Today.
    (it.date < ds ? ds : it.date) === last ? null : h('div', { class: 'ov-day' }, dayName(last = it.date < ds ? ds : it.date)),
    h('button', { class: `ov-item ${it.kind === 'shift' ? 'is-shift' : ''}`, style: { '--c': it.color }, title: `${it.name}\n${it.detail}`,
      onclick: () => (it.id ? openItem(it.kind, it.id, it.date, it.start) : openDay(it.date, 'week')) },
      h('b', {}, it.name), h('span', { class: 'ov-wait' }, it.start < 0 ? '' : wait(it.date, it.start)), h('span', { class: 'ov-detail' }, it.detail)),
  ]);
  return h('section', { class: 'ov-today' },
    h('div', { class: 'ov-weekday' }, today().toLocaleDateString('en-GB', { weekday: 'long' })),
    h('div', { class: 'ov-date' }, h('span', { class: 'ov-big' }, today().getDate()),
      h('div', {}, h('b', {}, left ? `${fmtDur(left)} free` : 'No free time'), h('div', { class: 'muted' }, 'left today'))),
    marks ? h('div', { class: 'ov-marks' }, marks) : null,
    h('div', { class: 'ov-strip', title: '6:00 to midnight' },
      segs.filter((g) => g.end > from).map((g) => h('i', { class: g.kind, style: { left: x(g.start), width: w(g.start, g.end), '--c': g.kind === 'shift' ? shiftColor(g.item) : blockType(g.item.typeId).color } })),
      now >= from ? h('u', { style: { left: x(now) } }) : null),
    h('div', { class: 'ov-list' }, list.length ? list : h('p', { class: 'muted' }, `Nothing planned in the next ${LIST_DAYS} days.`)));
}

// ----- middle: the week -----
function weekPart(s, redraw) {
  const days = Array.from({ length: 7 }, (_, i) => iso(addDays(view.week, i)));
  const ds0 = iso(today());
  const segs = days.map((d) => daySegments(s, d));
  // From 6:00, or earlier if something begins earlier. What comes over from the night before doesn't count.
  const from = Math.min(6 * 60, ...segs.flat().filter((g) => !g.continued).map((g) => Math.floor(g.start / 60) * 60));
  const y = (m) => `${(m - from) / (1440 - from) * 100}%`;
  const hours = [3, 6, 9, 12, 15, 18, 21].filter((hr) => hr * 60 > from);
  const go = (n) => { view.week = n ? addDays(view.week, n * 7) : startOfWeek(today()); view.month = null; redraw(); };

  const box = (g, d) => {
    const x = g.item;
    const shift = g.kind === 'shift';
    const start = Math.max(g.start, from);
    const name = shift ? shiftType(x.typeId).name : blockLabel(x);
    return h('button', {
      class: `ov-box ${shift ? 'is-shift' : ''} ${g.end - start < 60 ? 'low' : ''} ${g.lanes > 1 ? 'thin' : ''}`, title: `${name} ${times(x)}`,
      style: { '--c': shift ? shiftColor(x) : blockType(x.typeId).color, top: y(start), height: `${(g.end - start) / (1440 - from) * 100}%`, left: `calc(${g.lane / g.lanes * 100}% + 3px)`, width: `calc(${100 / g.lanes}% - 6px)` },
      onclick: (e) => { e.stopPropagation(); openItem(shift ? 'shift' : 'ev', x.id, d, start); },
    }, h('b', {}, shift ? shortName(name) : name), h('span', {}, g.continued ? `to ${shortTime(endTime(endMin(x)))}` : shortTimes(x)));
  };
  const allDay = s.allDay.filter((e) => e.start <= days[6] && e.end >= days[0]);

  return h('section', { class: 'ov-week' },
    h('div', { class: 'ov-head' }, h('h2', {}, fmtWeekRange(view.week), h('span', { class: 'muted' }, ` · W${weekNumber(view.week)}`)), h('span', { class: 'spacer' }),
      h('button', { class: 'btn', title: 'Week before', onclick: () => go(-1) }, '‹'), h('button', { class: 'btn', onclick: () => go(0) }, 'Today'), h('button', { class: 'btn', title: 'Week after', onclick: () => go(1) }, '›')),
    h('div', { class: 'ov-cols' }, h('span'),
      days.map((d) => {
        const mark = isVacation(s, d) ? ['🌴', 'Urlaub'] : isDayOff(s, d) ? ['Off', 'Marked off'] : berlinHoliday(d) ? ['★', berlinHoliday(d)] : isHomeOffice(s, d) ? ['🏠', 'Home office'] : null;
        return h('button', { class: `ov-col-head ${d === ds0 ? 'today' : ''}`, title: 'Open in Week', onclick: () => openDay(d, 'week') },
          h('span', { class: 'muted' }, fmtDay(parse(d)), mark ? h('span', { class: 'ov-mark', title: mark[1] }, ` ${mark[0]}`) : null), h('b', {}, parse(d).getDate()));
      })),
    allDay.length ? h('div', { class: 'ov-cols ov-allday' }, allDay.map((e) => {
      const a = Math.max(0, days.indexOf(e.start)), b = e.end > days[6] ? 6 : days.indexOf(e.end);
      return h('span', { style: { '--c': e.typeId ? blockType(e.typeId).color : '#64748b', gridColumn: `${a + 2} / ${b + 3}` }, title: e.title }, e.title || 'Untitled');
    })) : null,
    h('div', { class: 'ov-cols ov-grid' },
      h('div', { class: 'ov-hours' }, hours.map((hr) => h('span', { style: { top: y(hr * 60) } }, hr))),
      days.map((d, i) => h('div', { class: `ov-col ${d === ds0 ? 'today' : ''} ${isWeekend(parse(d)) ? 'weekend' : ''}`, onclick: () => openDay(d, 'week') },
        hours.map((hr) => h('hr', { style: { top: y(hr * 60) } })),
        layoutLanes(segs[i].filter((g) => g.end > from)).map((g) => box(g, d)),
        d === ds0 && nowMin() >= from ? h('div', { class: 'ov-now', style: { top: y(nowMin()) } }) : null))),
    h('div', { class: 'ov-cols ov-free' }, h('span', { class: 'muted' }, 'free'), days.map((d, i) => h('span', {}, shortDur(sum(freeGaps(s, segs[i])))))));
}

// ----- right: the month and the tasks -----
function monthPart(s, redraw) {
  const m = view.month || monthOf(addDays(view.week, 3));
  const first = startOfWeek(m);
  const weeks = Math.ceil(((m.getDay() + 6) % 7 + new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()) / 7);
  const go = (n) => { view.month = new Date(m.getFullYear(), m.getMonth() + n, 1); redraw(); };
  const cells = Array.from({ length: weeks * 7 }, (_, i) => {
    const d = addDays(first, i);
    const ds = iso(d);
    const x = shiftsOn(s, ds).sort((a, b) => isNormal(a) - isNormal(b))[0];
    const evs = blocksOn(s, ds);
    const code = isVacation(s, ds) ? h('i', { class: 'vac' }, 'U') : isDayOff(s, ds) ? h('i', { class: 'off' }, 'Off')
      : x ? h('i', { class: isNormal(x) ? 'normal' : 'is-shift', style: { '--c': shiftColor(x) } }, shiftType(x.typeId).short) : h('i');
    return h('button', {
      class: ['ov-mday', d.getMonth() !== m.getMonth() && 'other', ds === iso(today()) && 'today', iso(startOfWeek(d)) === iso(view.week) && 'sel'].filter(Boolean).join(' '),
      title: [fmtDayNum(d), berlinHoliday(ds), x && shiftType(x.typeId).name, ...evs.map(blockLabel)].filter(Boolean).join('\n'),
      onclick: () => { view.week = startOfWeek(d); view.month = m; redraw(); },
    }, h('b', {}, d.getDate()), code, h('span', { class: 'ov-dots' }, evs.slice(0, 3).map((b) => h('u', { style: { '--c': blockType(b.typeId).color } }))));
  });
  return h('section', { class: 'ov-month' },
    h('div', { class: 'ov-head' }, h('h2', {}, fmtMonth(m)), h('span', { class: 'spacer' }),
      h('button', { class: 'btn', title: 'Month before', onclick: () => go(-1) }, '‹'), h('button', { class: 'btn', title: 'Month after', onclick: () => go(1) }, '›')),
    h('div', { class: 'ov-mgrid' }, ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span', { class: 'muted' }, d)), cells));
}

function tasksPart(s) {
  const open = openTasks(s);
  const onPlace = (t) => placeTaskAndOpen(t, 'week');
  return h('section', { class: 'ov-tasks' },
    h('div', { class: 'ov-head' }, h('h2', {}, 'Tasks'), h('span', { class: 'muted' }, open.length || ''), h('span', { class: 'spacer' }),
      h('button', { class: 'btn', title: 'Add a task', onclick: () => taskDialog(null, { onPlace }) }, '+')),
    open.length ? h('ul', {}, open.map((t) => {
      const due = dueLabel(t.due, t.time);
      return h('li', { style: { '--c': blockType(t.typeId).color } },
        h('button', { class: 'task-check', title: 'Mark as done', 'aria-label': `Mark “${t.title}” as done`, onclick: () => setTaskDone(t.id, true) }),
        h('button', { class: 'ov-task', title: 'Open the task', onclick: () => taskDialog(t, { onPlace }) },
          h('span', {}, t.title), h('span', { class: `task-due ${due?.cls || ''}` }, due ? due.text : fmtDur(t.minutes))));
    })) : h('p', { class: 'muted' }, 'Nothing open.'));
}

export function renderOverview(root) {
  const s = getState();
  const now = iso(today());
  if (view.day !== now) { // midnight has passed: move on, unless you're looking at another week
    if (iso(view.week) === iso(startOfWeek(parse(view.day)))) view.week = startOfWeek(today());
    view.day = now;
  }
  const redraw = () => renderOverview(root);
  // Lists keep their scroll position when redrawn.
  const tops = ['.ov-list', '.ov-tasks ul'].map((q) => [q, root.querySelector(q)?.scrollTop || 0]);
  root.replaceChildren(h('div', { class: 'ov-page' }, todayPart(s), weekPart(s, redraw), h('div', { class: 'ov-side' }, monthPart(s, redraw), tasksPart(s))));
  tops.forEach(([q, y]) => { const el = root.querySelector(q); if (el) el.scrollTop = y; });
}
