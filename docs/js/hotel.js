// hotel.js: the signed-in person's own hotel in Supabase. The project's address and its public (publishable) key come
// from the site's config.json (supabaseUrl, supabaseKey); the person's own access token comes from the session store
// (js/session.js: localStorage, so it survives a fresh tab) and is refreshed here when it expires.
// After Google sign-in (js/signin.js) the app asks my_hotel(). If there is none, the first-run card asks for the
// hotel's name, time zone and number of rooms and calls create_hotel(); the first caller becomes its owner.
// Signed-out visitors never reach this file's network calls: they get the demo hotel (except the report link page,
// which calls the hotel's anonymous report door with the link's own token).
import { SESSION_KEY as SESSION, clearAuth } from './session.js?v=24';

export class HotelError extends Error {
  constructor(message, { kind = 'server', status = 0, code = '' } = {}) {
    super(message);
    this.kind = kind; // 'signin' (session missing or refused), 'network', 'input', 'server'
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------- the site's settings
let configOnce = null;
export function loadConfig(fetchFn = (...a) => globalThis.fetch(...a)) {
  if (!configOnce) {
    configOnce = (async () => {
      let j = null;
      try { j = await (await fetchFn('config.json', { cache: 'no-store' })).json(); } catch { /* below */ }
      if (!j?.supabaseUrl || !j?.supabaseKey) { configOnce = null; throw new HotelError('This page could not read its settings (config.json). Check the connection and try again.', { kind: 'network' }); }
      return { url: String(j.supabaseUrl).replace(/\/+$/, ''), key: String(j.supabaseKey), googleClientId: j.googleClientId || null };
    })();
  }
  return configOnce;
}
const cfg = (deps) => {
  if (!deps?.config?.url || !deps.config.key) throw new HotelError('This page could not read its settings (config.json).', { kind: 'network' });
  return deps.config;
};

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
const NETWORK = 'Could not reach Turndown. Check the connection and try again.';

export async function refreshSession({ fetch, storage, session, config }) {
  if (!session?.refresh_token) throw new HotelError('Your sign-in has expired. Please sign in again.', { kind: 'signin' });
  const { url, key } = cfg({ config });
  let r; let j;
  // Never wait for ever (pack 24): a refresh that hangs would hold every request behind it.
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), READ_TIMEOUT) : null;
  try {
    r = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
      ...(ac ? { signal: ac.signal } : {}),
    });
    j = await readJson(r);
  } catch { throw new HotelError(ac?.signal.aborted ? SLOW : NETWORK, { kind: 'network', code: ac?.signal.aborted ? 'timeout' : '' }); } finally { if (timer) clearTimeout(timer); }
  if (!r.ok || !j?.access_token) throw new HotelError('Your sign-in has expired. Please sign in again.', { kind: 'signin', status: r.status });
  const next = { access_token: j.access_token, refresh_token: j.refresh_token || session.refresh_token, expires_at: j.expires_at, user_id: j.user?.id || session.user_id };
  // Supabase rotates the refresh token: the new one must be kept, or the next refresh is refused.
  try { storage.setItem(SESSION, JSON.stringify(next)); } catch { /* storage blocked: this page still works with it */ }
  return next;
}

// One request to the project with the person's token (refreshed first when expired, and once more if the server
// says 401). anon: the publishable key only (the report link page). raw: a Blob or bytes sent as they are.
// timeout (ms, pack 24): for READS only (load_hotel, my_hotel, polls). A request that takes longer is given up with a
// 'network' error (code 'timeout'), so a slow answer never leaves the page waiting for ever. Writes (apply_changes) get
// no timeout: giving up on one that the database may still finish would risk doing a step twice.
export const READ_TIMEOUT = 30000;
export const SLOW = 'Turndown is taking too long to answer. Check the connection and try again.';
export async function request(path, { method = 'GET', body, raw = null, type = 'application/json', anon = false, timeout = 0 } = {}, deps) {
  const { fetch, storage, now = realNow() } = deps;
  const { url, key } = cfg(deps);
  let session = null;
  if (!anon) {
    session = readSession(storage);
    if (!session) throw new HotelError('You are not signed in.', { kind: 'signin' });
    if (isExpired(session, now)) session = await refreshSession({ fetch, storage, session, config: deps.config });
  }
  for (let attempt = 0; ; attempt++) {
    let r; let j;
    const ac = timeout && typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), timeout) : null;
    try {
      const headers = { apikey: key, Accept: 'application/json', 'Content-Type': raw ? type : 'application/json' };
      if (session) headers.Authorization = `Bearer ${session.access_token}`;
      try {
        r = await fetch(url + path, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), ...(ac ? { signal: ac.signal } : {}) });
      } catch { throw new HotelError(ac?.signal.aborted ? SLOW : NETWORK, { kind: 'network', code: ac?.signal.aborted ? 'timeout' : '' }); }
      try { j = await readJson(r); } catch { throw new HotelError(ac?.signal.aborted ? SLOW : NETWORK, { kind: 'network', code: ac?.signal.aborted ? 'timeout' : '' }); }
    } finally { if (timer) clearTimeout(timer); }
    if (r.ok) return j;
    if (r.status === 401 && attempt === 0 && session) { session = await refreshSession({ fetch, storage, session, config: deps.config }); continue; }
    const code = (j && typeof j === 'object' && j.code) || '';
    if (session && (r.status === 401 || (r.status === 403 && /jwt/i.test(errText(j))))) throw new HotelError('Your sign-in has expired. Please sign in again.', { kind: 'signin', status: r.status, code });
    throw new HotelError(errText(j) || `The server said ${r.status}.`, { kind: 'server', status: r.status, code });
  }
}

