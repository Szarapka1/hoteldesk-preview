// sync.js: a real hotel's record between the database and the engine. Used by the app (js/data.js) and by the
// inbox processor (core/inbox.js, the process-inbox Edge Function), so both read and write it the same way.
//   fromServer(raw)  load_hotel()'s answer -> the engine's state object (core/conversation.js createHotel shape)
//   snapshot(s)      what was loaded (or last saved), to diff against
//   diff(base, s)    what changed since -> the `changes` argument of apply_changes(pid, base_rev, changes)
// No I/O here.
import { defaultPolicy } from './policy.js?v=24';

// Timestamps come back from Postgres as "2026-12-19T22:28:50.123+00:00"; the engine compares ISO "Z" strings.
export const isoZ = (v) => {
  if (v == null || v === '') return v ?? null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
};
const z = isoZ;

// Stored settings may be empty ({}) or older than this version: the engine always gets every key.
export function mergePolicy(p) {
  const d = defaultPolicy();
  const x = p && typeof p === 'object' ? p : {};
  return {
    ...d,
    ...x,
    automation: { ...d.automation, ...(x.automation || {}) },
    signoff: { ...d.signoff, ...(x.signoff || {}) },
    confidence: { ...d.confidence, ...(x.confidence || {}) },
    slaMinutes: { ...d.slaMinutes, ...(x.slaMinutes || {}) },
    crossCover: { ...(x.crossCover || {}) },
    assignment: { ...d.assignment, ...(x.assignment || {}), byDepartment: { ...(x.assignment?.byDepartment || {}) }, autoNotices: { ...d.assignment.autoNotices, ...(x.assignment?.autoNotices || {}) } },
    quietHours: { ...d.quietHours, ...(x.quietHours || {}) },
  };
}

const event = (e) => ({ ...e, at: z(e.at) });
export function fromServer(raw) {
  if (!raw || typeof raw !== 'object' || !raw.hotelId) throw new Error('The hotel record could not be read.');
  const hotelId = raw.hotelId;
  const messages = {};
  for (const [id, m] of Object.entries(raw.messages || {})) messages[id] = { ...m, at: z(m.at), ticketIds: m.ticketIds || [] };
  return {
    hotelId,
    name: raw.name,
    tz: raw.timezone || null,
    demo: false,
    rev: Number(raw.rev) || 0,
    seq: Number(raw.seq) || 0,
    nextNo: Number(raw.nextNo) || 1001,
    policy: mergePolicy(raw.policy),
    recent: raw.recent && typeof raw.recent === 'object' ? raw.recent : {},
    connections: Array.isArray(raw.connections) ? raw.connections : [],
    inviteLink: raw.inviteLink || null,
    // What this database can do (pack 22: { archive: true } once out/pack22-data.sql.txt is applied). Never saved back.
    features: raw.features && typeof raw.features === 'object' ? raw.features : {},
    me: raw.me ? { id: raw.me.id, role: raw.me.role, departments: raw.me.departments || [], name: raw.me.name || '', hotelId } : null,
    users: (raw.users || []).map((u) => ({ ...u, departments: u.departments || [], hotelId })),
    staff: (raw.staff || []).map((x) => ({ ...x, shift: { start: x.shift?.start || null, end: x.shift?.end || null } })),
    rooms: (raw.rooms || []).map((r) => ({ number: String(r.number), floor: r.floor ?? null, type: r.type ?? null, hk: r.hk || 'clean', occupied: r.occupied ?? null, dnd: !!r.dnd, updatedAt: z(r.updatedAt) })),
    areas: (raw.areas || []).map((a) => ({ id: a.id, label: a.label, words: a.words || [] })),
    tickets: (raw.tickets || []).map((t) => ({ ...t, events: (t.events || []).map(event) })),
    attention: (raw.attention || []).map((a) => ({ ...a, at: z(a.at), resolvedAt: z(a.resolvedAt) })),
    audit: (raw.audit || []).map((e) => ({ ...e, at: z(e.at) })),
    messages,
    outbox: (raw.outbox || []).map((o) => ({ ...o, createdAt: z(o.createdAt), approvedAt: z(o.approvedAt), sentAt: z(o.sentAt) })),
    handovers: (raw.handovers || []).map((h) => ({ ...h, at: z(h.at) })),
  };
}

const KEYS = ['name', 'rev', 'seq', 'nextNo', 'policy', 'recent', 'connections', 'inviteLink', 'staff', 'rooms', 'areas', 'tickets', 'attention', 'audit', 'messages', 'outbox', 'handovers'];
export function snapshot(s) {
  const o = {};
  for (const k of KEYS) o[k] = s[k] === undefined ? null : s[k];
  return JSON.parse(JSON.stringify(o));
}

const J = (x) => JSON.stringify(x);
function changedBy(list, baseList, key) {
  const before = new Map((baseList || []).map((x) => [x[key], J(x)]));
  return (list || []).filter((x) => before.get(x[key]) !== J(x));
}

// The handover the app keeps ({ id, shiftName, at, by, text, shiftKey, day }) as apply_changes wants it.
const handoverRow = (h) => ({ id: h.id, shiftKey: h.shiftKey, shiftName: h.shiftName, day: h.day, text: h.text });

// Everything new or changed since `base`, in apply_changes' shape. empty: nothing to save.
export function diff(base, s) {
  const c = {};
  const put = (k, v) => { if (v.length) c[k] = v; };
  put('tickets', changedBy(s.tickets, base.tickets, 'id'));
  put('attention', changedBy(s.attention, base.attention, 'id'));
  const seen = new Set((base.audit || []).map((e) => e.id));
  put('audit', (s.audit || []).filter((e) => !seen.has(e.id))); // append-only
  put('messages', changedBy(Object.values(s.messages || {}), Object.values(base.messages || {}), 'id'));
  put('outbox', changedBy(s.outbox, base.outbox, 'id').filter((m) => m.state !== 'sent' && m.state !== 'failed')); // only the Bridge marks those
  put('staff', changedBy(s.staff, base.staff, 'id'));
  const rooms = changedBy(s.rooms, base.rooms, 'number');
  const now = new Set((s.rooms || []).map((r) => r.number));
  for (const r of base.rooms || []) if (!now.has(r.number)) rooms.push({ number: r.number, deleted: true });
  put('rooms', rooms);
  put('areas', changedBy(s.areas, base.areas, 'id'));
  const had = new Set((base.handovers || []).map((h) => h.id));
  put('handovers', (s.handovers || []).filter((h) => !had.has(h.id)).map(handoverRow));
  const settings = {};
  if (J(s.policy) !== J(base.policy)) settings.policy = s.policy;
  if (J(s.connections || []) !== J(base.connections || [])) settings.connections = s.connections || [];
  if ((s.inviteLink || null) !== (base.inviteLink || null)) settings.inviteLink = s.inviteLink || '';
  if (s.name !== base.name) settings.name = s.name;
  if (Object.keys(settings).length) c.settings = settings;
  if (J(s.recent || {}) !== J(base.recent || {})) c.recent = s.recent || {};
  const empty = !Object.keys(c).length && s.seq === base.seq && s.nextNo === base.nextNo;
  if (!empty) { c.seq = s.seq; c.nextNo = s.nextNo; }
  return { changes: c, empty };
}

// Errors from the database, as the app and the processor need to tell them apart.
export const isStale = (e) => e?.code === '40001' || /^stale\b/i.test(e?.message || '');
export const isForbidden = (e) => e?.code === '42501';
