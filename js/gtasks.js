// Google Tasks: two-way sync between the planner's task list and your "My Tasks" list in Google.
//
// Google holds title, date and done/not done. The planner adds what Google Tasks can't store:
// a time, a length and a category (kept in the planner and shared between your devices via Drive).
//
// How changes are spotted: for each linked task the planner remembers Google's last "updated"
// stamp (gUpdated) and a fingerprint of title/date/done at that moment (gHash).
//   changed in Google  → Google's "updated" differs from gUpdated
//   changed here       → the fingerprint differs from gHash
//   changed in both    → Google's version wins
import { getState, update, uid } from './store.js';
import { api, hasScope, requestScope, onScopeAnswer, TASKS_SCOPE, onSynced, tokenValid, notifyStatus } from './sync.js';
import { iso, addDays, today } from './dates.js';

const BASE = 'https://tasks.googleapis.com/tasks/v1';
const LIST = '@default'; // "My Tasks"
const LOCAL_KEY = 'shiftplanner.gtasks'; // this device's last run: { at, count, message }
const OLD_DONE_DAYS = 30; // completed long ago in Google: don't pull those in

let local = (() => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || {}; } catch { return {}; } })();
let working = false;
let again = false; // asked for while a run was going: run once more afterwards
const saveLocal = () => localStorage.setItem(LOCAL_KEY, JSON.stringify(local));

export const gtasksStatus = () => ({
  on: !!getState().settings.gtasksOn,
  allowed: hasScope(TASKS_SCOPE),
  signedIn: tokenValid(),
  working,
  at: local.at || null,
  count: local.count || 0,
  message: local.message || '',
});

// Notes only count once a task has some, so tasks synced before notes existed aren't all sent again.
const fingerprint = (t) => JSON.stringify([t.title || '', t.due || '', !!t.done, ...(t.notes ? [t.notes] : [])]);
const toGoogle = (t) => ({
  title: t.title || '',
  due: t.due ? `${t.due}T00:00:00.000Z` : null,
  status: t.done ? 'completed' : 'needsAction',
  ...(t.notes != null ? { notes: t.notes } : {}),
  ...(t.done ? {} : { completed: null }),
});
const fromGoogle = (g) => ({ title: g.title || '', due: g.due ? g.due.slice(0, 10) : '', done: g.status === 'completed', notes: g.notes || '' });
const json = (body) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function call(url, opts = {}, tries = 3) {
  const res = await api(url, { ...opts, raw: true });
  if ((res.status === 429 || res.status >= 500) && tries > 1) {
    await new Promise((r) => setTimeout(r, (4 - tries) * 1500));
    return call(url, opts, tries - 1);
  }
  return res;
}

