// claim.js: the "On it" page (pack 23). A staff member taps the link in the staff chat post and lands here: no sign-in,
// no app, nothing tracked. One big green On it button (first tap wins), then, for whoever is doing it, Hand off (to
// anyone, to a named person, or a swap the other person confirms on their own phone).
//   claim.html#t=<token>  a real hotel's job: every step goes to the claim Edge Function (JSON), which checks the signed
//                         token and calls the database's narrow claim functions. The token is in the #fragment, so it
//                         never reaches the site's server, and the page sends no referrer.
//   claim.html#s=<token>  a swap offered to this person: yes or no.
//   claim.html#demo=<id>  the demo hotel in this browser (the same rules, from the engine). Nothing reaches anyone.
// The doer is the phone holding the secret the claim gave it (kept in this browser's localStorage, per job).
import { logoMark, icon } from './icons.js?v=24';
import { pageWords, CLAIM_LANGS, langOf, jobLine } from '../core/claimtext.js?v=24';
import { loadConfig } from './hotel.js?v=24';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
document.getElementById('logo')?.insertAdjacentHTML('afterbegin', logoMark);
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode: this visit only */ } } };

// ---- language: this phone's own (or the one tapped below), one of the seven
const browserLang = () => (navigator.languages || [navigator.language || 'en']).map((l) => String(l).toLowerCase().slice(0, 2)).find((l) => CLAIM_LANGS[l === 'fil' ? 'tl' : l]) || 'en';
let lang = langOf(store.get('turndown-lang') || browserLang());
let W = pageWords(lang);
const words = (s, v = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
const fill = (s, v = {}) => esc(words(s, v));

// ---- where it goes
const H = new URLSearchParams(location.hash.slice(1));
const demo = !!H.get('demo');
const mode = demo ? (H.get('swap') ? 'swap' : 'ticket') : H.get('s') ? 'swap' : H.get('t') ? 'ticket' : 'none';
let token = H.get('t') || H.get('s') || '';
let state = { v: null, sel: null, busy: false, error: null, done: null, hand: false, shared: null };

let api;
if (demo) api = await import('./claim-demo.js?v=24').then((m) => (H.get('swap') ? m.demoSwapApi(H.get('swap')) : m.demoApi(H.get('demo'))));
else {
  api = async (op, body) => {
    let cfg;
    try { cfg = await loadConfig(); } catch { return { status: 0, body: { error: 'offline' } }; }
    try {
      const r = await fetch(`${cfg.url}/functions/v1/claim`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.key }, body: JSON.stringify({ op, ...body }), referrerPolicy: 'no-referrer', credentials: 'omit' });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    } catch { return { status: 0, body: { error: 'offline' } }; }
  };
}
const keyOf = (v) => `turndown-claim:${v.hotelId}:${v.ticketId}`;
const mySecret = (v) => (v ? store.get(keyOf(v)) : null);

// ---- talking to the server
async function load() {
  if (mode === 'none') return fail('invalid');
  if (mode === 'swap') {
    const r = await api('swap_view', { s: token });
    if (r.status !== 200) return fail(r.body.error);
    state.v = { swap: r.body };
  } else {
    // The secret this phone holds for the job (if any) proves it is the doer's phone.
    const first = await api('view', { t: token, secret: state.v?.ticketId ? mySecret(state.v) : sniffSecret() });
    if (first.status !== 200) return fail(first.body.error);
    state.v = first.body;
    const sel = store.get(`turndown-claim-me:${first.body.hotelId}`);
    if (!state.sel) state.sel = first.body.holder && !first.body.claimed ? first.body.holder.id : (first.body.staff || []).some((x) => x.id === sel) ? sel : null;
  }
  state.error = null;
  draw();
}
// Before the first answer the job's id is unknown; the token carries it (hotel.ticket.expiry.signature).
function sniffSecret() {
  if (demo) return store.get(`turndown-claim:demo:${H.get('demo')}`);
  const [p, id] = token.split('.');
  if (!p || !id) return null;
  try {
    const b = atob(p.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice(0, (4 - (p.length % 4)) % 4));
    const h = [...b].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
    return store.get(`turndown-claim:${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}:${id}`);
  } catch { return null; }
}
function fail(code) { state.error = code || 'invalid'; draw(); }
const ERR = { invalid: 'invalid', expired: 'expired', gone: 'invalid', busy: 'busyTry', offline: 'offline', off: 'offline', server: 'offline' };

