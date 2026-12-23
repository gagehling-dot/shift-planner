// Week view: shifts as fixed blocks, free time labelled, and a stamp bar:
// pick a category, then tap (1 hour) or drag (any length) on the week to place a block.
// Blocks can be dragged to move them (also to another day) and resized from either edge.
// Tapping a block or a shift selects it and shows a small edit toolbar next to it.
import { getState, update, uid, shiftType, blockType, locationName, locationColor, shiftColor } from './store.js';
import { addDays, fmtDay, fmtDayNum, fmtDur, fmtWeekRange, fromMin, endMin, endTime, iso, parse, startOfWeek, today, toMin, weekNumber, isWeekend } from './dates.js';
import { daySegments, freeGaps, layoutLanes, stackPlans, isDayOff, isVacation, isHomeOffice, toggleHomeOffice, autoNormal, blocksOn, allDayOn } from './schedule.js';
import { berlinHoliday } from './holidays.js';
import { h } from './ui.js';
import { openSettingsTab } from './setup.js';
import { taskPanel, setTaskDone, plannedBlock } from './tasks.js';
import { planPanel, nextWeekNeedsPlan } from './plan.js';
import { isDesk, isPhone, isLandscape } from './phone.js';
import { reminderButton, remLabel } from './reminders.js';
import { removeWithUndo } from './undo.js';

// Both come from Settings → Week view and are refreshed on every render.
export const DENSITY = { compact: 32, normal: 44, roomy: 60 }; // pixels per hour
let PX_PER_HOUR = 44;
let SNAP = 15; // minutes
const view = { weekStart: startOfWeek(today()), scrolled: false, tool: null, activityId: null, selectedId: null, selectedShiftId: null, addShiftDate: null, viewMenu: false, scrollToMin: null, selectedAllDay: null, focusAllDay: false, focusName: false, moreFor: null,
  dayStart: today(), stampOpen: false };
// 'week' = the 7-day grid; 'day' = 1 or 3 days (the phone's Day tab).
let mode = 'week';
// 5 days only fit on a phone turned sideways; elsewhere that setting shows 3.
const dayCount = () => { const n = Number(getState().settings.dayCount); return n === 1 ? 1 : n === 5 && isLandscape() ? 5 : 3; };
// The days on screen.
const visibleDays = () => mode === 'day'
  ? Array.from({ length: dayCount() }, (_, i) => addDays(view.dayStart, i))
  : Array.from({ length: 7 }, (_, i) => addDays(view.weekStart, i));
// selectedId: a planned block; selectedShiftId: a shift ('auto-YYYY-MM-DD' for an automatic normal day)
// tool: block type id | 'erase' | null; activityId: a quick activity of that category, or null for the plain category

const currentActivity = () => blockType(view.tool).activities?.find((a) => a.id === view.activityId) || null;
const activityName = (b) => {
  const t = blockType(b.typeId);
  return t.activities?.find((a) => a.id === b.activityId)?.name || b.title || t.name;
};
export const blockLabel = (b) => b.note || activityName(b);

// Repeating events: a repeat on another date has the id 'seriesId@date'. Edits made in the toolbar
// change the whole series; dragging or deleting a single repeat only affects that date.
const seriesIdOf = (id) => String(id || '').split('@')[0];
const isRepeating = (b) => !!(b && (b.repeat || b.seriesId));
function getBlock(s, id) {
  if (!id) return null;
  const date = String(id).split('@')[1];
  if (!date) return s.blocks.find((x) => x.id === id) || null;
  return blocksOn(s, date).find((x) => x.id === id) || null;
}
const editBlock = (id, fn) => update((st) => { const b = st.blocks.find((x) => x.id === seriesIdOf(id)); if (b) fn(b, st); });

// Takes one date out of its series and stores it as an event of its own (returns the new id).
function detachOccurrence(st, occ, changes) {
  const series = st.blocks.find((x) => x.id === seriesIdOf(occ.id));
  if (!series) return null;
  series.skip = [...(series.skip || []), occ.date];
  const { repeat, skip, seriesId, ...rest } = occ;
  const id = uid();
  st.blocks.push({ ...rest, id, ...changes });
  return id;
}
// Deletes one event; for a repeating one just this date.
function removeOccurrence(b) {
  if (view.selectedId === b.id) view.selectedId = null;
  removeWithUndo(`Deleted ${blockLabel(b)}${isRepeating(b) ? ` on ${fmtDay(parse(b.date))} ${fmtDayNum(parse(b.date))}` : ''}`, (st) => {
    if (isRepeating(b)) {
      const series = st.blocks.find((x) => x.id === seriesIdOf(b.id));
      if (series) series.skip = [...(series.skip || []), b.date];
    } else st.blocks = st.blocks.filter((x) => x.id !== b.id);
  });
}
const removeSeries = (b) => { view.selectedId = null; removeWithUndo(`Deleted every ${blockLabel(b)}`, (st) => (st.blocks = st.blocks.filter((x) => x.id !== seriesIdOf(b.id)))); };
const selectBlock = (id) => { if (id !== view.selectedId) view.moreFor = null; view.selectedId = id; view.selectedShiftId = null; view.addShiftDate = null; view.selectedAllDay = null; renderWeek(rootEl); };
const selectShift = (id) => { view.selectedShiftId = id; view.selectedId = null; view.addShiftDate = null; view.selectedAllDay = null; renderWeek(rootEl); };
const openAddShift = (date) => { view.addShiftDate = view.addShiftDate === date ? null : date; view.selectedId = null; view.selectedShiftId = null; view.selectedAllDay = null; renderWeek(rootEl); };

const findShift = (state, id) =>
  !id ? null : id.startsWith('auto-') ? autoNormal(state, id.slice(5)) : state.shifts.find((x) => x.id === id) || null;

// Changes a shift and returns it. An automatic normal day becomes a stored shift for that day the
// first time it's changed.
function editShift(shift, fn) {
  let out = shift;
  update((st) => {
    if (shift.auto) {
      const stored = { id: uid(), date: shift.date, typeId: shift.typeId, start: shift.start, end: shift.end, locationId: shift.locationId };
      fn(stored);
      st.shifts.push(stored);
      view.selectedShiftId = stored.id;
      out = stored;
    } else {
      const x = st.shifts.find((y) => y.id === shift.id);
      if (x) fn(x);
    }
  });
  return out;
}

function removeShift(shift) {
  view.selectedShiftId = null;
  const day = `${fmtDay(parse(shift.date))} ${fmtDayNum(parse(shift.date))}`;
  removeWithUndo(shift.auto ? `Marked ${day} off` : `Deleted ${shiftType(shift.typeId).name} on ${day}`, (st) => {
    if (shift.auto) { if (!st.daysOff.includes(shift.date)) st.daysOff.push(shift.date); }
    else st.shifts = st.shifts.filter((x) => x.id !== shift.id);
  });
}
let rootEl = null;
// The same #view box holds every page: only act on keys and taps while the week or day grid is showing.
const onScreen = () => !!rootEl?.querySelector(':scope > .week');

const pxFor = (min) => (min / 60) * PX_PER_HOUR;
// Visible part of the day. With "hide night hours" on, only the free-time window is shown
// (stretched to fit any planned event); shifts outside it are cut off at the edges.
let range = { start: 0, end: 1440 };
const yFor = (min) => pxFor(min - range.start);
const roundTo = (min, step) => Math.round(min / step) * step;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const minuteAt = (body, clientY) => clamp(range.start + ((clientY - body.getBoundingClientRect().top) / PX_PER_HOUR) * 60, range.start, range.end);

// ----- stamping & dragging blocks -----

