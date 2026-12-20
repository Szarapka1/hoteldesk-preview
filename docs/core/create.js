// create.js: the manager types a job the way they would say it. Turndown pulls out the ticket, the place, the
// department, the deadline, the priority and who should do it, and writes the exact message it would send.
// Nothing is created until the manager approves, and nothing is ever sent by Turndown: an approved message
// gets hand-send links (the manager taps WhatsApp or SMS and sends it from their own phone).
import { parseMessage, CATEGORY_LABELS, MAINTENANCE_CATEGORIES } from './parse.js?v=21';
import { extractLocation, locationLabel, departmentFor, sameLocation, DEPARTMENTS } from './locations.js?v=21';
import { parseDeadline } from './deadline.js?v=21';
import { isSafetyCritical } from './policy.js?v=21';
import { pickInDepartment, ticketById, staffById, takeTicketNo, markRecurring } from './conversation.js?v=21';
import { createTicket, transition, ACTIVE_STATES } from './tickets.js?v=21';
import { createDraft, approve } from './outbox.js?v=21';
import { wall } from './tz.js?v=21';

const iso = (d) => new Date(d).toISOString();
const hhmm = (d, tz) => { const w = wall(d, tz); return String(w.h).padStart(2, '0') + ':' + String(w.mi).padStart(2, '0'); };

export function draftFromManager(s, text, now = new Date()) {
  const raw = String(text || '').trim();
  if (!raw) return { ok: false, reason: 'Write what needs doing.' };
  const parsed = parseMessage(raw);
  const location = extractLocation(raw, { rooms: s.rooms.length ? s.rooms : null, areas: s.areas });
  const category = parsed.category === 'room_status' ? 'other' : parsed.category; // a manager asking for a fix is a job, even if it says "fixed"
  const department = departmentFor({ ...parsed, category }, location) || (MAINTENANCE_CATEGORIES.has(category) ? 'maintenance' : null);
  const deadline = parseDeadline(raw, now, { tz: s.tz });
  const safety = isSafetyCritical(raw, s.policy);
  const priority = safety ? 'urgent' : parsed.kind === 'status' ? (MAINTENANCE_CATEGORIES.has(category) ? 'normal' : 'low') : parsed.priority === 'low' && deadline ? 'normal' : parsed.priority;
  const label = CATEGORY_LABELS[category] && category !== 'other' ? CATEGORY_LABELS[category] : 'Job';
  const title = `${label}${MAINTENANCE_CATEGORIES.has(category) ? ' fault' : ''}, ${locationLabel(location, s.areas)}`;
  const suggested = pickInDepartment(s, department, now);
  // Never a second ticket by accident: show what is already open at the same place for the same kind of fault.
  const already = location ? s.tickets.filter((t) => ACTIVE_STATES.has(t.state) && sameLocation(t.location, location) && (t.category === category || category === 'other')).map((t) => t.id) : [];
  const missing = [];
  if (!location) missing.push('where (a room number or an area)');
  if (!department) missing.push('which department');
  return {
    ok: true,
    text: raw,
    parsed,
    location,
    department,
    category,
    priority,
    deadline: deadline ? iso(deadline) : null,
    safety,
    title,
    suggested,
    missing,
    already,
    message: assignmentMessage({ title, text: raw, location, deadline, priority, safety }, staffById(s, suggested.staffId), s),
  };
}

export function assignmentMessage(d, person, s) {
  const hi = person ? `Hi ${person.name.split(' ')[0]}, ` : '';
  const when = d.deadline ? ` Needed by ${hhmm(d.deadline, s?.tz)}.` : '';
  const urgent = d.priority === 'urgent' ? ' Urgent.' : '';
  const safe = d.safety ? ' Safety job: please send a photo when done, and the manager will check it before it is signed off.' : '';
  return `${hi}new job: ${d.title}.${urgent}${when} "${d.text}". Reply "on it" in the group when you start and "done" when it's finished.${safe}`.replace(/\s+/g, ' ').trim();
}

