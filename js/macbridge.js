// Only inside the Mac app: what its menu bar panel shows and asks (mac/App/MenuBar.swift).
// The planner sends its next plans after every change; the panel's typed line is read and added here, by quickadd.js.
import { getState, subscribe, shiftType, shiftColor, blockType, locationName } from './store.js';
import { shiftsOn, blocksOn } from './schedule.js';
import { blockLabel } from './week.js';
import { readLine, describeLine, addLine, openQuickAdd } from './quickadd.js';
import { undoLast } from './undo.js';
import { syncNow } from './sync.js';
import { addDays, endMin, iso, today, toMin } from './dates.js';

const app = window.webkit?.messageHandlers?.planner;
const DAYS = 31; // how far ahead the panel can look

function plans() {
  const s = getState(), items = [];
  for (let i = -1; i <= DAYS; i++) {
    const day = iso(addDays(today(), i));
    for (const x of shiftsOn(s, day)) items.push({ day, from: toMin(x.start), to: endMin(x), title: shiftType(x.typeId).name, place: locationName(x.locationId), color: shiftColor(x), shift: true, normal: !!(x.auto || shiftType(x.typeId).auto) });
    for (const b of blocksOn(s, day)) items.push({ day, from: toMin(b.start), to: endMin(b), title: blockLabel(b), place: '', color: blockType(b.typeId).color, shift: false, normal: false });
  }
  const from = iso(addDays(today(), -1)), to = iso(addDays(today(), DAYS));
  for (const e of s.allDay) if (e.end >= from && e.start <= to) items.push({ day: e.start, last: e.end, from: 0, to: 0, title: e.title || 'Untitled', place: '', color: e.typeId ? blockType(e.typeId).color : '#64748b', shift: false, normal: false });
  return { items, free: [toMin(s.settings.freeStart), toMin(s.settings.freeEnd) || 1440, Number(s.settings.minGap) || 0], kinds: s.blockTypes.map((t) => ({ id: t.id, name: t.name, color: t.color })) };
}

if (app) {
  let timer = null;
  const send = () => { clearTimeout(timer); timer = null; app.postMessage(JSON.stringify(plans())); };
  subscribe(() => { timer ??= setTimeout(send, 50); });
  // Called by the app. Answers are JSON text.
  window.plannerApp = {
    refresh: () => { send(); syncNow(); }, // a page in a closed window doesn't sync by itself
    read: (text, typeId) => { const x = readLine(text, getState(), new Date(), typeId); return JSON.stringify(!x ? {} : x.problem ? { problem: x.problem } : describeLine(x)); },
    add: (text, typeId) => { const x = readLine(text, getState(), new Date(), typeId); return x && !x.problem ? addLine(x) : ''; },
    undo: () => undoLast(),
    quickAdd: () => openQuickAdd(),
  };
  send();
}