function trackPointer(onMove, onUp) {
  const move = (ev) => onMove(ev);
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    onUp(ev);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

// Touch screens: a finger that moves right away is scrolling or swiping, not dragging.
// Holding still for a moment "lifts" the item (with a short buzz); only then can it be dragged.
// Returns null for mouse/pen, so those keep dragging straight away.
const HOLD_MS = 350;
let holdActive = false; // true while a lifted item is being dragged (blocks scrolling and day swipes)
const stopScroll = (ev) => ev.preventDefault();
function touchHold(e, el) {
  if (e.pointerType !== 'touch') return null;
  const hold = { armed: false, cancelled: false };
  const x0 = e.clientX;
  const y0 = e.clientY;
  const timer = setTimeout(() => {
    if (hold.cancelled) return;
    hold.armed = true;
    holdActive = true;
    el?.classList.add('lifted');
    navigator.vibrate?.(15);
    document.addEventListener('touchmove', stopScroll, { passive: false });
  }, HOLD_MS);
  hold.moved = (ev) => !hold.armed && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8;
  hold.cancel = () => { hold.cancelled = true; clearTimeout(timer); };
  hold.end = () => {
    clearTimeout(timer);
    holdActive = false;
    el?.classList.remove('lifted');
    document.removeEventListener('touchmove', stopScroll);
  };
  return hold;
}

function placeEl(el, start, end) {
  const a = Math.max(start, range.start);
  const b = Math.min(end, range.end);
  el.style.top = `${yFor(a)}px`;
  const px = Math.max(pxFor(b - a), minSegPx());
  el.style.height = `${px}px`;
  el.classList.toggle('tall', px >= GRAB_MIN);
  const meta = el.querySelector('.seg-meta');
  if (meta) meta.textContent = `${fromMin(start)}–${endTime(end)}`;
}

// Pressing an event's top or bottom strip resizes it. On touch only a selected event that is tall
// enough has them (class "tall"); on a short one, holding anywhere moves it and the panel's −/+ set the times.
const GRAB_MIN = 44;
const edgeStrip = (e, el) => {
  if (e.pointerType === 'touch' && !(el.classList.contains('selected') && el.classList.contains('tall'))) return null;
  return e.target.closest('.resize-top') ? 'top' : e.target.closest('.resize') ? 'bottom' : null;
};
// Touch screens: a short event is drawn a little taller so a finger can hit it (times stay the same).
const COARSE = window.matchMedia('(pointer: coarse)');
const minSegPx = () => (COARSE.matches ? 24 : 18);

// Side-by-side position of an event in its group of overlapping events.
const lanePos = (lane, lanes) => ({ left: `calc(${lane * (100 / lanes)}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` });
// Where a day's plans go: side by side on the phone, on top of each other on Mac and desktop.
const NAME_PX = 17;
function layoutDay(segs) {
  if (!isDesk()) return layoutLanes(segs);
  const shown = segs.filter((g) => g.end > range.start && g.start < range.end);
  return stackPlans(shown.map((seg) => ({ seg, shift: seg.kind === 'shift', start: yFor(Math.max(seg.start, range.start)), end: yFor(Math.min(seg.end, range.end)) })), NAME_PX)
    .map((stack) => ({ ...stack.seg, stack }));
}
function putSeg(el, g) {
  if (!g.stack) { Object.assign(el.style, lanePos(g.lane, g.lanes)); return; }
  const { left, width, z, over, covered, start, from, to } = g.stack;
  Object.assign(el.style, { left, width });
  el.style.setProperty('--z', Math.min(6, z + 1));
  el.classList.toggle('over', !!over);
  if (el.classList.contains('short')) return;
  // Text goes in the part nothing covers; lines without room there are left out.
  el.style.paddingTop = covered && from > start ? `${from - start + 3}px` : '';
  [...el.children].filter((c) => c.matches('span')).forEach((c, i) => { c.style.display = (i || covered) && 4 + (i + 1) * 15 > to - from + 2 ? 'none' : ''; });
}
const segKey = (g) => (g.kind === 'shift' ? `s:${g.item.auto ? `auto-${g.item.date}` : g.item.id}` : `b:${g.item.id}`);

// While something is dragged, the week isn't redrawn (a sync in the background would
// otherwise pull the event out from under the pointer). It's redrawn once on drop.
let dragActive = false;
let renderPending = false;
const beginDrag = () => { dragActive = true; renderPending = false; };
const endDrag = () => {
  dragActive = false;
  document.querySelectorAll('.week-grid.drag-active').forEach((g) => g.classList.remove('drag-active'));
  if (renderPending) { renderPending = false; setTimeout(() => onScreen() && renderWeek(rootEl)); }
};

// Lays a day out again with the dragged item at its new time, so the other events make room
// right away and the drop lands exactly where it's shown.
// moving: { key, kind, date, start, end }; el: the element being dragged.
function relayout(body, moving, el) {
  if (!body) return;
  const date = body.dataset.date;
  const els = new Map();
  for (const c of body.children) {
    if (c === el) continue;
    if (c.dataset.blockId) els.set(`b:${c.dataset.blockId}`, c);
    else if (c.dataset.shiftId) els.set(`s:${c.dataset.shiftId}`, c);
  }
  const segs = daySegments(getState(), date).filter((g) => segKey(g) !== moving.key);
  if (moving.date === date) segs.push({ kind: moving.kind, item: {}, start: moving.start, end: Math.min(moving.end, 1440), moving: true });
  segs.sort((a, b) => a.start - b.start || b.end - a.end);
  for (const g of layoutDay(segs)) {
    const target = g.moving ? el : els.get(segKey(g));
    if (target) putSeg(target, g);
  }
}

// A faint outline where the dragged item started.
const originMark = (el) => h('div', { class: 'seg drag-origin', style: { top: el.style.top, height: el.style.height, left: el.style.left, width: el.style.width } });

// Tap or drag on empty time with a category selected: stamp a new block.
// The block stays inside the free stretch you started in; a late tap may run into the next day.
function stampPointer(e, body) {
  const date = body.dataset.date;
  const m0 = minuteAt(body, e.clientY);
  let lo = range.start;
  let hi = 1440;
  for (const g of daySegments(getState(), date)) {
    if (m0 >= g.start && m0 < g.end) return; // started on a shift or block
    if (g.end <= m0) lo = Math.max(lo, g.end);
    if (g.start > m0) hi = Math.min(hi, g.start);
  }
  // Free until midnight: a tap may go on until the next day's first shift or event.
  const next = iso(addDays(parse(date), 1));
  const far = hi === 1440 ? 1440 + Math.min(1440, ...daySegments(getState(), next).map((g) => g.start)) : hi;
  hi = Math.min(hi, range.end);
  if (hi - lo < SNAP) return;
  const hold = touchHold(e, null);
  if (!hold) e.preventDefault();
  beginDrag();

  const t = blockType(view.tool);
  const activity = currentActivity();
  const length = activity ? Math.max(SNAP, Number(activity.minutes) || 60) : 60;
  const el = h('div', { class: 'seg block preview', style: { '--c': t.color, left: '2px', width: 'calc(100% - 4px)' } },
    h('span', { class: 'seg-title' }, activity?.name || t.name), h('span', { class: 'seg-meta' }));
  body.append(el);

  const startY = e.clientY;
  let dragging = false;
  let a = 0;
  let b = 0;
  const calc = (cy) => {
    if (!dragging) {
      // Tap: standard length, starting at the tapped half hour; nudged earlier if it
      // would run into the next shift, and shortened only if the gap is too small.
      a = Math.max(lo, Math.min(Math.floor(m0 / 30) * 30, 1440 - SNAP));
      if (a + length > far && far <= 1440) a = Math.max(lo, far - length);
      b = Math.min(far, a + Math.min(length, 1440 - SNAP));
    } else {
      const s0 = clamp(roundTo(m0, SNAP), lo, hi);
      const m1 = clamp(roundTo(minuteAt(body, cy), SNAP), lo, hi);
      a = Math.min(s0, m1);
      b = Math.max(s0, m1);
      if (b - a < SNAP) b = Math.min(hi, a + SNAP);
    }
    placeEl(el, a, b);
  };
  calc(startY);

  trackPointer(
    (ev) => {
      if (hold && !hold.armed) { if (hold.moved(ev)) { hold.cancel(); el.remove(); } return; } // scrolling, not placing
      if (!dragging && Math.abs(ev.clientY - startY) > 6) dragging = true;
      if (dragging) calc(ev.clientY);
    },
    (ev) => {
      hold?.end();
      endDrag();
      if (ev.type === 'pointercancel' || hold?.cancelled) return el.remove();
      const typeId = view.tool;
      view.tool = null; // one event placed: back to normal mode
      view.stampOpen = false;
      view.activityId = null;
      update((st) => st.blocks.push({ id: uid(), date, typeId, activityId: activity?.id || '', title: activity?.name || '', start: fromMin(a), end: endTime(b) }));
    }
  );
}

// The day under the pointer, also when the selected event's edit panel lies on it.
const dayAt = (ev) => document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.matches('.day-body'));

let lastTap = { id: null, t: 0 };
const isDoubleTap = (id) => {
  const now = Date.now();
  const dbl = lastTap.id === id && now - lastTap.t < 400;
  lastTap = dbl ? { id: null, t: 0 } : { id, t: now };
  return dbl;
};

// Pointer down on an existing block: erase it, select it, move it, or resize it.
// The part after midnight only selects it.
function blockPointer(e, body, el) {
  const block = getBlock(getState(), el.dataset.blockId);
  if (!block) return;
  e.stopPropagation();
  if (view.tool === 'erase') { e.preventDefault(); return removeOccurrence(block); }
  // Mouse: the top and bottom edges resize. Touch: holding moves it, except on the grab bars of a
  // selected, tall enough event.
  const edge = edgeStrip(e, el);
  const hold = edge ? null : touchHold(e, el);
  if (!hold) e.preventDefault();

  const draggable = !el.classList.contains('continued');
  const resizing = !!edge;
  const origStart = toMin(block.start);
  const origEnd = endMin(block); // may run past midnight
  const dur = origEnd - origStart;
  const startY = e.clientY;
  let moved = false;
  let date = block.date;
  let start = origStart;
  let end = origEnd;
  let curBody = body;
  const key = `b:${block.id}`;
  beginDrag();

  trackPointer(
    (ev) => {
      if (hold && !hold.armed) { if (hold.moved(ev)) hold.cancel(); return; } // a scroll or swipe, not a drag
      if (hold?.cancelled || !draggable) return;
      if (!moved && Math.abs(ev.clientY - startY) < 5 && !resizing) {
        // allow sideways moves to another day without vertical movement
        const over = dayAt(ev);
        if (!over || over === body) return;
      }
      if (!moved) {
        moved = true;
        el.classList.add('dragging');
        body.closest('.week-grid')?.classList.add('drag-active');
        if (!resizing) body.append(originMark(el));
        // Its part after midnight is drawn again on drop.
        document.querySelectorAll('.seg.block.continued').forEach((c) => { if (c.dataset.blockId === block.id) c.remove(); });
      }
      const dm = roundTo(((ev.clientY - startY) / PX_PER_HOUR) * 60, SNAP);
      if (edge === 'bottom') {
        end = clamp(origEnd + dm, origStart + SNAP, range.end);
      } else if (edge === 'top') {
        start = clamp(origStart + dm, Math.max(range.start, origEnd - 1440 + SNAP), Math.min(origEnd, 1440) - SNAP);
      } else {
        start = clamp(origStart + dm, range.start, origEnd > 1440 ? 1440 - SNAP : range.end - dur);
        end = start + dur;
        const over = dayAt(ev);
        if (over && over.dataset.date !== date) {
          date = over.dataset.date;
          over.append(el);
          const left = curBody;
          curBody = over;
          relayout(left, { key, kind: 'block', date, start, end }, el); // the day it left closes the gap
        }
      }
      placeEl(el, start, end);
      relayout(curBody, { key, kind: 'block', date, start, end }, el);
    },
    (ev) => {
      hold?.end();
      endDrag();
      if (hold?.cancelled) return;
      if (ev.type === 'pointercancel') return renderWeek(rootEl);
      if (moved && start === origStart && end === origEnd && date === block.date) return renderWeek(rootEl); // dropped where it was
      if (moved && isRepeating(block)) {
        // Moving one repeat: it becomes its own event, the rest of the series stays.
        update((st) => { view.selectedId = detachOccurrence(st, block, { date, start: fromMin(start), end: endTime(end) }); });
      } else if (moved) {
        view.selectedId = block.id;
        editBlock(block.id, (b) => Object.assign(b, { date, start: fromMin(start), end: endTime(end) }));
      } else if (isDoubleTap(block.id)) {
        // Double-click / double-tap: open it for editing with the name ready to type.
        view.tool = null;
        view.activityId = null;
        view.focusName = true;
        selectBlock(block.id);
      } else if (!view.tool) {
        selectBlock(view.selectedId === block.id ? null : block.id); // tap: select / unselect
      } else if (view.tool && (view.tool !== block.typeId || (view.activityId && view.activityId !== block.activityId))) {
        // Tapping a block with another category/activity selected switches it (length stays).
        const activity = currentActivity();
        editBlock(block.id, (x) => Object.assign(x, { typeId: view.tool, activityId: activity?.id || '', title: activity?.name || '' }));
      }
    }
  );
}

