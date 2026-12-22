// Month view: shifts and planned events for the month. Tap a day to open its week.
// "Edit shifts" turns on painting:
// Pick a shift type (and location), then tap or drag across days.
// Tapping a day that already has that shift removes it again.
// Normal days are not painted: they're filled in automatically (schedule.js).
import { getState, update, uid, shiftType, blockType, locationName, locationColor, shiftColor } from './store.js';
import { shiftsOn, isDayOff, isVacation, isHomeOffice, blocksOn, allDayOn, vacationUsed } from './schedule.js';
import { berlinHoliday } from './holidays.js';
import { showWeekOf, dueReminders, blockLabel } from './week.js';
import { isPhone, isDesk } from './phone.js';
import { addDays, fmtMonth, iso, parse, startOfWeek, today, toMin, fmtDur, isWeekend } from './dates.js';
import { h } from './ui.js';
import { undoPoint } from './undo.js';

const view = {
  month: new Date(today().getFullYear(), today().getMonth(), 1),
  typeId: null,
  locationId: '',
  eraser: false,
  editing: false, // painting shifts on/off
};

const OFF = 'off'; // palette entry for marking a day off (free day, sick…)
const VAC = 'vacation'; // palette entry for Urlaub (counted against the yearly allowance)
const HOME = 'home'; // palette entry for home office days (a marker on top of the day's shift)

let paint = null; // { mode: 'add'|'remove'|'erase', visited: Set }

const locShort = (id) => (locationName(id) || '').slice(0, 1).toUpperCase();

function applyPaint(date) {
  if (!paint || paint.visited.has(date)) return;
  paint.visited.add(date);
  update((s) => {
    if (paint.mode === 'erase') {
      s.shifts = s.shifts.filter((x) => x.date !== date);
      s.daysOff = s.daysOff.filter((d) => d !== date);
      s.vacation = s.vacation.filter((d) => d !== date);
      s.homeOffice = s.homeOffice.filter((d) => d !== date);
    } else if (view.typeId === HOME) {
      s.homeOffice = s.homeOffice.filter((d) => d !== date);
      if (paint.mode === 'add') s.homeOffice.push(date);
    } else if (view.typeId === OFF || view.typeId === VAC) {
      // A day is either Off or Urlaub, not both.
      s.daysOff = s.daysOff.filter((d) => d !== date);
      s.vacation = s.vacation.filter((d) => d !== date);
      if (paint.mode === 'add') (view.typeId === OFF ? s.daysOff : s.vacation).push(date);
    } else if (paint.mode === 'remove') {
      s.shifts = s.shifts.filter((x) => !(x.date === date && x.typeId === view.typeId));
    } else if (!s.shifts.some((x) => x.date === date && x.typeId === view.typeId)) {
      const t = shiftType(view.typeId);
      s.shifts.push({ id: uid(), date, typeId: t.id, start: t.start, end: t.end, locationId: view.locationId });
    }
  });
}

let swipedAt = 0; // a finished month swipe shouldn't also count as tapping a day

function openCell(e) {
  if (view.editing || Date.now() - swipedAt < 400) return;
  const cell = e.target.closest('[data-date]');
  if (cell) showWeekOf(cell.dataset.date); // overview: open that week (the day on the phone)
}

