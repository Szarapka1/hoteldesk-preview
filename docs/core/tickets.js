// tickets.js: ticket model, state machine, events log, auto-assignment,
// chase/escalation rules and front-desk notice drafts. Pure functions:
// every change returns a NEW ticket object; nothing is mutated.

import { CATEGORY_LABELS, MAINTENANCE_CATEGORIES } from './parse.js?v=20';
import { wall } from './tz.js?v=20';

export const STATES = ['open', 'assigned', 'accepted', 'in_progress', 'done', 'verified', 'cancelled'];
export const ACTIVE_STATES = new Set(['open', 'assigned', 'accepted', 'in_progress']);
export const ROLES = ['housekeeper', 'maintenance', 'front_desk', 'manager'];

// Turndown's ticket lifecycle, in the words the manager sees, mapped to the stored states and events.
// created -> assigned -> accepted -> (reassigned) -> in progress -> completed -> signed off -> recorded in room history
export const LIFECYCLE = [
  ['created', 'state open'],
  ['assigned', 'state assigned'],
  ['accepted', 'state accepted'],
  ['reassigned', 'event reassigned (state stays assigned)'],
  ['in progress', 'state in_progress'],
  ['completed', 'state done'],
  ['signed off', 'state verified'],
  ['recorded in room history', 'event recorded (after sign-off)'],
];

// Allowed moves. Anything else throws.
export const TRANSITIONS = {
  open: ['assigned', 'done', 'cancelled'], // open->done: a manager closes a job nobody had, with a reason (managerComplete)
  assigned: ['assigned', 'accepted', 'in_progress', 'done', 'open', 'cancelled'], // assigned->assigned = reassign
  accepted: ['assigned', 'in_progress', 'done', 'open', 'cancelled'],
  in_progress: ['done', 'assigned', 'open', 'cancelled'],
  done: ['verified', 'in_progress'], // in_progress = reopened
  verified: ['in_progress'], // a manager may reopen signed-off work
  cancelled: [],
};

// Who may make which move (null role = system/agent).
const MOVE_ROLES = {
  assigned: ['manager', 'front_desk', null],
  accepted: ['housekeeper', 'maintenance', 'manager', null],
  open: ['manager', 'front_desk', null],
  in_progress: ['housekeeper', 'maintenance', 'manager', null],
  done: ['housekeeper', 'maintenance', 'manager', null],
  verified: ['manager', 'front_desk', null],
  cancelled: ['manager', 'front_desk'],
};

export const PRIORITY_ORDER = { urgent: 0, high: 1, normal: 2, low: 3 };

let seq = 0;
function makeId(prefix, at) {
  seq = (seq + 1) % 1e6;
  return prefix + '_' + at.getTime().toString(36) + '_' + seq.toString(36);
}
const iso = (d) => new Date(d).toISOString();

export function roleForTicket(t) {
  if (t.kind === 'maintenance') return 'maintenance';
  if (t.kind === 'request' && MAINTENANCE_CATEGORIES.has(t.category)) return 'maintenance';
  if (t.kind === 'housekeeping' || t.kind === 'request') return 'housekeeper';
  return 'manager';
}

export function createTicket(parsed, { propertyId = null, by = null, at = new Date(), id } = {}) {
  if (!parsed || parsed.kind === 'status') throw new Error('status reports update rooms, they do not open tickets');
  const created = iso(at);
  return {
    id: id || makeId('t', new Date(at)),
    propertyId,
    room: parsed.room ?? null,
    kind: parsed.kind === 'unknown' ? 'maintenance' : parsed.kind,
    category: parsed.category || 'other',
    priority: parsed.priority || 'normal',
    title: parsed.title || 'Ticket',
    text: parsed.text || '',
    language: parsed.language || 'en',
    state: 'open',
    assignee: null,
    role: roleForTicket(parsed),
    reportedBy: by,
    createdAt: created,
    updatedAt: created,
    lastProgressAt: created,
    lastChaseAt: null,
    escalationLevel: 0,
    events: [{ at: created, type: 'created', by, to: 'open' }],
  };
}

export function canTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

export function canRoleMove(role, to) {
  const allowed = MOVE_ROLES[to];
  return !!allowed && allowed.includes(role ?? null);
}

