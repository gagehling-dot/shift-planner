// Reminders on events, shifts and tasks.
// A reminder is { min: minutes before the start } or { at: 'HH:MM' } (a time on the event's day).
// The app has no server, so the alerts themselves come from Google Calendar: each reminder is
// sent as an alert on the item's event in the "Shift Planner" calendar (see gcal.js).
import { getState } from './store.js';
import { toMin } from './dates.js';
import { h } from './ui.js';

export const MAX_REMINDERS = 5; // Google's limit per event
const MAX_MIN = 40320; // Google allows up to 4 weeks before

export const PRESETS = [
  ['30 minutes before', { min: 30 }],
  ['At 7:30 that day', { at: '07:30' }],
  ['1 day before', { min: 1440 }],
  ['1 week before', { min: 10080 }],
];

const same = (a, b) => (a.min != null ? a.min === b.min : a.at === b.at);

export function remLabel(r) {
  if (r.at) return `${r.at} that day`;
  const m = r.min;
  if (m === 0) return 'at the start';
  if (m % 10080 === 0) return `${m / 10080} week${m > 10080 ? 's' : ''} before`;
  if (m % 1440 === 0) return `${m / 1440} day${m > 1440 ? 's' : ''} before`;
  if (m % 60 === 0) return `${m / 60} h before`;
  return `${m} min before`;
}

// Minutes before the start, as Google wants it. A time after the start (7:30 for a 6:00 shift)
// means that time the day before.
export function minutesBefore(r, startMin) {
  let m = r.min != null ? r.min : startMin - toMin(r.at);
  if (m < 0) m += 1440;
  return Math.min(Math.max(Math.round(m), 0), MAX_MIN);
}

// Google alert settings for an item, or null when it has never had reminders.
// An emptied list still sends "no alerts", so a removed reminder also goes away in Google.
export function googleReminders(list, startMin) {
  if (!Array.isArray(list)) return null;
  const minutes = [...new Set(list.map((r) => minutesBefore(r, startMin)))].sort((a, b) => a - b).slice(0, MAX_REMINDERS);
  return { useDefault: false, overrides: minutes.map((m) => ({ method: 'popup', minutes: m })) };
}

/**
 * A small 🔔 button (with the number of reminders); tapping it opens the reminder window.
 * list: current reminders; onChange(newList) is called on every change.
 */
export function reminderButton(list, onChange, { disabledReason = '', cls = 'tb-btn' } = {}) {
  const n = Array.isArray(list) ? list.length : 0;
  return h('button', {
    type: 'button', class: `${cls} rem-btn ${n ? 'on' : ''}`,
    title: n ? `Reminders: ${list.map(remLabel).join(', ')}` : 'Add a reminder',
    'aria-label': n ? `${n} reminder${n > 1 ? 's' : ''}` : 'Add a reminder',
    onclick: () => reminderDialog(list, onChange, disabledReason),
  }, '🔔', n ? h('span', { class: 'rem-count' }, n) : null);
}

// The reminder window: standard choices to tick, plus your own.
function reminderDialog(list, onChange, disabledReason) {
  let cur = Array.isArray(list) ? [...list] : [];
  const dlg = h('dialog', { class: 'dialog rem-dialog' });
  const close = () => { dlg.close(); dlg.remove(); };
  const set = (next) => { cur = next.slice(0, MAX_REMINDERS); onChange(cur); draw(); };
  const has = (r) => cur.some((x) => same(x, r));

  // Your own: a number and a unit, or a time on the day.
  const num = h('input', { type: 'number', min: 1, max: 999, value: 2, 'aria-label': 'How many' });
  const unit = h('select', { 'aria-label': 'Unit' },
    [['min', 'minutes before'], ['h', 'hours before'], ['d', 'days before'], ['w', 'weeks before'], ['at', 'at a time that day']]
      .map(([v, l]) => h('option', { value: v }, l)));
  unit.value = 'h';
  const at = h('input', { type: 'time', value: '07:00', step: 300, hidden: true, 'aria-label': 'Time' });
  unit.addEventListener('change', () => { at.hidden = unit.value !== 'at'; num.hidden = unit.value === 'at'; });
  const addCustom = () => {
    const r = unit.value === 'at' ? { at: at.value || '07:00' }
      : { min: Math.min(Math.max(1, Number(num.value) || 1) * { min: 1, h: 60, d: 1440, w: 10080 }[unit.value], MAX_MIN) };
    if (!has(r)) set([...cur, r]);
  };

  const body = h('div', { class: 'rem-body' });
  const draw = () => {
    const full = cur.length >= MAX_REMINDERS;
    const row = (label, r) => h('label', { class: 'rem-opt' },
      h('input', { type: 'checkbox', checked: has(r), disabled: full && !has(r), onchange: () => set(has(r) ? cur.filter((x) => !same(x, r)) : [...cur, r]) }),
      h('span', {}, label));
    const own = cur.filter((r) => !PRESETS.some(([, p]) => same(p, r)));
    body.replaceChildren(...[
      ...PRESETS.map(([label, r]) => row(label, r)),
      ...own.map((r) => row(r.at ? `At ${r.at} that day` : remLabel(r).replace(/^./, (c) => c.toUpperCase()), r)),
      h('div', { class: 'rem-custom' },
        h('span', { class: 'muted small' }, 'Custom'), num, unit, at,
        h('button', { type: 'button', class: 'btn', disabled: full, onclick: addCustom }, 'Add')),
      full ? h('p', { class: 'muted small' }, `Up to ${MAX_REMINDERS} reminders.`) : null,
      cur.length && !getState().settings.gcalOn
        ? h('p', { class: 'muted small rem-warn' }, 'Alerts come from Google Calendar: switch it on in Settings → Sync.') : null,
    ].filter(Boolean));
  };
  draw();

  dlg.append(h('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); close(); } },
    h('h2', {}, '🔔 Reminders'),
    disabledReason ? h('p', { class: 'dialog-note' }, disabledReason) : body,
    h('div', { class: 'dialog-actions' }, h('span', { class: 'spacer' }), h('button', { type: 'submit', class: 'btn primary' }, 'Done'))));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
}