// Pointer down on a shift: tap selects it; drag moves it (same day), or its edges change start/end.
// Only the part on the shift's own day can be dragged; a night shift's morning part just selects it.
function shiftPointer(e, el) {
  const id = el.dataset.shiftId;
  const shift = findShift(getState(), id);
  if (!shift) return;
  e.stopPropagation();
  const edge = edgeStrip(e, el);
  const hold = edge ? null : touchHold(e, el);
  if (!hold) e.preventDefault();

  const draggable = !el.classList.contains('continued');
  const origStart = toMin(shift.start);
  const origEnd = endMin(shift); // may run past midnight
  const dur = origEnd - origStart;
  const startY = e.clientY;
  let moved = false;
  let start = origStart;
  let end = origEnd;
  const body = el.closest('.day-body');
  beginDrag();

  trackPointer(
    (ev) => {
      if (hold && !hold.armed) { if (hold.moved(ev)) hold.cancel(); return; }
      if (hold?.cancelled || !draggable) return;
      if (!moved && Math.abs(ev.clientY - startY) < 5) return;
      if (!moved) {
        moved = true;
        el.classList.add('dragging');
        body?.closest('.week-grid')?.classList.add('drag-active');
        if (!edge) body?.append(originMark(el));
      }
      const dm = roundTo(((ev.clientY - startY) / PX_PER_HOUR) * 60, SNAP);
      if (edge === 'top') start = clamp(origStart + dm, 0, origEnd - SNAP);
      else if (edge === 'bottom') end = clamp(origEnd + dm, origStart + SNAP, 1440);
      else {
        start = clamp(origStart + dm, 0, origEnd > 1440 ? 1440 - SNAP : 1440 - dur);
        end = start + dur;
      }
      placeEl(el, start, end);
      relayout(body, { key: `s:${id}`, kind: 'shift', date: shift.date, start, end }, el);
    },
    (ev) => {
      hold?.end();
      endDrag();
      if (hold?.cancelled) return;
      if (ev.type === 'pointercancel') return renderWeek(rootEl);
      if (!moved) return selectShift(view.selectedShiftId === id ? null : id);
      view.selectedShiftId = shift.auto ? null : shift.id; // editShift selects a newly stored auto day
      view.selectedId = null;
      editShift(shift, (y) => Object.assign(y, { start: fromMin(start), end: endTime(end) }));
    }
  );
}

// Drag a task from the panel onto the week: a ghost follows the pointer, a preview block
// shows where it lands (snapped to 15 min), and dropping creates a block linked to the task.
function startTaskDrag(e, task) {
  e.preventDefault();
  const len = clamp(Number(task.minutes) || 30, SNAP, 1440 - SNAP);
  const color = blockType(task.typeId).color;
  const ghost = h('div', { class: 'task-ghost', style: { '--c': color } }, task.title);
  const preview = h('div', { class: 'seg block preview', style: { '--c': color, left: '2px', width: 'calc(100% - 4px)' } },
    h('span', { class: 'seg-title' }, task.title), h('span', { class: 'seg-meta' }));
  document.body.append(ghost);
  let target = null; // { body, start }
  beginDrag();

  const moveGhost = (ev) => { ghost.style.left = `${ev.clientX + 12}px`; ghost.style.top = `${ev.clientY + 12}px`; };
  moveGhost(e);
  trackPointer(
    (ev) => {
      moveGhost(ev);
      const body = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.day-body');
      const left = target?.body;
      if (!body) {
        preview.remove();
        target = null;
        if (left) relayout(left, { key: 'preview', kind: 'block', date: '', start: 0, end: 0 }, preview);
        return;
      }
      const start = clamp(roundTo(minuteAt(body, ev.clientY) - 15, SNAP), range.start, range.end - SNAP); // may run past midnight
      if (preview.parentNode !== body) {
        body.append(preview);
        if (left && left !== body) relayout(left, { key: 'preview', kind: 'block', date: '', start: 0, end: 0 }, preview);
      }
      placeEl(preview, start, start + len);
      relayout(body, { key: 'preview', kind: 'block', date: body.dataset.date, start, end: start + len }, preview);
      target = { body, start };
    },
    (ev) => {
      endDrag();
      ghost.remove();
      preview.remove();
      if (ev.type === 'pointercancel' || !target) return;
      const id = uid();
      view.selectedId = id;
      view.selectedShiftId = null;
      update((st) => st.blocks.push({
        id, date: target.body.dataset.date, typeId: task.typeId, activityId: '', title: '', note: task.title,
        start: fromMin(target.start), end: endTime(target.start + len), taskId: task.id,
      }));
    }
  );
}

// The 📅 button on a task: put it on the calendar at its date and time (or, without a time,
// in the first free gap that day). If it's already planned, jump to it instead.
function placeTask(task) {
  const s = getState();
  const show = (blockId, date, startMin) => {
    view.weekStart = startOfWeek(parse(date));
    if (!visibleDays().some((d) => iso(d) === date)) view.dayStart = parse(date);
    view.selectedId = blockId;
    view.selectedShiftId = null;
    view.scrollToMin = startMin;
  };
  const planned = plannedBlock(s, task.id);
  if (planned) {
    show(planned.id, planned.date, toMin(planned.start));
    return renderWeek(rootEl);
  }
  if (!task.due) return;
  const len = clamp(Number(task.minutes) || 15, SNAP, 1440 - SNAP);
  let start = task.time ? toMin(task.time) : null;
  if (start == null) {
    const gap = freeGaps(s, daySegments(s, task.due)).find((g) => g.end - g.start >= len);
    start = gap ? gap.start : toMin(s.settings.freeStart);
  }
  const id = uid();
  show(id, task.due, start);
  update((st) => st.blocks.push({
    id, date: task.due, typeId: task.typeId, activityId: '', title: '', note: task.title,
    start: fromMin(start), end: endTime(start + len), taskId: task.id,
  }));
}

// "Left over" in the planning panel: move a task to the same weekday in the week on screen
// (not earlier than today) and put it on the calendar there.
function replanTask(task) {
  const s = getState();
  const old = plannedBlock(s, task.id);
  const ref = parse(old?.date || task.due || iso(today()));
  let due = iso(addDays(view.weekStart, (ref.getDay() + 6) % 7));
  if (due < iso(today())) due = iso(today());
  update((st) => {
    const t = st.tasks.find((x) => x.id === task.id);
    if (t) t.due = due;
    if (old) st.blocks = st.blocks.filter((b) => b.id !== old.id);
  }, { quiet: true });
  placeTask(getState().tasks.find((x) => x.id === task.id));
}

// How many times a category is planned in the week on screen (for weekly goals).
function weekCount(s, typeId) {
  const days = new Set(Array.from({ length: 7 }, (_, i) => iso(addDays(view.weekStart, i))));
  return [...days].flatMap((d) => blocksOn(s, d)).filter((b) => b.typeId === typeId).length;
}

function onBodyDown(e) {
  if (e.button !== 0) return;
  const body = e.currentTarget;
  const blockEl = e.target.closest('.seg.block');
  if (blockEl) return blockPointer(e, body, blockEl);
  const shiftEl = !view.tool && e.target.closest('.seg.shift');
  if (shiftEl) return shiftPointer(e, shiftEl);
  if (view.selectedId || view.selectedShiftId || view.addShiftDate || view.selectedAllDay) return selectBlock(null); // tap elsewhere closes the toolbar
  if (view.tool && view.tool !== 'erase') stampPointer(e, body);
}

window.addEventListener('pointerdown', (e) => {
  if (view.viewMenu && onScreen() && !e.target.closest('.view-menu-wrap')) {
    view.viewMenu = false;
    renderWeek(rootEl);
  }
});

window.addEventListener('keydown', (e) => {
  if (!onScreen() || document.querySelector('dialog[open]')) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (view.selectedAllDay && !typing && (e.key === 'Delete' || e.key === 'Backspace')) {
    removeAllDay(view.selectedAllDay);
    return;
  }
  if (view.selectedId && !typing && (e.key === 'Delete' || e.key === 'Backspace')) {
    const b = getBlock(getState(), view.selectedId);
    if (b) removeOccurrence(b);
    return;
  }
  if (e.key === 'Escape' && (view.selectedId || view.selectedShiftId || view.addShiftDate || view.selectedAllDay)) {
    selectBlock(null);
    return;
  }
  if (e.key === 'Escape' && (view.tool || (view.stampOpen && isDesk()))) {
    view.tool = null;
    if (isDesk()) view.stampOpen = false;
    view.activityId = null;
    renderWeek(rootEl);
  }
});

// Toolbar from a day's "+": tap a shift type to add it (with its usual location);
// the new shift is then selected, so location and times can be adjusted right away.
function addShiftToolbar(date, dayIndex) {
  const s = getState();
  const add = (t) => {
    const id = uid();
    view.addShiftDate = null;
    view.selectedShiftId = id;
    update((st) => st.shifts.push({ id, date, typeId: t.id, start: t.start, end: t.end, locationId: t.locationId || '' }));
  };
  return toolbarShell(toMin(s.settings.freeStart), dayIndex, '#475569',
    h('div', { class: 'tb-row' }, h('strong', {}, `Add a shift · ${fmtDay(parse(date))} ${fmtDayNum(parse(date))}`),
      berlinHoliday(date) ? h('span', { class: 'tag holiday' }, berlinHoliday(date)) : null),
    h('div', { class: 'tb-row' },
      s.shiftTypes.map((t) => h('button', {
        class: 'tb-chip shift-chip-btn', style: { '--c': locationColor(t.locationId) },
        title: t.locationId ? `Usually at ${locationName(t.locationId)}` : '',
        onclick: () => add(t),
      }, `${t.name} `, h('span', { class: 'muted' }, `${t.start}–${t.end}`)))),
    h('div', { class: 'tb-row' },
      h('button', {
        class: `tb-chip ${isHomeOffice(s, date) ? 'active' : ''}`, style: { '--c': '#b08d57' }, title: 'Mark this day as home office (the shift stays)',
        onclick: () => update((st) => toggleHomeOffice(st, date)),
      }, isHomeOffice(s, date) ? '🏠 Home office ✓' : '🏠 Home office'),
      isLandscape() ? h('button', { class: 'tb-chip', style: { '--c': '#64748b' }, onclick: () => { view.addShiftDate = null; addAllDay(date, date); } }, '+ All-day event') : null,
      isLandscape() && isDayOff(s, date) ? h('button', { class: 'tb-chip', style: { '--c': '#64748b' }, onclick: () => update((st) => { st.daysOff = st.daysOff.filter((x) => x !== date); st.vacation = st.vacation.filter((x) => x !== date); }) }, isVacation(s, date) ? '↺ Remove Urlaub' : '↺ Undo day off') : null),
    h('div', { class: 'tb-row tb-actions' },
      h('span', { class: 'muted' }, 'You can change location and times afterwards.'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'tb-btn', title: 'Close (Esc)', onclick: () => openAddShift(null) }, '✕'))
  );
}

