// "Deleted … · Undo" note at the bottom of the screen, on every page.
// Undo puts back only what the delete took away: anything changed since then (by you, or by a
// sync in the background) stays, using the same item-by-item merge as the device sync.
import { getState, update, replaceAll } from './store.js';
import { mergeStates } from './merge.js';
import { h } from './ui.js';

const SHOW_MS = 8000;
const copy = () => JSON.parse(JSON.stringify(getState()));
let current = null; // { before, after, el, timer }

function hide() {
  if (!current) return;
  clearTimeout(current.timer);
  current.el.remove();
  current = null;
}

// Also used by the Mac app's menu bar panel. false: nothing to undo any more.
export function undoLast() {
  if (!current) return false;
  const { before, after } = current;
  hide();
  const now = copy();
  const next = mergeStates(after, before, now, true);
  // A restored task may already be gone from Google Tasks: let it link up or be added there again.
  const there = new Set(now.tasks.map((t) => t.id));
  for (const t of next.tasks) if (!there.has(t.id)) { delete t.gid; delete t.gUpdated; delete t.gHash; }
  replaceAll(next);
  return true;
}

// For deletes made in several steps: call it before, and the returned function (with the label) after.
export function undoPoint() {
  const before = copy();
  return (label) => {
    hide();
    const el = h('div', { class: 'undo-toast', role: 'status' },
      h('span', { class: 'undo-label' }, label),
      h('button', { class: 'link-btn', onclick: undoLast }, 'Undo'),
      h('button', { class: 'icon-btn', title: 'Dismiss', onclick: hide }, '✕'));
    document.body.append(el);
    current = { before, after: copy(), el, timer: setTimeout(hide, SHOW_MS) };
  };
}

// Deletes something (fn changes the state) and offers to undo it.
export function removeWithUndo(label, fn) {
  const done = undoPoint();
  update(fn);
  done(label);
}

// Cmd/Ctrl+Z does the same while the note is showing (not while typing).
window.addEventListener('keydown', (e) => {
  if (!current || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  e.preventDefault();
  undoLast();
});
