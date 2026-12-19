// Shared bits of rendering used by the landing demo and the app.
import { icon } from './icons.js';
import { CATEGORY_LABELS } from './agent.js';

export const LANG_NAMES = { en: 'English', es: 'Spanish', fr: 'French', pt: 'Portuguese', de: 'German', it: 'Italian' };
export const ROLE_LABEL = { housekeeper: 'Housekeeping', maintenance: 'Maintenance', front_desk: 'Front desk', manager: 'Manager' };
export const STATE_LABEL = { open: 'Open', assigned: 'Assigned', in_progress: 'In progress', done: 'Done', verified: 'Checked', cancelled: 'Cancelled' };
export const HK_LABEL = { clean: 'Clean', dirty: 'Dirty', inspected: 'Inspected', out_of_service: 'Out of service' };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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

// Plain words for a PMS result.
export function pmsExplain(pms, pmsName = 'your PMS') {
  if (!pms) return { cls: 'info', title: 'No room status change', text: `A fault or request does not change the room's housekeeping status in ${pmsName}.` };
  const b = pms.before?.hk, a = pms.after?.hk;
  switch (pms.status) {
    case 'dry_run':
      return { cls: 'info', title: `${HK_LABEL[b]} → ${HK_LABEL[a]}`, text: `Practice mode: this is the change HotelDesk would make in ${pmsName}. Nothing was written.`, badge: 'Practice' };
    case 'written':
      return { cls: 'safe', title: `${HK_LABEL[b]} → ${HK_LABEL[a]}`, text: `Written to ${pmsName}, before and after logged. One tap undoes it.`, badge: 'Updated' };
    case 'refused':
      return { cls: 'warn', title: 'Left alone, on purpose', text: pms.reason.startsWith('guest in room') ? `A guest is in this room. HotelDesk never changes an occupied room in ${pmsName}; the desk sees the update instead.` : `Not changed: ${pms.reason}.`, badge: 'Protected' };
    case 'unchanged':
      return { cls: 'info', title: 'Already ' + HK_LABEL[a]?.toLowerCase(), text: `${pmsName} already shows this, so nothing to change.` };
    case 'conflict':
      return { cls: 'warn', title: 'Stopped: room changed', text: `The room changed in ${pmsName} while we checked, so nothing was written.`, badge: 'Conflict' };
    case 'duplicate':
      return { cls: 'info', title: 'Already done', text: 'The same update came twice; it was only applied once.' };
    default:
      return { cls: 'warn', title: 'Not changed', text: pms.reason || 'Something went wrong; nothing was written.' };
  }
}

export function ticketBadges(t) {
  return `<span class="badge ${t.priority}">${t.priority === 'urgent' ? 'Urgent' : t.priority === 'high' ? 'High' : t.priority === 'low' ? 'Low' : 'Normal'}</span>
  <span class="badge">${icon(t.kind === 'maintenance' ? 'wrench' : t.kind === 'request' ? 'bell' : 'broom', 'i')}${esc(CATEGORY_LABELS[t.category] || t.category)}</span>`;
}
