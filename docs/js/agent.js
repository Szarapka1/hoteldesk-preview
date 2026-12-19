// agent.js: what HotelDesk does with one staff message, on a "world" held in the browser.
// Uses the same tested core modules as the server will.
import { parseMessage, CATEGORY_LABELS } from '../core/parse.js';
import {
  createTicket, autoAssign, frontDeskNotice, roomStatusNotice, transition, ACTIVE_STATES,
  chaseActions, applyChase, chaseMessage,
} from '../core/tickets.js';
import { MockPmsAdapter, SafeSync, SyncLog } from '../core/pms.js';
import { createDraft } from '../core/outbox.js';
import { isRepeat } from '../core/faults.js';
import { understand, summarize, SOURCES } from '../core/ingest.js';
import { recordChannel } from '../core/channels.js';

export { CATEGORY_LABELS };

export const staffById = (world, id) => world.staff.find((s) => s.id === id) || null;
export const roomByNo = (world, no) => world.rooms.find((r) => r.number === String(no)) || null;

// The PMS the demo talks to is a mock with its own copy of room states.
export function pmsFor(world, at) {
  const adapter = new MockPmsAdapter(
    Object.entries(world.pmsRooms).map(([roomId, r]) => ({ roomId, name: roomId, hk: r.hk, occupied: r.occupied })),
  );
  const sync = new SafeSync({ adapter, log: new SyncLog(world.syncLog), dryRun: world.settings.dryRun, now: () => (at ? new Date(at) : new Date()) });
  const commit = () => {
    world.syncLog = sync.log.all();
    for (const [id, r] of adapter.rooms) world.pmsRooms[id] = { ...world.pmsRooms[id], hk: r.hk };
  };
  return { adapter, sync, commit };
}

function draft(world, opts) {
  const m = createDraft({ propertyId: world.propertyId, ...opts });
  world.messages.unshift(m);
  return m;
}

// Walk a ticket forward to done through the allowed states.
function finish(t, by, at) {
  let x = t;
  if (x.state === 'open') x = transition(x, 'assigned', { assignee: x.assignee || by, by, at });
  if (x.state === 'assigned') x = transition(x, 'in_progress', { by, at });
  if (x.state === 'in_progress') x = transition(x, 'done', { by, at, note: 'reported fixed by message' });
  return x;
}

function replaceTicket(world, t) {
  const i = world.tickets.findIndex((x) => x.id === t.id);
  if (i >= 0) world.tickets[i] = t;
  else world.tickets.unshift(t);
}

export async function setRoomStatus(world, roomNo, status, { by = null, at = new Date(), reason = '' } = {}) {
  const room = roomByNo(world, roomNo);
  if (!room) return { pms: null, note: `Room ${roomNo} is not in this hotel.` };
  if (status === 'dnd') {
    room.dnd = true;
    return { pms: null, note: 'Do not disturb noted. No PMS change.' };
  }
  room.hk = status;
  room.dnd = false;
  room.updatedAt = new Date(at).toISOString();
  const { sync, commit } = pmsFor(world, at);
  const minute = Math.floor(new Date(at).getTime() / 60000);
  const pms = await sync.change({
    roomId: room.number, to: status, actor: by, reason: reason || 'staff message',
    idempotencyKey: `${room.number}:${status}:${by}:${minute}`,
  });
  commit();
  return { pms };
}

// Handle one message. Returns everything the screen needs to show.
export async function handleMessage(world, text, { from = null, at = new Date(), source = 'typed', attachments = [] } = {}) {
  recordChannel(world, source, at);
  const parsed = parseMessage(text);
  const out = { parsed, ticket: null, pick: null, drafts: [], pms: null, closed: null, repeat: false, note: null };
  const sender = staffById(world, from);

  if (parsed.kind === 'status') {
    if (!parsed.room) { out.note = 'Which room? Add the room number and send again.'; return out; }
    if (parsed.status === 'fixed') {
      const open = world.tickets.find((t) => t.room === parsed.room && ACTIVE_STATES.has(t.state) && t.kind === 'maintenance');
      if (open) {
        const done = finish(open, from, at);
        replaceTicket(world, done);
        out.closed = done;
        out.drafts.push(draft(world, { audience: 'front_desk', channel: 'in_app', kind: 'notice', ticketId: done.id, body: frontDeskNotice(done, { at }), at }));
      } else {
        out.note = `No open fault found for room ${parsed.room}.`;
      }
      return out;
    }
    const r = await setRoomStatus(world, parsed.room, parsed.status, { by: from, at });
    out.pms = r.pms;
    out.note = r.note || null;
    if (parsed.status === 'clean' || parsed.status === 'inspected') {
      const hk = world.tickets.find((t) => t.room === parsed.room && ACTIVE_STATES.has(t.state) && t.kind === 'housekeeping' && t.category === 'cleaning');
      if (hk) { const d = finish(hk, from, at); replaceTicket(world, d); out.closed = d; }
    }
    if (roomByNo(world, parsed.room)) {
      out.drafts.push(draft(world, { audience: 'front_desk', channel: 'in_app', kind: 'room_status', body: roomStatusNotice(parsed.room, parsed.status), at }));
    }
    return out;
  }

  let t = createTicket(parsed, { propertyId: world.propertyId, by: from, at });
  t.source = source;
  if (attachments.length) t.events.push({ at: new Date(at).toISOString(), type: 'note', by: from, note: 'Attached: ' + attachments.join(', ') + ' (HotelDesk cannot read photos or voice yet, someone needs to look)' });
  const res = autoAssign(t, world.staff, world.tickets, { at });
  t = res.ticket;
  out.pick = res.pick;
  world.tickets.unshift(t);
  out.ticket = t;
  if (parsed.room && !roomByNo(world, parsed.room)) out.note = `Room ${parsed.room} is not on this hotel's room list; the job was still created.`;

  const who = staffById(world, t.assignee);
  if (who) {
    out.drafts.push(draft(world, {
      audience: 'staff', channel: 'whatsapp', kind: 'assignment', to: who.phone, toName: who.name, ticketId: t.id, at,
      body: `New job: ${t.title}.${t.priority === 'urgent' ? ' URGENT.' : ''} Message: "${t.text}". Reply "on it" when you start and "done" when finished.`,
    }));
  }
  out.drafts.push(draft(world, {
    audience: 'front_desk', channel: 'in_app', kind: 'notice', ticketId: t.id, at,
    body: frontDeskNotice(t, { assigneeName: who?.name, reporterName: sender?.name }),
  }));
  if (t.kind === 'maintenance' && isRepeat(t, world.tickets, { at })) {
    out.repeat = true;
    const mgr = world.staff.find((s) => s.role === 'manager');
    out.drafts.push(draft(world, {
      audience: 'manager', channel: 'in_app', kind: 'repeat_fault', toName: mgr?.name, ticketId: t.id, at,
      body: `Room ${t.room} has had ${CATEGORY_LABELS[t.category].toLowerCase()} trouble again. See Repeat faults before another quick fix.`,
    }));
  }
  return out;
}

