// Setup: tidy rows you tap to edit in place (no pop-ups).
// Sections: shift types, locations, categories & activities, week view, data.
import { getState, update, uid, replaceAll, resetAll, locationColor, locationName } from './store.js';
import { toMin, fmtDur } from './dates.js';
import { vacationUsed } from './schedule.js';
import { h } from './ui.js';

// Preset shades: locations stay in one blue-grey family; categories get clear, distinct colours.
const LOCATION_SHADES = ['#34425e', '#4f6a8f', '#7385a3', '#3e5c6e', '#5a5c82', '#94a3b8'];
const CATEGORY_COLORS = ['#475f8a', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#64748b'];

// Which row is open for editing ('shift:<id>', 'loc:<id>', 'cat:<id>'), and the undo note.
const ui = { open: null, undo: null, tab: 'shifts' };
const WEEKDAYS = [[1, 'Mo'], [2, 'Tu'], [3, 'We'], [4, 'Th'], [5, 'Fr'], [6, 'Sa'], [0, 'Su']];
const TABS = [['shifts', 'Shifts'], ['categories', 'Categories'], ['week', 'Week view'], ['backup', 'Backup']];
let rootEl = null;
let undoTimer = null;

// Lets other views link straight to a tab (e.g. the week's "Edit…" activities link).
export const openSettingsTab = (tab) => { ui.tab = tab; ui.open = null; };

const rerender = () => rootEl?.isConnected && renderSetup(rootEl);

// Every change shows a quiet "Saved ✓" in the corner.
function flashSaved() {
  const el = document.querySelector('.saved-flag');
  if (!el) return;
  el.classList.remove('show');
  void el.offsetWidth; // restart the fade
  el.classList.add('show');
}
const save = (fn) => { update(fn); flashSaved(); };
const saveQuiet = (fn) => { update(fn, { quiet: true }); flashSaved(); };

// Delete with an Undo note instead of an "Are you sure?" question.
function removeWithUndo(label, fn) {
  const snapshot = JSON.parse(JSON.stringify(getState()));
  ui.open = null;
  ui.undo = { label, snapshot };
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { ui.undo = null; rerender(); }, 7000);
  save(fn);
}

const toggleOpen = (key) => { ui.open = ui.open === key ? null : key; rerender(); };
const durationOf = (t) => { const d = (toMin(t.end) - toMin(t.start) + 1440) % 1440; return d || 1440; };
const overnight = (t) => toMin(t.end) <= toMin(t.start);

