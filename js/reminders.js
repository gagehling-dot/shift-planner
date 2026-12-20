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
  ['30 min', { min: 30 }],
  ['7:30 that day', { at: '07:30' }],
  ['1 day', { min: 1440 }],
  ['1 week', { min: 10080 }],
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
 * Chips to pick reminders: the presets switch on/off, Custom… adds any other.
 * list: current reminders; onChange(newList).
 */
export function reminderPicker(list, onChange, { disabledReason = '' } = {}) {
  const cur = Array.isArray(list) ? list : [];
  const has = (r) => cur.some((x) => same(x, r));
  const toggle = (r) => onChange(has(r) ? cur.filter((x) => !same(x, r)) : [...cur, r].slice(0, MAX_REMINDERS));
  const full = cur.length >= MAX_REMINDERS;
  const box = h('div', { class: 'rem-picker' });

  const custom = h('div', { class: 'rem-custom', hidden: true });
  const num = h('input', { type: 'number', min: 1, max: 999, value: 2, 'aria-label': 'How many' });
  const unit = h('select', { 'aria-label': 'Unit' },
    [['min', 'minutes before'], ['h', 'hours before'], ['d', 'days before'], ['w', 'weeks before'], ['at', 'at a time that day']]
      .map(([v, l]) => h('option', { value: v }, l)));
  unit.value = 'h';
  const at = h('input', { type: 'time', value: '07:00', step: 300, hidden: true, 'aria-label': 'Time' });
  unit.addEventListener('change', () => { at.hidden = unit.value !== 'at'; num.hidden = unit.value === 'at'; });
  const addCustom = () => {
    const n = Math.max(1, Number(num.value) || 1);
    const r = unit.value === 'at' ? { at: at.value || '07:00' } : { min: Math.min(n * { min: 1, h: 60, d: 1440, w: 10080 }[unit.value], MAX_MIN) };
    if (!has(r)) onChange([...cur, r].slice(0, MAX_REMINDERS));
  };
  custom.append(num, unit, at, h('button', { type: 'button', class: 'tb-btn', title: 'Add', onclick: addCustom }, '✓'));

  const presets = PRESETS.map(([label, r]) => h('button', {
    type: 'button', class: `tb-chip ${has(r) ? 'active' : ''}`, disabled: !!disabledReason || (full && !has(r)),
    onclick: () => toggle(r),
  }, label));
  // Reminders that aren't presets show as their own chips with ✕.
  const others = cur.filter((r) => !PRESETS.some(([, p]) => same(p, r))).map((r) => h('button', {
    type: 'button', class: 'tb-chip active', title: 'Remove', onclick: () => onChange(cur.filter((x) => !same(x, r))),
  }, `${remLabel(r)} ✕`));

  box.append(
    h('div', { class: 'rem-chips' }, presets, others,
      h('button', { type: 'button', class: 'tb-chip', disabled: !!disabledReason || full, onclick: () => { custom.hidden = !custom.hidden; } }, 'Custom…')),
    custom,
    disabledReason ? h('div', { class: 'muted small' }, disabledReason)
      : cur.length && !getState().settings.gcalOn ? h('div', { class: 'muted small rem-warn' }, 'Alerts come from Google Calendar: switch it on in Settings → Sync.')
        : null);
  return box;
}
