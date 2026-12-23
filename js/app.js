import { subscribe, getState, update } from './store.js';
import { renderOverview, nextShiftCard } from './overview.js';
import { renderRhythm, tickRhythm } from './rhythm.js';
import { renderWeekView, renderDay, placeTaskAndOpen, openDay } from './week.js';
import { iso, parse, today } from './dates.js';
import { renderWeekBars } from './weekbars.js';
import { renderRoster } from './roster.js';
import { renderSetup } from './setup.js';
import { renderStats } from './stats.js';
import { taskPanel } from './tasks.js';
import { PHONE_MQ, LANDSCAPE_MQ, isPhone, isLandscape, isDesk } from './phone.js';
import { h } from './ui.js';
import { syncStatus, onSyncStatus, connect, waitingChanges } from './sync.js';
import { gcalStatus } from './gcal.js'; // Google Calendar copy runs after each sync
import './gtasks.js'; // and Google Tasks sync
import './quickadd.js'; // ⌘K and the sidebar's Quick add button
import './macbridge.js'; // the Mac app's menu bar panel

// Tasks tab (phone): the task list as a full page.
const renderTasks = (root) => root.replaceChildren(h('div', { class: 'tasks-page' },
  taskPanel({ onPlace: placeTaskAndOpen, onClose: () => (location.hash = '#day') })));

const views = {
  overview: renderOverview, // Mac and desktop only
  rhythm: renderRhythm, // too
  day: renderDay,
  week: (root) => (isPhone() ? renderWeekBars(root) : renderWeekView(root)),
  month: renderRoster, roster: renderRoster,
  tasks: renderTasks,
  stats: renderStats,
  settings: renderSetup, setup: renderSetup /* old link */,
};
const root = document.getElementById('view');
const menuBtn = document.querySelector('.menu-btn');
const menu = document.querySelector('.menu-pop');

const current = () => {
  const name = location.hash.slice(1).split('/')[0];
  if (views[name] && (!['overview', 'rhythm'].includes(name) || isDesk())) return name;
  return isPhone() ? 'day' : isDesk() ? 'overview' : 'week';
};

// Links to one day, used by the widgets: #day/2026-12-24 or #day/today (#week/… opens its week). The date is taken out of
// the address afterwards, so the same link works again later.
function openLinkedDay() {
  const [, tab, day] = /^#(day|week)\/(today|\d{4}-\d\d-\d\d)$/.exec(location.hash) || [];
  if (!day) return;
  const date = day === 'today' ? iso(today()) : day;
  history.replaceState(null, '', `#${tab}`);
  if (iso(parse(date)) === date) openDay(date, tab);
}

function render() {
  const name = current();
  document.body.classList.toggle('phone', isPhone());
  document.body.classList.toggle('landscape', isLandscape());
  document.documentElement.classList.toggle('desk', isDesk());
  if (isDesk()) showSide();
  const navName = { roster: 'month', setup: 'settings' }[name] || name;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === navName));
  views[name](root);
}

// The Mac layout's sidebar: the next shift, and folding it to a strip of icons (in a narrow window it does that by itself).
const NARROW_MQ = window.matchMedia('(max-width: 1080px)');
const foldBtn = document.querySelector('.fold-btn');
function showSide() {
  const folded = NARROW_MQ.matches || !!getState().settings.sideFolded;
  document.documentElement.classList.toggle('folded', folded);
  foldBtn.disabled = NARROW_MQ.matches;
  foldBtn.title = NARROW_MQ.matches ? 'Make the window wider to see the whole sidebar' : folded ? 'Show the whole sidebar' : 'Fold the sidebar';
  foldBtn.setAttribute('aria-label', foldBtn.title);
  document.querySelector('.side-next').replaceChildren(nextShiftCard() || '');
}
foldBtn.addEventListener('click', () => update((st) => (st.settings.sideFolded = !st.settings.sideFolded)));
NARROW_MQ.addEventListener('change', () => { if (isDesk()) showSide(); });
// "in 2h", the time line and the date move on by themselves.
let minute = new Date().getMinutes();
function tick() {
  if (new Date().getMinutes() === minute || !isDesk() || document.hidden) return;
  minute = new Date().getMinutes();
  showSide();
  if (document.querySelector('dialog[open]')) return;
  if (current() === 'overview') renderOverview(root);
  if (current() === 'rhythm') tickRhythm(root);
}
setInterval(tick, 5000);
document.addEventListener('visibilitychange', tick);

const setMenu = (open) => { menu.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open)); };
menuBtn.addEventListener('click', (e) => { e.stopPropagation(); setMenu(menu.hidden); });
document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) setMenu(false); });

window.addEventListener('hashchange', () => {
  setMenu(false);
  openLinkedDay();
  root.replaceChildren(); // fresh view (resets scroll positions)
  render();
});
PHONE_MQ.addEventListener('change', () => { root.replaceChildren(); render(); });
LANDSCAPE_MQ.addEventListener('change', () => { root.replaceChildren(); render(); });
// Header button when Google sync needs a tap: amber if changes are waiting on this device,
// quiet if only the sign-in has run out. Hidden while everything is fine.
const syncBtn = document.querySelector('.sync-btn');
let syncedTimer = null;
function syncNote() {
  const st = syncStatus();
  if (!st.connected || !['paused', 'error'].includes(st.state)) {
    const cal = gcalStatus();
    return st.connected && st.state === 'ok' && cal.on && cal.message && !cal.working
      ? { warn: true, text: '⚠ Calendar not updated', title: `${cal.message} Tap to try again.` } : null;
  }
  const n = waitingChanges();
  const only = `${n} change${n === 1 ? ' is' : 's are'} only on this device.`;
  if (!navigator.onLine) return n ? { warn: true, text: `Offline · ${n} waiting`, title: `${only} Syncing goes on when you’re online again.` } : null;
  if (n) return { warn: true, text: `⚠ ${n} not synced`, title: `${only} ${st.message || `Tap to sign in to Google and send ${n === 1 ? 'it' : 'them'}.`}` };
  return st.state === 'error'
    ? { text: '⚠ Sync problem', title: `${st.message} Tap to try again.` }
    : { text: '↻ Sign in', title: 'The Google sign-in has run out. Tap to sign in and get changes from your other devices.' };
}
function showSync() {
  const { connected, state } = syncStatus();
  const note = syncNote();
  const asked = syncBtn.dataset.asked === 'yes'; // tapped: show how it goes
  clearTimeout(syncedTimer);
  if (note) delete syncBtn.dataset.asked;
  const text = note ? note.text : asked && state === 'syncing' ? 'Syncing…' : asked && connected && state === 'ok' ? '✓ Synced' : '';
  syncBtn.hidden = !text;
  syncBtn.textContent = text;
  syncBtn.title = note?.title || '';
  syncBtn.disabled = !note;
  syncBtn.classList.toggle('warn', !!note?.warn);
  if (text === '✓ Synced') syncedTimer = setTimeout(() => { delete syncBtn.dataset.asked; showSync(); }, 2500);
}
syncBtn.addEventListener('click', () => { syncBtn.dataset.asked = 'yes'; connect(); });
window.addEventListener('offline', showSync);
window.addEventListener('online', showSync);
onSyncStatus(showSync);
showSync();

subscribe(render);
openLinkedDay();
render();