function startPaint(e) {
  const cell = e.target.closest('[data-date]');
  if (!cell || !view.editing) return;
  if (!view.typeId && !view.eraser) return;
  e.preventDefault();
  const date = cell.dataset.date;
  const st = getState();
  const has = view.typeId === OFF ? st.daysOff.includes(date)
    : view.typeId === VAC ? isVacation(st, date)
    : view.typeId === HOME ? isHomeOffice(st, date)
    : st.shifts.some((x) => x.date === date && x.typeId === view.typeId);
  paint = { mode: view.eraser ? 'erase' : has ? 'remove' : 'add', visited: new Set() };
  const before = JSON.stringify([st.shifts, st.daysOff, st.vacation, st.homeOffice]);
  const offerUndo = paint.mode === 'add' ? null : undoPoint();
  applyPaint(date);

  // Fill every day between the last painted day and the one under the pointer,
  // so fast drags don't skip days.
  let last = date;
  const move = (ev) => {
    const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-date]');
    if (!el || el.dataset.date === last) return;
    const target = el.dataset.date;
    const step = target > last ? 1 : -1;
    for (let d = parse(last); ; d = addDays(d, step)) {
      applyPaint(iso(d));
      if (iso(d) === target) break;
    }
    last = target;
  };
  const end = () => {
    const n = paint?.visited.size || 0;
    const now = getState();
    if (offerUndo && JSON.stringify([now.shifts, now.daysOff, now.vacation, now.homeOffice]) !== before) offerUndo(`Cleared ${n} day${n === 1 ? '' : 's'}`);
    paint = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

function shiftMinutes(s) {
  let d = toMin(s.end) - toMin(s.start);
  if (d <= 0) d += 1440;
  return d;
}

export function renderRoster(root) {
  const s = getState();
  const paintable = s.shiftTypes.filter((t) => !t.auto);
  if (![OFF, VAC, HOME].includes(view.typeId) && !paintable.some((t) => t.id === view.typeId)) {
    view.typeId = paintable[0]?.id || OFF;
    view.locationId = paintable[0]?.locationId || '';
  }

  const m = view.month;
  const now = iso(today());
  const monthKey = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;

  // --- toolbar ---
  const toolbar = h('div', { class: 'toolbar' },
    h('button', { class: 'btn', onclick: () => { view.month = new Date(m.getFullYear(), m.getMonth() - 1, 1); renderRoster(root); } }, '‹'),
    h('button', { class: 'btn', onclick: () => { view.month = new Date(today().getFullYear(), today().getMonth(), 1); renderRoster(root); } }, 'This month'),
    h('button', { class: 'btn', onclick: () => { view.month = new Date(m.getFullYear(), m.getMonth() + 1, 1); renderRoster(root); } }, '›'),
    h('h2', { class: 'toolbar-title' }, fmtMonth(m)),
    h('span', { class: 'spacer' }),
    h('button', { class: `btn ${view.editing ? 'primary' : ''}`, onclick: () => { view.editing = !view.editing; renderRoster(root); } },
      view.editing ? 'Done' : '✎ Edit shifts')
  );

  // --- palette ---
  const palette = h('div', { class: 'palette' },
    paintable.map((t) =>
      h('button', {
        class: `pal-btn ${!view.eraser && view.typeId === t.id ? 'active' : ''}`,
        style: { '--c': locationColor(t.locationId) },
        onclick: () => {
          view.typeId = t.id;
          view.eraser = false;
          if (t.locationId) view.locationId = t.locationId;
          renderRoster(root);
        },
      }, h('span', { class: 'swatch' }), h('span', {}, t.name), h('span', { class: 'muted small' }, `${t.start}–${t.end}`))
    ),
    h('button', {
      class: `pal-btn ${!view.eraser && view.typeId === OFF ? 'active' : ''}`,
      style: { '--c': '#cbd5e1' },
      onclick: () => { view.typeId = OFF; view.eraser = false; renderRoster(root); },
    }, h('span', { class: 'swatch' }), h('span', {}, 'Off')),
    h('button', {
      class: `pal-btn ${!view.eraser && view.typeId === VAC ? 'active' : ''}`,
      style: { '--c': '#14b8a6' },
      onclick: () => { view.typeId = VAC; view.eraser = false; renderRoster(root); },
    }, h('span', { class: 'swatch' }), h('span', {}, '🌴 Urlaub')),
    h('button', {
      class: `pal-btn ${!view.eraser && view.typeId === HOME ? 'active' : ''}`,
      style: { '--c': '#b08d57' },
      title: 'Mark home office days (shifts stay as they are)',
      onclick: () => { view.typeId = HOME; view.eraser = false; renderRoster(root); },
    }, h('span', { class: 'swatch' }), h('span', {}, '🏠 Home office')),
    h('button', {
      class: `pal-btn eraser ${view.eraser ? 'active' : ''}`,
      onclick: () => { view.eraser = true; renderRoster(root); },
    }, '⌫ Clear day')
  );

  const locations = h('div', { class: 'loc-picker' },
    h('span', { class: 'muted' }, 'Location:'),
    [{ id: '', name: 'None' }, ...s.locations].map((l) =>
      h('button', {
        class: `chip-btn ${view.locationId === l.id ? 'active' : ''}`,
        disabled: view.eraser || [OFF, VAC, HOME].includes(view.typeId),
        onclick: () => { view.locationId = l.id; renderRoster(root); },
      }, l.name)
    )
  );

  const grid = monthGrid(s, m, now);
  grid.classList.add(view.editing ? 'editing' : 'overview');
  if (view.editing && view.eraser) grid.classList.add('erasing');
  grid.addEventListener('pointerdown', startPaint);
  grid.addEventListener('click', openCell);
  const swipeBox = h('div', { class: 'cal-swipe' }, grid);
  if (!view.editing) addMonthSwipe(swipeBox, grid, s, m, now, root);


  // --- month summary ---
  const daysInMonth = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const inMonth = Array.from({ length: daysInMonth }, (_, i) => shiftsOn(s, iso(addDays(m, i)))).flat();
  const offCount = s.daysOff.filter((d) => d.startsWith(monthKey)).length;
  const vacMonth = s.vacation.filter((d) => d.startsWith(monthKey)).length;
  const homeMonth = s.homeOffice.filter((d) => d.startsWith(monthKey)).length;
  const year = m.getFullYear();
  const used = vacationUsed(s, year);
  const allowance = Number(s.settings.vacationDays) || 0;
  const vacCounter = allowance || used
    ? h('span', { class: 'sum-item vac-counter', title: 'Urlaub on weekdays (not public holidays) counts against your allowance. Change it in Settings → Shifts.' },
      `🌴 Urlaub ${year}: ${used} of ${allowance} used · ${Math.max(0, allowance - used)} left`)
    : null;
  const byType = s.shiftTypes
    .map((t) => ({ t, n: inMonth.filter((x) => x.typeId === t.id).length }))
    .filter((x) => x.n);
  const total = inMonth.reduce((a, x) => a + shiftMinutes(x), 0);
  const summary = h('div', { class: 'summary' },
    byType.length
      ? [byType.map(({ t, n }) => h('span', { class: 'sum-item' }, h('span', { class: 'swatch', style: { background: locationColor(t.locationId) } }), `${n}× ${t.name}`)),
         offCount ? h('span', { class: 'sum-item' }, h('span', { class: 'swatch', style: { background: '#cbd5e1' } }), `${offCount}× Off`) : null,
         vacMonth ? h('span', { class: 'sum-item' }, h('span', { class: 'swatch', style: { background: '#14b8a6' } }), `${vacMonth}× Urlaub`) : null,
         homeMonth ? h('span', { class: 'sum-item' }, `🏠 ${homeMonth}× Home office`) : null,
         h('span', { class: 'sum-total' }, `${fmtDur(total)} scheduled`), vacCounter]
      : [h('span', { class: 'muted' }, 'No shifts this month yet. Tap your shifts in; weekdays without a shift become normal days automatically.'),
         homeMonth ? h('span', { class: 'sum-item' }, `🏠 ${homeMonth}× Home office`) : null, vacCounter]
  );

  root.replaceChildren(h('div', { class: 'roster' },
    toolbar,
    view.editing ? [palette, locations] : h('p', { class: 'muted small month-hint' }, `${isDesk() ? 'Click' : 'Tap'} a day to open ${isPhone() ? 'it' : 'its week'}. Use “Edit shifts” to ${isDesk() ? 'click' : 'tap'} your roster and home office days in.`),
    swipeBox, summary));
  if (isDesk()) { fitMonth(grid); monthSize.disconnect(); monthSize.observe(grid); }
}

// Mac and desktop: the month fills the window, so days show names. What doesn't fit becomes "+2 more".
const monthSize = new ResizeObserver(([e]) => fitMonth(e.target));
function fitMonth(grid) {
  const boxes = [...grid.querySelectorAll('.cal-lines')];
  // First read all heights, then change things: much faster than one by one.
  const room = boxes.map((b) => Math.max(1, Math.floor((b.clientHeight + 3) / 21))); // a line is 18px plus a gap of 3
  boxes.forEach((b, i) => {
    const lines = [...b.children].filter((l) => !l.classList.contains('cal-more'));
    const more = b.querySelector('.cal-more');
    const show = lines.length <= room[i] ? lines.length : Math.max(0, room[i] - 1);
    lines.forEach((l, k) => (l.hidden = k >= show));
    more.hidden = show === lines.length;
    more.textContent = `+${lines.length - show} more`;
    more.title = lines.slice(show).map((l) => l.title || l.textContent).join('\n');
  });
}
const hhmm = (t) => t.replace(/^0(?=\d)/, '').replace(':00', '');
function dayLines(s, ds, { vac, off, dayShifts, allDay, events }) {
  const line = (cls, color, name, time, title) => h('span', { class: `cal-line ${cls}`, style: color ? { '--c': color } : {}, title: title || name }, h('b', {}, name), time ? h('span', {}, time) : null);
  return h('div', { class: 'cal-lines' },
    vac ? line('vac', '', '🌴 Urlaub') : off ? line('off', '', 'Off') : null,
    allDay.map((e) => line('all', e.typeId ? blockType(e.typeId).color : '#64748b', e.title || 'Untitled')),
    dayShifts.map((x) => {
      const t = shiftType(x.typeId);
      return line(`shift ${x.auto ? 'auto' : ''}`, shiftColor(x), t.name, `${hhmm(x.start)}–${hhmm(x.end)}`,
        `${t.name}${x.auto ? ' (automatic)' : ''} ${x.start}–${x.end}${x.locationId ? ' · ' + locationName(x.locationId) : ''}`);
    }),
    events.map((b) => line('ev', blockType(b.typeId).color, blockLabel(b), b.start, `${b.start}–${b.end} ${blockLabel(b)}`)),
    h('span', { class: 'cal-more', hidden: true }));
}

// One month's calendar grid (also used for the months peeking in while swiping).
function monthGrid(s, m, now) {
  const gridStart = startOfWeek(m);
  const head = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('div', { class: 'cal-head' }, d));
  const cells = [];
  const desk = isDesk();
  const weeks = Math.ceil(((m.getDay() + 6) % 7 + new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()) / 7);
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(gridStart, i);
    const ds = iso(d);
    const dayShifts = shiftsOn(s, ds);
    const holiday = berlinHoliday(ds);
    const off = isDayOff(s, ds);
    const vac = isVacation(s, ds);
    const allDay = allDayOn(s, ds);
    const events = blocksOn(s, ds).sort((a, b) => toMin(a.start) - toMin(b.start));
    const rem = dueReminders(s, ds);
    cells.push(
      h('div', {
        class: ['cal-cell', d.getMonth() !== m.getMonth() && 'other', isWeekend(d) && 'weekend', ds === now && 'today'].filter(Boolean).join(' '),
        dataset: { date: ds },
      },
        h('div', { class: 'cal-top' },
          h('div', { class: 'cal-num' }, d.getDate()),
          isHomeOffice(s, ds) ? h('span', { class: 'cal-home', title: 'Home office' }, '🏠') : null,
          holiday ? h('span', { class: 'cal-holiday', title: holiday }, holiday) : null,
          rem.length ? h('span', { class: 'cal-rem', title: rem.map((t) => t.title).join('\n') }, `☑${rem.length > 1 ? rem.length : ''}`) : null),
        desk ? dayLines(s, ds, { vac, off, dayShifts, allDay, events }) : [
        allDay.map((e) => h('span', { class: 'cal-allday', style: { '--c': e.typeId ? blockType(e.typeId).color : '#64748b' }, title: e.title }, e.title || 'Untitled')),
        h('div', { class: 'cal-chips' },
          vac ? h('span', { class: 'shift-chip vac-chip', title: 'Urlaub' }, '🌴 Urlaub') : off ? h('span', { class: 'shift-chip off-chip', title: 'Off' }, 'Off') : null,
          dayShifts.map((x) => {
            const t = shiftType(x.typeId);
            const loc = locShort(x.locationId);
            const title = `${t.name}${x.auto ? ' (automatic)' : ''} ${x.start}–${x.end}${x.locationId ? ' · ' + locationName(x.locationId) : ''}`;
            return h('span', { class: `shift-chip ${x.auto ? 'auto' : ''}`, style: { '--c': shiftColor(x) }, title },
              t.short, loc ? h('span', { class: 'chip-loc' }, loc) : null);
          })
        ),
        // Planned events as small dots in their category colour (up to 6, then "+n").
        events.length ? h('div', {
          class: 'cal-events',
          title: events.map((b) => `${b.start} ${b.note || blockType(b.typeId).activities?.find((a) => a.id === b.activityId)?.name || blockType(b.typeId).name}`).join('\n'),
        },
          events.slice(0, 6).map((b) => h('span', { class: 'ev-dot', style: { background: blockType(b.typeId).color } })),
          events.length > 6 ? h('span', { class: 'ev-more' }, `+${events.length - 6}`) : null
        ) : null]
      )
    );
  }
  return h('div', { class: 'cal-grid' }, head, cells);
}

