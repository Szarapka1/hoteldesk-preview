// handover.js: write the shift handover from the day's tickets.
// Returns { structured, text }. Plain text is ready to paste or send (as a draft).
import { CATEGORY_LABELS } from './parse.js?v=23';
import { ACTIVE_STATES, sortTickets } from './tickets.js?v=23';
import { repeatFaults } from './faults.js?v=23';
import { locationLabel } from './locations.js?v=23';
import { dueAt } from './monitor.js?v=23';

function hhmm(d) {
  const x = new Date(d);
  return String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0');
}
const inRange = (d, from, to) => {
  const t = new Date(d).getTime();
  return t >= new Date(from).getTime() && t < new Date(to).getTime();
};

// opts: { from, to, shiftName, propertyName, staff: [{id,name}], rooms: [{number,status}], allTickets }
export function writeHandover(tickets, opts = {}) {
  const { from, to, shiftName = 'Shift', propertyName = 'Hotel', staff = [], rooms = [], allTickets = tickets, at = to } = opts;
  const name = (id) => (staff.find((s) => s.id === id) || {}).name || (id ? id : 'unassigned');
  const created = tickets.filter((t) => inRange(t.createdAt, from, to));
  const finished = tickets.filter((t) => t.doneAt && inRange(t.doneAt, from, to));
  const stillOpen = sortTickets(tickets.filter((t) => ACTIVE_STATES.has(t.state)));
  const escalated = tickets.filter((t) =>
    t.events.some((e) => e.type === 'escalate' && inRange(e.at, from, to)),
  );
  const awaitingCheck = tickets.filter((t) => t.state === 'done');
  const repeats = repeatFaults(allTickets, { at });
  const roomCounts = {};
  for (const r of rooms) roomCounts[r.status] = (roomCounts[r.status] || 0) + 1;

  const line = (t) => ({
    id: t.id,
    room: t.room,
    title: t.title,
    priority: t.priority,
    state: t.state,
    assignee: name(t.assignee),
    category: CATEGORY_LABELS[t.category] || t.category,
  });

  const structured = {
    propertyName,
    shiftName,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    counts: {
      created: created.length,
      done: finished.length,
      stillOpen: stillOpen.length,
      urgentOpen: stillOpen.filter((t) => t.priority === 'urgent').length,
      escalated: escalated.length,
      awaitingCheck: awaitingCheck.length,
    },
    stillOpen: stillOpen.map(line),
    done: finished.map(line),
    escalated: escalated.map(line),
    awaitingCheck: awaitingCheck.map(line),
    repeatFaults: repeats.map((r) => ({ room: r.room, category: r.label, in30: r.in30, in90: r.in90, advice: r.advice })),
    rooms: roomCounts,
  };

  const L = [];
  L.push(`${propertyName}: ${shiftName} handover, ${hhmm(from)} to ${hhmm(to)}`);
  L.push('');
  L.push(`${created.length} new, ${finished.length} done, ${stillOpen.length} still open` +
    (structured.counts.urgentOpen ? ` (${structured.counts.urgentOpen} urgent)` : '') + '.');
  if (Object.keys(roomCounts).length) {
    L.push('Rooms: ' + Object.entries(roomCounts).map(([k, v]) => `${v} ${k.replace('_', ' ')}`).join(', ') + '.');
  }
  if (stillOpen.length) {
    L.push('');
    L.push('STILL OPEN (please pick up):');
    for (const t of stillOpen) {
      L.push(`- ${t.priority === 'urgent' ? '[URGENT] ' : t.priority === 'high' ? '[high] ' : ''}${t.title} - ${t.state.replace('_', ' ')}, ${name(t.assignee)}`);
    }
  }
  if (escalated.length) {
    L.push('');
    L.push('ESCALATED THIS SHIFT:');
    for (const t of escalated) L.push(`- ${t.title}`);
  }
  if (awaitingCheck.length) {
    L.push('');
    L.push('DONE, WAITING FOR A CHECK:');
    for (const t of awaitingCheck) L.push(`- ${t.title} (${name(t.assignee)})`);
  }
  if (finished.length) {
    L.push('');
    L.push('DONE THIS SHIFT:');
    for (const t of finished) L.push(`- ${t.title} at ${hhmm(t.doneAt)} (${name(t.assignee)})`);
  }
  if (repeats.length) {
    L.push('');
    L.push('REPEAT FAULTS TO RAISE:');
    for (const r of repeats) L.push(`- ${r.advice}`);
  }
  if (!created.length && !stillOpen.length && !finished.length) {
    L.push('');
    L.push('Quiet shift: nothing open, nothing new.');
  }
  return { structured, text: L.join('\n') };
}