// transition(ticket, 'done', { by, role, at, note, assignee })
export function transition(ticket, to, { by = null, role, at = new Date(), note, assignee } = {}) {
  if (!canTransition(ticket.state, to)) {
    throw new Error(`cannot move ticket from ${ticket.state} to ${to}`);
  }
  if (role !== undefined && !canRoleMove(role, to)) {
    throw new Error(`role ${role} may not move a ticket to ${to}`);
  }
  if (to === 'assigned' && !assignee && !ticket.assignee) throw new Error('assign needs an assignee');
  const when = iso(at);
  const reassign = to === 'assigned' && ['assigned', 'accepted', 'in_progress'].includes(ticket.state) && assignee && assignee !== ticket.assignee;
  const ev = { at: when, type: reassign || (to === 'assigned' && ticket.state === 'assigned') ? 'reassigned' : 'state', by, from: ticket.state, to };
  if (note) ev.note = note;
  const next = { ...ticket, state: to, updatedAt: when, lastProgressAt: when, events: [...ticket.events, ev] };
  if (to === 'assigned') {
    next.assignee = assignee || ticket.assignee;
    ev.assignee = next.assignee;
  }
  if (to === 'open') next.assignee = null;
  if (to === 'done') next.doneAt = when;
  if (to === 'verified') next.verifiedAt = when;
  if (to === 'in_progress' && (ticket.state === 'done' || ticket.state === 'verified')) ev.type = 'reopened';
  if (ticket.state === 'verified' && to === 'in_progress') { next.verifiedAt = null; next.doneAt = null; }
  return next;
}

export function addNote(ticket, note, { by = null, at = new Date() } = {}) {
  const when = iso(at);
  return { ...ticket, updatedAt: when, events: [...ticket.events, { at: when, type: 'note', by, note }] };
}

// ---- Shifts and auto-assignment -----------------------------------------

function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + (m || 0);
}

// shift: { start: '07:00', end: '15:00' } in the hotel's local time; overnight shifts allowed.
// On shift at `at` by the hotel's wall clock (tz: its time zone; none = the runtime's local time).
export function onShift(shift, at = new Date(), tz = null) {
  if (!shift || !shift.start || !shift.end) return false;
  const w = wall(at, tz);
  const now = w.h * 60 + w.mi;
  const s = toMinutes(shift.start);
  const e = toMinutes(shift.end);
  return s <= e ? now >= s && now < e : now >= s || now < e;
}

export function loadOf(staffId, tickets) {
  return tickets.filter((t) => t.assignee === staffId && ACTIVE_STATES.has(t.state)).length;
}

// Pick a person by role, then on shift, then lowest load, then name.
// staff: [{ id, name, role, shift, active }]
export function pickAssignee(ticket, staff, tickets = [], at = new Date()) {
  const role = ticket.role || roleForTicket(ticket);
  const active = staff.filter((s) => s.active !== false);
  const sameRole = active.filter((s) => s.role === role);
  const rank = (list) =>
    [...list].sort((a, b) => loadOf(a.id, tickets) - loadOf(b.id, tickets) || a.name.localeCompare(b.name));
  const onNow = sameRole.filter((s) => onShift(s.shift, at));
  if (onNow.length) {
    const p = rank(onNow)[0];
    return { staffId: p.id, reason: `${role} on shift, ${loadOf(p.id, tickets)} open tickets` };
  }
  const managers = active.filter((s) => s.role === 'manager' && onShift(s.shift, at));
  if (managers.length) {
    const p = rank(managers)[0];
    return { staffId: p.id, reason: `no ${role} on shift, sent to manager on duty` };
  }
  if (sameRole.length) {
    const p = rank(sameRole)[0];
    return { staffId: p.id, reason: `no one on shift, queued for next ${role}`, offShift: true };
  }
  return { staffId: null, reason: 'nobody with this role' };
}

export function autoAssign(ticket, staff, tickets = [], { at = new Date() } = {}) {
  if (ticket.state !== 'open') return { ticket, pick: null };
  const pick = pickAssignee(ticket, staff, tickets, at);
  if (!pick.staffId) return { ticket, pick };
  const next = transition(ticket, 'assigned', { by: 'agent', at, assignee: pick.staffId, note: pick.reason });
  return { ticket: next, pick };
}

// ---- Chasing and escalation ---------------------------------------------

