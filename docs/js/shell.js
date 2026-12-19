// shell.js: what every page of the Turndown manager app shares: the demo record, the signed-in person,
// small rendering helpers, the sheet/panel and toasts.
import { icon } from './icons.js';
import { CATEGORY_LABELS } from '../core/parse.js';
import { DEPARTMENTS, locationLabel } from '../core/locations.js';
import { DEMO_USERS } from '../core/demo.js';
import { ACTIVE_STATES } from '../core/tickets.js';
import { openAttention } from '../core/conversation.js';
import { demoPhoto } from './art.js';

export const ctx = { S: null, ui: {}, render: () => {} };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (s, el = document) => el.querySelector(s);
export const LANG_NAMES = { en: 'English', es: 'Spanish', fr: 'French', pt: 'Portuguese', de: 'German', it: 'Italian' };
export const STATE_LABEL = { open: 'Unassigned', assigned: 'Assigned', accepted: 'Accepted', in_progress: 'In progress', done: 'Completed', verified: 'Signed off', cancelled: 'Cancelled' };
export const PRIORITY_LABEL = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };
export const HK_LABEL = { clean: 'Clean', dirty: 'Dirty', inspected: 'Inspected', out_of_service: 'Out of service' };
export { CATEGORY_LABELS, DEPARTMENTS };

