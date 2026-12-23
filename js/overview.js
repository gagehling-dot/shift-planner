// Overview (Mac and desktop): the week, a small month and what's next on one page.
// View only: a click on a day or plan opens it in Week. Tasks live in Week, behind the Tasks button.
import { getState, shiftType, blockType, locationName, shiftColor } from './store.js';
import { shiftsOn, blocksOn, allDayOn, daySegments, freeGaps, layoutLanes, isDayOff, isVacation, isHomeOffice } from './schedule.js';
import { berlinHoliday } from './holidays.js';
import { blockLabel, openDay, openItem } from './week.js';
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

// ----- right, below the month: what's next -----
function nextPart(s) {
  const ds = iso(today());
  let last = '';
  const list = upcoming(s).slice(0, 40).map((it) => [
    // What began yesterday and still runs belongs under Today.
    (it.date < ds ? ds : it.date) === last ? null : h('div', { class: 'ov-day' }, dayName(last = it.date < ds ? ds : it.date)),
    h('button', { class: `ov-item ${it.kind === 'shift' ? 'is-shift' : ''}`, style: { '--c': it.color }, title: `${it.name}\n${it.detail}`,
      onclick: () => (it.id ? openItem(it.kind, it.id, it.date, it.start) : openDay(it.date, 'week')) },
      h('b', {}, it.name), h('span', { class: 'ov-wait' }, it.start < 0 ? '' : wait(it.date, it.start)), h('span', { class: 'ov-detail' }, it.detail)),
  ]);
  return h('section', { class: 'ov-next' }, h('div', { class: 'ov-head' }, h('h2', {}, 'What’s next')),
    h('div', { class: 'ov-list' }, list.length ? list : h('p', { class: 'muted' }, `Nothing planned in the next ${LIST_DAYS} days.`)));
}

// ----- left: the week -----
function leftToday(s) {
  const now = nowMin();
  const left = sum(freeGaps(s, daySegments(s, iso(today()))).map((g) => ({ ...g, start: Math.max(g.start, now) })).filter((g) => g.end > g.start));
  return left ? `${fmtDur(left)} free left today` : 'No free time left today';
}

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
    const el = h('button', {
      class: `ov-box ${shift ? 'is-shift' : ''}`, title: `${name} ${times(x)}`, style: { '--c': shift ? shiftColor(x) : blockType(x.typeId).color },
      onclick: (e) => { e.stopPropagation(); openItem(shift ? 'shift' : 'ev', x.id, d, start); },
    }, h('b', {}, shift ? shortName(name) : name), h('span', {}));
    el.plan = { el, shift, from: (start - from) / (1440 - from), to: (g.end - from) / (1440 - from), lane: g.lane, lanes: g.lanes, time: g.continued ? `to ${shortTime(endTime(endMin(x)))}` : shortTimes(x), start: g.continued ? '' : shortTime(x.start) };
    return el;
  };
  const column = (list, d) => [...layoutLanes(list.filter((g) => g.kind === 'shift')), ...layoutLanes(list.filter((g) => g.kind !== 'shift'))].map((g) => box(g, d));
  const allDay = s.allDay.filter((e) => e.start <= days[6] && e.end >= days[0]);

  return h('section', { class: 'ov-week' },
    h('div', { class: 'ov-head' }, h('h2', {}, fmtWeekRange(view.week), h('span', { class: 'muted' }, ` · W${weekNumber(view.week)}`)), h('span', { class: 'ov-left' }, leftToday(s)), h('span', { class: 'spacer' }),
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
        column(segs[i].filter((g) => g.end > from), d),
        d === ds0 && nowMin() >= from ? h('div', { class: 'ov-now', style: { top: y(nowMin()) } }) : null))),
    h('div', { class: 'ov-cols ov-free' }, h('span', { class: 'muted' }, 'free'), days.map((d, i) => h('span', {}, shortDur(sum(freeGaps(s, segs[i])))))));
}