// Minutes without progress before a nudge (chase) and before the manager hears (escalate).
export const DEFAULT_CHASE_RULES = {
  urgent: { chase: 10, escalate: 20 },
  high: { chase: 20, escalate: 45 },
  normal: { chase: 45, escalate: 120 },
  low: { chase: 120, escalate: 480 },
};

const minutesBetween = (a, b) => (new Date(b) - new Date(a)) / 60000;

// Returns actions; does not change tickets. Apply with applyChase().
export function chaseActions(tickets, at = new Date(), rules = DEFAULT_CHASE_RULES) {
  const out = [];
  for (const t of tickets) {
    if (!ACTIVE_STATES.has(t.state)) continue;
    const r = rules[t.priority] || rules.normal;
    const idle = minutesBetween(t.lastProgressAt || t.createdAt, at);
    if (idle >= r.escalate && (t.escalationLevel || 0) < 1) {
      out.push({ type: 'escalate', ticketId: t.id, to: 'manager', minutes: Math.floor(idle) });
      continue;
    }
    const sinceChase = t.lastChaseAt ? minutesBetween(t.lastChaseAt, at) : Infinity;
    if (idle >= r.chase && sinceChase >= r.chase) {
      out.push({ type: 'chase', ticketId: t.id, to: t.assignee || t.role, minutes: Math.floor(idle) });
    }
  }
  return out;
}

export function applyChase(ticket, action, at = new Date()) {
  const when = iso(at);
  const ev = { at: when, type: action.type, by: 'agent', to: action.to, minutes: action.minutes };
  const next = { ...ticket, updatedAt: when, lastChaseAt: when, events: [...ticket.events, ev] };
  if (action.type === 'escalate') next.escalationLevel = (ticket.escalationLevel || 0) + 1;
  return next;
}

export function chaseMessage(ticket, action, staffName) {
  const where = ticket.room ? `room ${ticket.room}` : 'no room';
  if (action.type === 'escalate') {
    return `${ticket.title} (${where}) has had no progress for ${action.minutes} min. Assigned to ${staffName || 'nobody yet'}. Can you step in?`;
  }
  return `Reminder: ${ticket.title} (${where}) is still ${ticket.state.replace('_', ' ')}. Reply "on it", "done" or "can't" so the desk knows.`;
}

// ---- Front-desk notices ---------------------------------------------------

function hhmm(d) {
  const x = new Date(d);
  return String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0');
}

// A short draft for the front desk so they can answer a guest who calls.
export function frontDeskNotice(ticket, { assigneeName, reporterName, at } = {}) {
  const where = ticket.room ? `Room ${ticket.room}` : 'No room given';
  const label = CATEGORY_LABELS[ticket.category] || 'Issue';
  const prio = ticket.priority === 'urgent' ? ' URGENT.' : ticket.priority === 'high' ? ' High priority.' : '';
  const who = assigneeName ? `${assigneeName} (${ticket.role.replace('_', ' ')}) is assigned.` : 'Not assigned yet.';
  if (ticket.state === 'done' || ticket.state === 'verified') {
    return `${where}: ${label.toLowerCase()} sorted at ${hhmm(ticket.doneAt || at || ticket.updatedAt)}. Please let the guest know.`;
  }
  const reported = `Reported ${hhmm(ticket.createdAt)}${reporterName ? ' by ' + reporterName : ''}.`;
  let tip = '';
  if (ticket.kind === 'maintenance') {
    tip = ticket.priority === 'urgent'
      ? ' If a guest is in the room, offer a room move now.'
      : ' If the guest calls: we are on it and will update them.';
  } else if (ticket.kind === 'request') {
    tip = ' Guest has been asked for, no action needed at the desk.';
  }
  return `${where}: ${label.toLowerCase()}.${prio} ${reported} ${who}${tip}`.replace(/\s+/g, ' ').trim();
}

export function roomStatusNotice(room, status) {
  const s = {
    clean: 'is clean and ready to sell',
    inspected: 'is inspected and ready for arrival',
    dirty: 'is vacated and waiting for cleaning',
    dnd: 'is on do not disturb, housekeeping will try later',
    fixed: 'has a fault reported fixed',
  }[status] || 'was updated';
  return `Room ${room} ${s}.`;
}

export function sortTickets(list) {
  return [...list].sort(
    (a, b) =>
      (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9) ||
      new Date(a.createdAt) - new Date(b.createdAt),
  );
}
