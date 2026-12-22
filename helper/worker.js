// Sign-in helper: keeps the Shift Planner signed in to Google. Runs at a hosting provider, not in the app.
//
// Google gives an app without a server only one-hour passes. With the client secret, which must
// not be in the app, Google also gives a long-lasting one. This helper gets it, locks it with a key
// only the helper knows, and hands it to the device to keep. Nothing is stored or logged here,
// and no planner data comes through.
//
// Secrets to set at the provider (never in this file):
//   GOOGLE_SECRET   the client secret of the app's web client in Google Cloud
//   LOCK_KEY        32 random bytes: openssl rand -base64 32   (changing it signs every device out)
//   ALLOWED_EMAIL   the one Google account that may use this
const CLIENT_ID = '951988140401-gdr46l4qcmq523edkvnavs05nevavgen.apps.googleusercontent.com';
const APP = 'https://gagehling-dot.github.io/shift-planner/';
const LABEL = new TextEncoder().encode('shift-planner-pass-1');

class Problem extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

const toText = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const toBytes = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

async function lockKey(env) {
  const raw = toBytes((env.LOCK_KEY || '').trim());
  if (raw.length !== 32) throw new Problem(500, 'setup');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function lock(refreshToken, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: LABEL }, await lockKey(env), new TextEncoder().encode(refreshToken));
  return `${toText(iv)}.${toText(new Uint8Array(box))}`;
}
async function unlock(pass, env) {
  const key = await lockKey(env);
  try {
    const [iv, box] = pass.split('.').map(toBytes);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: LABEL }, key, box));
  } catch { throw new Problem(401, 'pass'); } // changed, or locked with another key
}

async function google(url, opts) {
  let res;
  try { res = await fetch(url, opts); } catch { throw new Problem(502, 'google'); }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}
const askForToken = (env, fields) => google('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: env.GOOGLE_SECRET, ...fields }).toString(),
});
const answer = (d) => ({ token: d.access_token, expiresIn: Number(d.expires_in) || 3600, scope: d.scope || '' });

// After signing in: the one-time code from Google becomes a one-hour pass and a locked long-lasting one.
async function exchange({ code, verifier }, env, app) {
  if (typeof code !== 'string' || typeof verifier !== 'string') throw new Problem(400, 'request');
  const { ok, data } = await askForToken(env, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: app });
  if (!ok) throw data.error === 'invalid_grant' ? new Problem(400, 'code') : new Problem(502, 'google');
  const who = await google('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${data.access_token}` } });
  if (!who.ok) throw new Problem(502, 'google');
  const allowed = env.ALLOWED_EMAIL.trim().toLowerCase();
  if (who.data.email_verified !== true || String(who.data.email).toLowerCase() !== allowed) throw new Problem(403, 'account');
  if (!data.refresh_token) throw new Problem(502, 'google');
  return { ...answer(data), pass: await lock(data.refresh_token, env) };
}

// Every hour or so: a new one-hour pass.
async function refresh({ pass }, env) {
  if (typeof pass !== 'string') throw new Problem(400, 'request');
  const { ok, data } = await askForToken(env, { grant_type: 'refresh_token', refresh_token: await unlock(pass, env) });
  // Only "invalid_grant" means the permission is really gone; anything else may pass.
  if (!ok) throw data.error === 'invalid_grant' ? new Problem(401, 'pass') : new Problem(502, 'google');
  return { ...answer(data), ...(data.refresh_token ? { pass: await lock(data.refresh_token, env) } : {}) };
}

export default {
  async fetch(req, env) {
    const app = env.APP_URL || APP; // APP_URL is only for tests
    const origin = new URL(app).origin;
    if (req.headers.get('Origin') !== origin) return new Response('Not for you', { status: 403 });
    const headers = {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400', Vary: 'Origin', 'Cache-Control': 'no-store', 'Content-Type': 'application/json',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    try {
      const run = { '/exchange': exchange, '/refresh': refresh }[new URL(req.url).pathname];
      if (!run || req.method !== 'POST') throw new Problem(404, 'request');
      if (!env.GOOGLE_SECRET || !env.LOCK_KEY || !env.ALLOWED_EMAIL) throw new Problem(500, 'setup');
      const text = await req.text();
      if (text.length > 8000) throw new Problem(400, 'request');
      let body;
      try { body = JSON.parse(text); } catch { throw new Problem(400, 'request'); }
      return new Response(JSON.stringify(await run(body || {}, env, app)), { status: 200, headers });
    } catch (e) {
      const known = e instanceof Problem;
      return new Response(JSON.stringify({ error: known ? e.code : 'helper' }), { status: known ? e.status : 500, headers });
    }
  },
};
