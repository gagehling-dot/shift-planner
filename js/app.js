import { subscribe } from './store.js';
import { renderWeek } from './week.js';
import { renderRoster } from './roster.js';
import { renderSetup } from './setup.js';
import { renderStats } from './stats.js';

const views = { week: renderWeek, month: renderRoster, roster: renderRoster, stats: renderStats, settings: renderSetup, setup: renderSetup /* old link */ };
const root = document.getElementById('view');

const current = () => (views[location.hash.slice(1)] ? location.hash.slice(1) : 'week');

function render() {
  const name = current();
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === ({ roster: 'month', setup: 'settings' }[name] || name)));
  views[name](root);
}

window.addEventListener('hashchange', () => {
  root.replaceChildren(); // fresh view (resets scroll positions)
  render();
});
subscribe(render);
render();
