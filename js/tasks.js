// Tasks panel beside the week: a to-do list you can drag onto free time.
// With Google Tasks switched on (Settings → Sync), this list and Google's stay in step.
import { getState, update, uid, blockType } from './store.js';
import { fmtDur, parse, iso, today, addDays, toMin, fromMin, endTime } from './dates.js';
import { h } from './ui.js';
import { reminderButton } from './reminders.js';
import { removeWithUndo } from './undo.js';

const LENGTHS = [15, 30, 45, 60, 90, 120, 180];
const panel = { showDone: false };

export const dueLabel = (due, time) => {
  if (!due) return null;
  const t = iso(today());
  const at = time ? ` ${time}` : '';
  if (due < t) return { text: `overdue · ${parse(due).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${at}`, cls: 'overdue' };
  if (due === t) return { text: `today${at}`, cls: 'soon' };
  if (due === iso(addDays(today(), 1))) return { text: `tomorrow${at}`, cls: 'soon' };
  return { text: parse(due).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + at, cls: '' };
};

const editTask = (id, fn) => update((s) => { const t = s.tasks.find((x) => x.id === id); if (t) fn(t, s); });

// Marks a task done or not done. Done tasks keep their planned block.
export const setTaskDone = (id, done) => editTask(id, (t) => (t.done = done));

// When (if at all) a task is planned in the week.
export function plannedBlock(state, taskId) {
  return state.blocks.filter((b) => b.taskId === taskId).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0] || null;
}

function taskRow(s, t, onDragStart, onPlace) {
  const cat = blockType(t.typeId);
  const due = dueLabel(t.due, t.time);
  const planned = plannedBlock(s, t.id);
  const cycle = (list, cur) => list[(list.indexOf(cur) + 1) % list.length];

  const open = () => taskDialog(t, { onPlace });
  const title = h('button', { class: 'task-title', title: 'Open to change date, time, notes …', onclick: open }, t.title,
    t.notes ? h('span', { class: 'task-note-mark', title: t.notes }, ' 📝') : null);

  return h('li', { class: `task ${t.done ? 'done' : ''}`, style: { '--c': cat.color } },
    h('button', { class: 'task-check', title: t.done ? 'Mark as not done' : 'Mark as done', onclick: () => setTaskDone(t.id, !t.done) }, t.done ? '✓' : ''),
    h('div', { class: 'task-main' },
      title,
      h('div', { class: 'task-meta' },
        h('button', {
          class: 'task-pill cat', title: 'Category (click to change)',
          onclick: () => editTask(t.id, (x, st) => (x.typeId = cycle(st.blockTypes.map((c) => c.id), x.typeId))),
        }, h('span', { class: 'dot' }), cat.name),
        h('button', {
          class: 'task-pill', title: 'How long it takes (click to change)',
          onclick: () => editTask(t.id, (x) => (x.minutes = cycle(LENGTHS, x.minutes))),
        }, fmtDur(t.minutes)),
        h('button', {
          class: `task-due ${due ? due.cls : 'none'}`, title: 'Set date and time',
          onclick: open,
        }, due ? `🕑 ${due.text}` : '+ date'),
        planned ? h('span', { class: 'task-planned', title: 'Planned in your week' },
          `📅 ${parse(planned.date).toLocaleDateString('en-GB', { weekday: 'short' })} ${planned.start}`) : null
      )
    ),
    // One click: put it on the calendar at its date/time (or open it if it's already there).
    t.done ? null : h('button', {
      class: `task-place ${planned ? 'planned' : ''}`,
      title: planned ? 'Show it in the week' : t.due ? `Put on the calendar (${fmtDur(t.minutes || 15)})` : 'Set a date first',
      disabled: !t.due && !planned,
      onclick: () => onPlace(t),
    }, planned ? '↗' : '📅'),
    t.done || !onDragStart ? null : h('span', {
      class: 'task-grip', title: 'Drag onto the week to plan it',
      onpointerdown: (e) => onDragStart(e, t),
    }, '⠿'),
    h('button', { class: 'task-delete', title: 'Delete task', onclick: () => removeTask(t) }, '✕')
  );
}

