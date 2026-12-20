// shell.js: what every page of the Turndown manager app shares: the record (ctx.S, the demo or the hotel's own),
// the signed-in person and what they may do, small rendering helpers, the sheet/panel and toasts.
import { icon } from './icons.js?v=24';
import { CATEGORY_LABELS } from '../core/parse.js?v=24';
import { DEPARTMENTS, locationLabel } from '../core/locations.js?v=24';
import { DEMO_USERS } from '../core/demo.js?v=24';
import { ACTIVE_STATES } from '../core/tickets.js?v=24';
import { openAttention } from '../core/conversation.js?v=24';
import { connectionStatus } from '../core/channels.js?v=24';
import { authStorage, readJsonItem, USER_KEY } from './session.js?v=24';
import { can } from '../core/access.js?v=24';
import { photoUrl, cachedPhotoUrl } from './data.js?v=24';
import { ago, hhmm, dayTime } from './time.js?v=24';
export { ago, hhmm, dayTime };

export const ctx = { S: null, ui: {}, render: () => {} };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (s, el = document) => el.querySelector(s);
export const LANG_NAMES = { en: 'English', es: 'Spanish', fr: 'French', pt: 'Portuguese', de: 'German', it: 'Italian', tl: 'Tagalog' };
export const STATE_LABEL = { open: 'Unassigned', assigned: 'Assigned', accepted: 'Accepted', in_progress: 'In progress', done: 'Completed', verified: 'Signed off', cancelled: 'Cancelled' };
export const PRIORITY_LABEL = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };
export const HK_LABEL = { clean: 'Clean', dirty: 'Dirty', inspected: 'Inspected', out_of_service: 'Out of service' };
export { CATEGORY_LABELS, DEPARTMENTS };

// The person using the app. A real hotel: the signed-in member (load_hotel's me: id, role, departments, name), so
// every step is recorded under their own id. The demo: its invented owner, Sophie Grant.
export function me() {
  const S = ctx.S;
  if (S && !S.demo && S.me) return S.me;
  return S?.users.find((u) => u.id === 'u1') || DEMO_USERS[0];
}
// What they may do (core/access.js). department: a job's department (a supervisor manages only their own).
export const may = (action, department = null) => !!ctx.S && can(me(), ctx.S.hotelId, action, { department });
export const managesHotel = () => may('settings'); // owner or manager: settings, staff, rooms, access, the chat link
// A supervisor works only their own departments' jobs; the database (apply_changes) refuses them a job with no
// department, so the app does not offer it either.
export const mayWork = (t) => (t && !t.department && me().role === 'supervisor' && me().departments?.length ? false : may('manage', t ? t.department || '' : null)); // act on this job (null: on some job)
export const isPerson = (id) => !!id && !!ctx.S?.users.some((u) => u.id === id);
export function signedInUser() {
  return readJsonItem(authStorage(), USER_KEY);
}

export const staff = (id) => ctx.S.staff.find((x) => x.id === id) || null;
export const where = (t) => locationLabel(t.location, ctx.S.areas);
export function actorName(by) {
  if (!by) return 'Someone';
  if (by === 'nudge' || by === 'agent') return 'Nudge';
  const s = staff(by);
  if (s) return s.name;
  const u = ctx.S.users.find((x) => x.id === by);
  if (u) return u.name;
  // A member who no longer has access (their id stays in the history).
  return /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(String(by)) ? 'A former member' : by;
}
const initials = (name) => String(name || '?').split(' ').map((x) => x[0]).join('').slice(0, 2);
export function avatar(id, size = 28) {
  const s = staff(id);
  const name = s?.name || actorName(id);
  const bg = id === 'nudge' ? 'var(--forest)' : s?.color || '#8a8574';
  return `<span class="avatar" style="background:${bg};width:${size}px;height:${size}px" aria-hidden="true">${id === 'nudge' ? 'N' : esc(initials(name))}</span>`;
}

export function toast(msg, ms = 3400) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

