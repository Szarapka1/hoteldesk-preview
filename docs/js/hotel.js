// hotel.js: the signed-in manager's own hotel record in Supabase (project ogenesavpelhekalfoqi).
// After Google sign-in (js/signin.js) the app asks my_hotel(). If there is none, the first-run card asks for the
// hotel's name, time zone and number of rooms and calls create_hotel(). The first caller becomes its manager.
// Only the public publishable key is here; the user's own access token comes from the session store (js/session.js:
// localStorage, so it survives a fresh tab).
// Signed-out visitors never reach this file's network calls: they get the demo hotel.

export const SB = 'https://ogenesavpelhekalfoqi.supabase.co';
export const KEY = 'sb_publishable_DLYwF9zHvIcQt-LljZVG0Q_s9gamqgM';
import { SESSION_KEY as SESSION, clearAuth } from './session.js?v=15';

export class HotelError extends Error {
  constructor(message, { kind = 'server', status = 0, code = '' } = {}) {
    super(message);
    this.kind = kind; // 'signin' (session missing or refused), 'network', 'input', 'server'
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------- session
export function readSession(storage) {
  try {
    const s = JSON.parse(storage.getItem(SESSION) || 'null');
    return s && s.access_token ? s : null;
  } catch { return null; }
}
// Token expiry is judged on the real clock: the demo app's clock.js moves Date.now() to the demo moment.
const realNow = () => (globalThis.__RealDate || Date).now();
// expires_at is in seconds (as Supabase returns it). A minute's margin so a call does not die in flight.
export function isExpired(session, now = realNow()) {
  return !!session?.expires_at && session.expires_at * 1000 < now + 60e3;
}
export function clearSession(storage) {
  clearAuth(storage);
}

async function readJson(r) {
  const text = await r.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}
const errText = (j) => (j && typeof j === 'object' ? j.message || j.msg || j.error_description || j.error || j.hint : typeof j === 'string' ? j : '') || '';

export async function refreshSession({ fetch, storage, session }) {
  if (!session?.refresh_token) throw new HotelError('Your sign-in has expired. Please sign in again.', { kind: 'signin' });
  let r;
  try {
    r = await fetch(`${SB}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
  } catch { throw new HotelError('Could not reach Turndown. Check the connection and try again.', { kind: 'network' }); }
  const j = await readJson(r);
  if (!r.ok || !j?.access_token) throw new HotelError('Your sign-in has expired. Please sign in again.', { kind: 'signin', status: r.status });
  const next = { access_token: j.access_token, refresh_token: j.refresh_token || session.refresh_token, expires_at: j.expires_at, user_id: j.user?.id || session.user_id };
  // Supabase rotates the refresh token: the new one must be kept, or the next refresh is refused.
  try { storage.setItem(SESSION, JSON.stringify(next)); } catch { /* storage blocked: this page still works with it */ }
  return next;
}

// One RPC call with the user's token. Refreshes an expired token first, and once more if the server says 401.
export async function rpc(name, body, { fetch, storage, now = realNow() }) {
  let session = readSession(storage);
  if (!session) throw new HotelError('You are not signed in.', { kind: 'signin' });
  if (isExpired(session, now)) session = await refreshSession({ fetch, storage, session });
  for (let attempt = 0; ; attempt++) {
    let r;
    try {
      r = await fetch(`${SB}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { apikey: KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body || {}),
      });
    } catch { throw new HotelError('Could not reach Turndown. Check the connection and try again.', { kind: 'network' }); }
    const j = await readJson(r);
    if (r.ok) return j;
    if (r.status === 401 && attempt === 0) { session = await refreshSession({ fetch, storage, session }); continue; }
    const code = (j && typeof j === 'object' && j.code) || '';
    if (r.status === 401 || (r.status === 403 && /jwt/i.test(errText(j)))) throw new HotelError('Your sign-in has expired. Please sign in again.', { kind: 'signin', status: r.status, code });
    throw new HotelError(errText(j) || `The server said ${r.status}.`, { kind: 'server', status: r.status, code });
  }
}

// ---------------------------------------------------------------- the hotel record
// my_hotel() may answer with a row, a list of rows, a JSON object, or nothing. One shape for the app.
export function normalizeHotel(x) {
  if (Array.isArray(x)) x = x[0];
  if (x && typeof x === 'object' && !x.name && x.my_hotel) x = x.my_hotel;
  if (Array.isArray(x)) x = x[0];
  if (!x || typeof x !== 'object' || !x.name) return null;
  const rooms = Number(x.room_count ?? x.rooms ?? x.roomCount);
  return {
    id: x.id || x.property_id || x.hotel_id || null,
    name: String(x.name),
    tz: x.timezone || x.tz || x.time_zone || null,
    rooms: Number.isFinite(rooms) && rooms > 0 ? rooms : null,
    role: x.role || x.my_role || null,
  };
}

