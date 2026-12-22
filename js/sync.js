// Google Drive sync: keeps the same data on every device.
// Everything is stored in one hidden file in the user's own Google Drive ("app data" folder:
// only this app can see it). The browser talks to Google directly; there's no other server.
//
// How it decides: each device remembers the version it last synced. If only Google's copy
// changed since then, it's downloaded; if only this device changed, it's uploaded; if both did,
// the changes are combined item by item (merge.js), using the last version both had (BASE_KEY).
// The copy from before is kept in this browser (SAFETY_KEY).
import { getState, update, replaceAll, onLocalChange } from './store.js';
import { mergeStates, countChanges } from './merge.js';
import { inMacApp, helperOn, hasPass, forgetPass, goSignIn, backFromGoogle, renew } from './signin.js';

const CLIENT_ID = '951988140401-gdr46l4qcmq523edkvnavs05nevavgen.apps.googleusercontent.com';
const SCOPES = 'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/userinfo.email';
// Google Calendar: only calendars this app creates (it can't see or change your other calendars).
export const CAL_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
export const TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';
const FILE = 'shiftplanner.json';
const META_KEY = 'shiftplanner.sync'; // { connected, email, syncedAt, fileId }
const TOKEN_KEY = 'shiftplanner.gtoken'; // { token, exp } — Google access tokens last one hour
const SAFETY_KEY = 'shiftplanner.before-sync';
const BASE_KEY = 'shiftplanner.base'; // the data as it was when this device last matched Google Drive
// Display settings that belong to one device, not to your data.
const DEVICE_SETTINGS = ['showTasks', 'showPlan', 'dayCount', 'lastBackup', 'sideFolded'];

let meta = read(META_KEY) || { connected: false };
let token = read(TOKEN_KEY);
let status = { state: meta.connected ? 'paused' : 'off', at: null, message: '' };
let choice = null; // first connect on a device with a different copy on Drive: { remote, remoteAt, fileId }
const listeners = new Set();

function read(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
const saveBase = (data) => { try { localStorage.setItem(BASE_KEY, JSON.stringify(data)); } catch { localStorage.removeItem(BASE_KEY); } }; // no room: newer copy wins, as before
const saveMeta = () => localStorage.setItem(META_KEY, JSON.stringify(meta));
const setStatus = (next) => { status = { ...status, ...next }; listeners.forEach((l) => l()); };

export const syncStatus = () => ({ ...status, connected: meta.connected, email: meta.email, choice, helper: helperOn(), stays: hasPass() });
export const onSyncStatus = (fn) => listeners.add(fn);

// ----- Google sign-in -----
// With the sign-in helper (signin.js): once per device, then passes are renewed in the background.
// Without it, or while it's down: Google's small window (Identity Services, token model), for an hour.
let gisReady;
function loadGis() {
  gisReady ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { gisReady = null; reject(new Error('Could not reach Google. Are you online?')); };
    document.head.append(s);
  });
  return gisReady;
}
export const tokenValid = () => !!token && token.exp > Date.now() + 60_000;
export const hasScope = (scope) => tokenValid() && (token.scope || '').split(' ').includes(scope);
const wantedScopes = (extra) => [SCOPES, getState().settings.gcalOn ? CAL_SCOPE : '', getState().settings.gtasksOn ? TASKS_SCOPE : '', extra || ''].filter(Boolean).join(' ');

const setToken = ({ token: value, expiresIn, scope }) => {
  token = { token: value, exp: Date.now() + (Number(expiresIn) || 3600) * 1000, scope: scope || '' };
  localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
};
let helperDown = false;
let renewing = null; // several askers share one renewal
// Makes sure there's a valid one-hour pass, without a tap if possible. Resolves false if you need to sign in.
async function ensureToken() {
  if (token && token.exp > Date.now() + 10 * 60_000) return true;
  if (hasPass()) {
    renewing ||= renew()
      .then((r) => { if (r) setToken(r); helperDown = false; }, (e) => { helperDown = !e.gone; })
      .finally(() => (renewing = null));
    await renewing;
  }
  return tokenValid();
}

// Must be called from a tap (Google opens a small sign-in window, or its page if the helper is on).
async function signIn(extraScope) {
  if (helperOn() && !helperDown) await goSignIn({ clientId: CLIENT_ID, scope: wantedScopes(extraScope), email: meta.email, next: extraScope || 'connect' });
  if (inMacApp) { helperDown = false; throw new Error('The sign-in helper couldn’t be reached. Please try again later.'); } // Google's window doesn't work there
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: wantedScopes(extraScope),
      include_granted_scopes: true,
      login_hint: meta.email || undefined,
      callback: (r) => {
        if (r.error) return reject(new Error(r.error_description || r.error));
        setToken({ token: r.access_token, expiresIn: r.expires_in, scope: r.scope });
        resolve();
      },
      error_callback: (e) => reject(new Error(e?.type === 'popup_closed' ? 'Sign-in window was closed.' : e?.message || 'Sign-in failed.')),
    });
    client.requestAccessToken({ prompt: meta.connected && !extraScope ? '' : 'consent' });
  });
}