// The staff chat link of a real hotel, from its Bridges' own heartbeat (ctx.bridges, read by the app for owners and
// managers): "Connected" only when a Bridge reported in within 3 minutes AND says WhatsApp is linked.
export function bridgeStatus(now = new Date()) {
  const live = (ctx.bridges || []).filter((b) => !b.revoked);
  if (!live.length) return { state: 'none', label: 'Waiting to pair', tone: 'warn', detail: 'No Bridge is paired yet, so nothing reads the staff WhatsApp chat. Create a pairing code below and use it on the hotel computer. The report link and New ticket work meanwhile.' };
  const b = [...live].sort((x, y) => String(y.last_seen_at || '').localeCompare(String(x.last_seen_at || '')))[0];
  const wa = b.state?.whatsapp;
  const st = connectionStatus({ demo: false, status: b.paused ? 'paused' : 'ok', heartbeatAt: b.last_seen_at, bridgeStatus: wa === 'ok' ? 'linked' : wa || 'unknown' }, now);
  return { ...st, bridge: b };
}
export const bridgeSends = () => !!(ctx.bridges || []).some((b) => !b.revoked && !b.paused && b.send_enabled);
// The chats a Bridge was told to read (Settings > Chat connection > "Chats it reads", pack 24). The Bridge's own copy is
// bridges.listen (bridge_control 'listen'), which the app cannot read back; the hotel's record keeps what was saved, so
// it survives a reload: { id: 'reads:<bridge id>', kind: 'group', reads: true, bridge, groups: [{ jid, label }], staff,
// at, by }. kind 'group' on purpose: the monitor never treats it as a chat link (core/monitor.js), and staffGroup() and
// the database look only at id 'staff-group'. (Kept here, not in core/, so the server's engine bundle is unchanged.)
export const READS = 'reads:';
export const chatsRead = (s, bridgeId = null) => (s.connections || []).filter((c) => c.kind === 'group' && c.reads && String(c.id).startsWith(READS) && (!bridgeId || c.bridge === bridgeId));
// What the Bridge last reported it reads (its heartbeat; it reports the list it got at the heartbeat before).
export const toldBy = (b) => (b.state?.reading ? { groups: Array.isArray(b.state.reading.groups) ? b.state.reading.groups : [], staff: Number(b.state.reading.staff) || 0 } : null);
// The chats chosen for a Bridge (pack 24): the hotel's record of the last Save chats (it survives a reload), else what
// the Bridge itself reports. Before pack 24 only the Bridge's report was shown, so a reload before the Bridge's next two
// heartbeats (or a Bridge that does not report it) showed "Nothing chosen yet" although the choice had been saved.
export function chosenChats(b) {
  const rec = chatsRead(ctx.S || {}, b.bridge_id)[0] || null;
  if (rec) return { rec, groups: (rec.groups || []).map((g) => g.jid), staff: Number(rec.staff) || 0 };
  const told = toldBy(b);
  return told ? { rec: null, groups: told.groups, staff: told.staff } : null;
}
export const bridgeReads = (b) => chosenChats(b)?.groups || [];
// Will approving a message put it in a Bridge's queue? Only with a live Bridge that sends and, for a group, reads that
// group (the database's trigger checks the same; the Bridge checks its own allow-list again).
export const willQueue = (to) => !!to && (ctx.bridges || []).some((b) => !b.revoked && !b.paused && b.send_enabled && (!/@g\.us$/.test(to) || bridgeReads(b).includes(to)));


