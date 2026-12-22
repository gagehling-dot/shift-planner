// Staying signed in to Google, with the sign-in helper (helper/worker.js, runs at a hosting provider).
// Signing in goes to Google's page and back. The helper then hands this device a locked, long-lasting
// pass, and swaps it for a new one-hour pass whenever the old one runs out.
// Without a helper address the app uses Google's small sign-in window, every hour (see sync.js).
const HELPER_URL = 'https://shift-planner-signin.gagehling.workers.dev'; // '' switches the helper off
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const PASS_KEY = 'shiftplanner.gpass'; // the locked pass (only the helper can open it)
const FLOW_KEY = 'shiftplanner.signin'; // while you're on Google's page: { state, verifier, back, next, at }

const HELPER = location.hostname === 'localhost' ? '' : HELPER_URL;
const APP_URL = location.origin + location.pathname.replace(/index\.html$/, ''); // where Google sends you back to

export const helperOn = () => !!HELPER;
export const hasPass = () => !!HELPER && !!localStorage.getItem(PASS_KEY);
export const forgetPass = () => localStorage.removeItem(PASS_KEY);

const text = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const random = () => text(crypto.getRandomValues(new Uint8Array(32)));

const MESSAGES = {
  account: 'This Google account can’t be used with the app.',
  code: 'Sign-in took too long. Please try again.',
};
// Errors: gone = the pass no longer works; down = the helper can't help right now.
async function ask(path, body) {
  let res;
  let data = {};
  try {
    res = await fetch(HELPER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    data = await res.json();
  } catch { /* no connection, or not the helper's answer */ }
  if (res?.ok && data.token) return data;
  if (res?.status === 401 && data.error === 'pass') throw Object.assign(new Error('Google sign-in expired.'), { gone: true });
  throw Object.assign(new Error(MESSAGES[data.error] || 'The sign-in helper couldn’t be reached.'), { down: !MESSAGES[data.error] });
}

// Goes to Google's sign-in page. next: what to carry on with afterwards ('connect' or a scope).
export async function goSignIn({ clientId, scope, email, next }) {
  if (!navigator.onLine) throw new Error('Could not reach Google. Are you online?');
  const flow = { state: random(), verifier: random(), back: location.hash, next, at: Date.now() };
  const challenge = text(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(flow.verifier))));
  localStorage.setItem(FLOW_KEY, JSON.stringify(flow));
  location.assign(`${AUTH_URL}?${new URLSearchParams({
    client_id: clientId, redirect_uri: APP_URL, response_type: 'code', scope, state: flow.state,
    code_challenge: challenge, code_challenge_method: 'S256',
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', ...(email ? { login_hint: email } : {}),
  })}`);
  return new Promise(() => {}); // the page is about to be left
}

// Back from Google? Takes the code out of the address at once. Returns null on a normal start,
// else { next, finish } (finish gets the passes, or throws).
export function backFromGoogle() {
  const q = new URLSearchParams(location.search);
  if (!HELPER || !q.has('state') || !(q.has('code') || q.has('error'))) return null;
  let flow = null;
  try { flow = JSON.parse(localStorage.getItem(FLOW_KEY)); } catch { /* treated as missing */ }
  localStorage.removeItem(FLOW_KEY);
  history.replaceState(null, '', location.pathname + (flow?.back || ''));
  return {
    next: flow?.next || 'connect',
    async finish() {
      if (!flow || flow.state !== q.get('state') || Date.now() - flow.at > 15 * 60_000) throw new Error('Sign-in didn’t finish. Please try again.');
      if (q.has('error')) throw new Error(q.get('error') === 'access_denied' ? 'Sign-in was cancelled.' : 'Google sign-in failed. Please try again.');
      const r = await ask('/exchange', { code: q.get('code'), verifier: flow.verifier });
      localStorage.setItem(PASS_KEY, r.pass);
      return r;
    },
  };
}

// A new one-hour pass. Returns null if this device was disconnected in the meantime.
export async function renew() {
  const pass = localStorage.getItem(PASS_KEY);
  const same = () => localStorage.getItem(PASS_KEY) === pass;
  try {
    const r = await ask('/refresh', { pass });
    if (!same()) return null;
    if (r.pass) localStorage.setItem(PASS_KEY, r.pass);
    return r;
  } catch (e) {
    if (e.gone && same()) forgetPass();
    throw e;
  }
}
