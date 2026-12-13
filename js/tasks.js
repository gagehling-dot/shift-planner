// Tasks panel beside the week: a to-do list you can drag onto free time.
// With Google Tasks switched on (Settings → Sync), this list and Google's stay in step.
import { getState, update, uid, blockType } from './store.js';
import { fmtDur, parse, iso, today, addDays } from './dates.js';
import { h } from './ui.js';

const LENGTHS = [15, 30, 45, 60, 90, 120, 180];
const panel = { showDone: false, editing: null, editingDue: null };

const dueLabel = (due, time) => {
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

  const title = panel.editing === t.id
    ? h('input', {
      class: 'task-title-input', value: t.title, maxlength: 80,
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { panel.editing = null; e.target.value = t.title; e.target.blur(); } },
      onblur: (e) => { panel.editing = null; const v = e.target.value.trim(); v && v !== t.title ? editTask(t.id, (x) => (x.title = v)) : update(() => {}); },
    })
    : h('span', { class: 'task-title', title: 'Click to rename', onclick: () => { panel.editing = t.id; update(() => {}); } }, t.title);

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
        panel.editingDue === t.id ? null : h('button', {
          class: `task-due ${due ? due.cls : 'none'}`, title: 'Set date and time',
          onclick: () => { panel.editingDue = t.id; update(() => {}); },
        }, due ? `🕑 ${due.text}` : '+ date'),
        planned ? h('span', { class: 'task-planned', title: 'Planned in your week' },
          `📅 ${parse(planned.date).toLocaleDateString('en-GB', { weekday: 'short' })} ${planned.start}`) : null
      ),
      panel.editingDue === t.id ? dueEditor(t) : null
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
    h('button', { class: 'task-delete', title: 'Delete task', onclick: () => update((st) => {
      st.tasks = st.tasks.filter((x) => x.id !== t.id);
      st.blocks.forEach((b) => { if (b.taskId === t.id) delete b.taskId; });
      if (t.gid) st.tasksGone = [...(st.tasksGone || []), t.gid]; // delete it in Google Tasks too
    }) }, '✕')
  );
}

// Inline date + time fields under a task.
function dueEditor(t) {
  const date = h('input', { type: 'date', value: t.due || '' });
  const time = h('input', { type: 'time', value: t.time || '', step: 300 });
  const save = () => { panel.editingDue = null; editTask(t.id, (x) => { x.due = date.value; x.time = date.value ? time.value : ''; }); };
  const onKey = (e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { panel.editingDue = null; update(() => {}); } };
  date.addEventListener('keydown', onKey);
  time.addEventListener('keydown', onKey);
  return h('div', { class: 'task-due-edit' }, date, time,
    h('button', { class: 'tb-btn', title: 'Save', onclick: save }, '✓'),
    h('button', { class: 'tb-btn', title: 'Remove date', onclick: () => { panel.editingDue = null; editTask(t.id, (x) => { x.due = ''; x.time = ''; }); } }, '✕'));
}

export function taskPanel({ onDragStart, onPlace, onClose }) {
  const s = getState();
  const open = s.tasks.filter((t) => !t.done)
    .sort((a, b) => ((a.due || '9999') + (a.time || '99')).localeCompare((b.due || '9999') + (b.time || '99')) || a.title.localeCompare(b.title));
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
    input,
    h('p', { class: 'task-tip muted small' }, onDragStart ? '📅 puts a task on the calendar at its date and time · or drag ⠿ to any spot.' : '📅 puts a task on the calendar at its date and time.'),
    h('ul', { class: 'task-list' }, open.map((t) => taskRow(s, t, onDragStart, onPlace))),
    done.length ? h('button', { class: 'link-btn task-done-toggle', onclick: () => { panel.showDone = !panel.showDone; update(() => {}); } },
      `${panel.showDone ? '▾' : '▸'} Completed (${done.length})`) : null,
    panel.showDone ? h('ul', { class: 'task-list' }, done.map((t) => taskRow(s, t, onDragStart, onPlace))) : null
  );
}