async function act(op, body) {
  if (state.busy) return null;
  state.busy = true; draw();
  const r = await api(op, body);
  state.busy = false;
  return r;
}
async function onIt() {
  const v = state.v;
  if (!state.sel) { $('#who-list')?.focus(); return; }
  const r = await act('claim', { t: token, staff: state.sel });
  if (r.status === 200) {
    store.set(keyOf(v), r.body.secret);
    store.set(`turndown-claim-me:${v.hotelId}`, state.sel);
    state.done = null;
    return load();
  }
  if (r.status === 409) { state.done = { kind: r.body.error === 'for_other' ? 'forOther' : 'taken', name: r.body.holder?.name || '' }; return load(); }
  return fail(ERR[r.body.error] ? r.body.error : 'offline');
}
async function handOff(form) {
  const v = state.v;
  const how = form.querySelector('[name=how]:checked')?.value || 'anyone';
  const reason = form.querySelector('[name=why]:checked')?.value || null;
  const secret = mySecret(v);
  let r;
  if (how === 'swap') {
    const withId = form.querySelector('#sw-who').value;
    if (!withId) return form.querySelector('#sw-who').focus();
    r = await act('swap', { t: token, secret, with: withId, take: form.querySelector('#sw-job')?.value || null, reason });
    if (r.status === 200) { state.shared = { url: r.body.url, name: r.body.with?.name || '' }; state.hand = false; return draw(); }
  } else {
    const to = how === 'person' ? form.querySelector('#ho-who').value : null;
    if (how === 'person' && !to) return form.querySelector('#ho-who').focus();
    r = await act('handoff', { t: token, secret, to, reason });
    if (r.status === 200) { store.set(keyOf(v), null); state.done = { kind: to ? 'handedName' : 'handedAnyone', name: r.body.to?.name || '' }; state.hand = false; return load(); }
  }
  if (r.status === 403) { store.set(keyOf(v), null); return load(); }
  if (r.status === 409) return load();
  return fail(r.body.error);
}
async function answerSwap(yes) {
  const r = await act('swap_answer', { s: token, accept: yes });
  if (r.status !== 200) { state.done = { kind: 'swapGone' }; return load(); }
  if (!yes) { state.done = { kind: 'swapNo' }; return draw(); }
  // Yes: this phone is now the doer of the job; open the job's own page.
  store.set(`turndown-claim:${r.body.hotel}:${r.body.ticket}`, r.body.secret);
  history.replaceState(null, '', new URL(r.body.url, location.href).hash);
  location.reload();
}