// One sheet at a time. On a phone it rises from the bottom; on a wide screen it is a panel on the right.
// Each open sheet adds one history entry, so the phone's Back button (or the browser's) closes the sheet instead of
// leaving the page. Closing it any other way takes that entry back off. `url` is the address shown while it is open.
let sheetEntry = false;
let ignorePop = 0;
function dropEntry() {
  if (!sheetEntry) return;
  sheetEntry = false;
  if (history.state?.tdSheet) { ignorePop++; history.back(); }
}
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop--; return; }
  if (sheetEntry && !history.state?.tdSheet) { sheetEntry = false; removeSheets(); ctx.onSheetBack?.(); }
});
export function openSheet(html, { label = 'Details', onClick, panel = false, title = '', wide = false, kind = '', url = null } = {}) {
  removeSheets();
  if (!sheetEntry) { history.pushState({ tdSheet: true }, '', url || location.href); sheetEntry = true; } else if (url) history.replaceState({ tdSheet: true }, '', url);
  const bg = document.createElement('div');
  bg.className = 'sheet-bg' + (panel ? ' as-panel' : '') + (wide ? ' wide' : '');
  if (kind) bg.dataset.kind = kind;
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}" tabindex="-1"><div class="sheet-top"><div class="grab"></div>${title ? `<span class="ttl">${esc(title)}</span>` : ''}<button class="iconbtn close" type="button" data-close aria-label="Close">${icon('x')}</button></div><div class="sheet-body">${html}</div></div>`;
  bg.addEventListener('click', (e) => {
    if (e.target === bg || e.target.closest('[data-close]')) return closeSheet();
    onClick?.(e, bg);
  });
  document.body.appendChild(bg);
  document.body.classList.add('noscroll');
  hydratePhotos(bg);
  bg.querySelector('.sheet').focus();
  return bg;
}
function removeSheets() {
  document.querySelectorAll('.sheet-bg').forEach((x) => x.remove());
  document.body.classList.remove('noscroll');
}
// Close the sheet (and its history entry). keepEntry: the page is moving on anyway (a new route).
export function closeSheet({ keepEntry = false } = {}) {
  const had = !!document.querySelector('.sheet-bg');
  removeSheets();
  if (keepEntry) sheetEntry = false;
  else if (had) dropEntry();
}
export const sheetBody = () => document.querySelector('.sheet-bg .sheet-body');
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

export function badgesFor(t, { overdue = false } = {}) {
  const b = [];
  b.push(`<span class="badge st-${t.state}">${STATE_LABEL[t.state]}</span>`);
  if (t.priority === 'urgent' || t.priority === 'high') b.push(`<span class="badge ${t.priority}">${PRIORITY_LABEL[t.priority]}</span>`);
  if (t.safety) b.push(`<span class="badge urgent">${icon('alert')}Safety</span>`);
  if (overdue) b.push(`<span class="badge high">${icon('clock')}Overdue</span>`);
  if (t.recurring) b.push(`<span class="badge plum">${icon('repeat')}Recurring</span>`);
  if (t.duplicates?.length) b.push(`<span class="badge">${t.duplicates.length + 1} reports</span>`);
  if (t.conflict) b.push(`<span class="badge urgent">Conflict</span>`);
  if (t.photos?.length) b.push(`<span class="badge">${icon('camera')}${t.photos.length}</span>`);
  return b.join('');
}

