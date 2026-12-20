import { subscribe } from './store.js';
import { renderWeekView, renderDay, placeTaskAndOpen } from './week.js';
import { renderWeekBars } from './weekbars.js';
import { renderRoster } from './roster.js';
import { renderSetup } from './setup.js';
import { renderStats } from './stats.js';
import { taskPanel } from './tasks.js';
import { PHONE_MQ, LANDSCAPE_MQ, isPhone, isLandscape } from './phone.js';
import { h } from './ui.js';
import { syncStatus, onSyncStatus, connect } from './sync.js';
import './gcal.js'; // Google Calendar copy runs after each sync
import './gtasks.js'; // and Google Tasks sync

// Tasks tab (phone): the task list as a full page.
const renderTasks = (root) => root.replaceChildren(h('div', { class: 'tasks-page' },
  taskPanel({ onPlace: placeTaskAndOpen, onClose: () => (location.hash = '#day') })));

const views = {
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
  const name = location.hash.slice(1);
  if (views[name]) return name;
  return isPhone() ? 'day' : 'week';
};

function render() {
  const name = current();
  document.body.classList.toggle('phone', isPhone());
  document.body.classList.toggle('landscape', isLandscape());
  const navName = { roster: 'month', setup: 'settings' }[name] || name;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === navName));
  views[name](root);
}

const setMenu = (open) => { menu.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open)); };
menuBtn.addEventListener('click', (e) => { e.stopPropagation(); setMenu(menu.hidden); });
document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) setMenu(false); });

window.addEventListener('hashchange', () => {
  setMenu(false);
  root.replaceChildren(); // fresh view (resets scroll positions)
  render();
});
PHONE_MQ.addEventListener('change', () => { root.replaceChildren(); render(); });
LANDSCAPE_MQ.addEventListener('change', () => { root.replaceChildren(); render(); });
// Header button when Google sync needs a tap (sign-in expired or an error).
const syncBtn = document.querySelector('.sync-btn');
const showSync = () => { const st = syncStatus(); syncBtn.hidden = !(st.connected && (st.state === 'paused' || st.state === 'error')); };
syncBtn.addEventListener('click', () => connect());
onSyncStatus(showSync);
showSync();

subscribe(render);
render();
