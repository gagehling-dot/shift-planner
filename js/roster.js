// Month view: shifts and planned events for the month. Tap a day to open its week.
// "Edit shifts" turns on painting:
// Pick a shift type (and location), then tap or drag across days.
// Tapping a day that already has that shift removes it again.
// Normal days are not painted: they're filled in automatically (schedule.js).
import { getState, update, uid, shiftType, blockType, locationName, locationColor, shiftColor } from './store.js';
import { shiftsOn, isDayOff, isVacation, blocksOn, allDayOn, vacationUsed } from './schedule.js';
import { berlinHoliday } from './holidays.js';
import { showWeekOf } from './week.js';
import { isPhone } from './phone.js';
import { addDays, fmtMonth, iso, parse, startOfWeek, today, toMin, fmtDur, isWeekend } from './dates.js';
import { h } from './ui.js';

const view = {
  month: new Date(today().getFullYear(), today().getMonth(), 1),
  typeId: null,
  locationId: '',
  eraser: false,
  editing: false, // painting shifts on/off
};

const OFF = 'off'; // palette entry for marking a day off (free day, sick…)
const VAC = 'vacation'; // palette entry for Urlaub (counted against the yearly allowance)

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

function startPaint(e) {
  const cell = e.target.closest('[data-date]');
  if (!cell) return;
  if (!view.editing) return showWeekOf(cell.dataset.date); // overview: open that week
  if (!view.typeId && !view.eraser) return;
  e.preventDefault();
  const date = cell.dataset.date;
  const st = getState();
  const has = view.typeId === OFF ? st.daysOff.includes(date)
    : view.typeId === VAC ? isVacation(st, date)
    : st.shifts.some((x) => x.date === date && x.typeId === view.typeId);
  paint = { mode: view.eraser ? 'erase' : has ? 'remove' : 'add', visited: new Set() };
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
  if (view.typeId !== OFF && view.typeId !== VAC && !paintable.some((t) => t.id === view.typeId)) {
    view.typeId = paintable[0]?.id || OFF;
    view.locationId = paintable[0]?.locationId || '';
  }

  const m = view.month;
  const gridStart = startOfWeek(m);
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
      class: `pal-btn eraser ${view.eraser ? 'active' : ''}`,
      onclick: () => { view.eraser = true; renderRoster(root); },
    }, '⌫ Clear day')
  );

  const locations = h('div', { class: 'loc-picker' },
    h('span', { class: 'muted' }, 'Location:'),
    [{ id: '', name: 'None' }, ...s.locations].map((l) =>
      h('button', {
        class: `chip-btn ${view.locationId === l.id ? 'active' : ''}`,
        disabled: view.eraser || view.typeId === OFF || view.typeId === VAC,
        onclick: () => { view.locationId = l.id; renderRoster(root); },
      }, l.name)
    )
  );

  // --- grid ---
  const head = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('div', { class: 'cal-head' }, d));
  const cells = [];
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
    cells.push(
      h('div', {
        class: ['cal-cell', d.getMonth() !== m.getMonth() && 'other', isWeekend(d) && 'weekend', ds === now && 'today'].filter(Boolean).join(' '),
        dataset: { date: ds },
      },
        h('div', { class: 'cal-top' },
          h('div', { class: 'cal-num' }, d.getDate()),
          holiday ? h('span', { class: 'cal-holiday', title: holiday }, holiday) : null),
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
        ) : null
      )
    );
  }
  const grid = h('div', { class: `cal-grid ${view.editing ? 'editing' : 'overview'} ${view.editing && view.eraser ? 'erasing' : ''}`, onpointerdown: startPaint }, head, cells);

  // --- month summary ---
  const daysInMonth = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const inMonth = Array.from({ length: daysInMonth }, (_, i) => shiftsOn(s, iso(addDays(m, i)))).flat();
  const offCount = s.daysOff.filter((d) => d.startsWith(monthKey)).length;
  const vacMonth = s.vacation.filter((d) => d.startsWith(monthKey)).length;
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
         h('span', { class: 'sum-total' }, `${fmtDur(total)} scheduled`), vacCounter]
      : [h('span', { class: 'muted' }, 'No shifts this month yet. Tap your shifts in; weekdays without a shift become normal days automatically.'), vacCounter]
  );

  root.replaceChildren(h('div', { class: 'roster' },
    toolbar,
    view.editing ? [palette, locations] : h('p', { class: 'muted small month-hint' }, `Tap a day to open ${isPhone() ? 'it' : 'its week'}. Use “Edit shifts” to tap your roster in.`),
    grid, summary));
}
