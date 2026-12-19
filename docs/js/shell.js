// shell.js: what every page of the Turndown manager app shares: the demo record, the signed-in person,
// small rendering helpers, the sheet/panel and toasts.
import { icon } from './icons.js';
import { CATEGORY_LABELS } from '../core/parse.js';
import { DEPARTMENTS, locationLabel } from '../core/locations.js';
import { DEMO_USERS } from '../core/demo.js';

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
export const hhmm = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
  const bg = id === 'nudge' ? 'var(--brass)' : s?.color || '#7b8687';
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
export function openSheet(html, { label = 'Details', onClick, panel = false } = {}) {
  closeSheet();
  const bg = document.createElement('div');
  bg.className = 'sheet-bg' + (panel ? ' as-panel' : '');
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}" tabindex="-1"><div class="sheet-top"><div class="grab"></div><button class="iconbtn close" type="button" data-close aria-label="Close">${icon('x')}</button></div><div class="sheet-body">${html}</div></div>`;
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
export function photoThumb(p) {
  return `<figure class="photo"><div class="ph" role="img" aria-label="Demo photo placeholder">${icon('camera')}<span>Demo photo</span></div>
    <figcaption><b>${p.purpose === 'completion' ? 'Completion' : p.purpose === 'report' ? 'Reported' : 'Update'}</b> · ${esc(p.byName || actorName(p.by))} · ${dayTime(p.at)}<br><small>${esc(p.name)}</small></figcaption></figure>`;
}

export function emptyState(text) {
  return `<div class="empty"><p>${esc(text)}</p></div>`;
}