export async function myHotel(deps) {
  return normalizeHotel(await rpc('my_hotel', {}, deps));
}

// create_hotel(name, tz, rooms). The parameter names are taken from the function's name in the handoff notes;
// if the live function names them p_name/p_tz/p_rooms instead, PostgREST says PGRST202 and we try that once.
export async function createHotel(input, deps) {
  const v = validateHotelInput(input);
  if (!v.ok) throw new HotelError(Object.values(v.errors)[0], { kind: 'input' });
  const { name, tz, rooms } = v.value;
  let out;
  try {
    out = await rpc('create_hotel', { name, tz, rooms }, deps);
  } catch (e) {
    if (e.code !== 'PGRST202') throw e;
    out = await rpc('create_hotel', { p_name: name, p_tz: tz, p_rooms: rooms }, deps);
  }
  // Read it back, so the app shows what the database holds. If the read-back is empty, use what was sent.
  let h = null;
  try { h = await myHotel(deps); } catch { /* fall back below */ }
  return h || normalizeHotel(out) || { id: typeof out === 'string' ? out : null, name, tz, rooms, role: 'manager' };
}

// ---------------------------------------------------------------- the first-run form
export const MAX_ROOMS = 300;
export function validateHotelInput({ name, tz, rooms } = {}, { zones = null } = {}) {
  const errors = {};
  const n = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!n) errors.name = 'Add your hotel\'s name.';
  else if (n.length > 80) errors.name = 'Keep the name under 80 characters.';
  const z = String(tz ?? '').trim();
  if (!z) errors.tz = 'Choose a time zone.';
  else if (zones && !zones.includes(z)) errors.tz = 'Choose a time zone from the list.';
  const raw = String(rooms ?? '').trim();
  const r = Number(raw);
  if (!raw || !Number.isInteger(r) || r < 1 || r > MAX_ROOMS) errors.rooms = `Rooms must be a whole number from 1 to ${MAX_ROOMS}.`;
  return { ok: !Object.keys(errors).length, errors, value: { name: n, tz: z, rooms: r } };
}

const FALLBACK_ZONES = ['UTC', 'Europe/London', 'Europe/Dublin', 'Europe/Lisbon', 'Europe/Madrid', 'Europe/Paris', 'Europe/Berlin', 'Europe/Rome', 'Europe/Amsterdam', 'Europe/Warsaw', 'Europe/Athens',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Vancouver', 'America/Toronto', 'America/Mexico_City', 'America/Sao_Paulo',
  'Asia/Dubai', 'Asia/Kolkata', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland', 'Africa/Johannesburg'];
export function timeZones(intl = globalThis.Intl) {
  let list = [];
  try { list = intl.supportedValuesOf('timeZone'); } catch { /* older browser */ }
  if (!list?.length) list = FALLBACK_ZONES.slice();
  if (!list.includes('UTC')) list = ['UTC', ...list];
  return list;
}
export function defaultTimeZone(intl = globalThis.Intl, zones = null) {
  let tz = '';
  try { tz = intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* no Intl */ }
  if (!tz || (zones && !zones.includes(tz))) return 'UTC';
  return tz;
}

// One submit at a time: a second tap while the first is on its way does nothing.
export function onceAtATime(fn) {
  let busy = false;
  const run = async (...a) => {
    if (busy) return undefined;
    busy = true;
    try { return await fn(...a); } finally { busy = false; }
  };
  run.busy = () => busy;
  return run;
}

// Words for the person, from an error.
export function errorWords(e) {
  if (e?.kind === 'signin') return 'Your sign-in has expired. Please sign in again.';
  if (e?.kind === 'network') return 'Could not reach Turndown. Check the connection and try again.';
  if (e?.kind === 'input') return e.message;
  if (e?.code === '23505' || /already/i.test(e?.message || '')) return 'You already have a hotel. Reload the page to open it.';
  return `Your hotel could not be created: ${e?.message || 'unknown error'}. Please try again.`;
}

// ---------------------------------------------------------------- the full-screen card (browser only)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function firstRunHtml({ user = null, zones, tz, logo = '' }) {
  const who = user?.name ? `Signed in as <b>${esc(user.name)}</b>${user.email ? ` (${esc(user.email)})` : ''}.` : 'Signed in.';
  return `<div class="fr-card" role="dialog" aria-modal="true" aria-labelledby="fr-h">
    <div class="fr-logo">${logo}<span>Turndown</span></div>
    <p class="eyebrow">First step</p>
    <h1 id="fr-h">Name your hotel</h1>
    <p class="muted">Three details to start. Nothing is sent to anyone.</p>
    <form id="fr-form" novalidate>
      <label for="fr-name">Hotel name</label>
      <input type="text" id="fr-name" name="name" autocomplete="organization" maxlength="80" required placeholder="e.g. The Harbour Inn" aria-describedby="fr-name-err">
      <p class="fr-err" id="fr-name-err" hidden></p>
      <div class="fr-two">
        <div><label for="fr-tz">Time zone</label>
          <select id="fr-tz" name="tz" aria-describedby="fr-tz-err">${zones.map((z) => `<option value="${esc(z)}"${z === tz ? ' selected' : ''}>${esc(z.replace(/_/g, ' '))}</option>`).join('')}</select>
          <p class="fr-err" id="fr-tz-err" hidden></p></div>
        <div><label for="fr-rooms">Number of rooms</label>
          <input type="number" id="fr-rooms" name="rooms" inputmode="numeric" min="1" max="${MAX_ROOMS}" step="1" value="24" required aria-describedby="fr-rooms-err">
          <p class="fr-err" id="fr-rooms-err" hidden></p></div>
      </div>
      <div class="note warn" id="fr-error" role="alert" hidden></div>
      <button class="btn big block" type="submit" id="fr-go">Create my hotel</button>
    </form>
    <p class="muted small fr-foot">${who} You become this hotel's manager. <button type="button" class="linkbtn" data-fr="demo">Look at the demo hotel instead</button> · <button type="button" class="linkbtn" data-fr="signout">Sign out</button></p>
  </div>`;
}