// raw: hand back any answer except "signed out" (the calendar code checks 404 / 409 itself).
export async function api(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token.token}`, ...(opts.headers || {}) } });
  if (res.status === 401) { token = null; localStorage.removeItem(TOKEN_KEY); throw Object.assign(new Error('Google sign-in expired.'), { expired: true }); }
  if (opts.raw) return res;
  if (!res.ok) throw new Error(`Google error ${res.status}`);
  return res;
}

// Ask for one more permission (must be called from a tap). Resolves true if it was granted.
// With the helper the page is left for Google's; onScopeAnswer then hears whether it was granted.
export async function requestScope(scope) {
  if ((await ensureToken()) && hasScope(scope)) return true;
  await signIn(scope);
  return hasScope(scope);
}
const scopeAnswers = new Map();
export const onScopeAnswer = (scope, fn) => scopeAnswers.set(scope, fn);

// Back from Google's sign-in page: get the passes, then carry on with what was started.
async function finishSignIn({ next, finish }) {
  setStatus({ state: 'syncing', message: '' });
  try {
    setToken(await finish());
    helperDown = false;
  } catch (e) {
    helperDown = !!e.down; // then the next tap opens Google's small window instead
    return setStatus({ state: meta.connected ? 'error' : 'off', message: e.message });
  }
  if (scopeAnswers.has(next)) await scopeAnswers.get(next)(hasScope(next));
  return connect();
}
// Pressed Back on Google's page: the app may come back just as it was left.
window.addEventListener('pageshow', (e) => {
  if (e.persisted && status.state === 'syncing' && !running) setStatus({ state: meta.connected ? 'paused' : 'off', message: '' });
});
// Run after each successful Drive sync (the calendar copy hooks in here).
const afterSync = new Set();
export const onSynced = (fn) => afterSync.add(fn);
export const notifyStatus = () => listeners.forEach((l) => l());

// ----- Drive file -----
async function findFile() {
  const q = encodeURIComponent(`name='${FILE}'`);
  const r = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,appProperties)`);
  const f = (await r.json()).files?.[0];
  return f ? { id: f.id, updatedAt: Number(f.appProperties?.updatedAt) || 0 } : null;
}
const download = async (id) => (await api(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).json();

async function upload(data, fileId) {
  const metaPart = fileId
    ? { appProperties: { updatedAt: String(data.updatedAt || 0) } }
    : { name: FILE, parents: ['appDataFolder'], appProperties: { updatedAt: String(data.updatedAt || 0) } };
  const boundary = `sp${Math.random().toString(36).slice(2)}`;
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metaPart)}\r\n`
    + `--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n--${boundary}--`;
  const url = fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart&fields=id`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';
  const r = await api(url, { method: fileId ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  return (await r.json()).id;
}

// Shared data only (this device's display settings stay as they are).
function shareable(s) {
  const copy = JSON.parse(JSON.stringify(s));
  DEVICE_SETTINGS.forEach((k) => delete copy.settings?.[k]);
  return copy;
}
function applyRemote(remote) {
  const local = getState();
  localStorage.setItem(SAFETY_KEY, JSON.stringify(local)); // just in case
  const merged = JSON.parse(JSON.stringify(remote));
  merged.settings = { ...merged.settings };
  DEVICE_SETTINGS.forEach((k) => { if (local.settings?.[k] !== undefined) merged.settings[k] = local.settings[k]; });
  replaceAll(merged, { fromSync: true });
}

// Changes made here that haven't reached Google Drive yet.
export function waitingChanges() {
  if (!meta.connected || choice || (getState().updatedAt || 0) <= (meta.syncedAt || 0)) return 0;
  const base = read(BASE_KEY);
  return base ? countChanges(base, shareable(getState())) : 1;
}

// ----- the sync itself -----
let running = null;
let again = false;
let retried = false; // a pass Google refused is renewed once, not over and over
export function syncNow() {
  if (!meta.connected || choice) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    if (!tokenValid() && !hasPass()) { setStatus({ state: 'paused', message: '' }); return; }
    setStatus({ state: 'syncing' });
    const signedIn = await ensureToken();
    if (!meta.connected) return; // disconnected in the meantime
    if (!signedIn) {
      setStatus(hasPass() ? { state: 'error', message: 'The sign-in helper couldn’t be reached.' } : { state: 'paused', message: '' });
      return;
    }
    try {
      const synced = meta.syncedAt || 0;
      const file = await findFile();
      if (!file) {
        const data = shareable(getState());
        meta.fileId = await upload(data, null);
        meta.syncedAt = data.updatedAt || 0;
        saveBase(data);
      } else {
        meta.fileId = file.id;
        const remote = file.updatedAt !== synced ? await download(file.id) : null;
        // Looked at only now: something may have been edited here during the download.
        const mine = shareable(getState());
        const mineAt = mine.updatedAt || 0;
        const localChanged = mineAt > synced;
        const base = read(BASE_KEY);
        if (remote && localChanged && base) {
          const both = mergeStates(base, mine, remote, mineAt >= file.updatedAt);
          both.updatedAt = Math.max(Date.now(), mineAt + 1, file.updatedAt + 1);
          applyRemote(both);
          await upload(both, file.id);
          meta.syncedAt = both.updatedAt;
          saveBase(both);
        } else if (remote && (!localChanged || file.updatedAt >= mineAt)) {
          applyRemote(remote);
          meta.syncedAt = file.updatedAt;
          saveBase(remote);
        } else if (localChanged) {
          await upload(mine, file.id);
          meta.syncedAt = mineAt;
          saveBase(mine);
        } else if (!base) saveBase(mine);
      }
      saveMeta();
      retried = false;
      setStatus({ state: 'ok', at: Date.now(), message: '' });
      afterSync.forEach((fn) => fn());
    } catch (e) {
      if (e.expired && hasPass() && !retried) { retried = true; again = true; }
      setStatus(e.expired ? { state: 'paused', message: '' } : { state: 'error', message: e instanceof TypeError ? 'Google couldn’t be reached.' : e.message });
    }
  })().finally(() => {
    running = null;
    if (again) { again = false; syncNow(); }
  });
  return running;
}