// Places the plans of one day. As in the phone widget, a shift fills the day and events lie on top of it, a little moved in.
// An event that begins while another one runs lies on top of that one too; only when both begin together they sit side by side.
const NAME = 17, STEP = 16, LINE = 16.5; // px: room for a name, how far things move in, height of a line of text
function placePlans(col) {
  const H = col.clientHeight, W = col.clientWidth;
  if (!H) return;
  const all = [...col.querySelectorAll('.ov-box')].map(({ plan }) => { const top = plan.from * H; return { ...plan, top, end: Math.max(plan.to * H, top + 16) }; }).sort((a, b) => a.top - b.top || b.end - a.end);
  const meet = (a, b) => a !== b && a.top < b.end - 1 && b.top < a.end - 1;
  const groups = []; // events that begin together
  for (const x of all) {
    if (x.shift) { const w = (W - 4) / x.lanes; Object.assign(x, { z: 1, left: 3 + x.lane * w, width: w - 2 }); continue; }
    const g = groups.find((q) => x.top - q[0].top < NAME && q.some((y) => meet(x, y)));
    if (g) g.push(x); else groups.push([x]);
  }
  groups.forEach((g, k) => {
    const under = groups.slice(0, k).filter((q) => q.some((y) => g.some((x) => meet(x, y))));
    const over = under.length > 0 || all.some((y) => y.shift && g.some((x) => meet(x, y)));
    const left = Math.min(W * .45, Math.max(over && !under.length ? 3 + STEP : 3, ...under.map((q) => q.at + STEP)));
    g.at = left;
    g.forEach((x, i) => { const w = (W - 3 - left) / g.length; Object.assign(x, { z: k + 2, over, split: g.length > 1, left: left + i * w, width: w - (i < g.length - 1 ? 2 : 0) }); });
  });
  for (const x of all) {
    // The name goes in the first part that nothing covers.
    let from = x.top, to = x.end;
    for (const y of all.filter((o) => o.z > x.z && meet(x, o))) { if (y.top - from >= NAME - 1) { to = y.top; break; } from = Math.max(from, y.end + 1); }
    const room = Math.max(0, to - from), pad = Math.min(4, Math.max(0, (room - LINE) / 2));
    const lines = Math.max(1, Math.min(3, Math.floor((room - pad) / LINE)));
    const [name, time] = x.el.children;
    x.el.classList.toggle('over', !!x.over);
    x.el.classList.toggle('split', !!x.split);
    Object.assign(x.el.style, { top: `${x.top}px`, height: `${x.end - x.top - 1}px`, left: `${x.left}px`, width: `${x.width}px`, zIndex: x.z, paddingTop: `${from - x.top + pad}px` });
    name.style.webkitLineClamp = lines;
    name.style.visibility = room < 12 ? 'hidden' : '';
    time.textContent = x.time;
    time.style.display = '';
    if (pad + name.offsetHeight + time.offsetHeight > room + 1) time.style.display = 'none';
    else if (time.scrollWidth > time.clientWidth) time.textContent = x.start || x.time; // too narrow: only when it begins
  }
}
// Again whenever the window or the sidebar changes size.
const weekSize = new ResizeObserver(([e]) => e.target.querySelectorAll('.ov-col').forEach(placePlans));

// ----- right: the month, drawn like the phone widget's -----
function monthPart(s, redraw) {
  const m = view.month || monthOf(addDays(view.week, 3));
  const first = startOfWeek(m);
  const weeks = Math.ceil(((m.getDay() + 6) % 7 + new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()) / 7);
  const go = (n) => { view.month = new Date(m.getFullYear(), m.getMonth() + n, 1); redraw(); };
  const cells = Array.from({ length: weeks * 7 }, (_, i) => {
    const d = addDays(first, i);
    const ds = iso(d);
    const shifts = shiftsOn(s, ds).sort((a, b) => a.start.localeCompare(b.start));
    const evs = blocksOn(s, ds);
    const home = isHomeOffice(s, ds) ? '🏠' : '';
    const code = isVacation(s, ds) ? h('i', { class: 'vac' }, '🌴') : isDayOff(s, ds) ? h('i', { class: 'off' }, 'Off')
      : shifts.length ? shifts.slice(0, 2).map((x, n) => h('i', { class: 'is-shift', style: { '--c': shiftColor(x) } }, `${n ? '' : home}${shiftType(x.typeId).short}`)) : home ? h('i', {}, home) : null;
    return h('button', {
      class: ['ov-mday', d.getMonth() !== m.getMonth() && 'other', ds === iso(today()) && 'today', berlinHoliday(ds) && 'holiday'].filter(Boolean).join(' '),
      title: [fmtDayNum(d), berlinHoliday(ds), ...shifts.map((x) => shiftType(x.typeId).name), home && 'Home office', ...evs.map(blockLabel)].filter(Boolean).join('\n'),
      onclick: () => { view.week = startOfWeek(d); view.month = m; redraw(); },
    }, h('b', {}, d.getDate()), h('span', { class: 'ov-codes' }, code), h('span', { class: 'ov-dots' }, evs.slice(0, 2).map((b) => h('u', { style: { '--c': blockType(b.typeId).color } }))));
  });
  return h('section', { class: 'ov-month' },
    h('div', { class: 'ov-head' }, h('h2', {}, fmtMonth(m)), h('span', { class: 'spacer' }),
      h('button', { class: 'btn', title: 'Month before', onclick: () => go(-1) }, '‹'), h('button', { class: 'btn', title: 'Month after', onclick: () => go(1) }, '›')),
    h('div', { class: 'ov-mgrid' }, ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span', { class: 'muted' }, d)), cells));
}

export function renderOverview(root) {
  const s = getState();
  const now = iso(today());
  if (view.day !== now) { // midnight has passed: move on, unless you're looking at another week
    if (iso(view.week) === iso(startOfWeek(parse(view.day)))) view.week = startOfWeek(today());
    view.day = now;
  }
  const redraw = () => renderOverview(root);
  const top = root.querySelector('.ov-list')?.scrollTop || 0; // the list keeps its place when redrawn
  root.replaceChildren(h('div', { class: 'ov-page' }, weekPart(s, redraw), h('div', { class: 'ov-side' }, monthPart(s, redraw), nextPart(s))));
  root.querySelector('.ov-list').scrollTop = top;
  root.querySelectorAll('.ov-col').forEach(placePlans);
  weekSize.disconnect();
  weekSize.observe(root.querySelector('.ov-grid'));
}