// ----- all-day & multi-day events -----
// A strip under the day headers. Tap an empty spot (or drag across days) to add one;
// tap a bar to edit its name, category and dates.

const allDayColor = (e) => (e.typeId ? blockType(e.typeId).color : '#64748b');
const removeAllDay = (id) => {
  view.selectedAllDay = null;
  const e = getState().allDay.find((x) => x.id === id);
  if (e) removeWithUndo(`Deleted ${e.title || 'Untitled'}`, (st) => (st.allDay = st.allDay.filter((x) => x.id !== id)));
};
const editAllDay = (id, fn) => update((st) => { const e = st.allDay.find((x) => x.id === id); if (e) fn(e); });

function addAllDay(start, end) {
  const id = uid();
  view.selectedAllDay = id;
  view.focusAllDay = true;
  update((st) => st.allDay.push({ id, title: '', start, end, typeId: '' }));
}

function allDayPointer(e) {
  if (e.button !== 0) return;
  const strip = e.currentTarget;
  const bar = e.target.closest('.ad-bar');
  if (bar) {
    e.stopPropagation();
    const id = bar.dataset.adId;
    view.selectedAllDay = view.selectedAllDay === id ? null : id;
    view.selectedId = null; view.selectedShiftId = null; view.addShiftDate = null;
    return renderWeek(rootEl);
  }
  const hit = e.target.closest('.ad-hit');
  if (!hit) return;
  if (view.selectedAllDay || view.selectedId || view.selectedShiftId) return selectBlock(null);
  e.preventDefault();
  const a = hit.dataset.date;
  let b = a;
  const mark = () => strip.querySelectorAll('.ad-hit').forEach((el) => {
    const d = el.dataset.date;
    el.classList.toggle('sel', d >= (a < b ? a : b) && d <= (a < b ? b : a));
  });
  mark();
  trackPointer(
    (ev) => {
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.ad-hit');
      if (over && over.dataset.date !== b) { b = over.dataset.date; mark(); }
    },
    (ev) => {
      if (ev.type === 'pointercancel') return renderWeek(rootEl);
      addAllDay(a < b ? a : b, a < b ? b : a);
    }
  );
}

function allDayToolbar(ev, startIndex, n = 7) {
  const s = getState();
  const shiftDate = (key, n) => editAllDay(ev.id, (x) => {
    x[key] = iso(addDays(parse(x[key]), n));
    if (x.end < x.start) { if (key === 'start') x.end = x.start; else x.start = x.end; }
  });
  const dateCtl = (label, key) => h('div', { class: 'tb-time' },
    h('span', { class: 'tb-label' }, label),
    h('button', { class: 'tb-btn', title: 'One day earlier', onclick: () => shiftDate(key, -1) }, '‹'),
    h('span', { class: 'tb-value' }, `${fmtDay(parse(ev[key]))} ${fmtDayNum(parse(ev[key]))}`),
    h('button', { class: 'tb-btn', title: 'One day later', onclick: () => shiftDate(key, 1) }, '›'));
  const days = Math.round((parse(ev.end) - parse(ev.start)) / 86400000) + 1;
  return h('div', {
    class: `block-toolbar ad-toolbar ${startIndex < n / 2 ? 'from-left' : 'from-right'}`,
    style: { '--c': allDayColor(ev), ...(startIndex < n / 2 ? { left: `calc(${(startIndex / n) * 100}% + 4px)` } : { right: '4px' }) },
    onpointerdown: (e) => e.stopPropagation(),
  },
    h('div', { class: 'tb-row' }, h('span', { class: 'tb-label' }, 'Name'),
      h('input', {
        class: 'tb-note ad-name', type: 'text', value: ev.title, maxlength: 60, placeholder: 'e.g. Urlaub, Kongress, Mum’s birthday',
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') e.target.blur(); },
        onchange: (e) => editAllDay(ev.id, (x) => (x.title = e.target.value.trim())),
      })),
    h('div', { class: 'tb-row tb-cats' },
      [{ id: '', name: 'No category', color: '#64748b' }, ...s.blockTypes].map((t) => h('button', {
        class: `tb-cat ${(ev.typeId || '') === t.id ? 'active' : ''}`, style: { '--c': t.color },
        onclick: () => editAllDay(ev.id, (x) => (x.typeId = t.id)),
      }, t.name))),
    h('div', { class: 'tb-row' }, dateCtl('From', 'start'), dateCtl('To', 'end'), h('span', { class: 'muted small' }, days > 1 ? `${days} days` : '1 day')),
    h('div', { class: 'tb-row tb-actions' },
      h('span', { class: 'muted small' }, 'All-day events don’t take away free time.'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'tb-btn wide danger', onclick: () => removeAllDay(ev.id) }, 'Delete'),
      h('button', { class: 'tb-btn', title: 'Close (Esc)', onclick: () => selectBlock(null) }, '✕'))
  );
}

// Tasks due on a day that aren't done and aren't on the calendar yet: shown as reminders.
export function dueReminders(s, ds) {
  return s.tasks.filter((t) => !t.done && t.due === ds && !s.blocks.some((b) => b.taskId === t.id))
    .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
}

// Sideways phone: no empty row, and no strip at all without events (the day's + adds one there).
// keep: always draw it, so the swipe preview lines up.
function allDayStrip(s, days, keep = false) {
  const keys = days.map(iso);
  const first = keys[0];
  const last = keys[keys.length - 1];
  const n = keys.length;
  const evs = s.allDay.filter((e) => e.end >= first && e.start <= last)
    .sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end));
  const laneEnds = [];
  const placed = evs.map((e) => {
    const a = keys.indexOf(e.start < first ? first : e.start);
    const b = keys.indexOf(e.end > last ? last : e.end);
    let lane = laneEnds.findIndex((end) => end < a);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(-1); }
    laneEnds[lane] = b;
    return { e, a, b, lane };
  });
  if (isLandscape() && !evs.length && !keep) return null;
  const rows = isLandscape() ? Math.max(1, laneEnds.length) : laneEnds.length + 1; // one empty row to add another
  const selected = placed.find((p) => p.e.id === view.selectedAllDay);
  return h('div', { class: 'allday', style: { gridTemplateRows: `repeat(${rows}, 22px)`, gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }, onpointerdown: allDayPointer },
    keys.map((k, i) => h('div', { class: 'ad-hit', dataset: { date: k }, title: 'Tap or drag across days to add an all-day event', style: { gridColumn: `${i + 1}`, gridRow: `1 / span ${rows}` } })),
    placed.map(({ e, a, b, lane }) => h('div', {
      class: `ad-bar ${view.selectedAllDay === e.id ? 'selected' : ''} ${e.start < first ? 'cont-l' : ''} ${e.end > last ? 'cont-r' : ''}`,
      dataset: { adId: e.id },
      style: { gridColumn: `${a + 1} / ${b + 2}`, gridRow: `${lane + 1}`, '--c': allDayColor(e) },
      title: `${e.title || 'Untitled'} · ${e.start === e.end ? fmtDayNum(parse(e.start)) : `${fmtDayNum(parse(e.start))} – ${fmtDayNum(parse(e.end))}`}`,
    }, e.start < first ? '‹ ' : '', e.title || 'Untitled', e.end > last ? ' ›' : '')),
    selected ? allDayToolbar(selected.e, selected.a, n) : null
  );
}

// ----- rendering -----

function segmentEl(seg) {
  const el = segmentInner(seg);
  if (!el) return null;
  el.classList.toggle('tall', parseFloat(el.style.height) >= GRAB_MIN);
  putSeg(el, seg);
  return el;
}
function segmentInner(seg) {
  if (seg.end <= range.start || seg.start >= range.end) return null; // entirely in hidden hours
  if (seg.start < range.start) seg = { ...seg, start: range.start, continued: true };
  if (seg.end > range.end) seg = { ...seg, end: range.end, continues: true };
  const top = yFor(seg.start);
  const height = Math.max(pxFor(seg.end - seg.start), minSegPx());
  const pos = { top: `${top}px`, height: `${height}px` };

  if (seg.kind === 'shift') {
    const x = seg.item;
    const t = shiftType(x.typeId);
    const loc = locationName(x.locationId);
    const shiftId = x.auto ? `auto-${x.date}` : x.id;
    return h('div', {
      class: `seg shift ${seg.continued ? 'continued' : ''} ${seg.continues ? 'continues' : ''} ${view.selectedShiftId === shiftId ? 'selected' : ''}`,
      dataset: { shiftId },
      style: { ...pos, background: shiftColor(x), '--c': shiftColor(x) },
      title: `${t.name} ${x.start}–${x.end}${loc ? ' · ' + loc : ''}`,
    },
      seg.continued ? null : h('div', { class: 'resize-top', title: 'Drag to change the start' }),
      h('span', { class: 'seg-title' }, seg.continued ? `↳ ${t.name}` : t.name, x.auto ? h('span', { class: 'auto-mark', title: 'Added automatically' }, ' · auto') : null,
        x.reminders?.length && !seg.continued ? h('span', { class: 'rep-mark', title: remTitle(x) }, ' 🔔') : null),
      h('span', { class: 'seg-meta' }, `${x.start}–${x.end}`),
      loc ? h('span', { class: 'seg-meta' }, `📍 ${loc}`) : null,
      seg.continued || seg.continues ? null : h('div', { class: 'resize', title: 'Drag to change the end' })
    );
  }

  const b = seg.item;
  const t = blockType(b.typeId);
  const task = b.taskId ? getState().tasks.find((x) => x.id === b.taskId) : null;
  const parts = `${seg.continued ? 'continued' : ''} ${seg.continues ? 'continues' : ''}`; // runs past midnight
  const short = seg.end - seg.start <= 30; // too short for two lines: one compact line instead
  if (short) {
    return h('div', {
      class: `seg block short ${parts} ${view.selectedId === b.id ? 'selected' : ''} ${task?.done ? 'task-done' : ''}`,
      dataset: { blockId: b.id },
      style: { ...pos, '--c': t.color },
      title: blockTitle(b, t),
    },
      seg.continued ? null : h('div', { class: 'resize-top' }),
      h('span', { class: 'seg-title' }, h('span', { class: 'seg-time' }, seg.continued ? '↳' : b.start), ' ', task ? (task.done ? '✓ ' : '☐ ') : '', blockLabel(b)),
      seg.continued || seg.continues ? null : h('div', { class: 'resize' })
    );
  }
  return h('div', {
    class: `seg block ${parts} ${view.selectedId === b.id ? 'selected' : ''} ${task?.done ? 'task-done' : ''}`,
    dataset: { blockId: b.id },
    style: { ...pos, '--c': t.color },
    title: blockTitle(b, t),
  },
    seg.continued ? null : h('div', { class: 'resize-top', title: 'Drag to change the start' }),
    h('span', { class: 'seg-title' }, seg.continued ? '↳ ' : '', task ? (task.done ? '✓ ' : '☐ ') : '', blockLabel(b),
      isRepeating(b) ? h('span', { class: 'rep-mark', title: 'Repeats' }, ' ↻') : null,
      b.reminders?.length ? h('span', { class: 'rep-mark', title: remTitle(b) }, ' 🔔') : null,
      b.info ? h('span', { class: 'rep-mark', title: b.info }, ' 📝') : null),
    h('span', { class: 'seg-meta' }, `${b.start}–${b.end}`),
    b.place ? h('span', { class: 'seg-meta seg-place' }, `📍 ${placeLabel(b.place)}`) : null,
    b.note && !task ? h('span', { class: 'seg-meta' }, activityName(b)) : null,
    seg.continued || seg.continues ? null : h('div', { class: 'resize', title: 'Drag to change the end' })
  );
}