const relTime = (isoStr) => {
  if (!isoStr) return 'never';
  const days = Math.floor((Date.now() - new Date(isoStr).getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(isoStr).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

// ---- small building blocks ----
const field = (label, input) => h('label', { class: 'ed-field' }, h('span', { class: 'ed-label' }, label), input);

const swatches = (colors, current, onPick) =>
  h('div', { class: 'swatches' }, colors.map((c) =>
    h('button', {
      class: `swatch ${c.toLowerCase() === (current || '').toLowerCase() ? 'on' : ''}`,
      style: { '--c': c }, title: c, 'aria-label': `Colour ${c}`,
      onclick: () => onPick(c),
    })));

const stepper = (minutes, onChange, { min = 15, step = 15 } = {}) =>
  h('div', { class: 'stepper' },
    h('button', { class: 'tb-btn', title: `${step} min shorter`, onclick: () => onChange(Math.max(min, minutes - step)) }, '−'),
    h('span', { class: 'stepper-val' }, fmtDur(minutes)),
    h('button', { class: 'tb-btn', title: `${step} min longer`, onclick: () => onChange(minutes + step) }, '+'));

const locationChips = (current, onPick) =>
  h('div', { class: 'chip-row' },
    getState().locations.map((l) => h('button', {
      class: `loc-chip ${l.id === current ? 'on' : ''}`, style: { '--c': l.color },
      onclick: () => onPick(l.id),
    }, h('span', { class: 'dot' }), l.name)),
    h('button', { class: `loc-chip ${!current ? 'on' : ''}`, style: { '--c': '#cbd5e1' }, onclick: () => onPick('') }, 'None'));

const doneBar = (onDelete, deleteLabel = 'Delete') =>
  h('div', { class: 'ed-actions' },
    onDelete ? h('button', { class: 'btn danger small-btn', onclick: onDelete }, deleteLabel) : null,
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn primary small-btn', onclick: () => { ui.open = null; save(() => {}); } }, 'Done'));

// A tidy summary row that opens its editor right below when tapped.
function row(key, { color, main, sub, badges = [], onDelete, editor, cls = '' }) {
  const open = ui.open === key;
  return h('div', { class: `srow-wrap ${open ? 'open' : ''} ${cls}` },
    h('div', { class: 'srow', role: 'button', tabindex: 0, onclick: () => toggleOpen(key),
      onkeydown: (e) => { if (e.key === 'Enter') toggleOpen(key); } },
      h('span', { class: 'srow-bar', style: { '--c': color } }),
      h('div', { class: 'srow-text' },
        h('div', { class: 'srow-main' }, main, badges),
        sub ? h('div', { class: 'srow-sub' }, sub) : null),
      onDelete && !open ? h('button', { class: 'icon-btn srow-del', title: 'Delete', onclick: (e) => { e.stopPropagation(); onDelete(); } }, '✕') : null,
      h('span', { class: 'srow-chev' }, open ? '▴' : '▾')),
    open ? h('div', { class: 'editor', onclick: (e) => e.stopPropagation() }, editor()) : null);
}

// ---- Shift types ----
function shiftEditor(t) {
  const set = (k) => (e) => saveQuiet((st) => (st.shiftTypes.find((x) => x.id === t.id)[k] = e.target.value));
  const del = t.auto ? null : () => deleteShiftType(t);
  return [
    h('div', { class: 'ed-grid' },
      field('Name', h('input', { type: 'text', value: t.name, onchange: set('name') })),
      field('Short', h('input', { type: 'text', value: t.short, maxlength: 3, class: 'short', onchange: set('short') })),
      field('Starts', h('input', { type: 'time', value: t.start, step: 300, onchange: (e) => { set('start')(e); rerender(); } })),
      field('Ends', h('input', { type: 'time', value: t.end, step: 300, onchange: (e) => { set('end')(e); rerender(); } }))),
    overnight(t) ? h('p', { class: 'ed-note' }, '↪ Ends the next morning (overnight).') : null,
    field('Usually at', locationChips(t.locationId, (id) => save((st) => (st.shiftTypes.find((x) => x.id === t.id).locationId = id)))),
    doneBar(del, 'Delete shift type'),
  ];
}

function deleteShiftType(t) {
  const used = getState().shifts.filter((x) => x.typeId === t.id).length;
  removeWithUndo(used ? `Deleted ${t.name} and its ${used} shift${used > 1 ? 's' : ''}` : `Deleted ${t.name}`, (st) => {
    st.shiftTypes = st.shiftTypes.filter((x) => x.id !== t.id);
    st.shifts = st.shifts.filter((x) => x.typeId !== t.id);
  });
}

function shiftRow(t) {
  const where = locationName(t.locationId);
  return row(`shift:${t.id}`, {
    color: locationColor(t.locationId),
    main: [h('b', {}, t.name), h('span', { class: 'short-badge' }, t.short)],
    badges: overnight(t) ? [h('span', { class: 'badge' }, '↪ overnight')] : [],
    sub: `${t.start}–${t.end} · ${fmtDur(durationOf(t))}${where ? ` · ${where}` : ''}`,
    onDelete: t.auto ? null : () => deleteShiftType(t),
    editor: () => shiftEditor(t),
  });
}

// ---- Locations ----
function locationRow(l) {
  const s = getState();
  const count = s.shifts.filter((x) => x.locationId === l.id).length;
  const del = () => removeWithUndo(`Deleted ${l.name}`, (st) => {
    st.locations = st.locations.filter((x) => x.id !== l.id);
    st.shiftTypes.forEach((t) => { if (t.locationId === l.id) t.locationId = ''; });
    st.shifts.forEach((x) => { if (x.locationId === l.id) x.locationId = ''; });
  });
  const edit = (fn) => (v) => save((st) => fn(st.locations.find((x) => x.id === l.id), v));
  return row(`loc:${l.id}`, {
    color: l.color,
    main: h('b', {}, l.name),
    sub: count ? `${count} shift${count > 1 ? 's' : ''} entered` : 'No shifts entered yet',
    onDelete: del,
    editor: () => [
      field('Name', h('input', { type: 'text', value: l.name, onchange: (e) => saveQuiet((st) => (st.locations.find((x) => x.id === l.id).name = e.target.value)) })),
      field('Shade', swatches(LOCATION_SHADES, l.color, edit((x, c) => (x.color = c)))),
      doneBar(del, 'Delete location'),
    ],
  });
}

// ---- Categories & activities ----
function categoryRow(t) {
  const s = getState();
  const used = s.blocks.filter((x) => x.typeId === t.id).length;
  const cat = (st) => st.blockTypes.find((x) => x.id === t.id);
  const del = () => removeWithUndo(used ? `Deleted ${t.name} and its ${used} event${used > 1 ? 's' : ''}` : `Deleted ${t.name}`, (st) => {
    st.blockTypes = st.blockTypes.filter((x) => x.id !== t.id);
    st.blocks = st.blocks.filter((x) => x.typeId !== t.id);
  });
  const addActivity = () => {
    const id = uid();
    save((st) => cat(st).activities.push({ id, name: 'New activity', minutes: 60 }));
    rootEl.querySelector(`[data-act="${id}"]`)?.select();
  };

  return row(`cat:${t.id}`, {
    color: t.color,
    cls: 'cat-row',
    main: h('b', {}, t.name),
    badges: t.goal ? [h('span', { class: 'badge goal' }, `🎯 ${t.goal}× a week`)] : [],
    sub: t.activities.length
      ? h('div', { class: 'act-chips' }, t.activities.map((a) => h('span', { class: 'act-chip' }, a.name, h('span', { class: 'muted' }, ` ${fmtDur(a.minutes)}`))))
      : h('span', { class: 'muted' }, 'No quick activities yet'),
    onDelete: del,
    editor: () => [
      h('div', { class: 'ed-grid two' },
        field('Name', h('input', { type: 'text', value: t.name, onchange: (e) => saveQuiet((st) => (cat(st).name = e.target.value)) })),
        field('Colour', swatches(CATEGORY_COLORS, t.color, (c) => save((st) => (cat(st).color = c))))),
      field('Weekly goal', h('div', { class: 'goal-ctl' },
        h('div', { class: 'stepper' },
          h('button', { class: 'tb-btn', title: 'Less often', onclick: () => save((st) => (cat(st).goal = Math.max(0, (cat(st).goal || 0) - 1))) }, '−'),
          h('span', { class: 'stepper-val goal-val' }, t.goal ? `${t.goal}× a week` : 'No goal'),
          h('button', { class: 'tb-btn', title: 'More often', onclick: () => save((st) => (cat(st).goal = Math.min(14, (cat(st).goal || 0) + 1))) }, '+')),
        h('span', { class: 'muted small' }, 'Shown on the week and in Stats'))),
      h('div', { class: 'ed-label' }, 'Quick activities · tapping one on the week places it with this length'),
      h('div', { class: 'act-edit' },
        t.activities.map((a) => {
          const act = (st) => cat(st).activities.find((x) => x.id === a.id);
          return h('div', { class: 'act-edit-row' },
            h('input', { type: 'text', value: a.name, dataset: { act: a.id }, 'aria-label': 'Activity name',
              onchange: (e) => saveQuiet((st) => (act(st).name = e.target.value)) }),
            stepper(a.minutes, (m) => save((st) => (act(st).minutes = m))),
            h('button', { class: 'icon-btn', title: 'Delete activity',
              onclick: () => removeWithUndo(`Deleted ${a.name}`, (st) => { cat(st).activities = cat(st).activities.filter((x) => x.id !== a.id); }) }, '✕'));
        }),
        h('button', { class: 'btn small-btn', onclick: addActivity }, '+ Add activity')),
      doneBar(del, 'Delete category'),
    ],
  });
}

// ---- Week view ----
const segmented = (options, current, onPick) =>
  h('div', { class: 'segmented setting-seg' }, options.map(([v, label]) =>
    h('button', { class: v === current ? 'active' : '', onclick: () => onPick(v) }, label)));

function switchEl(on, onclick) {
  return h('button', { class: 'setting-switch', role: 'switch', 'aria-checked': String(on), onclick },
    h('span', { class: `switch ${on ? 'on' : ''}` }));
}

export function renderSetup(root) {
  rootEl = root;
  const s = getState();

  const addAndOpen = (prefix, fn) => {
    const id = uid();
    ui.open = `${prefix}:${id}`;
    save((st) => fn(st, id));
    rootEl.querySelector('.srow-wrap.open input')?.select();
  };

  // --- Backup ---
  const exportData = () => {
    saveQuiet((st) => (st.settings.lastBackup = new Date().toISOString()));
    const blob = new Blob([JSON.stringify(getState(), null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `shift-planner-backup-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    URL.revokeObjectURL(a.href);
    rerender();
  };
  const importInput = h('input', {
    type: 'file', accept: 'application/json', hidden: true,
    onchange: async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data.shifts) || !Array.isArray(data.shiftTypes)) throw new Error('Not a backup file');
        if (confirm('Replace everything in this browser with this backup?')) replaceAll(data);
      } catch (err) {
        alert(`Could not import: ${err.message}`);
      }
    },
  });

  const normal = s.shiftTypes.find((t) => t.auto);
  const autoOn = s.settings.autoNormal !== false;
  const normalDays = s.settings.normalDays || [1, 2, 3, 4, 5];
  const others = s.shiftTypes.filter((t) => !t.auto);
  const gapOptions = [0, 15, 30, 45, 60, 90];
  const gapSelect = h('select', { onchange: (e) => save((st) => (st.settings.minGap = Number(e.target.value))) },
    gapOptions.map((m) => h('option', { value: m }, m ? fmtDur(m) : 'show all gaps')));
  gapSelect.value = String(gapOptions.includes(s.settings.minGap) ? s.settings.minGap : 30);
  const timeInput = (key) => h('input', { type: 'time', value: s.settings[key], step: 900, onchange: (e) => save((st) => (st.settings[key] = e.target.value)) });

  const tabs = {
    shifts: () => [
      h('section', { class: 'card' },
        h('h2', {}, 'Shift types'),
        normal ? h('div', { class: 'auto-box' },
          row(`shift:${normal.id}`, {
            color: locationColor(normal.locationId),
            main: [h('b', {}, normal.name), h('span', { class: 'badge auto' }, 'automatic')],
            sub: `${normal.start}–${normal.end} · ${fmtDur(durationOf(normal))}${normal.locationId ? ` · ${locationName(normal.locationId)}` : ''}`,
            editor: () => shiftEditor(normal),
          }),
          h('div', { class: 'auto-settings' },
            h('div', { class: 'auto-line' },
              switchEl(autoOn, () => save((st) => (st.settings.autoNormal = !autoOn))),
              h('span', {}, autoOn ? 'Fill in automatically on' : 'Automatic normal days are off'),
              autoOn ? h('div', { class: 'day-chips' }, WEEKDAYS.map(([n, label]) => h('button', {
                class: `day-chip ${normalDays.includes(n) ? 'on' : ''}`, 'aria-pressed': String(normalDays.includes(n)),
                onclick: () => save((st) => {
                  const cur = st.settings.normalDays || [1, 2, 3, 4, 5];
                  st.settings.normalDays = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n].sort();
                }),
              }, label))) : null),
            autoOn ? h('p', { class: 'auto-rule' }, 'When nothing else is entered that day — except a night shift’s day and the day after, days off and Berlin holidays, and only in months you’ve entered shifts.') : null)) : null,
        h('div', { class: 'srows' }, others.map(shiftRow)),
        h('button', { class: 'btn add-btn', onclick: () => addAndOpen('shift', (st, id) => st.shiftTypes.push({ id, name: 'New shift', short: 'X', start: '09:00', end: '17:00', color: '#475569', locationId: '' })) }, '+ Add shift type')
      ),
      h('section', { class: 'card' },
        h('h2', {}, 'Locations'),
        h('p', { class: 'muted' }, 'Shifts are coloured by where they are.'),
        h('div', { class: 'srows' }, s.locations.map(locationRow)),
        h('button', { class: 'btn add-btn', onclick: () => addAndOpen('loc', (st, id) => st.locations.push({ id, name: 'New location', color: LOCATION_SHADES.find((c) => !st.locations.some((l) => l.color === c)) || LOCATION_SHADES[0] })) }, '+ Add location')
      ),
      h('section', { class: 'card' },
        h('h2', {}, 'Vacation'),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Urlaub days per year'),
            h('div', { class: 'muted small' }, `${vacationUsed(s, new Date().getFullYear())} used in ${new Date().getFullYear()} · paint 🌴 Urlaub in Month → Edit shifts`)),
          h('div', { class: 'stepper' },
            h('button', { class: 'tb-btn', onclick: () => save((st) => (st.settings.vacationDays = Math.max(0, (Number(st.settings.vacationDays) || 0) - 1))) }, '−'),
            h('span', { class: 'stepper-val' }, `${Number(s.settings.vacationDays) || 0} days`),
            h('button', { class: 'tb-btn', onclick: () => save((st) => (st.settings.vacationDays = (Number(st.settings.vacationDays) || 0) + 1)) }, '+')))
      ),
    ],
    categories: () => [
      h('section', { class: 'card' },
        h('h2', {}, 'Categories & activities'),
        h('p', { class: 'muted' }, 'What you plan into your week. Tap one to change its colour or quick activities.'),
        h('div', { class: 'srows' }, s.blockTypes.map(categoryRow)),
        h('button', { class: 'btn add-btn', onclick: () => addAndOpen('cat', (st, id) => st.blockTypes.push({ id, name: 'New category', color: CATEGORY_COLORS.find((c) => !st.blockTypes.some((b) => b.color === c)) || CATEGORY_COLORS[0], activities: [] })) }, '+ Add category')
      ),
    ],
    week: () => [
      h('section', { class: 'card' },
        h('h2', {}, 'Week view'),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Free time window'), h('div', { class: 'muted small' }, 'Only this part of the day counts as free time')),
          h('div', { class: 'setting-ctl' }, timeInput('freeStart'), h('span', { class: 'muted' }, '–'), timeInput('freeEnd'))),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Ignore gaps shorter than'), h('div', { class: 'muted small' }, 'Tiny gaps between things aren’t counted as free')),
          h('div', { class: 'setting-ctl' }, gapSelect)),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Grid density'), h('div', { class: 'muted small' }, 'How tall an hour is in the week')),
          segmented([['compact', 'Compact'], ['normal', 'Normal'], ['roomy', 'Roomy']], s.settings.density || 'normal',
            (v) => save((st) => (st.settings.density = v)))),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Snap to'), h('div', { class: 'muted small' }, 'Step for placing, moving and resizing events')),
          segmented([[5, '5 min'], [15, '15 min'], [30, '30 min']], Number(s.settings.snap) || 15,
            (v) => save((st) => (st.settings.snap = v)))),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Night hours'), h('div', { class: 'muted small' }, `Show ${s.settings.freeEnd}–${s.settings.freeStart} in the week`)),
          switchEl(!s.settings.hideNight, () => save((st) => (st.settings.hideNight = !st.settings.hideNight)))),
        h('div', { class: 'setting' },
          h('div', {}, h('div', {}, 'Free time labels'), h('div', { class: 'muted small' }, 'Show how many hours each gap has')),
          switchEl(s.settings.showFree !== false, () => save((st) => (st.settings.showFree = st.settings.showFree === false))))
      ),
    ],
    backup: () => [
      h('section', { class: 'card' },
        h('h2', {}, 'Backup'),
        h('p', { class: 'muted' }, 'Everything is saved in this browser. Export a backup now and then — and to move your data to another device.'),
        h('div', { class: 'setup-row' },
          h('button', { class: 'btn', onclick: exportData }, '⤓ Export backup'),
          h('button', { class: 'btn', onclick: () => importInput.click() }, '⤒ Import backup'),
          importInput,
          h('span', { class: `muted small backup-age ${!s.settings.lastBackup ? 'never' : ''}` }, `Last backup: ${relTime(s.settings.lastBackup)}`))
      ),
      h('section', { class: 'danger-zone' },
        h('div', {}, h('b', {}, 'Reset everything'), h('div', { class: 'muted small' }, 'Deletes all shifts, events, tasks and settings in this browser. This can’t be undone.')),
        h('button', { class: 'btn danger', onclick: () => confirm('Delete all shifts, events, tasks and settings? This can’t be undone.') && resetAll() }, 'Reset…')
      ),
    ],
  };

  root.replaceChildren(
    h('div', { class: 'setup' },
      h('nav', { class: 'segmented setup-tabs', role: 'tablist' },
        TABS.map(([id, label]) => h('button', {
          class: ui.tab === id ? 'active' : '', role: 'tab', 'aria-selected': String(ui.tab === id),
          onclick: () => { ui.tab = id; ui.open = null; rerender(); },
        }, label))),
      tabs[ui.tab](),
      ui.undo ? h('div', { class: 'undo-toast' },
        h('span', {}, ui.undo.label),
        h('button', { class: 'link-btn', onclick: () => { const snap = ui.undo.snapshot; ui.undo = null; clearTimeout(undoTimer); replaceAll(snap); } }, 'Undo'),
        h('button', { class: 'icon-btn', title: 'Dismiss', onclick: () => { ui.undo = null; rerender(); } }, '✕')) : null,
      h('div', { class: 'saved-flag', 'aria-live': 'polite' }, 'Saved ✓')
    )
  );
}
