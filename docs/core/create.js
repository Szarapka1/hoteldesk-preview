// create.js: the manager types a job the way they would say it. Turndown pulls out the ticket, the place, the
// department, the deadline, the priority and who should do it, and writes the exact message it would send.
// Nothing is created until the manager approves, and nothing is ever sent by Turndown: an approved message
// gets hand-send links (the manager taps WhatsApp or SMS and sends it from their own phone).
import { parseMessage, CATEGORY_LABELS, MAINTENANCE_CATEGORIES } from './parse.js?v=24';
import { extractLocation, locationLabel, departmentFor, sameLocation, DEPARTMENTS } from './locations.js?v=24';
import { parseDeadline } from './deadline.js?v=24';
import { isSafetyCritical, assignModeFor } from './policy.js?v=24';
import { pickNear, pickRoundRobin, ticketById, staffById, takeTicketNo, markRecurring, draftPost } from './conversation.js?v=24';
import { createTicket, transition, ACTIVE_STATES } from './tickets.js?v=24';
import { createDraft, approve } from './outbox.js?v=24';
import { wall } from './tz.js?v=24';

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
  // Who Nudge would suggest depends on how the hotel assigns jobs (Settings > Nudge rules): nobody in "first to tap"
  // (the job is posted to the staff chat) and "manager assigns"; the next person in "auto" and "round robin".
  const mode = assignModeFor(s.policy, department);
  const suggested = mode === 'round_robin' ? pickRoundRobin(s, department, now) : mode === 'auto' ? pickNear(s, department, now, location) : { staffId: null, reason: mode === 'first_tap' ? 'first to tap On it in the staff chat' : 'you choose who' };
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
    mode,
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
// post true (nobody chosen, "first to tap On it"): the ticket stays unassigned and a post for the staff chat is DRAFTED
// with these words; it is approved (and its On it link signed) as a second step, like any message.
export function confirmDraft(s, d, { by, at = new Date(), assignee, message, priority, deadline, task, withMessage = true, photo = null, post = false, quiet = false } = {}) {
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
    if (quiet) draft = { ...draft, log: [...draft.log, { at: iso(at), type: 'quiet_hours_override', by }] }; // approved in quiet hours on purpose
    s.outbox.push(draft);
    s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: iso(at), actor: by, auto: false, action: 'approved_message', ticketId: t.id, messageId: null, detail: 'to ' + (person?.name || '') + ' (send by hand)' });
  }
  if (!who && post && withMessage) draft = draftPost(s, ticketById(s, t.id), { at, kind: 'claim_post', by, force: true, body: message || null });
  if (t.room) markRecurring(s, t.id, at);
  return { ticket: ticketById(s, t.id), draft };
}

// New ticket's Department field (pack 24): suggested from the words, changeable. A fault (the parser's maintenance
// categories) is Maintenance (a key card is the front desk's, unless the lock or reader is named); then words that belong to the front desk or the kitchen; then what the parser says
// (housekeeping for linen, cleaning, amenities, guest requests); null = "Not sure yet".
const KEY_WORDS = /\b(key ?cards?|room keys?)\b/i; // a key card that does not open: re-coded at the front desk
const FRONT_DESK_WORDS = /\b(check[- ]?(in|out)|late check|early check|reservations?|bookings?|invoices?|bills?|receipts?|luggage|bags|suitcases?|taxi|cab|shuttle|wake[- ]?up calls?|parking|concierge|lost and found)\b/i;
const KITCHEN_WORDS = /\b(kitchen|breakfast|lunch|dinner|room service|menu|food|meals?|chef|cook|trays?|dishes|cutlery|restaurant order)\b/i;
export function suggestDepartment(s, text, location = null) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const parsed = parseMessage(raw);
  const category = parsed.category === 'room_status' ? 'other' : parsed.category;
  if (KEY_WORDS.test(raw) && !/\b(lock|reader|door|battery)\b/i.test(raw)) return 'front_desk';
  if (MAINTENANCE_CATEGORIES.has(category)) return 'maintenance';
  if (FRONT_DESK_WORDS.test(raw)) return 'front_desk';
  if (KITCHEN_WORDS.test(raw) || (location?.kind === 'area' && location.id === 'kitchen')) return 'kitchen';
  const loc = location || extractLocation(raw, { rooms: s?.rooms?.length ? s.rooms : null, areas: s?.areas });
  return departmentFor({ ...parsed, category }, loc) || null;
}

export { DEPARTMENTS };