const remTitle = (x) => `Reminders: ${x.reminders.map(remLabel).join(', ')}`;

// Hover text for an event: name, time, and location / notes when there are any.
const blockTitle = (b, t) => [`${t.name}: ${blockLabel(b)} ${b.start}–${b.end}`, b.place && `📍 ${placeLabel(b.place)}`, b.info].filter(Boolean).join('\n');

// Location → Google Maps: a pasted Maps link opens as it is, anything else becomes a Maps search
// (on Android this opens the Maps app).
const isLink = (v) => /^https?:\/\//i.test(v);
export const mapsUrl = (place) => (isLink(place) ? place : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`);
const placeLabel = (place) => (isLink(place) ? 'Maps link' : place);

function gapEl(gap) {
  const dur = gap.end - gap.start;
  if (dur < 45) return null;
  return h('div', { class: 'seg free', style: { top: `${yFor(Math.max(gap.start, range.start))}px`, height: `${pxFor(Math.min(gap.end, range.end) - Math.max(gap.start, range.start))}px` } },
    h('span', { class: 'free-label' }, `${fmtDur(dur)} free`));
}

// ----- edit toolbar for the selected block -----

// Length chips: one tap sets how long the event is (it keeps its start).
const LENGTHS = [[15, '15m'], [30, '30m'], [45, '45m'], [60, '1h'], [90, '1½h'], [120, '2h'], [180, '3h'], [240, '4h']];
const REPEATS = [['day', 'Daily'], ['week', 'Weekly'], ['2weeks', '2 weeks'], ['month', 'Monthly'], ['year', 'Yearly']];

// tail: only the part after midnight is on screen, so the panel goes there.
function blockToolbar(b, dayIndex, tail = false) {
  const s = getState();
  const linkedTask = b.taskId ? s.tasks.find((x) => x.id === b.taskId) : null;
  const cat = blockType(b.typeId);
  const st = toMin(b.start);
  const en = endMin(b);
  const nudge = (which, d) => editBlock(b.id, (x) => {
    if (which === 'start') x.start = fromMin(clamp(st + d, Math.max(0, en - 1440 + SNAP), Math.min(en, 1440) - SNAP));
    else x.end = endTime(clamp(en + d, st + SNAP, st + 1440 - SNAP));
  });
  const duplicate = (days) => {
    const id = uid();
    if (days === 1) view.selectedId = id; // the copy is visible this week, so select it
    const { repeat, skip, seriesId, ...single } = b; // a copy is a one-off event
    update((state) => state.blocks.push({ ...single, id, date: iso(addDays(parse(b.date), days)) }));
  };
  const series = s.blocks.find((x) => x.id === seriesIdOf(b.id));
  const every = series?.repeat?.every || '';
  const setRepeat = (v) => (!v && b.seriesId ? stopRepeatHere() : editBlock(b.id, (x) => {
    if (!v) { delete x.repeat; delete x.skip; } else x.repeat = { every: v, until: x.repeat?.until || '' };
  }));
  // Switched off from a later date: earlier dates stay, this one becomes a single event, later ones go.
  const stopRepeatHere = () => update((st) => {
    const x = st.blocks.find((y) => y.id === b.seriesId);
    x.repeat.until = iso(addDays(parse(b.date), -1));
    const { repeat, skip, seriesId, icsUid, ...single } = b;
    view.selectedId = uid();
    st.blocks.push({ ...single, id: view.selectedId });
  });
  const timeCtl = (label, which, value) =>
    h('div', { class: 'tb-time' },
      label ? h('span', { class: 'tb-label' }, label) : null,
      h('button', { class: 'tb-btn', title: `${SNAP} min earlier`, onclick: () => nudge(which, -SNAP) }, '−'),
      h('span', { class: 'tb-value' }, endTime(value)),
      h('button', { class: 'tb-btn', title: `${SNAP} min later`, onclick: () => nudge(which, SNAP) }, '+'));
  // Rename: typing a name stores it on the block; clearing it goes back to the activity name.
  const name = h('input', {
    class: 'tb-note', type: 'text', placeholder: activityName(b), value: blockLabel(b), maxlength: 60, 'aria-label': 'Name',
    onfocus: (e) => e.target.select(),
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { e.target.value = blockLabel(b); e.target.blur(); } },
    onchange: (e) => editBlock(b.id, (x) => {
      const v = e.target.value.trim();
      x.note = v === activityName(x) ? '' : v;
    }),
  });

  return toolbarShell(tail ? 0 : st, dayIndex, cat.color,
    h('div', { class: 'tb-row tb-cats' },
      s.blockTypes.map((t) => h('button', {
        class: `tb-cat ${t.id === b.typeId ? 'active' : ''}`, style: { '--c': t.color }, title: t.name,
        onclick: () => editBlock(b.id, (x) => { if (x.typeId !== t.id) Object.assign(x, { typeId: t.id, activityId: '', title: '' }); }),
      }, t.name))),
    cat.activities.length ? h('div', { class: 'tb-row' },
      cat.activities.map((a) => h('button', {
        class: `tb-chip ${a.id === b.activityId ? 'active' : ''}`,
        onclick: () => editBlock(b.id, (x) => Object.assign(x, { activityId: a.id, title: a.name })),
      }, a.name))) : null,
    h('div', { class: 'tb-row' }, h('span', { class: 'tb-label' }, 'Name'), name,
      reminderButton(b.reminders, (list) => editBlock(b.id, (x) => (x.reminders = list)))),
    // Location and notes: hidden behind one small link until used.
    b.place || b.info || view.moreFor === seriesIdOf(b.id)
      ? [h('div', { class: 'tb-row' }, h('span', { class: 'tb-label' }, '📍'),
          h('input', {
            class: 'tb-note tb-place', type: 'text', value: b.place || '', maxlength: 500, placeholder: 'Address, place or Maps link', 'aria-label': 'Location',
            onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
            // keep the Maps button in step while typing
            oninput: (e) => { const a = e.target.parentNode.querySelector('.tb-map'); const v = e.target.value.trim(); a.hidden = !v; a.href = v ? mapsUrl(v) : '#'; },
            onchange: (e) => editBlock(b.id, (x) => { x.place = e.target.value.trim(); if (!x.place) delete x.place; if (!x.place && !x.info) view.moreFor = null; }),
          }),
          h('a', { class: 'tb-btn tb-map', href: b.place ? mapsUrl(b.place) : '#', hidden: !b.place, target: '_blank', rel: 'noopener', title: 'Open in Google Maps' }, 'Maps ↗')),
        h('div', { class: 'tb-row' }, h('span', { class: 'tb-label' }, '📝'),
          h('textarea', {
            class: 'tb-note tb-info', rows: 2, maxlength: 500, placeholder: 'Notes, address, what to bring…', 'aria-label': 'Notes',
            onchange: (e) => editBlock(b.id, (x) => { x.info = e.target.value.trim(); if (!x.info) delete x.info; if (!x.place && !x.info) view.moreFor = null; }),
          }, b.info || ''))]
      : h('div', { class: 'tb-row' },
        h('button', { class: 'link-btn tb-more', onclick: () => { view.moreFor = seriesIdOf(b.id); view.focusPlace = true; renderWeek(rootEl); } }, '+ Location & notes')),
    linkedTask ? h('div', { class: 'tb-row tb-task' },
      h('span', { class: 'tb-label' }, 'Task'),
      h('span', { class: 'tb-task-title' }, linkedTask.title),
      h('button', { class: `tb-btn wide ${linkedTask.done ? 'on' : ''}`, onclick: () => setTaskDone(linkedTask.id, !linkedTask.done) },
        linkedTask.done ? '✓ Done' : 'Mark done')) : null,
    // One line: Start, End, then the Repeat switch.
    h('div', { class: 'tb-row tb-time-row' },
      timeCtl('Start', 'start', st), timeCtl('End', 'end', en),
      linkedTask ? null : h('button', { class: 'tb-switch', role: 'switch', 'aria-checked': String(!!every), title: every ? 'Repeats · tap to stop repeating from this date on' : 'Repeat this event', onclick: () => setRepeat(every ? '' : 'week') },
        h('span', { class: `switch ${every ? 'on' : ''}` }), '↻')),
    h('div', { class: 'tb-row tb-lengths' },
      h('span', { class: 'tb-label' }, 'Length'),
      LENGTHS.map(([m, label]) => h('button', {
        class: `tb-chip ${en - st === m ? 'active' : ''}`, title: `Make it ${label} long`,
        onclick: () => editBlock(b.id, (x) => (x.end = endTime(st + m))),
      }, label))),
    every ? h('div', { class: 'tb-row tb-repeat' },
      REPEATS.map(([v, label]) => h('button', { class: `tb-chip ${every === v ? 'active' : ''}`, onclick: () => setRepeat(v) }, label)),
      h('label', { class: 'tb-until' }, 'until',
        h('input', { type: 'date', value: series.repeat.until || '', min: series.date,
          onchange: (e) => editBlock(b.id, (x) => (x.repeat.until = e.target.value)) }))) : null,
    every ? h('div', { class: 'tb-row muted small' }, 'Changes apply to every repeat · drag to move just this one') : null,
    h('div', { class: 'tb-row tb-actions' },
      every ? null : h('button', { class: 'tb-btn wide', title: 'Copy to the next day', onclick: () => duplicate(1) }, '⧉ +1 day'),
      every ? null : h('button', { class: 'tb-btn wide', title: 'Copy to the same day next week', onclick: () => duplicate(7) }, '⧉ +1 week'),
      h('span', { class: 'spacer' }),
      every
        ? [h('button', { class: 'tb-btn wide danger', title: 'Delete only this date (or press Delete)', onclick: () => removeOccurrence(b) }, 'Delete this one'),
           h('button', { class: 'tb-btn wide danger', title: 'Delete the whole series', onclick: () => removeSeries(b) }, 'Delete all')]
        : h('button', { class: 'tb-btn wide danger', title: 'Delete (or press Delete)', onclick: () => removeOccurrence(b) }, 'Delete'),
      h('button', { class: 'tb-btn', title: 'Close (Esc)', onclick: () => selectBlock(null) }, '✕'))
  );
}

// Floating panel next to the selected item (docked at the bottom on narrow screens).
// Opens on the side with more room: right of Mon–Thu, left of Fri–Sun.
function toolbarShell(top, dayIndex, color, ...rows) {
  return h('div', {
    class: `block-toolbar ${dayIndex <= 3 ? 'right' : 'left'}`,
    style: { top: `${yFor(clamp(top, range.start, range.end - 120))}px`, '--c': color },
    onpointerdown: (e) => e.stopPropagation(),
  }, ...rows);
}

const timeButtons = (label, value, onNudge) =>
  h('div', { class: 'tb-time' },
    h('span', { class: 'tb-label' }, label),
    h('button', { class: 'tb-btn', title: `${SNAP} min earlier`, onclick: () => onNudge(-SNAP) }, '−'),
    h('span', { class: 'tb-value' }, fromMin(value % 1440)),
    h('button', { class: 'tb-btn', title: `${SNAP} min later`, onclick: () => onNudge(SNAP) }, '+'));

// ----- edit toolbar for the selected shift -----

function shiftToolbar(x, dayIndex, tail = false) {
  const s = getState();
  const t = shiftType(x.typeId);
  let remShift = x; // the reminder window stays open, and a normal day is stored at its first change
  const st = toMin(x.start);
  const en = endMin(x); // night shifts end the next day
  const nudgeStart = (d) => editShift(x, (y) => (y.start = fromMin(clamp(st + d, 0, Math.min(en, 1440) - SNAP))));
  const nudgeEnd = (d) => editShift(x, (y) => (y.end = endTime(clamp(en + d, st + SNAP, st + 1440))));

  return toolbarShell(tail ? 0 : st, dayIndex, shiftColor(x),
    x.auto ? h('div', { class: 'tb-row muted' }, 'Added automatically. Changes apply to this day only.') : null,
    h('div', { class: 'tb-row' },
      s.shiftTypes.map((type) => h('button', {
        class: `tb-chip shift-chip-btn ${type.id === x.typeId ? 'active' : ''}`, style: { '--c': shiftColor(x) },
        title: `${type.start}–${type.end}`,
        // Switching type takes over that type's usual times.
        onclick: () => editShift(x, (y) => Object.assign(y, { typeId: type.id, start: type.start, end: type.end })),
      }, type.name))),
    h('div', { class: 'tb-row' },
      h('span', { class: 'tb-label' }, '📍'),
      [{ id: '', name: 'None' }, ...s.locations].map((l) => h('button', {
        class: `tb-chip shift-chip-btn ${(x.locationId || '') === l.id ? 'active' : ''}`, style: { '--c': l.color || '#9aa5b5' },
        onclick: () => editShift(x, (y) => (y.locationId = l.id)),
      }, l.name))),
    h('div', { class: 'tb-row' }, timeButtons('Start', st, nudgeStart), timeButtons('End', en, nudgeEnd),
      reminderButton(x.reminders, (list) => { remShift = editShift(remShift, (y) => (y.reminders = list)); })),
    h('div', { class: 'tb-row tb-actions' },
      h('span', { class: 'spacer' }),
      x.auto ? h('button', { class: 'tb-btn wide', title: 'Take this day as vacation', onclick: () => { view.selectedShiftId = null; update((st) => { if (!st.vacation.includes(x.date)) st.vacation.push(x.date); }); } }, '🌴 Urlaub') : null,
      h('button', { class: 'tb-btn wide danger', onclick: () => removeShift(x) }, x.auto ? 'Mark day off' : 'Delete'),
      h('button', { class: 'tb-btn', title: 'Close (Esc)', onclick: () => selectShift(null) }, '✕'))
  );
}

// Category buttons (go in the toolbar row) and, while a category is picked, its activities.
function stampControls(root) {
  const s = getState();
  const pick = (id) => {
    view.tool = view.tool === id && !view.activityId ? null : id;
    view.activityId = null;
    renderWeek(root);
  };
  const pickActivity = (id) => { view.activityId = view.activityId === id ? null : id; renderWeek(root); };
  const cat = view.tool && view.tool !== 'erase' ? blockType(view.tool) : null;
  const activity = cat ? currentActivity() : null;

  const cats = h('div', { class: 'stampbar', title: 'Pick a category, then tap or drag on the week' },
    isDesk() ? null : h('span', { class: 'stamp-label' }, 'Plan'),
    s.blockTypes.map((t) =>
      h('button', { class: `pal-btn small ${view.tool === t.id ? 'active' : ''}`, style: { '--c': t.color }, onclick: () => pick(t.id),
        title: t.goal ? `${t.name}: ${weekCount(s, t.id)} of ${t.goal} this week` : undefined },
        h('span', { class: 'swatch' }), t.name,
        t.goal ? h('span', { class: `goal-count ${weekCount(s, t.id) >= t.goal ? 'met' : ''}` },
          weekCount(s, t.id) >= t.goal ? `✓ ${weekCount(s, t.id)}/${t.goal}` : `${weekCount(s, t.id)}/${t.goal}`) : null)),
    h('button', { class: `pal-btn small eraser ${view.tool === 'erase' ? 'active' : ''}`, title: 'Erase: tap blocks to remove them', onclick: () => pick('erase') }, '⌫'));

  // Only shown while stamping; the hint is one short line at the end of it.
  const tap = isDesk() ? 'Click' : 'Tap';
  const hint = view.tool === 'erase'
    ? `${tap} a block to remove it · Esc to stop`
    : activity ? `${tap} = ${fmtDur(activity.minutes)} · drag = any length · Esc to stop` : `${tap} = 1h · drag = any length · Esc to stop`;
  const sub = view.tool
    ? h('div', { class: 'activitybar', style: { '--c': cat?.color || '#94a3b8' } },
      cat ? cat.activities.map((a) =>
        h('button', { class: `act-btn ${view.activityId === a.id ? 'active' : ''}`, onclick: () => pickActivity(a.id) },
          a.name, h('span', { class: 'act-len' }, fmtDur(Number(a.minutes) || 0)))) : null,
      cat ? h('a', { class: 'act-edit', href: '#settings', onclick: () => openSettingsTab('categories'), title: 'Add or change activities and their standard length' }, cat.activities.length ? 'Edit…' : '+ Add activities in Settings') : null,
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted small' }, hint))
    : null;
  return { cats, sub };
}

// Jump to the week containing a date (used by the Month view).
export function showWeekOf(dateStr) {
  if (isPhone()) return openDay(dateStr);
  view.weekStart = startOfWeek(parse(dateStr));
  view.scrolled = false;
  location.hash = '#week';
}
// Open the Day tab on a date (from Month, the week bars, or a task).
export function openDay(dateStr, tab = 'day') {
  view.dayStart = parse(dateStr);
  view.weekStart = startOfWeek(view.dayStart);
  view.scrolled = false;
  location.hash = `#${tab}`;
}
// Opens Week with one shift or event selected (used by the Overview). date: the day it was clicked on.
export function openItem(kind, id, date, min) {
  view.weekStart = startOfWeek(parse(date));
  view.selectedShiftId = kind === 'shift' ? id : null;
  view.selectedId = kind === 'shift' ? null : id;
  view.addShiftDate = null;
  view.selectedAllDay = null;
  view.scrollToMin = min;
  location.hash = '#week';
}
// Tasks tab: put a task on the calendar and show it in the Day tab.
export function placeTaskAndOpen(task) {
  if (!task.due && !plannedBlock(getState(), task.id)) return;
  mode = 'day';
  rootEl = document.getElementById('view');
  placeTask(task);
  location.hash = '#day';
}
export function renderWeekView(root) { mode = 'week'; renderWeek(root); }
// Night hours on/off: "24h" (on) shows the whole day, off shows only your useful hours.
export function hoursToggle(s, before) {
  return h('button', {
    class: `btn hours-btn ${s.settings.hideNight ? '' : 'on'}`, 'aria-pressed': String(!s.settings.hideNight),
    title: s.settings.hideNight ? `Showing ${s.settings.freeStart}–${s.settings.freeEnd} · tap to show all 24 hours` : 'Showing all 24 hours · tap to hide the night',
    onclick: () => { before?.(); update((st) => (st.settings.hideNight = !st.settings.hideNight)); },
  }, '24h');
}

