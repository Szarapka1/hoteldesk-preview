// faults.js: repeat faults by room + category over 30 and 90 days.
import { CATEGORY_LABELS } from './parse.js?v=21';

const DAY = 86400000;

// Flag when a room has the same kind of fault >= min30 times in 30 days
// or >= min90 times in 90 days. Cancelled tickets do not count.
export function repeatFaults(tickets, { at = new Date(), min30 = 2, min90 = 3, kinds = ['maintenance'] } = {}) {
  const now = new Date(at).getTime();
  const groups = new Map();
  for (const t of tickets) {
    if (!kinds.includes(t.kind) || t.state === 'cancelled' || !t.room) continue;
    const age = now - new Date(t.createdAt).getTime();
    if (age < 0 || age > 90 * DAY) continue;
    const key = t.room + '|' + t.category;
    if (!groups.has(key)) groups.set(key, { room: t.room, category: t.category, in30: 0, in90: 0, ticketIds: [], last: null, first: null });
    const g = groups.get(key);
    g.in90++;
    if (age <= 30 * DAY) g.in30++;
    g.ticketIds.push(t.id);
    if (!g.last || t.createdAt > g.last) g.last = t.createdAt;
    if (!g.first || t.createdAt < g.first) g.first = t.createdAt;
  }
  const out = [];
  for (const g of groups.values()) {
    if (g.in30 >= min30 || g.in90 >= min90) {
      out.push({
        ...g,
        label: CATEGORY_LABELS[g.category] || g.category,
        severity: g.in30 >= min30 + 1 || g.in90 >= min90 + 2 ? 'high' : 'watch',
        advice: adviceFor(g),
      });
    }
  }
  return out.sort((a, b) => b.in30 - a.in30 || b.in90 - a.in90 || String(a.room).localeCompare(String(b.room)));
}

function adviceFor(g) {
  const base = `Room ${g.room}: ${(CATEGORY_LABELS[g.category] || g.category).toLowerCase()} ${g.in90} times in 90 days`;
  if (g.category === 'hvac') return base + '. Book a service visit for the unit instead of another reset.';
  if (g.category === 'plumbing' || g.category === 'hot_water') return base + '. Ask for a root-cause check (valve, heater, drain line).';
  if (g.category === 'pest') return base + '. Call your pest contractor and consider blocking the room.';
  return base + '. Worth a proper repair or replacement.';
}

export function isRepeat(ticket, tickets, opts) {
  return repeatFaults(tickets, opts).some((g) => g.room === ticket.room && g.category === ticket.category);
}