// ---- drawing
const cap = (x) => String(x).charAt(0).toUpperCase() + String(x).slice(1);
const prio = (p) => (p === 'urgent' || p === 'high' ? `<span class="pill ${p === 'urgent' ? 'terra' : 'peach'}">${esc(cap(p === 'urgent' ? W.urgent : W.high))}</span>` : '');
const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString(lang === 'en' ? 'en-GB' : lang, { hour: '2-digit', minute: '2-digit' }) : '');
function jobCard(t, hotel) {
  return `<section class="claim-job card" aria-label="${esc(jobLine(t))}"><p class="eyebrow">${t.no ? 'T-' + esc(t.no) : ''}${t.test ? ` <span class="pill test-chip">${esc(W.test)}</span>` : ''}</p>
    <h1>${esc(t.where)}</h1><p class="claim-task">${esc(t.task)}</p>${prio(t.priority) ? `<div class="row tight">${prio(t.priority)}</div>` : ''}</section>`;
}
function langBar() {
  return `<nav class="langs" aria-label="Language">${Object.entries(CLAIM_LANGS).map(([k, n]) => `<button type="button" data-lang="${k}" lang="${k}" aria-pressed="${k === lang}" class="${k === lang ? 'on' : ''}">${esc(n)}</button>`).join('')}</nav>
    <p class="muted small">${esc(W.privacy)}</p>${demo ? `<p class="note info small">${esc(W.demo)}</p>` : ''}`;
}
function notice() {
  const d = state.done;
  if (!d) return '';
  const text = { taken: fill(W.taken, { name: d.name }), forOther: fill(W.jobFor, { name: d.name }), handedAnyone: esc(W.handedAnyone), handedName: fill(W.handedName, { name: d.name }), swapNo: esc(W.swapNo), swapGone: esc(W.swapGone) }[d.kind];
  return text ? `<p class="note ${['taken', 'forOther', 'swapGone'].includes(d.kind) ? 'warn' : 'ok'}" role="status">${text}</p>` : '';
}
function draw() {
  document.documentElement.lang = lang;
  $('#foot').innerHTML = langBar();
  if (state.error) { view.innerHTML = `<section class="card claim-msg"><h1>${icon('alert')} ${esc(W[ERR[state.error] || 'invalid'])}</h1></section>`; return; }
  const v = state.v;
  if (!v) { view.innerHTML = `<p class="muted">${esc(W.loading)}</p>`; return; }
  if (v.swap) return drawSwap(v.swap);
  $('#hotel').textContent = v.hotel || '';
  const t = v.ticket;
  const doneish = t.state === 'done' || t.state === 'verified';
  let body = '';
  if (doneish || t.state === 'cancelled') body = `<p class="claim-state">${icon('check')} ${esc(doneish ? W.done : W.cancelled)}</p>`;
  else if (t.waiting) body = `<p class="claim-state">${icon('clock')} ${esc(W.waiting)}</p>`;
  else if (v.claimed && v.mine) body = mine(v);
  else if (v.claimed) body = `<p class="claim-state on" role="status">${icon('check')} <b>${fill(W.claimed, { name: v.holder.name })}</b> <small class="muted">${fill(W.sinceAt, { time: timeOf(v.since) })}</small></p>`;
  else body = picker(v);
  view.innerHTML = `${notice()}${jobCard(t, v.hotel)}${body}`;
}
function picker(v) {
  const forOne = v.holder && !v.claimed ? v.holder : null; // handed to someone, or given out by Nudge: only they tap
  const list = v.staff || [];
  return `<section class="claim-go">
    ${forOne ? `<p class="small">${fill(W.jobFor, { name: forOne.name })}</p>` : `<h2 id="who-h">${esc(W.who)}</h2>`}
    <div class="who-list" id="who-list" role="radiogroup" aria-labelledby="who-h" tabindex="-1">${list.map((x) => `<label class="who ${state.sel === x.id ? 'on' : ''}"><input type="radio" name="who" value="${esc(x.id)}" ${state.sel === x.id ? 'checked' : ''} ${forOne && forOne.id !== x.id ? 'disabled' : ''}><span>${esc(x.name)}</span></label>`).join('')}</div>
    <button type="button" class="onit" id="onit" ${state.sel && !state.busy ? '' : 'disabled'} aria-describedby="onit-hint">${state.busy ? '…' : forOne ? fill(W.iAm, { name: forOne.name }) : esc(W.onIt)}</button>
    <p class="muted small" id="onit-hint">${esc(forOne ? '' : W.firstWins)}${!state.sel ? ` ${esc(W.pick)}.` : ''}</p></section>`;
}
function mine(v) {
  const others = (v.staff || []).filter((x) => x.id !== v.holder.id);
  const jobs = v.jobs || [];
  if (state.shared) {
    const u = state.shared.url;
    const msg = `${words(W.swapTitle, { name: v.holder.name })}: ${u}`;
    return `<p class="claim-state on">${icon('check')} <b>${esc(W.youOnIt)}</b></p><section class="card share-box"><p>${fill(W.swapAsk, { name: state.shared.name })}</p>
      <div class="row">${navigator.share ? `<button type="button" class="btn" id="sh-native">${esc(W.share)}</button>` : ''}<a class="btn ghost" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener noreferrer">WhatsApp</a><button type="button" class="btn ghost" id="sh-copy">${esc(W.copy)}</button></div></section>`;
  }
  const opt = (list, val) => list.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  return `<p class="claim-state on" role="status">${icon('check')} <b>${esc(W.youOnIt)}</b> <small class="muted">${fill(W.sinceAt, { time: timeOf(v.since) })}</small></p>
    ${state.hand ? `<form class="card handoff" id="ho" onsubmit="return false"><h2>${esc(W.handOff)}</h2>
      <fieldset><legend class="sr">${esc(W.handOff)}</legend>
        <label class="check"><input type="radio" name="how" value="anyone" checked> <span>${esc(W.toAnyone)}</span></label>
        ${others.length ? `<label class="check"><input type="radio" name="how" value="person"> <span>${esc(W.toPerson)}</span></label><label class="sr" for="ho-who">${esc(W.toPerson)}</label><select id="ho-who"><option value="">${esc(W.chooseOther)}</option>${opt(others)}</select>
        <label class="check"><input type="radio" name="how" value="swap"> <span>${esc(W.swapWith)}</span></label><label class="sr" for="sw-who">${esc(W.swapWith)}</label><select id="sw-who"><option value="">${esc(W.chooseOther)}</option>${opt(others)}</select>
        <label class="small" for="sw-job">${esc(W.theirJob)}</label><select id="sw-job"><option value="">${esc(W.nothingBack)}</option>${jobs.map((j) => `<option value="${esc(j.ticket)}" data-staff="${esc(j.staff)}" hidden>${esc(jobLine(j))}</option>`).join('')}</select>` : ''}
      </fieldset>
      <fieldset class="chips"><legend class="small">${esc(W.reason)}</legend>${['closer', 'break', 'busy', 'other'].map((k) => `<label class="chip"><input type="radio" class="sr" name="why" value="${k}">${esc(W[k])}</label>`).join('')}</fieldset>
      <div class="row"><button type="button" class="btn" id="ho-go" ${state.busy ? 'disabled' : ''}>${esc(W.send)}</button><button type="button" class="btn ghost" id="ho-no">${esc(W.cancel)}</button></div></form>`
    : `<button type="button" class="btn ghost block" id="ho-open">${esc(W.handOff)}</button>`}`;
}
function drawSwap(sw) {
  $('#hotel').textContent = sw.hotel || '';
  if (!sw.open) { view.innerHTML = `${notice()}<section class="card claim-msg"><h1>${esc(W.swapGone)}</h1></section>`; return; }
  view.innerHTML = `${notice()}<section class="card claim-swap"><h1>${fill(W.swapTitle, { name: sw.from })}</h1>
    <p><b>${esc(W.youTake)}:</b> ${esc(jobLine(sw.ticket))}</p>${sw.take ? `<p><b>${fill(W.theyTake, { name: sw.from })}:</b> ${esc(jobLine(sw.take))}</p>` : ''}
    <button type="button" class="onit" id="sw-yes" ${state.busy ? 'disabled' : ''}>${esc(W.yesSwap)}</button><button type="button" class="btn ghost block" id="sw-no" style="margin-top:10px">${esc(W.noSwap)}</button></section>`;
}