// Look for stuck jobs; each chase/escalation becomes a draft to approve.
export function runChase(world, at = new Date()) {
  const acts = chaseActions(world.tickets, at);
  const mgr = world.staff.find((s) => s.role === 'manager');
  for (const a of acts) {
    const t = world.tickets.find((x) => x.id === a.ticketId);
    const assignee = staffById(world, t.assignee);
    replaceTicket(world, applyChase(t, a, at));
    const to = a.type === 'escalate' ? mgr : assignee;
    draft(world, {
      audience: a.type === 'escalate' ? 'manager' : 'staff', channel: 'whatsapp', kind: a.type, ticketId: t.id, at,
      to: to?.phone, toName: to?.name || 'team', body: chaseMessage(t, a, assignee?.name),
    });
  }
  return acts;
}

export function moveTicket(world, id, to, { by, role, at = new Date(), assignee, note } = {}) {
  const t = world.tickets.find((x) => x.id === id);
  const next = transition(t, to, { by, role, at, assignee, note });
  replaceTicket(world, next);
  if (to === 'done') {
    draft(world, { audience: 'front_desk', channel: 'in_app', kind: 'notice', ticketId: id, at, body: frontDeskNotice(next, { at }) });
  }
  return next;
}

// ---- Alongside: read what the hotel already writes and put it on the board, silently.
// Never drafts a message to staff or guests: they already know, they wrote it. The only
// thing that leaves is a room status, and only through SafeSync (practice mode by default).
function staffByName(world, name) {
  const n = String(name || '').toLowerCase().trim();
  if (!n) return null;
  return world.staff.find((s) => s.name.toLowerCase() === n) || world.staff.find((s) => s.name.toLowerCase().split(' ')[0] === n.split(' ')[0]) || null;
}

export async function listenIn(world, items, { by = null } = {}) {
  const understood = understand(items).sort((a, b) => new Date(a.at) - new Date(b.at));
  const res = { created: [], closed: [], rooms: [], folded: [], review: [], skipped: 0, source: items[0]?.source || 'typed' };
  for (const u of understood) {
    const p = u.parsed;
    const at = new Date(u.at);
    const who = staffByName(world, u.sender);
    const reporter = who?.id || by;
    recordChannel(world, u.source || 'typed', at);
    if (u.action === 'skip') { res.skipped++; continue; }
    if (u.action === 'review') { res.review.push(u); continue; }
    if (u.action === 'close') {
      const open = world.tickets.find((t) => t.room === p.room && ACTIVE_STATES.has(t.state) && t.kind === 'maintenance');
      if (open) { const d = finish(open, reporter, at); replaceTicket(world, d); res.closed.push(d); } else res.review.push({ ...u, why: 'No open fault to close' });
      continue;
    }
    if (u.action === 'room_status' || u.action === 'dnd') {
      const r = await setRoomStatus(world, p.room, p.status, { by: reporter, at, reason: 'read from ' + SOURCES[u.source] });
      res.rooms.push({ room: p.room, status: p.status, pms: r.pms, note: r.note });
      if (p.status === 'clean' || p.status === 'inspected') {
        const hk = world.tickets.find((t) => t.room === p.room && ACTIVE_STATES.has(t.state) && t.kind === 'housekeeping' && t.category === 'cleaning');
        if (hk) { const d = finish(hk, reporter, at); replaceTicket(world, d); res.closed.push(d); }
      }
      continue;
    }
    // A job. The same room and fault already open? Fold it in instead of making a twin.
    const twin = world.tickets.find((t) => t.room === p.room && t.category === p.category && ACTIVE_STATES.has(t.state));
    if (twin) {
      twin.events.push({ at: at.toISOString(), type: 'note', by: reporter, note: `Reported again in ${SOURCES[u.source]}: "${p.text.slice(0, 80)}"` });
      res.folded.push(twin);
      continue;
    }
    let t = createTicket(p, { propertyId: world.propertyId, by: reporter, at });
    t.source = u.source;
    t = autoAssign(t, world.staff, world.tickets, { at }).ticket;
    if (u.action === 'ticket_done') t = finish(t, t.assignee || reporter, at);
    world.tickets.unshift(t);
    res.created.push(t);
  }
  res.summary = summarize(understood);
  return res;
}