// Demo photos are AI-made pictures (img/*.jpg, or .png), never real guests or rooms. If a picture is missing the
// page shows a plain warm tile instead (window.tdImg in the page head does the .jpg -> .png -> tile fallback).
const PHOTO_BY_CATEGORY = { hvac: 'room12-ac', plumbing: 'tap-leak', hot_water: 'tap-leak', lock: 'door-handle', cleaning: 'room18-bed', linen: 'room18-bed', amenities: 'room18-bed', guest_request: 'room18-bed', furniture: 'room14-towel-rail' };
export function photoKey(t) {
  if (!t) return null;
  const loc = t.location ? `${t.location.kind}:${t.location.id}` : '';
  if (loc === 'room:12' && t.category === 'hvac') return 'room12-ac';
  if (loc === 'room:18') return 'room18-bed';
  if (loc === 'room:14') return 'room14-towel-rail';
  if (loc === 'room:9' && /plumbing|hot_water/.test(t.category)) return 'tap-leak';
  if (loc === 'area:reception') return 'door-handle';
  return PHOTO_BY_CATEGORY[t.category] || null;
}
export function photoImg(key, { cls = 'dphoto', alt = 'Demo photo (AI-made, not a real room)' } = {}) {
  if (!key) return `<span class="${cls} ph-warm" role="img" aria-label="${esc(alt)}"></span>`;
  return `<img class="${cls}" src="img/${key}.jpg" alt="${esc(alt)}" loading="lazy" onerror="tdImg(this)">`;
}
// A photo someone really attached (New ticket, the report link) carries its own picture (src, a small data: URL made
// by js/photo.js). Only the demo day's own photos, which have none, are shown with the AI-made demo pictures; any other
// photo without a picture shows the plain tile, never a stock picture that looks like evidence.
const ownSrc = (p) => (p && typeof p.src === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(p.src) ? p.src : null);
// A real hotel's photo is an object in its private bucket (p.path), shown through a short-lived signed URL that
// hydratePhotos() fills in after the page is drawn. A photo the Bridge could not download shows the plain tile.
const WAITING = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22%3E%3Crect width=%224%22 height=%223%22 fill=%22%23efe6d6%22/%3E%3C/svg%3E';
export function photoOf(t, p, opts = {}) {
  const src = ownSrc(p);
  if (src) return `<img class="${opts.cls || 'dphoto'}" src="${src}" alt="${esc(opts.alt || 'Photo attached to this job')}">`;
  if (p?.path && !ctx.S?.demo) return `<img class="${opts.cls || 'dphoto'}" data-photo="${esc(p.path)}" src="${esc(cachedPhotoUrl(p.path) || WAITING)}" alt="${esc(opts.alt || 'Photo attached to this job')}">`;
  return photoImg(p && !p.name?.startsWith?.('own:') && isDemoPhoto(t, p) ? photoKey(t) : null, { ...opts, alt: p && !ctx.S?.demo ? `${p.name || 'Photo'}: not available to show` : opts.alt });
}
export function hydratePhotos(root = document) {
  for (const img of root.querySelectorAll('img[data-photo]:not([data-ready])')) {
    img.dataset.ready = '1';
    photoUrl(img.dataset.photo).then((u) => { if (u) img.src = u; }).catch(() => { img.alt = 'The photo could not be opened'; img.removeAttribute('src'); img.classList.add('ph-warm'); });
  }
}
// The demo day's seeded photos are the ones the demo record was built with (before the manager touched anything).
function isDemoPhoto(t, p) { return !!ctx.S?.demo && !!p && !p.uploaded && (!ctx.S.builtAt || (p.at || '') <= ctx.S.builtAt); }
export const thumb = (t) => `<span class="thumb">${photoOf(t, t.photos[t.photos.length - 1], { cls: 'dphoto', alt: 'Photo' })}</span>`;