export const rpc = (name, body, deps, opts = {}) => request(`/rest/v1/rpc/${name}`, { method: 'POST', body: body || {}, ...opts }, deps);
export const anonRpc = (name, body, deps) => request(`/rest/v1/rpc/${name}`, { method: 'POST', body: body || {}, anon: true }, deps);
// A read through the project's REST API (row-level security decides what comes back): path like 'member_invites?select=email'.
export const select = (path, deps, opts = {}) => request(`/rest/v1/${path}`, { ...opts }, deps);

// Photos: the private bucket ticket-photos, object names starting with the hotel's id.
export const PHOTO_BUCKET = 'ticket-photos';
const objectPath = (name) => String(name).split('/').map(encodeURIComponent).join('/');
export function uploadPhoto(name, blob, deps, { anon = false } = {}) {
  return request(`/storage/v1/object/${PHOTO_BUCKET}/${objectPath(name)}`, { method: 'POST', raw: blob, type: 'image/jpeg', anon }, deps);
}
export async function signedPhotoUrl(name, deps, expiresIn = 3600) {
  const j = await request(`/storage/v1/object/sign/${PHOTO_BUCKET}/${objectPath(name)}`, { method: 'POST', body: { expiresIn } }, deps);
  const u = j?.signedURL || j?.signedUrl;
  if (!u) throw new HotelError('The photo could not be opened.', { kind: 'server' });
  return /^https?:/.test(u) ? u : `${cfg(deps).url}/storage/v1${u.startsWith('/') ? '' : '/'}${u}`;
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
    memberId: x.member_id || null,
    departments: Array.isArray(x.departments) ? x.departments : [],
  };
}

export async function myHotel(deps) {
  return normalizeHotel(await rpc('my_hotel', {}, deps, { timeout: READ_TIMEOUT }));
}

// create_hotel(p_name, p_tz, p_rooms) as applied on 19 Dec (supabase/turndown-data.sql). Then read it back, so the
// app shows what the database holds.
export async function createHotel(input, deps) {
  const v = validateHotelInput(input);
  if (!v.ok) throw new HotelError(Object.values(v.errors)[0], { kind: 'input' });
  const { name, tz, rooms } = v.value;
  const out = await rpc('create_hotel', { p_name: name, p_tz: tz, p_rooms: rooms }, deps);
  let h = null;
  try { h = await myHotel(deps); } catch { /* fall back below */ }
  return h || { id: typeof out === 'string' ? out : null, name, tz, rooms, role: 'owner', memberId: null, departments: [] };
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
    <p class="muted small fr-foot">${who} You become this hotel's owner. <button type="button" class="linkbtn" data-fr="demo">Look at the demo hotel instead</button> · <button type="button" class="linkbtn" data-fr="signout">Sign out</button></p>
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
  root.innerHTML = `<div class="fr-card" role="${actions.length ? 'alertdialog' : 'status'}" aria-labelledby="fr-h"><div class="fr-logo">${logo}<span>Turndown</span></div><h1 id="fr-h">${esc(title)}</h1><p class="muted">${actions.length ? '' : '<span class="spinner" aria-hidden="true" style="display:inline-block;vertical-align:-4px;margin-right:8px"></span>'}${esc(text)}</p>${actions.length ? `<div class="fr-acts">${actions.map((a, i) => `<button type="button" class="btn ${i ? 'ghost' : ''} block" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}</div>`;
  doc.body.appendChild(root);
  doc.body.classList.add('noscroll');
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) actions[Number(b.dataset.i)].run(); });
  return root;
}
export function unmountNotice(doc = document) {
  doc.getElementById('firstrun')?.remove();
  doc.body.classList.remove('noscroll');
}