export function renderDay(root) { mode = 'day'; renderWeek(root); }

function renderWeek(root) {
  if (dragActive) { renderPending = true; return; } // redrawn once the drag ends
  rootEl = root;
  const s = getState();
  const prevPx = PX_PER_HOUR;
  PX_PER_HOUR = DENSITY[s.settings.density] || DENSITY.normal;
  if (isLandscape()) PX_PER_HOUR = Math.min(PX_PER_HOUR, 36); // sideways phone: more hours on screen
  SNAP = [5, 15, 30].includes(Number(s.settings.snap)) ? Number(s.settings.snap) : 15;
  if (prevPx !== PX_PER_HOUR) view.scrolled = false; // re-centre after a density change
  if (view.tool && view.tool !== 'erase' && !s.blockTypes.some((t) => t.id === view.tool)) view.tool = null;
  if (view.activityId && !currentActivity()) view.activityId = null;
  const selected = getBlock(s, view.selectedId);
  if (!selected) view.selectedId = null;
  const selectedShift = findShift(s, view.selectedShiftId);
  if (!selectedShift) view.selectedShiftId = null;
  if (mode === 'day') view.weekStart = startOfWeek(view.dayStart);
  const ws = view.weekStart;
  const days = visibleDays();
  const phone = isPhone();
  const land = isLandscape();
  const desk = isDesk();
  const now = iso(today());

  range = { start: 0, end: 1440 };
  if (s.settings.hideNight) {
    // Free-time window, widened to the hour around any event planned outside it this week.
    const dayKeys = new Set(days.map(iso));
    let a = toMin(s.settings.freeStart);
    let b = toMin(s.settings.freeEnd) || 1440;
    for (const x of [...dayKeys].flatMap((d) => blocksOn(s, d))) {
      a = Math.min(a, toMin(x.start));
      b = Math.max(b, Math.min(endMin(x), 1440)); // a part after midnight doesn't bring the night back
    }
    range = { start: Math.floor(a / 60) * 60, end: Math.min(1440, Math.ceil(b / 60) * 60) };
  }

  const stamp = stampControls(root);
  // Display options live in their own small menu, apart from the category buttons.
  const switchRow = (label, detail, on, onclick) =>
    h('button', { class: 'menu-switch', role: 'switch', 'aria-checked': String(on), onclick },
      h('span', { class: 'menu-switch-text' }, label, h('span', { class: 'muted small' }, detail)),
      h('span', { class: `switch ${on ? 'on' : ''}` }));
  const viewMenu = h('div', { class: 'view-menu-wrap' },
    h('button', { class: `btn view-menu-btn ${view.viewMenu ? 'open' : ''}`, onclick: () => { view.viewMenu = !view.viewMenu; renderWeek(root); } }, 'View ▾'),
    view.viewMenu ? h('div', { class: 'view-menu' },
      desk ? switchRow('Night hours', s.settings.hideNight ? `Now ${s.settings.freeStart}–${s.settings.freeEnd}` : 'All 24 hours', !s.settings.hideNight,
        () => { view.scrolled = false; update((st) => (st.settings.hideNight = !st.settings.hideNight)); }) : null,
      switchRow('Free time labels', 'Hours free in each gap', s.settings.showFree !== false, () => update((st) => (st.settings.showFree = st.settings.showFree === false)))
    ) : null);
  const step = (n) => { if (mode === 'day') view.dayStart = addDays(view.dayStart, n * dayCount()); else view.weekStart = addDays(ws, n * 7); renderWeek(root); };
  const goToday = () => { view.dayStart = today(); view.weekStart = startOfWeek(today()); view.scrolled = false; renderWeek(root); };
  // + Add: the categories open in a second row (Mac and desktop, and the sideways phone).
  const adding = view.stampOpen || view.tool;
  const toggleAdd = () => { view.stampOpen = !adding; if (adding) { view.tool = null; view.activityId = null; } renderWeek(root); };
  const addBtn = desk ? h('button', { class: `btn add-toggle ${adding ? 'primary' : ''}`, 'aria-expanded': String(!!adding), title: adding ? 'Stop adding (Esc)' : 'Add events: pick a category, then click or drag on the week', onclick: toggleAdd },
    adding ? '✕ Done' : '+ Add') : null;
  const first = days[0];
  const last = days[days.length - 1];
  const dayTitle = days.length === 1
    ? `${fmtDay(first)} ${fmtDayNum(first)}`
    : first.getMonth() === last.getMonth() ? `${first.getDate()}–${fmtDayNum(last)}` : `${fmtDayNum(first)} – ${fmtDayNum(last)}`;
  const dayToolbar = h('div', { class: 'toolbar day-toolbar' },
    h('button', { class: 'btn', title: 'Earlier', onclick: () => step(-1) }, '‹'),
    h('h2', { class: 'toolbar-title' }, dayTitle),
    h('button', { class: 'btn', title: 'Later', onclick: () => step(1) }, '›'),
    h('span', { class: 'spacer' }),
    addBtn,
    hoursToggle(s, () => { view.scrolled = false; }),
    h('button', { class: 'btn', onclick: goToday }, 'Today'),
    h('div', { class: 'seg-toggle', role: 'group', 'aria-label': 'Days shown' },
      [1, 3].map((n) => h('button', { class: dayCount() === n ? 'on' : '', onclick: () => update((st) => (st.settings.dayCount = n)) }, String(n)))),
    phone || desk ? null : stamp.cats);
  // Phone turned sideways: one short row. Adding events opens from ✎; the rest sits in the ⋯ menu.
  const landToolbar = () => h('div', { class: 'toolbar land-toolbar' },
    h('button', { class: 'btn', title: 'Earlier', onclick: () => step(-1) }, '‹'),
    h('h2', { class: 'toolbar-title' }, mode === 'day' ? dayTitle : fmtWeekRange(ws)),
    h('button', { class: 'btn', title: 'Later', onclick: () => step(1) }, '›'),
    h('button', { class: 'btn', onclick: goToday }, 'Today'),
    h('span', { class: 'land-free muted small' }), // filled in once the free time is known
    h('span', { class: 'spacer' }),
    mode === 'day' ? h('div', { class: 'seg-toggle', role: 'group', 'aria-label': 'Days shown' },
      [1, 3, 5].map((n) => h('button', { class: dayCount() === n ? 'on' : '', onclick: () => update((st) => (st.settings.dayCount = n)) }, String(n)))) : null,
    h('button', {
      class: `btn ${adding ? 'primary' : ''}`, title: 'Add events: pick a category, then tap the week', onclick: toggleAdd,
    }, adding ? '✕' : '✎ Add'),
    hoursToggle(s, () => { view.scrolled = false; }),
    h('div', { class: 'view-menu-wrap' },
      h('button', { class: `btn ${view.viewMenu ? 'open' : ''}`, title: 'More', 'aria-label': 'More', onclick: () => { view.viewMenu = !view.viewMenu; renderWeek(root); } }, '⋯'),
      view.viewMenu ? h('div', { class: 'view-menu' },
        mode === 'week' ? switchRow('Plan', 'Goals, free time and tasks', !!s.settings.showPlan,
          () => update((st) => { st.settings.showPlan = !st.settings.showPlan; if (st.settings.showPlan) st.settings.showTasks = false; })) : null,
        mode === 'week' ? switchRow('Tasks', `${s.tasks.filter((t) => !t.done).length} open`, !!s.settings.showTasks,
          () => update((st) => { st.settings.showTasks = !st.settings.showTasks; if (st.settings.showTasks) st.settings.showPlan = false; })) : null,
        switchRow('Free time labels', 'Hours free in each gap', s.settings.showFree !== false, () => update((st) => (st.settings.showFree = st.settings.showFree === false)))
      ) : null));
  const toolbar = land ? landToolbar() : mode === 'day' ? dayToolbar : h('div', { class: 'toolbar' },
    h('button', { class: 'btn', onclick: () => step(-1) }, '‹'),
    h('button', { class: 'btn', onclick: goToday }, 'Today'),
    h('button', { class: 'btn', onclick: () => step(1) }, '›'),
    h('h2', { class: 'toolbar-title' }, fmtWeekRange(ws), h('span', { class: 'muted small' }, ` · W${weekNumber(ws)}`)),
    h('span', { class: 'spacer' }),
    addBtn,
    h('button', {
      class: `btn tasks-btn ${s.settings.showPlan ? 'open' : ''}`, title: 'Plan the week: goals, free time and tasks',
      onclick: () => {
        // On Fri–Sun, planning from the current week jumps to next week.
        if (!s.settings.showPlan && nextWeekNeedsPlan(s, startOfWeek(today())) && iso(ws) === iso(startOfWeek(today()))) view.weekStart = addDays(ws, 7);
        update((st) => { st.settings.showPlan = !st.settings.showPlan; if (st.settings.showPlan) st.settings.showTasks = false; });
      },
    }, desk ? 'Plan' : '🗓 Plan', nextWeekNeedsPlan(s, startOfWeek(today())) ? h('span', { class: 'plan-dot', title: 'Next week isn’t planned yet' }) : null),
    h('button', {
      class: `btn tasks-btn ${s.settings.showTasks ? 'open' : ''}`, title: 'Show or hide your tasks',
      onclick: () => update((st) => { st.settings.showTasks = !st.settings.showTasks; if (st.settings.showTasks) st.settings.showPlan = false; }),
    }, desk ? 'Tasks' : '☑ Tasks', h('span', { class: 'tasks-count' }, s.tasks.filter((t) => !t.done).length || '')),
    viewMenu
  );

  let weekFree = 0;
  // ghost: a neighbouring day drawn only as a preview while swiping (no toolbars, no handlers).
  const makeCol = (d, ghost = false) => {
    const ds = iso(d);
    const segs = daySegments(s, ds);
    const gaps = freeGaps(s, segs);
    const free = gaps.reduce((a, g) => a + g.end - g.start, 0);
    if (!ghost) weekFree += free;
    const holiday = berlinHoliday(ds);
    const off = isDayOff(s, ds);
    const reminders = dueReminders(s, ds);

    // Sideways week: narrow days, so marks are just symbols and a tap anywhere on the header opens the + menu.
    const slim = land && mode === 'week';
    const undoOff = () => update((st) => { st.daysOff = st.daysOff.filter((x) => x !== ds); st.vacation = st.vacation.filter((x) => x !== ds); });
    const marked = off || holiday || reminders.length || isHomeOffice(s, ds);
    const header = h('div', {
      class: `day-head ${ds === now ? 'today' : ''} ${isWeekend(d) ? 'weekend' : ''}`,
      onclick: slim ? (e) => { if (!e.target.closest('a, button')) openAddShift(ds); } : null,
    },
      h('div', { class: 'day-name' }, fmtDay(d), ' ', h('strong', {}, land && mode === 'week' ? String(d.getDate()) : fmtDayNum(d))),
      h('div', { class: 'day-tags' },
        h('span', { class: 'day-free' }, free ? `${fmtDur(free)} free` : 'no free time'),
        off && isVacation(s, ds) ? h('span', { class: 'tag vacation', title: 'Urlaub' }, slim ? '🌴' : '🌴 Urlaub') : off ? h('span', { class: 'tag off', title: 'Marked off' }, 'Off') : null,
        isHomeOffice(s, ds) ? h('span', { class: 'tag home', title: 'Home office' }, '🏠') : null,
        holiday ? h('span', { class: 'tag holiday', title: holiday }, slim ? '★' : holiday) : null,
        reminders.length ? h('a', { class: 'tag rem', href: '#tasks', title: `Due this day:\n${reminders.map((t) => `${t.time ? t.time + ' ' : ''}${t.title}`).join('\n')}` }, `☑ ${reminders.length}`) : null,
        off && !slim ? h('button', { class: 'add-shift', title: 'Undo day off', onclick: undoOff }, '↺') : null,
        slim && marked ? null : h('button', { class: `add-shift ${view.addShiftDate === ds ? 'active' : ''}`, title: 'Add a shift on this day', onclick: () => openAddShift(ds) }, '+')
      )
    );

    const body = h('div', { class: 'day-body', dataset: { date: ds }, style: { height: `${pxFor(range.end - range.start)}px` }, onpointerdown: onBodyDown },
      s.settings.showFree !== false ? gaps.map(gapEl) : null,
      layoutDay(segs).map(segmentEl),
      // Reminders with a time: a small flag at that time (just a marker, taps go through).
      reminders.filter((t) => t.time && toMin(t.time) >= range.start && toMin(t.time) <= range.end)
        .map((t) => h('div', { class: 'rem-flag', style: { top: `${yFor(toMin(t.time))}px` } }, h('span', {}, `☑ ${t.time} ${t.title}`)))
    );
    const dayIndex = days.findIndex((x) => iso(x) === ds);
    // The panel goes on the day it starts, or on the first day shown if only the part after midnight is there.
    const isTail = (x) => dayIndex === 0 && x.date === iso(addDays(d, -1)) && endMin(x) > 1440;
    if (!ghost && selected && (selected.date === ds || isTail(selected))) body.append(blockToolbar(selected, dayIndex, selected.date !== ds));
    if (!ghost && selectedShift && (selectedShift.date === ds || isTail(selectedShift))) body.append(shiftToolbar(selectedShift, dayIndex, selectedShift.date !== ds));
    if (!ghost && view.addShiftDate === ds) body.append(addShiftToolbar(ds, dayIndex));
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    if (ds === now && nowMin >= range.start && nowMin <= range.end) {
      body.append(h('div', { class: 'now-line', style: { top: `${yFor(nowMin)}px` } }));
    }
    return { header, body };
  };
  const cols = days.map((d) => makeCol(d));
  if (land) toolbar.querySelector('.land-free').textContent = `${fmtDur(weekFree)} free`;

  const firstHour = Math.ceil(range.start / 60);
  const hours = h('div', { class: 'hours', style: { height: `${pxFor(range.end - range.start)}px` } },
    Array.from({ length: Math.floor(range.end / 60) - firstHour + 1 }, (_, i) => firstHour + i)
      .filter((hr) => hr * 60 > range.start && hr < 24)
      .map((hr) => h('div', { class: 'hour-label', style: { top: `${yFor(hr * 60)}px` } }, `${String(hr).padStart(2, '0')}:00`))
  );

  const strip = allDayStrip(s, days);
  const scroller = h('div', { class: 'week-scroll' },
    h('div', { class: 'week-grid', style: mode === 'day' || land ? { gridTemplateColumns: `${phone || land ? 40 : 52}px repeat(${days.length}, minmax(0, 1fr))` } : {} },
      h('div', { class: 'corner' }, land ? null : [h('div', { class: 'muted small' }, `${fmtDur(weekFree)}`), h('div', { class: 'muted small' }, 'free')]),
      cols.map((c) => c.header),
      strip ? h('div', { class: 'ad-label muted small' }, 'All day') : null,
      strip,
      hours,
      cols.map((c) => c.body)
    )
  );

  // Day tab: swipe left/right to move by the days on screen. The days follow your finger,
  // then glide out and the next ones glide in. Up/down stays normal scrolling.
  if (mode === 'day') {
    const grid = scroller.querySelector('.week-grid');
    let sw = null;
    let peeks = null;
    // The days before and after, drawn beside the current ones so they slide in with your finger.
    const addPeeks = () => {
      if (peeks) return;
      const hoursW = grid.querySelector('.hours').offsetWidth;
      const headH = grid.querySelector('.day-head').offsetHeight;
      const adH = grid.querySelector('.allday')?.offsetHeight || 0;
      const n = days.length;
      const peek = (dir) => {
        const ds2 = days.map((d) => addDays(d, dir * n));
        const pc = ds2.map((d) => makeCol(d, true));
        const strip = allDayStrip(s, ds2, true);
        return h('div', { class: `swipe-peek ${dir < 0 ? 'prev' : 'next'}`, 'aria-hidden': 'true',
          style: { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gridTemplateRows: `${headH}px ${adH}px 1fr` } },
        pc.map((c) => c.header), strip, pc.map((c) => c.body));
      };
      peeks = h('div', { class: 'swipe-clip', style: { left: `${hoursW}px` } }, peek(-1), peek(1));
      grid.append(peeks);
    };
    const dropPeeks = () => { peeks?.remove(); peeks = null; };
    const setX = (x, animate) => {
      grid.classList.add('swiping');
      grid.classList.toggle('swipe-anim', !!animate);
      grid.style.setProperty('--swipe-x', `${x}px`);
    };
    const settle = () => {
      setX(0, true);
      setTimeout(() => { grid.classList.remove('swiping', 'swipe-anim'); dropPeeks(); }, 200);
    };
    scroller.addEventListener('touchstart', (ev) => {
      sw = ev.touches.length === 1 && !view.tool ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY, t: Date.now(), lock: null, dx: 0 } : null;
    }, { passive: true });
    scroller.addEventListener('touchmove', (ev) => {
      if (!sw || holdActive) return;
      const t = ev.touches[0];
      const dx = t.clientX - sw.x;
      const dy = t.clientY - sw.y;
      if (!sw.lock && Math.hypot(dx, dy) > 10) sw.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
      if (sw.lock !== 'h') return;
      addPeeks();
      sw.dx = dx;
      setX(dx, false);
    }, { passive: true });
    const end = () => {
      if (!sw) return;
      const { lock, dx, t } = sw;
      sw = null;
      if (lock !== 'h') return;
      if (holdActive) return settle();
      const speed = Math.abs(dx) / Math.max(1, Date.now() - t); // px per ms
      if (Math.abs(dx) < 60 && speed < 0.4) return settle(); // not far or fast enough: spring back
      const dir = dx < 0 ? 1 : -1;
      const w = scroller.clientWidth - grid.querySelector('.hours').offsetWidth;
      setX(-dir * w, true); // the neighbouring days glide fully into place…
      setTimeout(() => {
        view.selectedId = null; view.selectedShiftId = null; view.addShiftDate = null; view.selectedAllDay = null;
        step(dir); // …then they're drawn for real, exactly where the preview ended
      }, 190);
    };
    scroller.addEventListener('touchend', end, { passive: true });
    scroller.addEventListener('touchcancel', end, { passive: true });
  }

  const prevTop = root.querySelector('.week-scroll')?.scrollTop;
  const panel = mode === 'day' ? null : s.settings.showPlan
    ? planPanel({
      weekStart: ws,
      onPickCategory: (id) => { view.tool = id; view.activityId = null; renderWeek(root); },
      onPlaceTask: placeTask,
      onReplan: replanTask,
      onOpenTasks: () => update((st) => { st.settings.showTasks = true; st.settings.showPlan = false; }),
      onClose: () => update((st) => (st.settings.showPlan = false)),
    })
    : s.settings.showTasks
      ? taskPanel({ onDragStart: startTaskDrag, onPlace: placeTask, onClose: () => update((st) => (st.settings.showTasks = false)) })
      : null;
  // Phone: categories open from a round + button instead of sitting in the toolbar.
  const stampOpen = ((phone && mode === 'day') || land || desk) && adding;
  const fab = phone && mode === 'day'
    ? h('button', { class: `fab ${stampOpen ? 'open' : ''}`, 'aria-label': stampOpen ? 'Stop adding' : 'Add an event',
      onclick: () => { if (stampOpen) { view.stampOpen = false; view.tool = null; view.activityId = null; } else { view.stampOpen = true; selectBlock(null); return; } renderWeek(root); } }, stampOpen ? '✕' : '+')
    : null;
  root.replaceChildren(h('div', { style: { '--hour': `${PX_PER_HOUR}px` }, class: `week mode-${mode} ${view.tool ? (view.tool === 'erase' ? 'erasing' : 'stamping') : ''}` },
    toolbar, stampOpen ? h('div', { class: desk ? 'desk-stamp' : 'phone-stamp' }, stamp.cats) : null, stamp.sub, h('div', { class: 'week-main' }, scroller, panel), fab));

  if (view.slideIn) {
    // New days start just off to the side and glide into place.
    const grid = scroller.querySelector('.week-grid');
    grid.classList.add('swiping');
    grid.style.setProperty('--swipe-x', `${view.slideIn * scroller.clientWidth * 0.5}px`);
    grid.style.setProperty('--swipe-o', '0.35');
    view.slideIn = null;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      grid.classList.add('swipe-anim');
      grid.style.setProperty('--swipe-x', '0px');
      grid.style.setProperty('--swipe-o', '1');
      setTimeout(() => grid.classList.remove('swiping', 'swipe-anim'), 220);
    }));
  }
  // Keep the scroll position across re-renders; start around 07:00 the first time.
  // The all-day strip sticks right under the day headers.
  const headH = scroller.querySelector('.day-head')?.offsetHeight || 0;
  scroller.querySelector('.week-grid').style.setProperty('--head-h', `${headH}px`);
  if (view.focusAllDay) { view.focusAllDay = false; scroller.querySelector('.ad-name')?.focus(); }
  if (view.focusName) { view.focusName = false; scroller.querySelector('.block-toolbar .tb-note')?.focus(); }
  if (view.focusPlace) { view.focusPlace = false; scroller.querySelector('.block-toolbar .tb-place')?.focus(); }

  if (view.scrollToMin != null) {
    // Bring a just-placed or just-opened event into view.
    scroller.scrollTop = Math.max(0, yFor(clamp(view.scrollToMin, range.start, range.end)) - 2 * PX_PER_HOUR);
    view.scrollToMin = null;
    view.scrolled = true;
  } else if (prevTop != null && view.scrolled) scroller.scrollTop = prevTop;
  else {
    scroller.scrollTop = Math.max(0, yFor(roundTo(toMin(s.settings.freeStart) - 60, 60)));
    view.scrolled = true;
  }
  keepAbovePanel(scroller);
}

// Phone / narrow screens: the edit panel docks at the bottom. Give the grid room to scroll and
// move the selected event up so it isn't hidden behind the panel.
function keepAbovePanel(scroller) {
  const tb = [...scroller.querySelectorAll('.block-toolbar')].find((x) => getComputedStyle(x).position === 'fixed');
  scroller.style.paddingBottom = tb ? `${tb.offsetHeight + 12}px` : '';
  const sel = tb && scroller.querySelector('.seg.selected');
  if (!sel) return;
  const r = sel.getBoundingClientRect();
  const sr = scroller.getBoundingClientRect();
  const stickyBottom = scroller.querySelector('.allday')?.getBoundingClientRect().bottom ?? sr.top;
  const visibleBottom = Math.min(tb.getBoundingClientRect().top, sr.bottom) - 10;
  if (r.bottom <= visibleBottom && r.top >= stickyBottom) return;
  // Bring the bottom above the panel, but never push the top under the day headers.
  let by = r.bottom - visibleBottom;
  if (r.top - by < stickyBottom + 6 || r.top < stickyBottom) by = r.top - stickyBottom - 6;
  scroller.scrollBy({ top: by, behavior: 'smooth' });
}