// Phone: swipe left/right for the next/previous month. The neighbouring months slide in
// beside the current one while your finger moves; up/down still scrolls the page.
// The neighbours are drawn ahead of time (hidden), so the swipe starts without a hitch.
function addMonthSwipe(box, grid, s, m, now, root) {
  let sw = null;
  let peeks = null;
  let frame = 0;
  let pendingX = 0;
  const GAP = 16;
  const month = (k) => new Date(m.getFullYear(), m.getMonth() + k, 1);
  const addPeeks = () => {
    if (peeks || !box.isConnected) return;
    const peek = (k) => {
      const g = monthGrid(s, month(k), now);
      g.classList.add('overview', 'cal-peek', k < 0 ? 'prev' : 'next');
      g.setAttribute('aria-hidden', 'true');
      return g;
    };
    peeks = [peek(-1), peek(1)];
    box.append(...peeks);
    if (isDesk()) peeks.forEach(fitMonth);
  };
  (window.requestIdleCallback || ((f) => setTimeout(f, 150)))(addPeeks);

  const place = (x) => {
    const w = grid.offsetWidth + GAP;
    grid.style.transform = `translate3d(${x}px,0,0)`;
    if (peeks) {
      peeks[0].style.transform = `translate3d(${x - w}px,0,0)`;
      peeks[1].style.transform = `translate3d(${x + w}px,0,0)`;
    }
  };
  const moveTo = (x) => { // at most one update per screen frame
    pendingX = x;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; place(pendingX); });
  };
  const glide = (x, then) => {
    cancelAnimationFrame(frame); frame = 0;
    box.classList.add('swipe-anim');
    peeks?.forEach((p) => (p.style.transition = 'transform .2s cubic-bezier(.2, .7, .3, 1)'));
    place(x);
    setTimeout(then, 210);
  };
  const reset = () => {
    box.classList.remove('swiping', 'swipe-anim');
    grid.style.transform = '';
    peeks?.forEach((p) => { p.style.transition = ''; p.style.transform = ''; });
  };

  grid.addEventListener('contextmenu', (e) => e.preventDefault()); // long press: no menu
  box.addEventListener('touchstart', (ev) => {
    sw = ev.touches.length === 1 ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY, t: Date.now(), lock: null, dx: 0 } : null;
  }, { passive: true });
  box.addEventListener('touchmove', (ev) => {
    if (!sw) return;
    const t = ev.touches[0];
    const dx = t.clientX - sw.x;
    const dy = t.clientY - sw.y;
    if (!sw.lock && Math.hypot(dx, dy) > 10) {
      sw.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
      if (sw.lock === 'h') { addPeeks(); box.classList.add('swiping'); }
    }
    if (sw.lock !== 'h') return;
    sw.dx = dx;
    moveTo(dx);
  }, { passive: true });
  const end = () => {
    if (!sw) return;
    const { lock, dx, t } = sw;
    sw = null;
    if (lock !== 'h') return;
    swipedAt = Date.now();
    const speed = Math.abs(dx) / Math.max(1, Date.now() - t);
    if (Math.abs(dx) < 60 && speed < 0.4) return glide(0, reset); // spring back
    const dir = dx < 0 ? 1 : -1;
    glide(-dir * (grid.offsetWidth + GAP), () => { view.month = month(dir); renderRoster(root); });
  };
  box.addEventListener('touchend', end, { passive: true });
  box.addEventListener('touchcancel', end, { passive: true });
}