// ---- taps
document.addEventListener('change', (e) => {
  if (e.target.name === 'who') { state.sel = e.target.value; draw(); $('#onit')?.focus(); }
  if (e.target.name === 'why') e.target.closest('.chips').querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.contains(e.target)));
  if (e.target.id === 'sw-who') { const f = $('#ho'); f.querySelector('[name=how][value=swap]').checked = true; for (const o of f.querySelectorAll('#sw-job option[data-staff]')) o.hidden = o.dataset.staff !== e.target.value; f.querySelector('#sw-job').value = ''; }
  if (e.target.id === 'ho-who') $('#ho [name=how][value=person]').checked = true;
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.lang) { lang = langOf(b.dataset.lang); W = pageWords(lang); store.set('turndown-lang', lang); return draw(); }
  if (b.id === 'onit') return onIt();
  if (b.id === 'ho-open') { state.hand = true; draw(); return $('#ho [name=how]')?.focus(); }
  if (b.id === 'ho-no') { state.hand = false; return draw(); }
  if (b.id === 'ho-go') return handOff($('#ho'));
  if (b.id === 'sw-yes') return answerSwap(true);
  if (b.id === 'sw-no') return answerSwap(false);
  if (b.id === 'sh-native') { try { await navigator.share({ text: `${state.shared.name}: ${state.shared.url}` }); } catch { /* closed */ } return; }
  if (b.id === 'sh-copy') { try { await navigator.clipboard.writeText(state.shared.url); b.textContent = W.copied; } catch { prompt(W.copy, state.shared.url); } }
});
// Another On it or swap link opened in this same tab: only the #fragment changed, so start over with it.
window.addEventListener('hashchange', () => location.reload());
// Back to the page after a while: read it again (someone else may have taken the job).
let lastLoad = Date.now();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastLoad > 15000 && !state.busy && !state.hand) { lastLoad = Date.now(); load(); } });
draw();
load();