// The manager approved the ticket, the person and the exact message. Creates the ticket and an APPROVED draft
// (approved = cleared to be sent by hand; Turndown does not deliver it).
// withMessage false = "Save ticket": the ticket (and the person) only, no message at all.
export function confirmDraft(s, d, { by, at = new Date(), assignee, message, priority, deadline, task, withMessage = true, photo = null } = {}) {
  if (!by) throw new Error('a manager must approve');
  if (!d?.ok) throw new Error('nothing to create');
  const id = 't' + (++s.seq).toString(36);
  const base = createTicket({ ...d.parsed, kind: MAINTENANCE_CATEGORIES.has(d.category) ? 'maintenance' : d.parsed.kind === 'request' ? 'request' : 'housekeeping', category: d.category }, { propertyId: s.hotelId, by, at, id });
  let t = {
    ...base, hotelId: s.hotelId, title: d.title, location: d.location, room: d.location?.kind === 'room' ? d.location.id : null, area: d.location?.kind === 'area' ? d.location.id : null,
    department: d.department, category: d.category, priority: priority || d.priority, safety: d.safety, deadline: deadline !== undefined ? deadline : d.deadline,
    reporter: by, reporterName: (s.users.find((u) => u.id === by) || {}).name || 'Manager', source: 'manager', chat: null,
    messageIds: [], photos: [], duplicates: [], suggestions: [], recurring: null, conflict: null,
    no: takeTicketNo(s), task: (task || d.task || d.title.replace(/, [^,]+$/, '')).trim(),
  };
  // photo: a file name (older callers), { name, src } with the picture itself (the demo, js/photo.js), or
  // { name, path } for a picture uploaded to the hotel's Storage (a real hotel).
  if (photo) {
    const o = typeof photo === 'object' ? photo : {};
    t.photos.push({ messageId: null, by, byName: t.reporterName, at: iso(at), purpose: 'report', name: String(o.name || (typeof photo === 'string' ? photo : 'photo')).slice(0, 60), ...(o.src ? { src: o.src, uploaded: true } : {}), ...(o.path ? { path: o.path } : {}) });
  }
  t.events[0] = { ...t.events[0], auto: false, note: 'created by a manager in Turndown' };
  s.tickets.push(t);
  s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: iso(at), actor: by, auto: false, action: 'created', ticketId: t.id, messageId: null, detail: t.title });
  const who = assignee === undefined ? d.suggested?.staffId : assignee;
  let draft = null;
  if (who && !withMessage) {
    t = transition(t, 'assigned', { by, at, assignee: who, note: 'assigned by a manager (no message)' });
    s.tickets[s.tickets.findIndex((x) => x.id === t.id)] = t;
    s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: iso(at), actor: by, auto: false, action: 'assigned', ticketId: t.id, messageId: null, detail: staffById(s, who)?.name || who });
  } else if (who) {
    t = transition(t, 'assigned', { by, at, assignee: who, note: 'assigned by a manager' });
    s.tickets[s.tickets.findIndex((x) => x.id === t.id)] = t;
    s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: iso(at), actor: by, auto: false, action: 'assigned', ticketId: t.id, messageId: null, detail: staffById(s, who)?.name || who });
    const person = staffById(s, who);
    const body = (message || assignmentMessage({ ...d, deadline: t.deadline }, person, s)).trim();
    draft = approve(createDraft({ propertyId: s.hotelId, ticketId: t.id, audience: 'staff', channel: 'whatsapp', to: person?.phone || null, toName: person?.name || null, kind: 'assignment', body, by, at }), { by, role: 'manager', at });
    s.outbox.push(draft);
    s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: iso(at), actor: by, auto: false, action: 'approved_message', ticketId: t.id, messageId: null, detail: 'to ' + (person?.name || '') + ' (send by hand)' });
  }
  if (t.room) markRecurring(s, t.id, at);
  return { ticket: ticketById(s, t.id), draft };
}

export { DEPARTMENTS };