// Task dialog: everything about a task in one place. task = null adds a new one.
// onPlace(task) puts it on the calendar (week view or Day tab).
export function taskDialog(task, { onPlace, title: preset = '' } = {}) {
  const s = getState();
  const isNew = !task;
  const t = task || { title: preset, due: '', time: '', minutes: 30, typeId: s.blockTypes.find((c) => c.id === 'errands')?.id || s.blockTypes[0]?.id || '', notes: '' };
  const planned = isNew ? null : plannedBlock(s, t.id);
  const before = { ...t }; // t is the live task; keep how it was to see what changed
  const field = (label, input, cls = '') => h('label', { class: `field ${cls}` }, h('span', {}, label), input);

  const name = h('input', { type: 'text', value: t.title, maxlength: 80, placeholder: 'What needs doing?', required: true });
  const date = h('input', { type: 'date', value: t.due || '' });
  const time = h('input', { type: 'time', value: t.time || '', step: 300 });
  const lengths = LENGTHS.includes(Number(t.minutes)) ? LENGTHS : [...LENGTHS, Number(t.minutes)].sort((a, b) => a - b);
  const len = h('select', {}, lengths.map((m) => h('option', { value: m }, fmtDur(m))));
  len.value = String(t.minutes || 30);
  const cat = h('select', {}, s.blockTypes.map((c) => h('option', { value: c.id }, c.name)));
  cat.value = t.typeId;
  const notes = h('textarea', { rows: 3, placeholder: 'Notes (optional)' }, t.notes || '');
  const quick = (label, days) => h('button', { type: 'button', class: 'chip-btn', onclick: () => { date.value = iso(addDays(today(), days)); syncPlace(); } }, label);
  const place = h('input', { type: 'checkbox' });
  const placeRow = h('label', { class: 'check-row' }, place, h('span', {}, 'Put it on the calendar'));
  // Only offered when there's a date and it isn't planned yet.
  const syncPlace = () => { placeRow.hidden = !!planned || !date.value; };
  date.addEventListener('change', syncPlace);
  syncPlace();

  // Reminders need a date and a time to count from.
  let rem = Array.isArray(t.reminders) ? [...t.reminders] : null;
  const remBox = h('span', { class: 'rem-slot' });
  const drawRem = () => remBox.replaceChildren(reminderButton(rem, (list) => { rem = list; drawRem(); },
    { cls: 'chip-btn', disabledReason: date.value && time.value ? '' : 'Set a date and time first, then add reminders.' }));
  date.addEventListener('change', drawRem);
  time.addEventListener('change', drawRem);
  drawRem();

  const dlg = h('dialog', { class: 'dialog task-dialog' });
  const close = () => { dlg.close(); dlg.remove(); };
  const save = (e) => {
    e.preventDefault();
    const title = name.value.trim();
    if (!title) return name.focus();
    const vals = { title, due: date.value, time: date.value ? time.value : '', minutes: Number(len.value), typeId: cat.value, notes: notes.value.trim(), ...(rem ? { reminders: rem } : {}) };
    const id = isNew ? uid() : t.id;
    update((st) => {
      if (isNew) st.tasks.unshift({ id, done: false, ...vals });
      else Object.assign(st.tasks.find((x) => x.id === id) || {}, vals);
      // A planned task moves along when its date or time changes.
      const b = st.blocks.find((x) => x.id === planned?.id);
      if (b && vals.due && vals.time && (vals.due !== before.due || vals.time !== before.time || vals.minutes !== Number(before.minutes))) {
        const start = toMin(vals.time);
        Object.assign(b, { date: vals.due, start: fromMin(start), end: endTime(start + Math.min(vals.minutes, 1425)) });
      }
      if (b) Object.assign(b, { note: title, typeId: vals.typeId });
    });
    close();
    if (place.checked && !placeRow.hidden && onPlace) onPlace(getState().tasks.find((x) => x.id === id));
  };

  dlg.append(h('form', { method: 'dialog', onsubmit: save },
    h('div', { class: 'dialog-head' }, h('h2', {}, isNew ? 'New task' : 'Task'), remBox),
    field('Title', name),
    h('div', { class: 'field-row' }, field('Date', date), field('Time', time)),
    h('div', { class: 'chip-row' }, quick('Today', 0), quick('Tomorrow', 1), quick('In a week', 7),
      h('button', { type: 'button', class: 'chip-btn', onclick: () => { date.value = ''; time.value = ''; syncPlace(); } }, 'No date')),
    h('div', { class: 'field-row' }, field('Takes', len), field('Category', cat)),
    field('Notes', notes),
    planned ? h('p', { class: 'dialog-note' }, `📅 On the calendar ${parse(planned.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${planned.start}; it moves with the date and time.`) : placeRow,
    h('div', { class: 'dialog-actions' },
      isNew ? null : h('button', { type: 'button', class: 'btn danger', onclick: () => { removeTask(t); close(); } }, 'Delete'),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel'),
      h('button', { type: 'submit', class: 'btn primary' }, isNew ? 'Add' : 'Save'))));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  if (isNew && !preset) name.focus(); else name.blur();
  return dlg;
}