// Draw the card over the whole page. create(input) -> hotel; onDone(hotel) when it worked.
export function mountFirstRun({ document: doc = document, user, create, onDone, onDemo, onSignOut, logo = '', intl = globalThis.Intl }) {
  const zones = timeZones(intl);
  const tz = defaultTimeZone(intl, zones);
  const root = doc.createElement('div');
  root.className = 'firstrun';
  root.id = 'firstrun';
  root.innerHTML = firstRunHtml({ user, zones, tz, logo });
  doc.body.appendChild(root);
  doc.body.classList.add('noscroll');
  const q = (s) => root.querySelector(s);
  const go = q('#fr-go');
  const showErr = (field, text) => {
    const p = q(`#fr-${field}-err`);
    const input = q(`#fr-${field}`);
    p.hidden = !text; p.textContent = text || '';
    if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  };
  const banner = (text) => { const b = q('#fr-error'); b.hidden = !text; b.textContent = text || ''; };
  const submit = onceAtATime(async () => {
    const input = { name: q('#fr-name').value, tz: q('#fr-tz').value, rooms: q('#fr-rooms').value };
    const v = validateHotelInput(input, { zones });
    for (const f of ['name', 'tz', 'rooms']) showErr(f, v.errors[f]);
    banner('');
    if (!v.ok) { q(`#fr-${Object.keys(v.errors)[0]}`).focus(); return; }
    go.disabled = true; go.setAttribute('aria-busy', 'true'); go.textContent = 'Creating your hotel…';
    try {
      const hotel = await create(v.value);
      root.remove();
      doc.body.classList.remove('noscroll');
      onDone(hotel);
    } catch (e) {
      banner(errorWords(e));
      if (e?.kind === 'signin') { go.textContent = 'Sign in again'; go.disabled = false; go.removeAttribute('aria-busy'); go.onclick = (ev) => { ev.preventDefault(); onSignOut?.(true); }; return; }
      go.disabled = false; go.removeAttribute('aria-busy'); go.textContent = 'Create my hotel';
    }
  });
  q('#fr-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  root.addEventListener('click', (e) => {
    const a = e.target.closest('[data-fr]');
    if (!a) return;
    if (a.dataset.fr === 'demo') { root.remove(); doc.body.classList.remove('noscroll'); onDemo?.(); }
    if (a.dataset.fr === 'signout') onSignOut?.(false);
  });
  q('#fr-name').focus();
  return { root, submit };
}

// A plain full-screen message: loading, or a failure with what to do next.
export function mountNotice({ document: doc = document, title, text, actions = [], logo = '' }) {
  doc.getElementById('firstrun')?.remove();
  const root = doc.createElement('div');
  root.className = 'firstrun';
  root.id = 'firstrun';
  root.innerHTML = `<div class="fr-card" role="${actions.length ? 'alertdialog' : 'status'}" aria-labelledby="fr-h"><div class="fr-logo">${logo}<span>Turndown</span></div><h1 id="fr-h">${esc(title)}</h1><p class="muted">${esc(text)}</p>${actions.length ? `<div class="fr-acts">${actions.map((a, i) => `<button type="button" class="btn ${i ? 'ghost' : ''} block" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}</div>`;
  doc.body.appendChild(root);
  doc.body.classList.add('noscroll');
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) actions[Number(b.dataset.i)].run(); });
  return root;
}
export function unmountNotice(doc = document) {
  doc.getElementById('firstrun')?.remove();
  doc.body.classList.remove('noscroll');
}
