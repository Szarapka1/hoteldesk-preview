// handover.js: write the shift handover from the day's tickets.
// Returns { structured, text }. Plain text is ready to paste or send (as a draft).
import { CATEGORY_LABELS } from './parse.js';
import { ACTIVE_STATES, sortTickets } from './tickets.js';
import { repeatFaults } from './faults.js';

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