// ---- how a ticket reads on the board
export const isWide = () => matchMedia('(min-width: 1024px)').matches;
export const first = (name) => String(name || '').split(' ')[0];
export const ticketNo = (t) => (t.no ? 'T-' + t.no : '');
export const placeOf = (t) => where(t);
export const taskOf = (t) => t.task || t.title.replace(/, [^,]+$/, '');
export const ACTIVE = (t) => ACTIVE_STATES.has(t.state);
// The manager's yes is needed: a completed job waiting for sign-off, a safety sign-off, a suggestion, a message.
export const WAITING_TYPES = ['external_message', 'safety_signoff', 'suggestion'];
export const CHECKING_TYPES = ['connection', 'conflict', 'uncertain', 'unassigned', 'escalation', 'overdue'];
export function waitingItems(s) { return openAttention(s).filter((a) => WAITING_TYPES.includes(a.type)); }
export function checkingItems(s) { return openAttention(s).filter((a) => !WAITING_TYPES.includes(a.type)); }
export function awaitingSignoff(s) { return s.tickets.filter((t) => t.state === 'done' && !openAttention(s).some((a) => a.ticketId === t.id && a.type === 'safety_signoff')); }
// Waiting for something outside the job (a part, the guest...): set by a person on the ticket (core/conversation.js setWaiting).
export const WAIT_WORDS = { part: 'Waiting for part', guest: 'Waiting for guest', contractor: 'Waiting for contractor', other: 'Waiting' };
export const isHeld = (t) => ACTIVE(t) && !!t.waiting;
export function isWaiting(s, t) {
  return t.state === 'done' || openAttention(s).some((a) => a.ticketId === t.id && WAITING_TYPES.includes(a.type))
    || (!t.archivedAt && s.outbox.some((m) => m.ticketId === t.id && m.state === 'draft')); // a message about it waits for your yes (pack 23)
}
// Priority, always shown on a job (pack 23): Normal unless the words or a person said otherwise.
const PRIO_TONE = { urgent: 'terra', high: 'peach', normal: 'outline', low: 'outline' };
export const prioChip = (t) => `<span class="pill prio-chip ${PRIO_TONE[t.priority] || 'outline'}" data-prio="${esc(t.priority || 'normal')}">${esc(PRIORITY_LABEL[t.priority] || 'Normal')}</span>`;
// A job made while trying Turndown out (pack 23: ticket.test).
export const testChip = (t) => (t.test ? '<span class="pill test-chip" title="Test data, not a real job">Test</span>' : '');
// Where a job came from, in plain words: WhatsApp (and the group's name when known), the report link, an import, Turndown.
export function sourceWords(s, msg) {
  if (!msg) return 'Turndown';
  if (msg.source === 'web') return 'Staff report link';
  if (msg.source === 'import') return 'Imported';
  const chat = msg.chat && !/^\d{6,}@g\.us$/.test(msg.chat) ? msg.chat : null;
  return chat ? `WhatsApp · ${chat.replace(/\s*\(WhatsApp,\s*/i, ' (')}` : 'WhatsApp'; // "Riverside staff chat (WhatsApp, demo)" says WhatsApp once
}
// [label, tone] for the status pill. "Sent" only when the Bridge reported it sent (a real hotel with sending on);
// an approved message nobody has sent yet says "Approved", in the demo too (the demo never sends anything).
export function displayStatus(s, t) {
  const att = openAttention(s).filter((a) => a.ticketId === t.id);
  if (att.some((a) => a.type === 'conflict')) return ['Needs checking', 'bad'];
  if (t.state === 'done') return ['Awaiting approval', 'terra'];
  if (t.state === 'verified') return ['Done', 'sage'];
  if (t.state === 'cancelled') return ['Cancelled', ''];
  if (isHeld(t)) return [WAIT_WORDS[t.waiting.reason] || 'Waiting', 'outline'];
  if (t.state === 'in_progress') return ['In progress', 'peach'];
  if (t.state === 'accepted') return ['Accepted', 'peach'];
  if (t.state === 'open') return ['Reported', ''];
  if (s.outbox.some((m) => m.ticketId === t.id && m.state === 'sent' && m.kind === 'assignment')) return ['Sent', 'sand'];
  if (s.outbox.some((m) => m.ticketId === t.id && m.state === 'approved' && m.kind === 'assignment')) return ['Approved', 'sand'];
  return ['Assigned', 'sand'];
}
// The status alone: the priority has its own chip beside the task (pack 23: prioChip, on every job).
export function statusPill(s, t) {
  const [l, tone] = displayStatus(s, t);
  return `<span class="pill ${tone}">${esc(l)}</span>`;
}
// The latest thing said about a ticket in the chat (or what happened to it, when nothing was said).
export function lastUpdate(s, t) {
  const msgs = t.messageIds.map((id) => s.messages[id]).filter(Boolean).sort((a, b) => a.at.localeCompare(b.at));
  const m = msgs[msgs.length - 1];
  if (m) return { text: m.text || (m.photo ? 'Photo' : m.voice ? 'Voice note' : ''), at: m.at, photo: !!m.photo, by: m.fromName, msg: m };
  const d = s.outbox.filter((x) => x.ticketId === t.id).slice(-1)[0];
  if (d) return { text: d.state === 'sent' ? 'Message sent to worker by the Bridge' : d.state === 'approved' ? 'Message approved, not sent yet' : d.state === 'failed' ? 'Message not sent (the Bridge could not send it)' : d.state === 'rejected' ? 'Message not sent' : 'Message waiting for your approval', at: d.sentAt || d.approvedAt || d.createdAt || t.createdAt, photo: false, by: null };
  return { text: t.source === 'manager' ? 'Created in Turndown' : 'Reported', at: t.createdAt, photo: false, by: null };
}

export function emptyState(text) {
  return `<div class="empty"><p>${esc(text)}</p></div>`;
}