export function ago(iso, now = new Date()) {
  const m = Math.round((now - new Date(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' h ago';
  const d = Math.floor(h / 24);
  return d + (d === 1 ? ' day ago' : ' days ago');
}
export const hhmm = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const dayTime = (iso) => { const d = new Date(iso); const today = new Date().toDateString() === d.toDateString(); return today ? hhmm(iso) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + hhmm(iso); };

export function me() {
  return ctx.S.users.find((u) => u.id === 'u1') || DEMO_USERS[0];
}
export function signedInUser() {
  try { return JSON.parse(sessionStorage.getItem('turndown-user') || 'null'); } catch { return null; }
}

export const staff = (id) => ctx.S.staff.find((x) => x.id === id) || null;
export const where = (t) => locationLabel(t.location, ctx.S.areas);
export function actorName(by) {
  if (!by) return 'Someone';
  if (by === 'nudge' || by === 'agent') return 'Nudge';
  const s = staff(by);
  if (s) return s.name;
  const u = ctx.S.users.find((x) => x.id === by);
  return u ? u.name : by;
}
const initials = (name) => String(name || '?').split(' ').map((x) => x[0]).join('').slice(0, 2);
export function avatar(id, size = 28) {
  const s = staff(id);
  const name = s?.name || actorName(id);
  const bg = id === 'nudge' ? 'var(--forest)' : s?.color || '#8a8574';
  return `<span class="avatar" style="background:${bg};width:${size}px;height:${size}px" aria-hidden="true">${id === 'nudge' ? 'N' : esc(initials(name))}</span>`;
}

export function toast(msg) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3400);
}

// One sheet at a time. On a phone it rises from the bottom; on a wide screen it is a panel on the right.
export function openSheet(html, { label = 'Details', onClick, panel = false, title = '', wide = false, kind = '' } = {}) {
  closeSheet();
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
  bg.querySelector('.sheet').focus();
  return bg;
}
export function closeSheet() {
  document.querySelectorAll('.sheet-bg').forEach((x) => x.remove());
  document.body.classList.remove('noscroll');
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

// Demo photos are drawn, not real: there are no real guests or rooms behind them.
export function photoThumb(p, category) {
  return `<figure class="photo"><div class="ph">${demoPhoto(category)}</div>
    <figcaption><b>${p.purpose === 'completion' ? 'Completion' : p.purpose === 'report' ? 'Reported' : 'Update'}</b> · ${esc(p.byName || actorName(p.by))} · ${dayTime(p.at)}</figcaption></figure>`;
}
export const thumb = (category) => `<span class="thumb">${demoPhoto(category, { label: false })}</span>`;

// ---- how a ticket reads on the board
export const isWide = () => matchMedia('(min-width: 1024px)').matches;
export const first = (name) => String(name || '').split(' ')[0];
export const ticketNo = (t) => (t.no ? '#' + t.no : '');
export const placeOf = (t) => where(t);
export const taskOf = (t) => t.task || t.title.replace(/, [^,]+$/, '');
export const ACTIVE = (t) => ACTIVE_STATES.has(t.state);
// The manager's yes is needed: a completed job waiting for sign-off, a safety sign-off, a suggestion, a message.
export const WAITING_TYPES = ['external_message', 'safety_signoff', 'suggestion'];
export const CHECKING_TYPES = ['connection', 'conflict', 'uncertain', 'unassigned', 'escalation', 'overdue'];
export function waitingItems(s) { return openAttention(s).filter((a) => WAITING_TYPES.includes(a.type)); }
export function checkingItems(s) { return openAttention(s).filter((a) => !WAITING_TYPES.includes(a.type)); }
export function awaitingSignoff(s) { return s.tickets.filter((t) => t.state === 'done' && !openAttention(s).some((a) => a.ticketId === t.id && a.type === 'safety_signoff')); }
export function isWaiting(s, t) {
  return t.state === 'done' || openAttention(s).some((a) => a.ticketId === t.id && WAITING_TYPES.includes(a.type));
}
// [label, tone] for the status pill. "Approved" = the manager approved the message to the worker; in this preview
// nothing is delivered (the manager sends it by hand), so the board never says "Sent".
export function displayStatus(s, t) {
  const att = openAttention(s).filter((a) => a.ticketId === t.id);
  if (att.some((a) => a.type === 'conflict')) return ['Needs checking', 'bad'];
  if (t.state === 'done') return ['Awaiting approval', 'terra'];
  if (t.state === 'verified') return ['Done', 'sage'];
  if (t.state === 'cancelled') return ['Cancelled', ''];
  if (t.state === 'in_progress') return ['In progress', 'peach'];
  if (t.state === 'accepted') return ['Accepted', 'peach'];
  if (t.state === 'open') return ['Reported', ''];
  if (s.outbox.some((m) => m.ticketId === t.id && m.state === 'approved' && m.kind === 'assignment')) return ['Approved', 'sand'];
  return ['Assigned', 'sand'];
}
export function statusPill(s, t) {
  const [l, tone] = displayStatus(s, t);
  const prio = t.priority === 'urgent' ? '<span class="pill terra">Urgent</span>' : t.priority === 'high' && ACTIVE_STATES.has(t.state) || t.priority === 'high' && t.state === 'done' ? '<span class="pill outline">High</span>' : '';
  return `<span class="pill ${tone}">${esc(l)}</span>${prio}`;
}
// The latest thing said about a ticket in the chat (or what happened to it, when nothing was said).
export function lastUpdate(s, t) {
  const msgs = t.messageIds.map((id) => s.messages[id]).filter(Boolean).sort((a, b) => a.at.localeCompare(b.at));
  const m = msgs[msgs.length - 1];
  if (m) return { text: m.text || (m.photo ? 'Photo' : m.voice ? 'Voice note' : ''), at: m.at, photo: !!m.photo, by: m.fromName, msg: m };
  const d = s.outbox.filter((x) => x.ticketId === t.id).slice(-1)[0];
  if (d) return { text: d.state === 'approved' ? 'Message approved, send it by hand (nothing sent)' : 'Message waiting for your approval', at: d.approvedAt || d.createdAt || t.createdAt, photo: false, by: null };
  return { text: t.source === 'manager' ? 'Created in Turndown' : 'Reported', at: t.createdAt, photo: false, by: null };
}

export function emptyState(text) {
  return `<div class="empty"><p>${esc(text)}</p></div>`;
}