const removeTask = (t) => removeWithUndo(`Deleted ${t.title}`, (st) => {
  st.tasks = st.tasks.filter((x) => x.id !== t.id);
  st.blocks.forEach((b) => { if (b.taskId === t.id) delete b.taskId; });
  if (t.gid) st.tasksGone = [...(st.tasksGone || []), t.gid]; // delete it in Google Tasks too
});

// Tasks still to do: by date and time, those without a date last.
export const openTasks = (s) => s.tasks.filter((t) => !t.done)
  .sort((a, b) => ((a.due || '9999') + (a.time || '99')).localeCompare((b.due || '9999') + (b.time || '99')) || a.title.localeCompare(b.title));

export function taskPanel({ onDragStart, onPlace, onClose }) {
  const s = getState();
  const open = openTasks(s);
  const done = s.tasks.filter((t) => t.done);
  const demo = s.tasks.some((t) => t.demo);

  const input = h('input', {
    class: 'task-add', placeholder: '+ Add a task', maxlength: 80,
    onkeydown: (e) => {
      if (e.key !== 'Enter' || !e.target.value.trim()) return;
      const title = e.target.value.trim();
      update((st) => st.tasks.unshift({ id: uid(), title, due: '', time: '', minutes: 15, typeId: st.blockTypes.find((c) => c.id === 'errands')?.id || st.blockTypes[0]?.id, done: false }));
      requestAnimationFrame(() => document.querySelector('.task-add')?.focus());
    },
  });

  return h('aside', { class: 'task-panel', onpointerdown: (e) => e.stopPropagation() },
    h('div', { class: 'task-head' },
      h('h3', {}, 'Tasks'),
      h('span', { class: 'muted small' }, `${open.length} open`),
      h('span', { class: 'spacer' }),
      h('button', { class: 'icon-btn', title: 'Hide tasks', onclick: onClose }, '✕')),
    demo ? h('div', { class: 'task-demo' },
      'Example tasks — connect Google Tasks in Settings → Sync to see your own. ',
      h('button', { class: 'link-btn', onclick: () => update((st) => { st.tasks = st.tasks.filter((t) => !t.demo); }) }, 'Remove examples')) : null,
    h('div', { class: 'task-add-row' }, input,
      h('button', { class: 'btn task-add-more', title: 'Add with date, time and notes', onclick: () => {
        const title = input.value.trim();
        input.value = '';
        taskDialog(null, { onPlace, title });
      } }, '＋')),
    h('p', { class: 'task-tip muted small' }, onDragStart ? '📅 puts a task on the calendar at its date and time · or drag ⠿ to any spot.' : '📅 puts a task on the calendar at its date and time.'),
    h('ul', { class: 'task-list' }, open.map((t) => taskRow(s, t, onDragStart, onPlace))),
    done.length ? h('button', { class: 'link-btn task-done-toggle', onclick: () => { panel.showDone = !panel.showDone; update(() => {}); } },
      `${panel.showDone ? '▾' : '▸'} Completed (${done.length})`) : null,
    panel.showDone ? h('ul', { class: 'task-list' }, done.map((t) => taskRow(s, t, onDragStart, onPlace))) : null
  );
}