// ---- Turndown handover: built from the structured tickets (never from the chat), before each shift change.
// Three parts: completed, still outstanding, needs management attention. The manager reviews, edits and approves
// sharing; sharing makes a draft that the manager sends by hand.

const ATTENTION_WORDS = { safety_signoff: 'safety sign-off', conflict: 'conflicting updates', uncertain: 'unclear update', suggestion: 'suggestion to confirm', unassigned: 'nobody assigned', overdue: 'overdue', escalation: 'escalated', external_message: 'message to approve', connection: 'chat connection' };

export function prepareHandover(s, { from, to, shiftName = 'Shift', nextShiftName = 'next shift', now = to } = {}) {
  const name = (id) => (s.staff.find((x) => x.id === id) || {}).name || 'nobody yet';
  const inRange2 = (d) => d && new Date(d) >= new Date(from) && new Date(d) < new Date(to);
  const shown = s.tickets.filter((t) => !t.archivedAt); // a removed ticket (pack 22) leaves the handover; its history stays
  const completed = shown.filter((t) => ['done', 'verified'].includes(t.state) && inRange2(t.doneAt)).sort((a, b) => a.doneAt.localeCompare(b.doneAt));
  const outstanding = sortTickets(shown.filter((t) => ACTIVE_STATES.has(t.state)));
  const open = s.attention.filter((a) => a.status === 'open' && a.type !== 'external_message');
  const waiting = shown.filter((t) => t.state === 'done' && !open.some((a) => a.ticketId === t.id));
  const row = (t) => ({ id: t.id, title: t.title, where: locationLabel(t.location, s.areas), state: t.state, who: name(t.assignee), priority: t.priority, due: t.deadline || null, overdue: ACTIVE_STATES.has(t.state) && dueAt(t, s.policy) < new Date(now), recurring: !!t.recurring, safety: !!t.safety });
  const structured = {
    hotel: s.name, shiftName, from: new Date(from).toISOString(), to: new Date(to).toISOString(),
    completed: completed.map(row),
    outstanding: outstanding.map(row),
    attention: [
      ...open.map((a) => ({ id: a.id, ticketId: a.ticketId || null, type: a.type, label: ATTENTION_WORDS[a.type] || a.type, title: a.title })),
      ...waiting.map((t) => ({ id: 'w' + t.id, ticketId: t.id, type: 'signoff', label: 'completed, waiting for sign-off', title: t.title })),
    ],
  };
  const L = [];
  L.push(`${s.name}: ${shiftName} handover to the ${nextShiftName}`);
  L.push(`${completed.length} completed, ${outstanding.length} outstanding, ${structured.attention.length} for management.`);
  L.push('');
  L.push('COMPLETED');
  if (!completed.length) L.push('- nothing completed this shift');
  for (const t of completed) L.push(`- ${t.title} (${name(t.assignee)}${t.state === 'verified' ? ', signed off' : ', not signed off yet'})`);
  L.push('');
  L.push('OUTSTANDING');
  if (!outstanding.length) L.push('- nothing open');
  for (const r of structured.outstanding) L.push(`- ${r.priority === 'urgent' ? '[URGENT] ' : r.priority === 'high' ? '[high] ' : ''}${r.title}: ${r.state.replace('_', ' ')}, ${r.who}${r.overdue ? ', OVERDUE' : ''}${r.recurring ? ', keeps coming back' : ''}`);
  L.push('');
  L.push('NEEDS MANAGEMENT ATTENTION');
  if (!structured.attention.length) L.push('- nothing');
  for (const a of structured.attention) L.push(`- ${a.label}: ${a.title}`);
  return { structured, text: L.join('\n') };
}
