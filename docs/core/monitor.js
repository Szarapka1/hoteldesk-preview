// monitor.js: scheduled code, not a model. Runs every few minutes over the OPEN tickets only (never the chat):
// overdue jobs, jobs nobody has, escalation to the manager, chat connections that dropped, and follow-up drafts.
// It never completes, cancels or reassigns anything: silence is never completion.
import { ACTIVE_STATES } from './tickets.js?v=21';
import { isAutomatic } from './policy.js?v=21';
import { locationLabel } from './locations.js?v=21';
import { createDraft } from './outbox.js?v=21';

const iso = (d) => new Date(d).toISOString();
const mins = (a, b) => (new Date(b) - new Date(a)) / 60000;

export function dueAt(ticket, policy) {
  if (ticket.deadline) return new Date(ticket.deadline);
  const sla = policy.slaMinutes[ticket.priority] ?? policy.slaMinutes.normal;
  return new Date(new Date(ticket.createdAt).getTime() + sla * 60000);
}

export function isOverdue(ticket, policy, now = new Date()) {
  return ACTIVE_STATES.has(ticket.state) && dueAt(ticket, policy) < new Date(now);
}

let n = 0;
function flag(s, item, now) {
  const key = item.key;
  if (s.attention.some((a) => a.key === key && a.status === 'open')) return null;
  if (s.attention.some((a) => a.key === key && a.status === 'resolved' && item.once)) return null;
  const a = { id: 'm' + (++s.seq).toString(36), hotelId: s.hotelId, status: 'open', options: ['ack'], ...item, at: iso(now) };
  s.attention.push(a);
  s.audit.push({ id: 'a' + (++s.seq).toString(36) + '_' + (++n), hotelId: s.hotelId, at: iso(now), actor: 'nudge', auto: true, action: 'flagged_' + item.type, ticketId: item.ticketId || null, messageId: null, detail: item.title });
  return a;
}

// A follow-up the manager may approve and then send by hand. Every external message is a draft first.
function followUp(s, t, person, now, kind) {
  if (!isAutomatic(s.policy, 'followup_drafts') || !person) return null;
  if (s.outbox.some((m) => m.ticketId === t.id && m.kind === kind && m.state === 'draft')) return null;
  const where = locationLabel(t.location, s.areas);
  const body = kind === 'escalation'
    ? `${t.title} is well past its time and still ${t.state.replace('_', ' ')}. Can you step in or tell me who can?`
    : `Hi ${person.name.split(' ')[0]}, how is ${where} going (${t.title.split(',')[0].toLowerCase()})? Reply "done" in the group when it's finished, or say if you need help.`;
  const d = createDraft({ propertyId: s.hotelId, ticketId: t.id, audience: kind === 'escalation' ? 'manager' : 'staff', channel: 'whatsapp', to: person.phone || null, toName: person.name, kind, body, by: 'nudge', at: now });
  s.outbox.push(d);
  flag(s, { type: 'external_message', key: `external|${d.id}`, ticketId: t.id, draftId: d.id, title: `Approve a ${kind === 'escalation' ? 'message to the manager on duty' : 'follow-up'} to ${person.name}`, detail: body, options: ['approve', 'dismiss'] }, now);
  return d;
}

// Returns the items it added. Safe to run as often as you like: each item appears once while it is open.
export function monitor(s, now = new Date()) {
  const added = [];
  const P = s.policy;
  const push = (x) => { if (x) added.push(x); };
  const manager = s.staff.find((x) => x.department === 'management' && x.onDuty !== false);
  for (const t of s.tickets) {
    if (!ACTIVE_STATES.has(t.state)) continue;
    if (t.waiting) continue; // waiting for a part, the guest...: a person said so, Nudge does not chase it
    if (isAutomatic(P, 'overdue')) {
      if (!t.assignee && mins(t.createdAt, now) >= P.unassignedMinutes) {
        push(flag(s, { type: 'unassigned', key: `unassigned|${t.id}`, ticketId: t.id, title: `Nobody has ${t.title}`, detail: `Unassigned for ${Math.round(mins(t.createdAt, now))} min.`, options: ['assign'] }, now));
      }
      const due = dueAt(t, P);
      if (due < now) {
        const late = mins(due, now);
        const allowed = Math.max(1, mins(t.createdAt, due));
        push(flag(s, { type: 'overdue', key: `overdue|${t.id}`, ticketId: t.id, title: `Overdue: ${t.title}`, detail: `Due ${due.toISOString()}, ${Math.round(late)} min late. Still ${t.state.replace('_', ' ')}.`, options: ['ack'] }, now));
        const assignee = s.staff.find((x) => x.id === t.assignee);
        push(followUp(s, t, assignee, now, 'follow_up'));
        if (late >= allowed * (P.escalateFactor - 1) || t.priority === 'urgent') {
          push(flag(s, { type: 'escalation', key: `escalation|${t.id}`, ticketId: t.id, title: `Escalated: ${t.title}`, detail: `Late by ${Math.round(late)} min${assignee ? `, with ${assignee.name}` : ', nobody assigned'}.`, options: ['ack'] }, now));
          push(followUp(s, t, manager, now, 'escalation'));
        }
      }
    }
  }
  // Chat connections: warn the manager when updates stop arriving.
  for (const c of s.connections || []) {
    const quiet = c.lastSeen ? mins(c.lastSeen, now) : Infinity;
    const down = c.status === 'down' || c.status === 'logged_out' || c.status === 'paused' || quiet > (c.offlineMinutes || 10);
    if (down) {
      push(flag(s, { type: 'connection', key: `connection|${c.id}`, title: `${c.label}: updates from the group are not arriving`, detail: c.status === 'paused' ? 'Paused in Settings: Nudge reads nothing from the chat until it is resumed.' : c.status === 'logged_out' ? 'WhatsApp unlinked this device. Scan the code again in Settings.' : `Last heard ${Number.isFinite(quiet) ? Math.round(quiet) + ' min ago' : 'never'}. Jobs reported in the chat meanwhile will not appear until it is back. Staff can use the report link.`, options: ['ack'] }, now));
    } else {
      for (const a of s.attention) if (a.key === `connection|${c.id}` && a.status === 'open') { a.status = 'resolved'; a.resolvedBy = 'nudge'; a.resolvedAt = iso(now); a.resolution = 'connection back'; s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: iso(now), actor: 'nudge', auto: true, action: 'resolved_connection', ticketId: null, messageId: null, detail: c.label + ' is back' }); }
    }
  }
  return added;
}