// "Connect Google" / "Sync now" buttons: sign in if needed, then sync.
export async function connect() {
  try {
    setStatus({ state: 'syncing', message: '' });
    if (!(await ensureToken())) await signIn();
    if (!meta.email) {
      const r = await api('https://www.googleapis.com/oauth2/v3/userinfo');
      meta.email = (await r.json()).email || '';
    }
    if (!meta.connected) {
      // First time on this device: if Drive already has data, ask which copy to keep.
      const file = await findFile();
      if (file) {
        const remote = await download(file.id);
        // Not connected until that's answered, so closing the app now can't overwrite either copy.
        choice = { remote, remoteAt: file.updatedAt, fileId: file.id };
        return setStatus({ state: 'choose' });
      }
      meta.connected = true;
      meta.syncedAt = 0;
      saveMeta();
    }
    await syncNow();
  } catch (e) {
    setStatus({ state: meta.connected ? 'error' : 'off', message: e.message });
  }
}

// "Stay signed in" button: switches a device that still uses one-hour sign-ins over to the helper.
export async function staySignedIn() {
  try {
    setStatus({ state: 'syncing', message: '' });
    helperDown = false;
    await signIn();
  } catch (e) {
    setStatus({ state: 'error', message: e.message });
  }
}

// Answer to the first-connect question: 'drive' or 'device'.
export async function resolveChoice(which) {
  if (!choice) return;
  const { remote, remoteAt, fileId } = choice;
  choice = null;
  meta.connected = true;
  meta.fileId = fileId;
  if (which === 'drive') {
    applyRemote(remote);
    saveBase(remote);
    meta.syncedAt = remoteAt;
    saveMeta();
    setStatus({ state: 'ok', at: Date.now() });
  } else {
    // Keep this device's copy: make sure it counts as the newer one, then upload it.
    if ((getState().updatedAt || 0) <= remoteAt) update((st) => (st.updatedAt = remoteAt + 1), { quiet: true, fromSync: true });
    meta.syncedAt = remoteAt;
    saveMeta();
    await syncNow();
  }
}

export function disconnect() {
  // With the helper only this device forgets its pass: cancelling it at Google would sign out all your devices.
  if (!helperOn() && token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token.token, () => {});
  token = null;
  choice = null;
  meta = { connected: false };
  forgetPass();
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(BASE_KEY);
  saveMeta();
  setStatus({ state: 'off', at: null, message: '' });
}

// Numbers for the first-connect question.
export const summary = (s) => ({ shifts: s?.shifts?.length || 0, events: s?.blocks?.length || 0, tasks: s?.tasks?.length || 0, at: s?.updatedAt || 0 });

// ----- automatic syncing -----
let timer = null;
onLocalChange(() => {
  if (!meta.connected) return;
  clearTimeout(timer);
  if (document.visibilityState === 'hidden') { timer = null; syncNow(); return; }
  timer = setTimeout(() => { timer = null; syncNow(); }, 1500); // wait until you've stopped tapping for a moment
});
// Coming back: fetch what changed elsewhere. Leaving (switching apps, locking the phone): send a
// waiting change right away, while the phone still lets the app run for a moment.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') syncNow();
  else if (timer) { clearTimeout(timer); timer = null; syncNow(); }
});
window.addEventListener('online', () => syncNow());
setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 5 * 60_000);
const returned = backFromGoogle();
if (returned) setTimeout(() => finishSignIn(returned)); // once the calendar and tasks code is ready too
else syncNow(); // on opening the app