async function fetchAll() {
  const out = [];
  let page = '';
  do {
    const r = await call(`${BASE}/lists/${LIST}/tasks?maxResults=100&showCompleted=true&showHidden=true&showDeleted=true&fields=items(id,title,notes,due,status,updated,deleted,completed),nextPageToken${page ? `&pageToken=${page}` : ''}`);
    if (!r.ok) throw new Error(`Google Tasks error ${r.status}`);
    const j = await r.json();
    out.push(...(j.items || []));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

export async function syncTasks() {
  const s0 = getState();
  if (!s0.settings.gtasksOn || !hasScope(TASKS_SCOPE)) return;
  if (working) { again = true; return; }
  working = true;
  local.message = '';
  notifyStatus();
  try {
    const remote = await fetchAll();
    const byGid = new Map(remote.map((g) => [g.id, g]));
    const oldDone = iso(addDays(today(), -OLD_DONE_DAYS));

    // 1. Deleted here → delete in Google.
    const gone = [...(getState().tasksGone || [])];
    for (const gid of gone) {
      const g = byGid.get(gid);
      if (g && !g.deleted) {
        const r = await call(`${BASE}/lists/${LIST}/tasks/${gid}`, { method: 'DELETE' });
        if (!r.ok && r.status !== 404) throw new Error(`Google Tasks error ${r.status}`);
      }
      byGid.delete(gid);
    }

    // 2. Work out what to change on each side.
    const pushes = []; // [plannerId, google body, gid or null]
    const pulls = new Map(); // plannerId -> Google task
    const removeIds = new Set();
    const adds = [];
    const s = getState();
    const linked = new Set(s.tasks.map((t) => t.gid).filter(Boolean));
    const same = (t, g) => { const f = fromGoogle(g); return f.title.trim() === (t.title || '').trim() && f.due === (t.due || '') && f.done === !!t.done; };
    for (const t of s.tasks) {
      if (t.demo) continue;
      if (!t.gid) {
        // Not linked (yet): if Google already has the same task, link the two instead of adding a copy
        // (sync was switched off and on again, or a run was cut off).
        const g = remote.find((x) => !x.deleted && !linked.has(x.id) && !gone.includes(x.id) && same(t, x));
        if (!g) { pushes.push([t.id, toGoogle(t), null]); continue; }
        linked.add(g.id);
        if (t.notes && t.notes !== (g.notes || '')) pushes.push([t.id, toGoogle(t), g.id]);
        else pulls.set(t.id, g);
        continue;
      }
      const g = byGid.get(t.gid);
      if (!g || g.deleted) { if (!gone.includes(t.gid)) removeIds.add(t.id); continue; } // deleted in Google
      const googleChanged = g.updated !== t.gUpdated;
      const hereChanged = fingerprint(t) !== t.gHash;
      if (googleChanged) pulls.set(t.id, g);
      else if (hereChanged) pushes.push([t.id, toGoogle(t), t.gid]);
    }
    for (const g of byGid.values()) {
      if (linked.has(g.id) || g.deleted || !g.title) continue;
      if (g.status === 'completed' && (g.completed || '').slice(0, 10) < oldDone) continue;
      adds.push(g);
    }

    // 3. Send this device's changes to Google.
    const pushed = new Map(); // plannerId -> Google's answer
    for (const [id, body, gid] of pushes) {
      const r = gid
        ? await call(`${BASE}/lists/${LIST}/tasks/${gid}`, { method: 'PATCH', ...json(body) })
        : await call(`${BASE}/lists/${LIST}/tasks`, { method: 'POST', ...json(body) });
      if (!r.ok) throw new Error(`Google Tasks error ${r.status}`);
      pushed.set(id, await r.json());
    }

    // 4. Apply everything to the planner in one go.
    const changed = gone.length || pushed.size || pulls.size || removeIds.size || adds.length;
    if (changed) {
      update((st) => {
        st.tasksGone = (st.tasksGone || []).filter((gid) => !gone.includes(gid));
        for (const t of st.tasks) {
          const g = pulls.get(t.id) || pushed.get(t.id);
          if (!g) continue;
          if (pulls.has(t.id)) {
            const f = fromGoogle(g);
            if (f.due !== t.due) t.time = f.due ? t.time : '';
            Object.assign(t, f);
          }
          t.gid = g.id;
          t.gUpdated = g.updated;
          t.gHash = fingerprint(fromGoogle(g)); // what Google has now (an edit made meanwhile still counts as new)
        }
        if (removeIds.size) {
          st.tasks = st.tasks.filter((t) => !removeIds.has(t.id));
          st.blocks.forEach((b) => { if (removeIds.has(b.taskId)) delete b.taskId; });
        }
        const defaultType = st.blockTypes.find((c) => c.id === 'errands')?.id || st.blockTypes[0]?.id || '';
        for (const g of adds) {
          const t = { id: uid(), ...fromGoogle(g), time: '', minutes: 15, typeId: defaultType, gid: g.id, gUpdated: g.updated };
          t.gHash = fingerprint(t);
          st.tasks.push(t);
        }
      });
    }
    local = { at: Date.now(), count: getState().tasks.filter((t) => t.gid).length, message: '' };
  } catch (e) {
    local.message = e.expired ? '' : e.message;
  } finally {
    working = false;
    saveLocal();
    notifyStatus();
    if (again) { again = false; setTimeout(() => syncTasks(), 300); }
  }
}

function refused() {
  local.message = 'Google Tasks access wasn’t allowed.';
  saveLocal();
  notifyStatus();
}
// Settings buttons (from a tap).
export async function enableTasks() {
  try {
    if (!hasScope(TASKS_SCOPE) && !(await requestScope(TASKS_SCOPE))) return refused();
    // The example tasks were only placeholders until Google Tasks is connected.
    update((st) => { st.settings.gtasksOn = true; st.tasks = st.tasks.filter((t) => !t.demo); });
    await syncTasks();
  } catch (e) {
    local.message = e.message;
    saveLocal();
    notifyStatus();
  }
}
export function disableTasks() {
  // Tasks stay in both places; they just stop being matched up.
  update((st) => {
    st.settings.gtasksOn = false;
    st.tasksGone = [];
    st.tasks.forEach((t) => { delete t.gid; delete t.gUpdated; delete t.gHash; });
  });
  local = {};
  saveLocal();
  notifyStatus();
}

// Back from Google's page after asking for this permission.
onScopeAnswer(TASKS_SCOPE, (granted) => (granted ? enableTasks() : refused()));

// After every Drive sync (after changes, on opening the app, every few minutes).
let timer = null;
onSynced(() => {
  clearTimeout(timer);
  timer = setTimeout(() => syncTasks(), 1500);
});

// For checking without contacting Google: what this device would send.
export const previewTasks = () => getState().tasks.filter((t) => !t.demo).map((t) => ({ title: t.title, gid: t.gid || null, body: toGoogle(t) }));
