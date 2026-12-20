// conversation.js: Turndown's engine. The team talks in its WhatsApp group; each new message is read in the
// context of the conversation (who said what, about which job, a moment ago) and becomes a change to a live,
// structured record that only authorised people see.
//
// Event-driven: one new message in, a few changes out. Never re-reads the chat history: it keeps a small window
// of recent message ids per chat and an index of open tickets, and looks only at those.
// Cheap code first: room numbers and areas, existing tickets, duplicates. Anything it cannot settle is shown to the
// manager as an uncertain update. It never guesses silently.
//
// Hard rules kept here (and tested):
//  - the original message, photo and sender are kept behind every update (ticket.messageIds -> state.messages)
//  - silence is never completion (nothing here, or in monitor.js, completes a job without someone saying so)
//  - uncertain updates are surfaced (state.attention), not applied
//  - every automatic change is written to the audit history (state.audit) and the ticket's own events
//  - managers can correct or reopen anything
//  - one hotel never sees another's data (a message for another hotel is refused)
//
// The functions change the state object they are given (plain JSON, so it can be stored anywhere). No I/O.
import { parseMessage, normalise, CATEGORY_LABELS, MAINTENANCE_CATEGORIES } from './parse.js?v=23';
import { createTicket, transition, ACTIVE_STATES, onShift } from './tickets.js?v=23';
import { COMMON_AREAS, extractLocation, locationLabel, sameLocation, departmentFor, DEPARTMENTS } from './locations.js?v=23';
import { defaultPolicy, isAutomatic, isSafetyCritical, signoffRoute, assignModeFor } from './policy.js?v=23';
import { postBody, CLAIM_SLOT } from './claimtext.js?v=23';
import { repeatFaults } from './faults.js?v=23';
import { parseDeadline } from './deadline.js?v=23';
import { createDraft, approve as approveDraft, reject as rejectDraft, editDraft } from './outbox.js?v=23';

export const NUDGE = 'nudge'; // the actor id for automatic changes
export const CONTEXT_LIMIT = 30; // message ids remembered per chat
const iso = (d) => new Date(d).toISOString();

// ------------------------------------------------------------------ state
export function createHotel({ hotelId, name = 'Hotel', staff = [], rooms = [], areas = COMMON_AREAS, policy = defaultPolicy(), users = [], connections = [], firstTicketNo = 1001 } = {}) {
  if (!hotelId) throw new Error('a hotel needs an id');
  return {
    hotelId, name, staff, rooms, areas, policy, users, connections,
    tickets: [], messages: {}, recent: {}, attention: [], audit: [], outbox: [], seq: 0, nextNo: firstTicketNo,
  };
}

// The number people say out loud: "ticket #1042". One sequence per hotel.
export function takeTicketNo(s) {
  if (!Number.isFinite(s.nextNo)) s.nextNo = 1001 + s.tickets.length;
  return s.nextNo++;
}

// A short task name a manager can scan ("Leaking tap"), taken from an English message when it is short and clear.
// Otherwise the fault type in English ("Hot water fault"), so every language reads the same on the board.
const TASK_FILLER = /^(the|a|an|our|my|please|pls|hi|hello|urgent|guest says|guest in|guest|wants|needs|would like|asks for|says)\s+/i;
export function taskName(text, { language = 'en', location = null, areas = COMMON_AREAS, fallback = '' } = {}) {
  let x = String(text || '').split(/[\n.!?]/)[0];
  if (language === 'en' && x) {
    x = x.replace(/\b(room|rm|in room|in)\s*#?\s*\d+\b/gi, ' ').replace(/^\s*\d+\s+/, ' ');
    if (location?.kind === 'area') {
      const a = areas.find((y) => y.id === location.id);
      for (const w of [a?.label, ...(a?.words || [])].filter(Boolean).sort((p, q) => q.length - p.length)) x = x.replace(new RegExp(`\\b(in the |at the |in |at |the )?${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), ' ');
    }
    x = x.replace(/[:,;]+/g, ' ').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < 3; i++) x = x.replace(TASK_FILLER, '');
    x = x.replace(/\s+(please|pls|asap|thanks|thank you)$/i, '').trim();
    const words = x.split(' ').filter(Boolean);
    if (words.length >= 1 && words.length <= 6 && /[a-z]/i.test(x)) return x[0].toUpperCase() + x.slice(1);
  }
  return fallback;
}

const nextId = (s, p) => `${p}${(++s.seq).toString(36)}`;
export const ticketById = (s, id) => s.tickets.find((t) => t.id === id) || null;
export const staffById = (s, id) => s.staff.find((x) => x.id === id) || null;
const isActive = (t) => ACTIVE_STATES.has(t.state);

export function staffByName(s, name) {
  const n = normalise(name);
  if (!n) return null;
  return s.staff.find((x) => normalise(x.name) === n) || s.staff.find((x) => normalise(x.name).split(' ')[0] === n.split(' ')[0]) || null;
}

function audit(s, { at, actor = NUDGE, action, ticketId = null, messageId = null, detail = '' }) {
  const e = { id: nextId(s, 'a'), hotelId: s.hotelId, at: iso(at), actor, auto: actor === NUDGE, action, ticketId, messageId, detail };
  s.audit.push(e);
  return e;
}

function attend(s, item) {
  const key = item.key || `${item.type}|${item.ticketId || ''}|${item.messageId || ''}`;
  const existing = s.attention.find((a) => a.key === key && a.status === 'open');
  if (existing) return existing;
  const a = { id: nextId(s, 'n'), hotelId: s.hotelId, key, status: 'open', options: [], ...item, at: iso(item.at) };
  s.attention.push(a);
  audit(s, { at: item.at, action: 'flagged_' + item.type, ticketId: item.ticketId || null, messageId: item.messageId || null, detail: item.title });
  return a;
}

function putTicket(s, t) {
  const i = s.tickets.findIndex((x) => x.id === t.id);
  if (i >= 0) s.tickets[i] = t; else s.tickets.push(t);
  return t;
}

function addEvent(s, t, ev) {
  const next = { ...t, updatedAt: iso(ev.at), events: [...t.events, { ...ev, at: iso(ev.at) }] };
  return putTicket(s, next);
}

// Move a ticket through the state machine, keeping who, why and which message.
function move(s, t, to, { at, by = NUDGE, assignee, note, messageId = null, action } = {}) {
  let next = transition(t, to, { by, at, assignee, note });
  // A finished or cancelled job is no longer waiting for anything.
  if (next.waiting && ['done', 'verified', 'cancelled'].includes(to)) next = { ...next, waiting: null };
  const ev = next.events[next.events.length - 1];
  ev.auto = by === NUDGE;
  if (messageId) ev.messageId = messageId;
  if (messageId && !next.messageIds.includes(messageId)) next = { ...next, messageIds: [...next.messageIds, messageId] };
  putTicket(s, next);
  audit(s, { at, actor: by, action: action || (ev.type === 'reassigned' ? 'reassigned' : to), ticketId: t.id, messageId, detail: note || '' });
  return next;
}

function link(s, t, messageId) {
  if (!messageId || t.messageIds.includes(messageId)) return t;
  return putTicket(s, { ...t, messageIds: [...t.messageIds, messageId] });
}

// ------------------------------------------------------------------ reading one message
const W = (list) => list.map((p) => normalise(p));
const ACCEPT = W(['on it', 'on my way', 'omw', 'going now', 'heading there', 'heading up', 'i ll go', 'ill go', 'will do', 'voy', 'ya voy', 'voy ahora', 'en camino', 'j y vais', 'j arrive', 'je monte', 'estou indo', 'vou ja', 'a caminho', 'bin unterwegs', 'ich gehe hin', 'vado', 'arrivo', 'ci vado', 'sto andando', 'vado io', 'ako na', 'ako na po', 'mach ich']);
const VOLUNTEER = W(['i can take', 'i ll take', 'ill take', 'i can do', 'i can fix', 'i ll do', 'ill do it', 'i can cover', 'leave it to me', 'i got it', 'i ve got it', 'i ll handle', 'i can handle', 'let me take', 'yo lo hago', 'lo hago yo', 'me encargo', 'yo me encargo', 'yo puedo', 'puedo hacerlo', 'je m en occupe', 'je peux le faire', 'je prends', 'je le fais', 'eu faco', 'eu posso', 'deixa comigo', 'eu cuido', 'ich mach das', 'ich mache das', 'ich ubernehme', 'ich kann das', 'lo faccio io', 'ci penso io', 'posso farlo io', 'me ne occupo']);
const PROGRESS = W(['checking now', 'checking it now', 'checking it', 'looking at it', 'having a look', 'working on it', 'started', 'starting', 'in progress', 'waiting for', 'waiting on', 'need a part', 'need parts', 'part ordered', 'ordered', 'halfway', 'almost done', 'nearly done', 'still working', 'trabajando', 'empece', 'empezando', 'esperando', 'falta una pieza', 'pieza pedida', 'casi listo', 'j y travaille', 'en cours', 'j attends', 'commence', 'presque fini', 'trabalhando', 'comecei', 'aguardando', 'quase pronto', 'arbeite dran', 'angefangen', 'warte auf', 'teil bestellt', 'fast fertig', 'ci sto lavorando', 'iniziato', 'in corso', 'aspetto', 'pezzo ordinato', 'quasi finito']);
const DONE = W(['done', 'fixed', 'finished', 'sorted', 'all good', 'all working', 'completed', 'repaired', 'working now', 'works now', 'working again', 'resolved', 'listo', 'lista', 'hecho', 'arreglado', 'arreglada', 'terminado', 'terminada', 'reparado', 'reparada', 'fini', 'termine', 'repare', 'reparee', 'c est fait', 'pronto', 'feito', 'consertado', 'consertada', 'resolvido', 'fertig', 'erledigt', 'repariert', 'behoben', 'fatto', 'finito', 'riparato', 'riparata', 'sistemato', 'risolto']);
const COMPLETED_VERBS = W(['replaced', 'changed', 'swapped', 'tightened', 'unblocked', 'installed', 'reset', 'resealed', 'cambie', 'cambiado', 'reemplace', 'reemplazado', 'arregle', 'destape', 'change', 'remplace', 'remplacee', 'resserre', 'debouche', 'troquei', 'trocado', 'substitui', 'consertei', 'apertei', 'desentupi', 'gewechselt', 'ersetzt', 'ausgetauscht', 'festgezogen', 'cambiato', 'sostituito', 'stretto', 'sturato']);
const CLEAN_WORDS = W(['clean', 'cleaned', 'limpia', 'limpio', 'limpiada', 'propre', 'nettoyee', 'limpo', 'limpa', 'sauber', 'gereinigt', 'pulita', 'pulito', 'ready', 'lista', 'listo', 'prete', 'pronto', 'pronta', 'inspected', 'dnd']);
const STILL = W(['still', 'again', 'not fixed', 'still not', 'todavia', 'sigue', 'otra vez', 'de nuevo', 'toujours', 'encore', 'ainda', 'de novo', 'outra vez', 'immer noch', 'noch immer', 'wieder', 'ancora', 'di nuovo']);
const DECLINE = W(['can t', 'cant', 'cannot', 'can not', 'not today', 'no puedo', 'je ne peux pas', 'je peux pas', 'nao posso', 'nao consigo', 'kann nicht', 'schaffe es nicht', 'non posso', 'non riesco']);
const FAULTISH = W(['broken', 'not working', 'doesnt work', 'doesn t work', 'no', 'sin', 'sem', 'kein', 'keine', 'senza', 'pas de', 'roto', 'rota', 'casse', 'kaputt', 'rotto', 'leak', 'leaking', 'sparking']);
const CHATTER = /^(ok|okay|k|kk|thanks|thank you|thx|ty|gracias|merci|obrigad[oa]|danke|grazie|lol|haha+|yes|no|si|oui|sim|ja|good morning( team| all| everyone)?|morning( all)?|buenos dias|bonjour|bom dia|guten morgen|buongiorno|hello|hi( all| team)?|hola|ciao|ok thanks)[\s.!,]*([\p{Extended_Pictographic}\u2600-\u27bf\ufe0f]\s*)*$/iu;

const hasAny = (norm, list) => list.some((p) => (' ' + norm + ' ').includes(' ' + p + ' '));
const THUMBS = /^\s*(?:\u{1F44D}|\u{1F44C})[\u{1F3FB}-\u{1F3FF}]?\s*$/u;

// What kind of message is it? Pure; exported for tests.
export function classify(text, { photo = false, voice = null } = {}) {
  const raw = String(text || '').trim();
  if (!raw && photo) return { intent: 'photo' };
  if (!raw && voice) return { intent: voice.transcript ? 'voice_text' : 'voice' };
  if (!raw) return { intent: 'empty' };
  if (CHATTER.test(raw)) return { intent: 'chatter' };
  const norm = normalise(raw);
  const parsed = parseMessage(raw);
  const maintCat = MAINTENANCE_CATEGORIES.has(parsed.category);
  const progress = hasAny(norm, PROGRESS);
  const doneish = hasAny(norm, DONE) || hasAny(norm, COMPLETED_VERBS) || (parsed.kind === 'status' && parsed.status === 'fixed');
  // "still no hot water" is a problem; "fixed again" is a completion.
  if (hasAny(norm, STILL) && !progress && (hasAny(norm, FAULTISH) || (maintCat && !doneish))) return { intent: 'still_broken', parsed };
  if (hasAny(norm, DECLINE) && (!parsed.category || parsed.category === 'other' || parsed.kind === 'status')) return { intent: 'decline', parsed };
  if (hasAny(norm, VOLUNTEER)) return { intent: 'volunteer', parsed };
  if (hasAny(norm, ACCEPT)) return { intent: 'accept', parsed };
  const done = doneish;
  if (progress && !hasAny(norm, COMPLETED_VERBS)) return { intent: 'progress', parsed };
  if (done) {
    // "room 14 clean done" is a housekeeping room status, not a repair.
    if (parsed.kind === 'status' && ['clean', 'inspected'].includes(parsed.status) && parsed.room && !maintCat) return { intent: 'room_status', parsed };
    return { intent: 'done', parsed };
  }
  if (parsed.kind === 'status') return { intent: 'room_status', parsed };
  if (['maintenance', 'housekeeping', 'request'].includes(parsed.kind)) return { intent: 'issue', parsed };
  return { intent: 'unknown', parsed };
}

// ------------------------------------------------------------------ which ticket is it about?
const DAY = 86400000;
function candidatesAt(s, loc, { includeDone = false, at }) {
  return s.tickets.filter((t) => !t.archivedAt && sameLocation(t.location, loc) && (isActive(t) || (includeDone && ['done', 'verified'].includes(t.state) && new Date(at) - new Date(t.doneAt || t.updatedAt) < 2 * DAY)));
}

// "T-1042" in a message names that job outright (the number Nudge's posts and the board show).
export function mentionedTicket(s, text) {
  const m = /(?:^|[^\w-])T-?(\d{3,6})\b/i.exec(String(text || ''));
  if (!m) return null;
  return s.tickets.find((t) => String(t.no) === m[1] && !t.archivedAt) || null;
}
// Jobs offered in this chat by an approved On it post a moment ago that nobody has taken yet (pack 23). A staff
// member's "on it" or thumbs-up just after such a post answers it. (The Bridge does not pass which message a reply
// quotes, so "a reply to the post" is read from the conversation: the post went out, then they said "on it".)
export function openPostsIn(s, chat, at) {
  const g = staffGroup(s);
  const here = (m) => !chat || !g || [g.label, g.jid].includes(chat) || m.toName === chat || m.to === chat;
  const windowMs = s.policy.contextMinutes * 60000;
  const ids = new Set();
  for (const m of s.outbox) {
    if (!POST_KINDS.has(m.kind) || !['approved', 'sent'].includes(m.state) || !here(m)) continue;
    const when = new Date(m.sentAt || m.approvedAt || 0);
    if (new Date(at) - when < 0 || new Date(at) - when > windowMs) continue;
    const t = ticketById(s, m.ticketId);
    if (t && isActive(t) && !t.archivedAt && !t.waiting && (!t.assignee || t.claim?.staffId !== t.assignee)) ids.add(t.id);
  }
  return [...ids].map((id) => ticketById(s, id));
}

function resolveTarget(s, msg, { loc, parsed, intent, at, sender }) {
  const includeDone = intent === 'still_broken' || intent === 'done' || intent === 'photo';
  const named = mentionedTicket(s, msg.text);
  if (named && (isActive(named) || includeDone)) return { ticket: named, confidence: 0.95, how: 'ticket number' };
  if ((intent === 'accept' || intent === 'volunteer') && !loc && sender) {
    const offered = openPostsIn(s, msg.chat, at).filter((t) => mayClaim(s, sender, t) && (!t.assignee || t.assignee === sender.id));
    if (offered.length === 1) return { ticket: offered[0], confidence: 0.85, how: 'answering the On it post' };
    if (offered.length > 1) return { ticket: null, confidence: 0.3, how: 'several jobs were just posted', candidates: offered };
  }
  if (msg.replyTo) {
    const m = s.messages[msg.replyTo];
    const t = m?.ticketIds?.map((id) => ticketById(s, id)).filter((x) => x && !x.archivedAt).slice(-1)[0]; // a removed job is never picked up again
    if (t) return { ticket: t, confidence: 0.95, how: 'reply' };
  }
  if (loc) {
    const list = candidatesAt(s, loc, { includeDone, at }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!list.length) return { ticket: null, confidence: 0.9, how: 'location, nothing open' };
    const cat = parsed?.category && !['other', 'room_status'].includes(parsed.category) ? parsed.category : null;
    const same = cat ? list.filter((t) => t.category === cat) : [];
    if (same.length) return { ticket: same.find(isActive) || same[0], confidence: 0.95, how: 'location and fault' };
    if (list.length === 1) return { ticket: list[0], confidence: cat && intent === 'issue' ? 0.4 : 0.85, how: 'only job there' };
    return { ticket: null, confidence: 0.4, how: 'several jobs there', candidates: list };
  }
  // No location: the conversation decides. The sender's own open jobs first.
  const mine = sender ? s.tickets.filter((t) => isActive(t) && t.assignee === sender.id) : [];
  const windowMs = s.policy.contextMinutes * 60000;
  const ids = s.recent[msg.chat] || [];
  let latest = null;
  for (let i = ids.length - 1; i >= 0 && !latest; i--) {
    const m = s.messages[ids[i]];
    if (!m || new Date(at) - new Date(m.at) > windowMs) break;
    if (m.from === msg.from) continue;
    const t = (m.ticketIds || []).map((id) => ticketById(s, id)).find((x) => x && isActive(x));
    if (t && m.extract?.intent === 'issue') latest = t;
  }
  if (intent === 'volunteer' || intent === 'accept') {
    if (latest && latest.assignee !== sender?.id) return { ticket: latest, confidence: 0.8, how: 'answering the latest report' };
    if (mine.length === 1) return { ticket: mine[0], confidence: 0.85, how: 'their only open job' };
    if (latest) return { ticket: latest, confidence: 0.8, how: 'answering the latest report' };
  } else {
    if (mine.length === 1) return { ticket: mine[0], confidence: 0.85, how: 'their only open job' };
    if (mine.length > 1) return { ticket: null, confidence: 0.3, how: 'they have several open jobs', candidates: mine };
    if (latest) return { ticket: latest, confidence: 0.6, how: 'latest job in the chat' };
  }
  return { ticket: null, confidence: 0.2, how: 'nothing to match' };
}

// ------------------------------------------------------------------ assignment
export function pickInDepartment(s, department, at, { exclude = [] } = {}) {
  if (!department) return { staffId: null, reason: 'Turndown could not tell which department this is for' };
  const team = s.staff.filter((x) => x.department === department && x.active !== false && !exclude.includes(x.id));
  const on = team.filter((x) => onShift(x.shift, at, s.tz));
  if (!on.length) return { staffId: null, reason: `nobody from ${DEPARTMENTS[department]?.label.toLowerCase() || department} is on shift` };
  const load = (id) => s.tickets.filter((t) => t.assignee === id && isActive(t)).length;
  const p = [...on].sort((a, b) => load(a.id) - load(b.id) || a.name.localeCompare(b.name))[0];
  return { staffId: p.id, reason: `${DEPARTMENTS[department].label.toLowerCase()} on shift, ${load(p.id)} open jobs` };
}

// May this person take this job without a manager saying so? Only inside the job's department (or a cover the hotel allows).
export function mayTakeOver(s, person, ticket) {
  if (!person || !ticket.department) return false;
  if (person.department === ticket.department) return true;
  return (s.policy.crossCover?.[ticket.department] || []).includes(person.department);
}
// Who may tap On it for a job: someone on the team who may take it over (any team member when the job has no department).
export const mayClaim = (s, person, ticket) => !!person && person.active !== false && !person.archivedAt && person.department !== 'management' && (!ticket.department || mayTakeOver(s, person, ticket));

// Where a job is, for "nearest first": a room's floor (digits before the last two; 1-99 = floor 1) or the area itself.
const placeKey = (loc) => (!loc ? null : loc.kind === 'area' ? 'area:' + loc.id : /^\d+$/.test(loc.id) ? 'floor:' + (loc.id.length > 2 ? loc.id.slice(0, -2) : '1') : 'room:' + loc.id);
// Auto by department and area: on shift in the department, fewest open jobs first; on a tie, someone already working
// on the same floor or in the same area; then by name.
export function pickNear(s, department, at, loc) {
  const base = pickInDepartment(s, department, at);
  if (!base.staffId) return base;
  const load = (id) => s.tickets.filter((t) => t.assignee === id && isActive(t)).length;
  const here = placeKey(loc);
  const near = (id) => (here && s.tickets.some((t) => t.assignee === id && isActive(t) && placeKey(t.location) === here) ? 0 : 1);
  const on = s.staff.filter((x) => x.department === department && x.active !== false && !x.archivedAt && onShift(x.shift, at, s.tz));
  const p = [...on].sort((a, b) => load(a.id) - load(b.id) || near(a.id) - near(b.id) || a.name.localeCompare(b.name))[0];
  return { staffId: p.id, reason: `${DEPARTMENTS[department].label.toLowerCase()} on shift, ${load(p.id)} open jobs${near(p.id) === 0 ? ', already nearby' : ''}` };
}
// Round robin: the people on shift in the department take turns, in name order, after whoever Nudge gave the last one to.
export function pickRoundRobin(s, department, at) {
  if (!department) return { staffId: null, reason: 'Turndown could not tell which department this is for' };
  const on = s.staff.filter((x) => x.department === department && x.active !== false && !x.archivedAt && onShift(x.shift, at, s.tz)).sort((a, b) => a.name.localeCompare(b.name));
  if (!on.length) return { staffId: null, reason: `nobody from ${DEPARTMENTS[department]?.label.toLowerCase() || department} is on shift` };
  let last = null;
  for (const t of s.tickets) for (const e of t.events) if (e.rr && t.department === department && (!last || e.at > last.at)) last = { at: e.at, id: e.assignee };
  const i = last ? on.findIndex((x) => x.id === last.id) : -1;
  const p = on[(i + 1) % on.length];
  return { staffId: p.id, reason: `round robin in ${DEPARTMENTS[department].label.toLowerCase()}, next on shift` };
}

// ------------------------------------------------------------------ the staff chat group and the On it posts (pack 23)
// The group Nudge posts jobs to: Settings > Chat connection keeps it in connections as
// { id: 'staff-group', kind: 'group', jid: '120363...@g.us', label, langs: ['en', 'es'] }. The Bridge sends only to
// groups it was told to read (its allow-list), and the database queues a group post only for such a group.
export const STAFF_GROUP = 'staff-group';
export const staffGroup = (s) => (s.connections || []).find((c) => c.id === STAFF_GROUP && c.kind === 'group') || null;
export const POST_KINDS = new Set(['claim_post', 'claim_reminder', 'claim_repost']);
export const hasClaimLink = (m) => String(m?.body || '').includes(CLAIM_SLOT);
// The chat's languages: the group's own list, else the languages of the team (English first).
export function chatLangs(s) {
  const g = staffGroup(s);
  if (g?.langs?.length) return g.langs;
  const seen = ['en'];
  for (const x of s.staff) if (x.active !== false && !x.archivedAt && x.lang && !seen.includes(x.lang)) seen.push(x.lang);
  return seen.slice(0, 2);
}
// Draft a post that offers the job to the staff chat (with the On it link slot). Never sent by itself: a person approves
// it, and only then is the link signed and put in. Automatic posts need a chosen group (without one there is nowhere
// to post); a person may draft one anyway (force) and post it by hand. One open draft per job at a time.
export function draftPost(s, t, { at = new Date(), kind = 'claim_post', by = NUDGE, force = false, body = null } = {}) {
  const g = staffGroup(s);
  if (!g && !force) return null;
  const open = s.outbox.find((m) => m.ticketId === t.id && POST_KINDS.has(m.kind) && m.state === 'draft');
  if (open) return open;
  const who = t.assignee ? staffById(s, t.assignee) : null;
  const text = body || postBody({ langs: chatLangs(s), no: t.no, where: locationLabel(t.location, s.areas), task: t.task || t.title.replace(/, [^,]+$/, ''), priority: t.priority, kind, assignee: kind === 'claim_post' && who ? who.name.split(' ')[0] : null });
  const d = createDraft({ id: nextId(s, 'd'), propertyId: s.hotelId, ticketId: t.id, audience: 'staff', channel: 'whatsapp', to: g?.jid || null, toName: g?.label || 'Staff chat', kind, body: text, by, at });
  s.outbox.push(d);
  audit(s, { at, actor: by, action: 'drafted_post', ticketId: t.id, detail: `${kind === 'claim_reminder' ? 'reminder' : kind === 'claim_repost' ? 'repost' : 'post'} to ${d.toName}` });
  return d;
}

// A short notice for the staff group after a claim, hand-off or swap ("Maria is on it"). A DRAFT (the claim page of a
// real hotel makes these in the database instead: claim_ticket and friends, out/pack23-data.sql.txt).
export function draftNotice(s, t, body, { at = new Date(), by = NUDGE } = {}) {
  const g = staffGroup(s);
  if (!g || !body) return null;
  const d = createDraft({ id: nextId(s, 'd'), propertyId: s.hotelId, ticketId: t.id, audience: 'staff', channel: 'whatsapp', to: g.jid, toName: g.label, kind: 'claim_notice', body, by, at });
  s.outbox.push(d);
  return d;
}

// A new job finds its person by the hotel's assignment mode (per department): first to tap On it (posted, nobody
// assigned yet), manager assigns (nothing posted; the manager is asked), auto (department, shift, load, nearest) or
// round robin. In the last two the post tells the person, who taps On it to start or hands it off.
function assignByMode(s, t, at, msg) {
  const mode = assignModeFor(s.policy, t.department);
  if (mode === 'manager') {
    attend(s, { type: 'unassigned', key: `unassigned|${t.id}`, at, ticketId: t.id, messageId: msg.id, title: `Who should take this? ${t.title}`, detail: 'Your hotel assigns jobs by hand (Settings, Nudge rules).', options: ['assign'] });
    return { ticket: t, pick: null };
  }
  if (mode === 'first_tap') {
    draftPost(s, t, { at, kind: 'claim_post' });
    return { ticket: t, pick: null };
  }
  const pick = mode === 'round_robin' ? pickRoundRobin(s, t.department, at) : pickNear(s, t.department, at, t.location);
  if (!pick.staffId) {
    if (!t.department) attend(s, { type: 'unassigned', key: `unassigned|${t.id}`, at, ticketId: t.id, messageId: msg.id, title: `Who should take this? ${t.title}`, detail: pick.reason, options: ['assign'] });
    return { ticket: t, pick };
  }
  const next = move(s, t, 'assigned', { at, assignee: pick.staffId, note: pick.reason, messageId: msg.id });
  if (mode === 'round_robin') next.events[next.events.length - 1].rr = true;
  draftPost(s, ticketById(s, t.id), { at, kind: 'claim_post' });
  return { ticket: ticketById(s, t.id), pick };
}

// ------------------------------------------------------------------ ticket creation
function makeTitle(parsed, loc, areas) {
  const where = locationLabel(loc, areas);
  if (parsed.category === 'other' || !CATEGORY_LABELS[parsed.category]) return `To check, ${where}`;
  const label = CATEGORY_LABELS[parsed.category];
  return `${label}${MAINTENANCE_CATEGORIES.has(parsed.category) ? ' fault' : ''}, ${where}`;
}

function newTicket(s, { parsed, loc, msg, sender, at, source }) {
  const safety = isSafetyCritical(parsed.text, s.policy);
  const department = departmentFor(parsed, loc);
  const base = createTicket({ ...parsed, kind: parsed.kind === 'status' || parsed.kind === 'unknown' ? 'maintenance' : parsed.kind }, { propertyId: s.hotelId, by: sender?.id || null, at, id: nextId(s, 't') });
  const t = {
    ...base,
    hotelId: s.hotelId,
    location: loc,
    room: loc?.kind === 'room' ? loc.id : null,
    area: loc?.kind === 'area' ? loc.id : null,
    department,
    category: parsed.category === 'room_status' ? 'other' : parsed.category,
    title: makeTitle(parsed, loc, s.areas),
    no: takeTicketNo(s),
    priority: safety ? 'urgent' : parsed.priority,
    safety,
    deadline: parseDeadline(parsed.text, at, { tz: s.tz })?.toISOString() || null,
    reporter: sender?.id || null,
    reporterName: sender?.name || msg.fromName || null,
    source: source || msg.source || 'whatsapp',
    chat: msg.chat || null,
    messageIds: [msg.id],
    photos: [],
    duplicates: [],
    suggestions: [],
    recurring: null,
    conflict: null,
  };
  t.task = taskName(parsed.text, { language: parsed.language, location: loc, areas: s.areas, fallback: t.title.replace(/, [^,]+$/, '') });
  t.events[0] = { ...t.events[0], auto: true, messageId: msg.id, note: `from ${t.reporterName || 'someone'} in ${msg.chat || 'the chat'}` };
  putTicket(s, t);
  audit(s, { at, action: 'created', ticketId: t.id, messageId: msg.id, detail: t.title });
  return t;
}

function addPhoto(s, t, msg, purpose, at) {
  const ph = typeof msg.photo === 'object' && msg.photo ? msg.photo : {};
  // src: the picture itself (demo, kept in the browser); path: the hotel's Storage object (bucket ticket-photos).
  const p = { messageId: msg.id, by: msg.from || null, byName: msg.fromName || null, at: iso(at), purpose, name: ph.name || 'photo', ...(ph.src ? { src: ph.src, uploaded: true } : {}), ...(ph.path ? { path: ph.path } : {}) };
  let next = putTicket(s, { ...t, photos: [...t.photos, p] });
  next = addEvent(s, next, { at, type: 'photo', by: NUDGE, auto: true, messageId: msg.id, note: `${purpose === 'completion' ? 'Completion photo' : 'Photo'} from ${msg.fromName || 'staff'} (evidence, not proof)` });
  audit(s, { at, action: 'photo_attached', ticketId: t.id, messageId: msg.id, detail: purpose });
  return link(s, next, msg.id);
}

export function markRecurring(s, ticketId, at = new Date()) {
  const t = ticketById(s, ticketId);
  return t ? checkRecurring(s, t, at, { id: null }) : null;
}

function checkRecurring(s, t, at, msg) {
  if (!isAutomatic(s.policy, 'recurring') || !t.room && !t.area) return t;
  const key = t.room || t.area;
  const groups = repeatFaults(s.tickets.map((x) => ({ ...x, room: x.room || x.area })), { at, kinds: ['maintenance'] });
  const g = groups.find((x) => String(x.room) === String(key) && x.category === t.category);
  if (!g) return t;
  const next = putTicket(s, { ...ticketById(s, t.id), recurring: { in30: g.in30, in90: g.in90, severity: g.severity, advice: g.advice.replace('Room ' + key, locationLabel(t.location, s.areas)) } });
  addEvent(s, next, { at, type: 'recurring', by: NUDGE, auto: true, messageId: msg.id, note: next.recurring.advice });
  audit(s, { at, action: 'recurring_fault', ticketId: t.id, messageId: msg.id, detail: next.recurring.advice });
  return ticketById(s, t.id);
}

// Completed: sign off now, leave for the manager, or (safety) ask for a person's sign-off.
function afterCompletion(s, t, at, msg) {
  const route = signoffRoute(s.policy, t);
  if (route === 'auto') return signOffTicket(s, t, { at, by: NUDGE, note: 'routine work, signed off by hotel policy', messageId: msg?.id });
  if (route === 'approval') {
    attend(s, { type: 'safety_signoff', at, ticketId: t.id, messageId: msg?.id, title: `Sign off a safety repair: ${t.title}`, detail: 'Reported done in the chat. A photo is evidence, not proof the repair is safe: a person must check and sign it off.', options: ['signoff', 'reopen'] });
  }
  return t;
}

function signOffTicket(s, t, { at, by, note, messageId }) {
  let next = move(s, t, 'verified', { at, by, note, messageId, action: 'signed_off' });
  next = putTicket(s, { ...next, recordedAt: iso(at) });
  next = addEvent(s, next, { at, type: 'recorded', by, auto: by === NUDGE, note: `recorded in ${locationLabel(t.location, s.areas)} history` });
  audit(s, { at, actor: by, action: 'recorded_in_history', ticketId: t.id, detail: locationLabel(t.location, s.areas) });
  return next;
}

// Bring an active ticket to done, through the states that really happened.
function complete(s, t, { at, by, msg, note }) {
  let x = t;
  if (x.state === 'open') x = move(s, x, 'assigned', { at, assignee: by, note: 'did the job themselves', messageId: msg.id });
  return move(s, x, 'done', { at, note: note || `"${short(msg.text)}"`, messageId: msg.id, action: 'completed' });
}
const short = (t, n = 70) => { const x = String(t || '').replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x; };

function uncertain(s, msg, at, title, detail, candidates = [], options = ['create', 'dismiss']) {
  return attend(s, { type: 'uncertain', at, messageId: msg.id, title, detail, candidates: candidates.map((c) => c.id), options });
}

function suggestion(s, { at, ticket, msg, change, title }) {
  attend(s, { type: 'suggestion', at, ticketId: ticket?.id || null, messageId: msg.id, key: `suggestion|${change.type}|${ticket?.id || msg.id}|${change.to || ''}`, title, change, options: ['confirm', 'decline'] });
}

// ------------------------------------------------------------------ the entry point
// msg: { id, hotelId, chat, from?, fromName?, at, text?, photo?, voice?: { seconds, transcript? }, replyTo?, source? }
export function ingest(s, msg) {
  if (!msg?.id) throw new Error('a message needs an id');
  if (msg.hotelId !== s.hotelId) throw new Error('message belongs to another hotel');
  if (s.messages[msg.id]) return { skipped: true, outcome: s.messages[msg.id].outcome };
  const at = new Date(msg.at || Date.now());
  const sender = (msg.from && staffById(s, msg.from)) || staffByName(s, msg.fromName);
  const rec = { id: msg.id, hotelId: s.hotelId, chat: msg.chat || 'Chat', from: sender?.id || null, fromName: sender?.name || msg.fromName || 'Unknown', at: iso(at), text: msg.text || '', photo: msg.photo || null, voice: msg.voice || null, replyTo: msg.replyTo || null, source: msg.source || 'whatsapp', ticketIds: [], outcome: '' };
  s.messages[rec.id] = rec;
  s.recent[rec.chat] = [...(s.recent[rec.chat] || []), rec.id].slice(-CONTEXT_LIMIT);
  const text = rec.voice?.transcript && !rec.text ? rec.voice.transcript : rec.text;
  // A thumbs-up from the team just after an On it post takes the job, like "on it" (otherwise it is only chat).
  const thumbs = THUMBS.test(text) && !rec.photo && !!sender && openPostsIn(s, rec.chat, at).length > 0;
  const c = msg._intent ? { intent: msg._intent, parsed: parseMessage(text) } : thumbs ? { intent: 'accept', parsed: parseMessage('') } : classify(text, { photo: !!rec.photo, voice: rec.voice });
  const parsed = c.parsed || (text ? parseMessage(text) : null);
  const loc = text ? extractLocation(text, { rooms: s.rooms.length ? s.rooms : null, areas: s.areas }) : null;
  rec.extract = { intent: c.intent, location: loc, category: parsed?.category || null, language: parsed?.language || null, priority: parsed?.priority || null };
  const out = { intent: c.intent, changes: [], attention: [] };
  const done = (outcome, ticket) => {
    rec.outcome = outcome;
    if (ticket && !rec.ticketIds.includes(ticket.id)) { rec.ticketIds.push(ticket.id); link(s, ticketById(s, ticket.id), rec.id); }
    out.outcome = outcome;
    out.ticket = ticket ? ticketById(s, ticket.id) : null;
    return out;
  };
  const target = () => resolveTarget(s, rec, { loc, parsed, intent: c.intent, at, sender });
  const P = s.policy;

  switch (c.intent) {
    case 'empty':
    case 'chatter':
      return done('Chat, nothing to do');

    case 'voice': {
      uncertain(s, rec, at, `Voice note from ${rec.fromName}`, `${rec.voice?.seconds ? rec.voice.seconds + ' s. ' : ''}Turndown cannot listen to voice notes yet. Someone needs to play it in WhatsApp.`, [], ['create', 'dismiss']);
      return done('Voice note: shown to the manager (cannot be listened to yet)');
    }

    case 'photo': {
      const r = target();
      if (r.ticket && r.confidence >= 0.85 && isAutomatic(P, 'photo_matching')) {
        const t = addPhoto(s, r.ticket, rec, 'update', at);
        return done(`Photo added to ${t.title}`, t);
      }
      uncertain(s, rec, at, `Photo from ${rec.fromName}: which job is it for?`, r.candidates?.length ? `${rec.fromName} has ${r.candidates.length} open jobs, so Turndown did not guess.` : 'No clear job to attach it to.', r.candidates || [], ['attach', 'dismiss']);
      return done('Photo: not sure which job, shown to the manager');
    }

    case 'room_status': {
      if (!parsed.room) { uncertain(s, rec, at, `Room status without a room from ${rec.fromName}`, `"${short(text)}"`); return done('Room status without a room: shown to the manager'); }
      const room = s.rooms.find((r) => String(r.number) === String(parsed.room));
      if (!room) { uncertain(s, rec, at, `Room ${parsed.room} is not on the room list`, `"${short(text)}"`); return done('Unknown room: shown to the manager'); }
      // "towels in 16 done" while a towels job is open in 16: that job is done; the room's cleaning status is not touched.
      const norm = normalise(text);
      const hkJob = s.tickets.filter((t) => t.room === room.number && isActive(t) && t.department === 'housekeeping' && t.category !== 'cleaning').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (hkJob && hasAny(norm, DONE) && !hasAny(norm, CLEAN_WORDS) && isAutomatic(P, 'completion')) {
        const d = complete(s, hkJob, { at, by: sender?.id || NUDGE, msg: rec });
        const t = afterCompletion(s, d, at, rec);
        return done(`Completed: ${t.title}${t.state === 'verified' ? ' and signed off' : ''}`, t);
      }
      const before = room.hk;
      if (parsed.status === 'dnd') room.dnd = true; else if (parsed.status !== 'fixed') { room.hk = parsed.status; room.dnd = false; }
      room.updatedAt = iso(at);
      audit(s, { at, action: 'room_status', messageId: rec.id, detail: `Room ${room.number}: ${before} -> ${parsed.status}` });
      const hk = s.tickets.find((t) => t.room === room.number && isActive(t) && t.department === 'housekeeping' && t.category === 'cleaning');
      if (hk && ['clean', 'inspected'].includes(parsed.status) && isAutomatic(P, 'completion')) {
        const d = complete(s, hk, { at, by: sender?.id || NUDGE, msg: rec });
        afterCompletion(s, d, at, rec);
        return done(`Room ${room.number} ${parsed.status}; cleaning job completed`, d);
      }
      return done(`Room ${room.number} marked ${parsed.status === 'dnd' ? 'do not disturb' : parsed.status}`);
    }

    case 'issue':
    case 'unknown': {
      if (!loc) {
        if (c.intent === 'unknown') return done('Chat, nothing to do');
        uncertain(s, rec, at, `Where is it? ${rec.fromName} reported something without a room or area`, `"${short(text)}"`);
        return done('Report without a place: shown to the manager');
      }
      const r = target();
      if (r.ticket && r.confidence >= 0.85 && isActive(r.ticket) && isAutomatic(P, 'duplicates')) {
        let t = putTicket(s, { ...r.ticket, duplicates: [...r.ticket.duplicates, { messageId: rec.id, by: sender?.id || null, byName: rec.fromName, at: iso(at) }] });
        t = addEvent(s, t, { at, type: 'duplicate', by: NUDGE, auto: true, messageId: rec.id, note: `Same issue reported again by ${rec.fromName}: added here, no second ticket` });
        audit(s, { at, action: 'duplicate_flagged', ticketId: t.id, messageId: rec.id, detail: rec.fromName });
        if (rec.photo) t = addPhoto(s, t, rec, 'report', at);
        return done(`Duplicate of ${t.title}: added as a report, no new ticket`, t);
      }
      if (!isAutomatic(P, 'routine_tickets')) {
        suggestion(s, { at, ticket: null, msg: rec, change: { type: 'create' }, title: `Create a ticket? "${short(text, 50)}"` });
        return done('New issue: waiting for the manager (automatic tickets are off)');
      }
      let t = newTicket(s, { parsed: { ...parsed, text }, loc, msg: rec, sender, at });
      if (rec.photo) t = addPhoto(s, t, rec, 'report', at);
      const a = assignByMode(s, t, at, rec);
      t = checkRecurring(s, a.ticket, at, rec);
      const who = staffById(s, t.assignee);
      const posted = s.outbox.some((m) => m.ticketId === t.id && m.kind === 'claim_post');
      return done(`New ticket: ${t.title}${who ? `, given to ${who.name}` : posted ? ', post for the staff chat drafted (first to tap On it)' : ', not assigned yet'}${t.recurring ? ' (keeps coming back)' : ''}`, t);
    }

    case 'accept':
    case 'volunteer': {
      const r = target();
      if (!r.ticket || r.confidence < P.confidence.progress) {
        uncertain(s, rec, at, `${rec.fromName} offered to take a job, but which one?`, `"${short(text)}"`, r.candidates || [], ['attach', 'dismiss']);
        return done('Offer to help: not sure which job, shown to the manager');
      }
      let t = r.ticket;
      if (!isActive(t)) return done(`Note on ${t.title} (already completed)`, t);
      // First to tap On it (pack 23): someone on the team says "on it" to a job nobody has (or to the job given to
      // them): they are doing it now. The same claim as the On it link, recorded by Nudge from the chat.
      if (sender && assignModeFor(s.policy, t.department) !== 'manager' && !t.waiting && mayClaim(s, sender, t) && (!t.assignee || (t.assignee === sender.id && t.claim?.staffId !== sender.id)) && isAutomatic(P, 'progress')) {
        t = claimTicket(s, t.id, sender.id, { at, by: NUDGE, via: 'chat', messageId: rec.id });
        return done(`${sender.name} is on it: ${t.title}`, t);
      }
      // Someone already tapped On it: the first one keeps it (a hand-off or the manager moves it, never a later "on it").
      const holder = claimedBy(t);
      if (holder && sender && holder !== sender.id) {
        t = addEvent(s, t, { at, type: 'note', by: NUDGE, auto: true, messageId: rec.id, note: `${sender.name} offered too; ${staffById(s, holder)?.name || 'someone'} is already on it` });
        return done(`${sender.name} offered too: ${staffById(s, holder)?.name || 'someone'} is already on it`, t);
      }
      if (sender && t.assignee === sender.id) {
        if (t.state === 'assigned' && isAutomatic(P, 'progress')) t = move(s, t, 'accepted', { at, by: NUDGE, note: `${sender.name}: "${short(text)}"`, messageId: rec.id, action: 'accepted' });
        return done(`${sender.name} accepted ${t.title}`, t);
      }
      // Someone else is taking it over. Inside the job's department: a confirmed reassignment. Outside: only a suggestion.
      if (sender && mayTakeOver(s, sender, t) && isAutomatic(P, 'reassign_within_role')) {
        const from = staffById(s, t.assignee);
        if (t.state === 'open' || t.state === 'assigned' || t.state === 'accepted' || t.state === 'in_progress') {
          t = move(s, t, 'assigned', { at, assignee: sender.id, note: `volunteered in the chat: "${short(text)}"${from ? ` (was ${from.name})` : ''}`, messageId: rec.id, action: from ? 'reassigned' : 'assigned' });
          const ev = t.events[t.events.length - 1]; ev.reassignment = 'confirmed'; ev.previous = from?.id || null;
          t = move(s, ticketById(s, t.id), 'accepted', { at, note: 'took it on', messageId: rec.id, action: 'accepted' });
        }
        return done(`Reassigned (confirmed): ${t.title} to ${sender.name}${from ? `, was ${from.name}` : ''}`, t);
      }
      const why = !sender ? 'Turndown does not know this sender' : !t.department ? 'the job has no department yet' : `${sender.name} is ${DEPARTMENTS[sender.department]?.label.toLowerCase() || 'outside the team'}, the job is ${DEPARTMENTS[t.department].label.toLowerCase()}`;
      t = putTicket(s, { ...t, suggestions: [...t.suggestions, { messageId: rec.id, to: sender?.id || null, toName: rec.fromName, at: iso(at), status: 'open' }] });
      t = addEvent(s, t, { at, type: 'suggestion', by: NUDGE, auto: true, messageId: rec.id, note: `${rec.fromName} offered to take it. Suggestion only: ${why}.` });
      suggestion(s, { at, ticket: t, msg: rec, change: { type: 'reassign', to: sender?.id || null }, title: `Suggested reassignment: ${rec.fromName} offers to take ${t.title}` });
      return done(`Reassignment suggested (not confirmed): ${rec.fromName} for ${t.title}`, t);
    }

    case 'progress': {
      const r = target();
      if (!r.ticket || r.confidence < P.confidence.progress || !isActive(r.ticket)) {
        uncertain(s, rec, at, `Progress update from ${rec.fromName}: which job?`, `"${short(text)}"`, r.candidates || [], ['attach', 'dismiss']);
        return done('Progress update: not sure which job, shown to the manager');
      }
      let t = r.ticket;
      if (!isAutomatic(P, 'progress')) { suggestion(s, { at, ticket: t, msg: rec, change: { type: 'progress' }, title: `Mark in progress? ${t.title}` }); return done('Progress: waiting for the manager', t); }
      if (['assigned', 'accepted'].includes(t.state)) t = move(s, t, 'in_progress', { at, note: `${rec.fromName}: "${short(text)}"`, messageId: rec.id, action: 'in_progress' });
      else t = addEvent(s, t, { at, type: 'progress', by: NUDGE, auto: true, messageId: rec.id, note: `${rec.fromName}: "${short(text)}"` });
      if (rec.photo) t = addPhoto(s, t, rec, 'update', at);
      return done(`Progress on ${t.title}`, t);
    }

    case 'done': {
      const r = target();
      if (r.ticket && !isActive(r.ticket)) {
        let t = addEvent(s, r.ticket, { at, type: 'note', by: NUDGE, auto: true, messageId: rec.id, note: `${rec.fromName}: "${short(text)}"` });
        if (rec.photo) t = addPhoto(s, t, rec, 'completion', at);
        return done(`Note on ${t.title} (already completed)`, t);
      }
      if (r.ticket && r.confidence >= P.confidence.act) {
        const t0 = r.ticket;
        const okPerson = sender && (t0.assignee === sender.id || mayTakeOver(s, sender, t0) || !t0.assignee);
        if (!okPerson) {
          uncertain(s, rec, at, `${rec.fromName} says ${t0.title} is done, but it is not their job`, `"${short(text)}". Turndown did not close it.`, [t0], ['complete', 'dismiss']);
          return done('Completion from someone else: shown to the manager', t0);
        }
        if (!isAutomatic(P, 'completion')) { suggestion(s, { at, ticket: t0, msg: rec, change: { type: 'complete', by: sender?.id }, title: `Mark completed? ${t0.title}` }); return done('Completion: waiting for the manager', t0); }
        let t = complete(s, t0, { at, by: sender?.id || NUDGE, msg: rec });
        if (rec.photo) t = addPhoto(s, t, rec, 'completion', at);
        t = afterCompletion(s, ticketById(s, t.id), at, rec);
        return done(`Completed: ${t.title}${t.safety ? ' (safety: waiting for sign-off)' : t.state === 'verified' ? ' and signed off' : ''}`, t);
      }
      if (!r.ticket && loc && parsed && parsed.category && parsed.category !== 'other' && parsed.category !== 'room_status' && sender) {
        // Staff-created work: something already done that nobody had reported. Record it as a COMPLETED ticket.
        let t = newTicket(s, { parsed: { ...parsed, text, kind: MAINTENANCE_CATEGORIES.has(parsed.category) ? 'maintenance' : 'housekeeping' }, loc, msg: rec, sender, at });
        t = addEvent(s, t, { at, type: 'note', by: NUDGE, auto: true, messageId: rec.id, note: 'reported as already done' });
        t = move(s, t, 'assigned', { at, assignee: sender.id, note: 'did the job themselves', messageId: rec.id });
        t = move(s, t, 'done', { at, note: `"${short(text)}"`, messageId: rec.id, action: 'completed' });
        if (rec.photo) t = addPhoto(s, t, rec, 'completion', at);
        t = afterCompletion(s, ticketById(s, t.id), at, rec);
        return done(`Recorded work already done: ${t.title}`, t);
      }
      uncertain(s, rec, at, `${rec.fromName} says something is done: which job?`, `"${short(text)}"${r.candidates?.length ? `. ${r.candidates.length} possible jobs.` : ''} Silence or a guess never closes a job.`, r.candidates || [], ['complete', 'dismiss']);
      return done('Done, but which job? Shown to the manager');
    }

    case 'still_broken': {
      const r = target();
      if (r.ticket && ['done', 'verified'].includes(r.ticket.state)) {
        let t = putTicket(s, { ...r.ticket, conflict: { messageId: rec.id, by: rec.fromName, at: iso(at) } });
        t = addEvent(s, t, { at, type: 'conflict', by: NUDGE, auto: true, messageId: rec.id, note: `${rec.fromName} says it is still not right. Not reopened automatically: conflicting updates need a person.` });
        attend(s, { type: 'conflict', at, ticketId: t.id, messageId: rec.id, title: `Conflicting updates: ${t.title}`, detail: `Marked completed, then ${rec.fromName}: "${short(text)}"`, options: ['reopen', 'keep'] });
        return done(`Conflict on ${t.title}: shown to the manager`, t);
      }
      if (r.ticket && isActive(r.ticket)) {
        let t = putTicket(s, { ...r.ticket, duplicates: [...r.ticket.duplicates, { messageId: rec.id, by: sender?.id || null, byName: rec.fromName, at: iso(at) }] });
        t = addEvent(s, t, { at, type: 'duplicate', by: NUDGE, auto: true, messageId: rec.id, note: `${rec.fromName}: still a problem` });
        return done(`Still open: ${t.title} (reported again)`, t);
      }
      if (loc) return ingestAs(s, rec, 'issue');
      uncertain(s, rec, at, `${rec.fromName} says something is still broken: which job?`, `"${short(text)}"`);
      return done('Still broken, but which job? Shown to the manager');
    }

    case 'decline': {
      const r = target();
      if (r.ticket && sender && r.ticket.assignee === sender.id && isActive(r.ticket)) {
        const t = move(s, r.ticket, 'open', { at, note: `${sender.name} cannot do it: "${short(text)}"`, messageId: rec.id, action: 'declined' });
        const pick = pickInDepartment(s, t.department, at, { exclude: [sender.id] });
        attend(s, { type: 'unassigned', key: `unassigned|${t.id}`, at, ticketId: t.id, messageId: rec.id, title: `${sender.name} cannot do ${t.title}`, detail: pick.staffId ? `Suggested: ${staffById(s, pick.staffId).name} (${pick.reason})` : pick.reason, suggest: pick.staffId, options: ['assign'] });
        return done(`${sender.name} cannot do ${t.title}: back to unassigned`, t);
      }
      uncertain(s, rec, at, `${rec.fromName} cannot do something: which job?`, `"${short(text)}"`, r.candidates || [], ['dismiss']);
      return done('Cannot do it, but which job? Shown to the manager');
    }

    case 'voice_text':
      return ingestAs(s, rec, null);

    default:
      return done('Chat, nothing to do');
  }
}

// Re-run a stored message as a different intent: "still broken" with no ticket is a new report; a voice note
// that arrives with a transcript is read as text.
function ingestAs(s, rec, intent) {
  delete s.messages[rec.id];
  s.recent[rec.chat] = (s.recent[rec.chat] || []).filter((id) => id !== rec.id);
  const text = rec.text || rec.voice?.transcript || '';
  return ingest(s, { ...rec, text, voice: intent ? rec.voice : null, _intent: intent || undefined });
}

// ------------------------------------------------------------------ what the manager can do
export function managerAssign(s, ticketId, staffId, { by, at = new Date() } = {}) {
  const t = ticketById(s, ticketId);
  if (!t) throw new Error('no ticket ' + ticketId);
  const to = t.state === 'done' || t.state === 'verified' ? null : 'assigned';
  if (!to) throw new Error('reopen the ticket before reassigning it');
  const next = move(s, t, 'assigned', { at, by, assignee: staffId, note: `assigned by a manager`, action: t.assignee ? 'reassigned' : 'assigned' });
  next.events[next.events.length - 1].reassignment = t.assignee ? 'confirmed' : undefined;
  for (const a of s.attention) if (a.status === 'open' && a.ticketId === ticketId && (a.type === 'unassigned' || (a.type === 'suggestion' && a.change?.type === 'reassign'))) close(s, a, by, at, 'assigned');
  return ticketById(s, ticketId);
}

// ------------------------------------------------------------------ On it, hand off, swap (pack 23)
// The same rules run in three places: here (the chat's "on it", and the demo's claim page), and in the database for
// a real hotel's claim page (claim_ticket / handoff_ticket / swap_answer in out/pack23-data.sql.txt, which lock the
// ticket row so the first tap wins). by: who did it (the staff member on the claim page; Nudge when read from the chat).
const HANDOFF_WORDS = { closer: 'someone is closer', break: 'on a break', busy: 'too busy', other: 'other' };
export const HANDOFF_REASONS = Object.keys(HANDOFF_WORDS);
const tagLast = (t, extra) => { Object.assign(t.events[t.events.length - 1], extra); return t; };
// A job someone tapped On it for (or said "on it" to) and still has: its claim is theirs.
// (Handed to someone, or given in a swap, but not started yet: not claimed until they tap On it.)
export const claimedBy = (t) => (t && t.state === 'in_progress' && t.assignee && t.claim?.staffId === t.assignee ? t.assignee : null);

export function claimTicket(s, ticketId, staffId, { at = new Date(), by = null, via = 'link', messageId = null } = {}) {
  const t = ticketById(s, ticketId);
  if (!t || t.archivedAt) throw new Error('that job is no longer on the board');
  if (!isActive(t)) throw new Error(t.state === 'cancelled' ? 'that job was cancelled' : 'that job is already done');
  if (t.waiting) throw new Error('that job is on hold');
  const p = staffById(s, staffId);
  if (!p || p.active === false || p.archivedAt) throw new Error('that person is not on the team list');
  if (!mayClaim(s, p, t)) throw new Error(`${p.name} is not in the team for this job`);
  const holder = claimedBy(t);
  if (holder) throw new Error(`${staffById(s, holder)?.name || 'someone'} is already on it`);
  if (t.assignee && t.assignee !== staffId) throw new Error(`this job is for ${staffById(s, t.assignee)?.name || 'someone else'}`);
  const actor = by || staffId;
  const said = via === 'chat' ? `${p.name} said "on it" in the chat` : `${p.name} tapped On it`;
  let x = t;
  if (x.state === 'open') x = tagLast(move(s, x, 'assigned', { at, by: actor, assignee: staffId, note: said, messageId, action: 'claimed' }), { claim: via });
  if (x.state === 'assigned' || x.state === 'accepted') x = tagLast(move(s, x, 'in_progress', { at, by: actor, note: 'On it', messageId, action: t.state === 'open' ? 'in_progress' : 'claimed' }), { claim: via });
  else if (t.state === 'in_progress') x = tagLast(addEvent(s, x, { at, type: 'note', by: actor, auto: actor === NUDGE, messageId, note: said }), { claim: via });
  x = putTicket(s, { ...ticketById(s, t.id), claim: { staffId, at: iso(at), via } });
  for (const a of s.attention) if (a.status === 'open' && a.ticketId === t.id && a.type === 'unassigned') close(s, a, actor, at, 'claimed');
  return x;
}

// The person doing a job hands it to anyone (to: null: back to unassigned, and a new post is drafted for the
// chat) or to a named person (assigned to them; they tap On it when they start). Every move is on the timeline.
export function handOff(s, ticketId, { from, to = null, reason = null, at = new Date(), by = null } = {}) {
  const t = ticketById(s, ticketId);
  if (!t || t.archivedAt || !isActive(t)) throw new Error('that job is not open');
  if (!from || t.assignee !== from) throw new Error('only the person doing it hands it off');
  const why = HANDOFF_WORDS[reason] ? reason : null;
  const a = staffById(s, from);
  const actor = by || from;
  let x;
  if (to) {
    const p = staffById(s, to);
    if (!p || to === from) throw new Error('choose someone else on the team');
    if (!mayClaim(s, p, t)) throw new Error(`${p.name} is not in the team for this job`);
    x = tagLast(move(s, t, 'assigned', { at, by: actor, assignee: to, note: `${a?.name || 'They'} handed it to ${p.name}${why ? ` (${HANDOFF_WORDS[why]})` : ''}`, action: 'handed_off' }), { handoff: { from, to, reason: why } });
    x = putTicket(s, { ...ticketById(s, t.id), claim: { staffId: to, at: iso(at), via: 'handoff', from } });
  } else {
    x = tagLast(move(s, t, 'open', { at, by: actor, note: `${a?.name || 'They'} handed it back${why ? ` (${HANDOFF_WORDS[why]})` : ''}`, action: 'handed_back' }), { handoff: { from, to: null, reason: why } });
    x = putTicket(s, { ...ticketById(s, t.id), claim: null });
    draftPost(s, x, { at, kind: 'claim_repost', force: true });
  }
  return ticketById(s, t.id);
}

// Two people swap: `to` takes this job (and is on it at once, since they said yes), and `from` takes `take` (one of
// to's open jobs; optional). Only after `to` said yes on their own phone.
export function swapJobs(s, ticketId, { from, to, take = null, at = new Date(), by = null } = {}) {
  const t = ticketById(s, ticketId);
  if (!t || !isActive(t) || t.assignee !== from) throw new Error('that job has moved on: nothing was swapped');
  const other = take ? ticketById(s, take) : null;
  if (take && (!other || !isActive(other) || other.assignee !== to)) throw new Error('their job has moved on: nothing was swapped');
  const p = staffById(s, to); const a = staffById(s, from);
  if (!p || !mayClaim(s, p, t)) throw new Error(`${p?.name || 'They'} cannot take this job`);
  if (other && !mayClaim(s, a, other)) throw new Error(`${a?.name || 'You'} cannot take their job`);
  let x = tagLast(move(s, t, 'assigned', { at, by: by || to, assignee: to, note: `${p.name} swapped with ${a?.name || 'a colleague'}`, action: 'swapped' }), { swap: { from, to, take } });
  x = tagLast(move(s, x, 'in_progress', { at, by: by || to, note: 'On it', action: 'in_progress' }), { swap: { from, to, take } });
  putTicket(s, { ...ticketById(s, t.id), claim: { staffId: to, at: iso(at), via: 'swap' } });
  if (other) {
    tagLast(move(s, other, 'assigned', { at, by: by || to, assignee: from, note: `${a?.name || 'They'} took it in a swap with ${p.name}`, action: 'swapped' }), { swap: { from: to, to: from, take: t.id } });
    putTicket(s, { ...ticketById(s, other.id), claim: { staffId: from, at: iso(at), via: 'swap' } });
  }
  return ticketById(s, t.id);
}

// A person approves one outgoing message (from its card on the ticket, the board or the Needs list). link: the signed
// On it link that replaces the slot (none: the line goes, and staff reply "on it" instead). quiet: approved inside
// quiet hours on purpose (the second tap), kept in the message's own log. The database sets approved_by to the
// signed-in person; the Bridge's queue picks it up only if sending is switched on.
export function approveMessage(s, draftId, { by, at = new Date(), body = null, link = null, quiet = false } = {}) {
  if (!by || by === NUDGE) throw new Error('a person approves messages');
  const i = s.outbox.findIndex((m) => m.id === draftId);
  if (i < 0) throw new Error('that message is no longer here');
  let m = s.outbox[i];
  if (m.state !== 'draft') throw new Error('it was already answered');
  if (body != null && body.trim() && body.trim() !== m.body) m = editDraft(m, body, { by, at });
  const text = m.body.includes(CLAIM_SLOT) ? (link ? m.body.split(CLAIM_SLOT).join(link) : m.body.split('\n').filter((l) => l.trim() !== CLAIM_SLOT).join('\n').split(CLAIM_SLOT).join('')) : m.body;
  m = { ...m, body: text.trim() };
  m = approveDraft(m, { by, role: 'manager', at });
  if (quiet) m = { ...m, log: [...m.log, { at: iso(at), type: 'quiet_hours_override', by }] };
  s.outbox[i] = m;
  for (const a of s.attention) if (a.status === 'open' && a.draftId === draftId) close(s, a, by, at, 'approve');
  audit(s, { at, actor: by, action: 'approved_message', ticketId: m.ticketId, detail: `to ${m.toName || 'staff'}${quiet ? ' (in quiet hours, approved anyway)' : ''}` });
  return m;
}
export function rejectMessage(s, draftId, { by, at = new Date() } = {}) {
  if (!by || by === NUDGE) throw new Error('a person rejects messages');
  const i = s.outbox.findIndex((m) => m.id === draftId);
  if (i < 0 || s.outbox[i].state !== 'draft') throw new Error('it was already answered');
  s.outbox[i] = rejectDraft(s.outbox[i], { by, at });
  for (const a of s.attention) if (a.status === 'open' && a.draftId === draftId) close(s, a, by, at, 'dismiss');
  audit(s, { at, actor: by, action: 'rejected_message', ticketId: s.outbox[i].ticketId, detail: `to ${s.outbox[i].toName || 'staff'}: not sent` });
  return s.outbox[i];
}
// A message the Bridge could not send is never sent again by itself: a person asks for a NEW draft (same words; an On it
// post gets a fresh link slot) and approves that one.
export function retryMessage(s, messageId, { by, at = new Date() } = {}) {
  if (!by || by === NUDGE) throw new Error('a person asks for this');
  const m = s.outbox.find((x) => x.id === messageId);
  if (!m) throw new Error('that message is no longer here');
  const t = m.ticketId ? ticketById(s, m.ticketId) : null;
  if (t && POST_KINDS.has(m.kind)) {
    if (!isActive(t) || claimedBy(t)) throw new Error('the job has moved on: no new post is needed');
    return draftPost(s, t, { at, kind: m.kind, by, force: true });
  }
  const d = createDraft({ id: nextId(s, 'd'), propertyId: s.hotelId, ticketId: m.ticketId, audience: m.audience, channel: m.channel, to: m.to, toName: m.toName, kind: m.kind, body: m.body, by, at });
  s.outbox.push(d);
  audit(s, { at, actor: by, action: 'drafted_retry', ticketId: m.ticketId, detail: `again to ${m.toName || 'staff'}` });
  return d;
}

export function signOff(s, ticketId, { by, at = new Date(), note = 'signed off by a manager' } = {}) {
  if (!by || by === NUDGE) throw new Error('sign-off needs a person');
  const t = ticketById(s, ticketId);
  if (t.state !== 'done') throw new Error('only completed jobs can be signed off');
  const next = signOffTicket(s, t, { at, by, note });
  for (const a of s.attention) if (a.status === 'open' && a.ticketId === ticketId && a.type === 'safety_signoff') close(s, a, by, at, 'signed off');
  return next;
}

// The manager closes a job themselves (they saw it done, or it is no longer needed as a job). A person, never Nudge.
// A job nobody was assigned can be closed too, but only with a short reason (kept on the event and in the audit
// log), so the record never invents who did the work.
export function managerComplete(s, ticketId, { by, at = new Date(), note = 'completed by a manager', reason = '' } = {}) {
  if (!by || by === NUDGE) throw new Error('completing needs a person');
  let t = ticketById(s, ticketId);
  if (!t) throw new Error('no such ticket');
  if (!isActive(t)) throw new Error('this job is not open');
  const why = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const unassigned = !t.assignee;
  if (unassigned && !why) throw new Error('nobody is assigned: say briefly why it is complete');
  t = move(s, t, 'done', { at, by, note: why ? `${unassigned ? 'completed by a manager, nobody assigned' : note}: ${why}` : note, action: 'completed' });
  if (why) { t.events[t.events.length - 1].reason = why; if (unassigned) t.events[t.events.length - 1].unassigned = true; }
  t = signOffTicket(s, t, { at, by, note: 'signed off by a manager' });
  for (const a of s.attention) if (a.status === 'open' && a.ticketId === ticketId && ['safety_signoff', 'unassigned', 'overdue', 'escalation', 'suggestion'].includes(a.type)) close(s, a, by, at, 'completed by a manager');
  return ticketById(s, ticketId);
}

// Waiting: a live job that cannot move until something arrives (a part, the guest, a contractor). It stays open,
// keeps its person (or nobody), and Nudge does not chase it (core/monitor.js) until the wait ends. Any manager,
// owner or supervisor who may work the job can set it, with a reason; it shows on the ticket, its timeline and the log.
export const WAIT_REASONS = { part: 'a part', guest: 'the guest', contractor: 'a contractor', other: 'something else' };
export function setWaiting(s, ticketId, { by, at = new Date(), reason = 'other', note = '' } = {}) {
  if (!by || by === NUDGE) throw new Error('only a person marks a job waiting');
  const t = ticketById(s, ticketId);
  if (!t) throw new Error('no such ticket');
  if (!isActive(t)) throw new Error('only an open job can wait');
  if (!WAIT_REASONS[reason]) throw new Error('choose what it is waiting for');
  const extra = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (reason === 'other' && !extra) throw new Error('say what it is waiting for');
  const text = reason === 'other' ? `Waiting: ${extra}` : `Waiting for ${WAIT_REASONS[reason]}${extra ? ': ' + extra : ''}`;
  let next = putTicket(s, { ...t, waiting: { reason, note: extra, since: iso(at), by } });
  next = addEvent(s, next, { at, type: 'waiting', by, auto: false, reason, note: text });
  audit(s, { at, actor: by, action: 'waiting', ticketId, detail: text });
  // While it waits, its late and escalation flags are answered by the wait itself.
  for (const a of s.attention) if (a.status === 'open' && a.ticketId === ticketId && ['overdue', 'escalation'].includes(a.type)) close(s, a, by, at, text.toLowerCase());
  return next;
}
export function endWaiting(s, ticketId, { by, at = new Date(), note = '' } = {}) {
  if (!by || by === NUDGE) throw new Error('only a person ends a wait');
  const t = ticketById(s, ticketId);
  if (!t || !t.waiting) throw new Error('this job is not waiting');
  const extra = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const text = `No longer waiting${extra ? ': ' + extra : ''}`;
  let next = putTicket(s, { ...t, waiting: null });
  next = addEvent(s, next, { at, type: 'resumed', by, auto: false, note: text });
  audit(s, { at, actor: by, action: 'waiting_ended', ticketId, detail: text });
  return next;
}

export function reopen(s, ticketId, { by, at = new Date(), note = 'reopened by a manager' } = {}) {
  const t = ticketById(s, ticketId);
  if (!['done', 'verified'].includes(t.state)) throw new Error('only completed jobs can be reopened');
  let next = move(s, t, 'in_progress', { at, by, note, action: 'reopened' });
  next = putTicket(s, { ...next, recordedAt: null, conflict: null });
  for (const a of s.attention) if (a.status === 'open' && a.ticketId === ticketId && ['safety_signoff', 'conflict'].includes(a.type)) close(s, a, by, at, 'reopened');
  return next;
}

export function cancelTicket(s, ticketId, { by, at = new Date(), note = 'cancelled by a manager' } = {}) {
  const t = ticketById(s, ticketId);
  const next = move(s, t, 'cancelled', { at, by, note, action: 'cancelled' });
  for (const a of s.attention) if (a.status === 'open' && a.ticketId === ticketId) close(s, a, by, at, 'ticket cancelled');
  return next;
}

// Remove a ticket from every list, keeping its history (pack 22). Nothing is deleted: the ticket stays in the record
// with archivedAt / archivedBy, its timeline gains a "removed" line, the activity log an entry under the person's
// name, and the export still has it. A live job is cancelled first; open "needs checking" items about it are closed
// and draft messages about it are not sent. A job waiting for approval must be approved or reopened first.
// Only an owner or a manager may do it: the app checks the role, and the database refuses anyone else
// (apply_changes, out/pack22-data.sql.txt).
export function archiveTicket(s, ticketId, { by, at = new Date() } = {}) {
  if (!by || by === NUDGE) throw new Error('only a person removes a ticket');
  const t = ticketById(s, ticketId);
  if (!t) throw new Error('that ticket is no longer in the record');
  if (t.archivedAt) return t;
  if (t.state === 'done') throw new Error('it is waiting for approval: approve it or reopen it first');
  if (isActive(t)) cancelTicket(s, ticketId, { by, at, note: 'cancelled: removed by a manager' });
  for (const a of s.attention) if (a.status === 'open' && a.ticketId === ticketId) close(s, a, by, at, 'ticket removed');
  for (let i = 0; i < s.outbox.length; i++) if (s.outbox[i].ticketId === ticketId && s.outbox[i].state === 'draft') s.outbox[i] = rejectDraft(s.outbox[i], { by, at });
  let next = putTicket(s, { ...ticketById(s, ticketId), archivedAt: iso(at), archivedBy: by });
  next = addEvent(s, next, { at, type: 'removed', by, auto: false, note: 'Removed from lists; history kept' });
  audit(s, { at, actor: by, action: 'ticket_removed', ticketId, detail: `${t.title}: removed from lists, history kept` });
  return next;
}

// Remove a person from the team lists, keeping history (pack 22): they stop getting jobs (active false) and leave the
// staff table, the pickers and the team list; their name stays on every past job and in the activity log. Someone
// with open jobs is not removed: those jobs are reassigned first. restoreStaff puts them back (and they get jobs again).
export function archiveStaff(s, staffId, { by, at = new Date() } = {}) {
  if (!by || by === NUDGE) throw new Error('only a person removes someone from the team');
  const i = s.staff.findIndex((x) => x.id === staffId);
  if (i < 0) throw new Error('that person is no longer on the list');
  const x = s.staff[i];
  if (x.archivedAt) return x;
  const open = openJobsOf(s, staffId);
  if (open) throw new Error(`${x.name} has ${open} open job${open === 1 ? '' : 's'}: reassign ${open === 1 ? 'it' : 'them'} first`);
  s.staff[i] = { ...x, active: false, archivedAt: iso(at), archivedBy: by };
  audit(s, { at, actor: by, action: 'staff_removed', detail: `${x.name}: removed from the team lists, history kept` });
  return s.staff[i];
}
export function restoreStaff(s, staffId, { by, at = new Date() } = {}) {
  if (!by || by === NUDGE) throw new Error('only a person puts someone back');
  const i = s.staff.findIndex((x) => x.id === staffId);
  if (i < 0) throw new Error('that person is no longer on the list');
  const x = s.staff[i];
  if (!x.archivedAt) return x;
  s.staff[i] = { ...x, active: true, archivedAt: null, archivedBy: null };
  audit(s, { at, actor: by, action: 'staff_restored', detail: `${x.name}: back on the team lists` });
  return s.staff[i];
}
export const openJobsOf = (s, staffId) => s.tickets.filter((t) => t.assignee === staffId && isActive(t)).length;

// Correct what Nudge understood. Every field change is kept, before and after.
// test: a job made while trying Turndown out (pack 23), shown with a Test chip; history kept like any correction.
const CORRECTABLE = ['title', 'priority', 'department', 'category', 'location', 'deadline', 'safety', 'test'];
export function correct(s, ticketId, patch, { by, at = new Date() } = {}) {
  const t = ticketById(s, ticketId);
  const changes = {};
  for (const k of CORRECTABLE) if (k in patch && JSON.stringify(patch[k]) !== JSON.stringify(t[k])) changes[k] = { from: t[k] ?? null, to: patch[k] };
  if (!Object.keys(changes).length) return t;
  const next = { ...t };
  for (const [k, v] of Object.entries(changes)) next[k] = v.to;
  if (changes.location) { next.room = next.location?.kind === 'room' ? next.location.id : null; next.area = next.location?.kind === 'area' ? next.location.id : null; }
  putTicket(s, next);
  const note = Object.entries(changes).map(([k, v]) => `${k}: ${fmt(v.from)} -> ${fmt(v.to)}`).join('; ');
  addEvent(s, next, { at, type: 'corrected', by, changes, note });
  audit(s, { at, actor: by, action: 'corrected', ticketId, detail: note });
  return ticketById(s, ticketId);
}
const fmt = (v) => (v && typeof v === 'object' ? (v.kind ? `${v.kind} ${v.id}` : JSON.stringify(v)) : String(v));

function close(s, a, by, at, resolution) {
  a.status = 'resolved'; a.resolvedBy = by; a.resolvedAt = iso(at); a.resolution = resolution;
  audit(s, { at, actor: by, action: 'resolved_' + a.type, ticketId: a.ticketId || null, messageId: a.messageId || null, detail: resolution });
}

// Answer an item that needs attention. choice: { action, ticketId?, staffId?, body? }
export function resolveAttention(s, itemId, choice, { by, at = new Date() } = {}) {
  if (!by || by === NUDGE) throw new Error('only a person resolves these');
  const a = s.attention.find((x) => x.id === itemId);
  if (!a || a.status !== 'open') throw new Error('nothing open with id ' + itemId);
  const msg = a.messageId ? s.messages[a.messageId] : null;
  const act = choice.action;
  if (act === 'dismiss' || act === 'ack' || act === 'keep' || act === 'decline') {
    if (a.type === 'conflict' && act === 'keep') {
      const t = ticketById(s, a.ticketId);
      addEvent(s, putTicket(s, { ...t, conflict: null }), { at, type: 'note', by, note: 'conflict reviewed: stays completed' });
    }
    if (a.type === 'suggestion' && a.ticketId) {
      const t = ticketById(s, a.ticketId);
      putTicket(s, { ...t, suggestions: t.suggestions.map((x) => (x.messageId === a.messageId ? { ...x, status: 'declined' } : x)) });
    }
    if (a.type === 'external_message' && a.draftId) {
      const i = s.outbox.findIndex((m) => m.id === a.draftId);
      if (i >= 0 && s.outbox[i].state === 'draft') s.outbox[i] = rejectDraft(s.outbox[i], { by, at });
    }
    close(s, a, by, at, act);
    return a;
  }
  switch (a.type) {
    case 'safety_signoff':
      if (act === 'signoff') signOff(s, a.ticketId, { by, at, note: 'safety repair checked and signed off' });
      else if (act === 'reopen') reopen(s, a.ticketId, { by, at, note: 'safety repair not accepted' });
      break;
    case 'conflict':
      if (act === 'reopen') reopen(s, a.ticketId, { by, at, note: 'reopened after a conflicting update' });
      break;
    case 'unassigned':
      if (act === 'assign') managerAssign(s, a.ticketId, choice.staffId || a.suggest, { by, at });
      break;
    case 'suggestion': {
      const ch = a.change || {};
      if (act !== 'confirm') break;
      if (ch.type === 'reassign') {
        const t = managerAssign(s, a.ticketId, ch.to, { by, at });
        putTicket(s, { ...t, suggestions: t.suggestions.map((x) => (x.messageId === a.messageId ? { ...x, status: 'confirmed' } : x)) });
      } else if (ch.type === 'complete') {
        const t = complete(s, ticketById(s, a.ticketId), { at, by: ch.by || by, msg });
        afterCompletion(s, t, at, msg);
      } else if (ch.type === 'progress') {
        const t = ticketById(s, a.ticketId);
        if (['assigned', 'accepted'].includes(t.state)) move(s, t, 'in_progress', { at, by, messageId: msg?.id });
      } else if (ch.type === 'create' && msg) {
        createFromMessage(s, msg, { by, at });
      }
      break;
    }
    case 'uncertain':
      if (act === 'attach' && choice.ticketId && msg) {
        const t = ticketById(s, choice.ticketId);
        if (msg.photo) addPhoto(s, t, msg, 'update', at);
        else addEvent(s, link(s, t, msg.id), { at, type: 'note', by, messageId: msg.id, note: `${msg.fromName}: "${short(msg.text)}" (matched by a manager)` });
        msg.ticketIds.push(t.id);
      } else if (act === 'complete' && choice.ticketId && msg) {
        const t = ticketById(s, choice.ticketId);
        if (isActive(t)) { const d = complete(s, t, { at, by: msg.from || by, msg }); afterCompletion(s, d, at, msg); }
      } else if (act === 'create' && msg) {
        createFromMessage(s, msg, { by, at, location: choice.location });
      } else throw new Error('choose a job first');
      break;
    case 'external_message': {
      const i = s.outbox.findIndex((m) => m.id === a.draftId);
      if (act === 'approve') {
        let m = s.outbox[i];
        if (choice.body && choice.body.trim() !== m.body) m = editDraft(m, choice.body, { by, at });
        s.outbox[i] = approveDraft(m, { by, role: 'manager', at });
      }
      break;
    }
    default:
      break;
  }
  close(s, a, by, at, act);
  return a;
}

export function createFromMessage(s, msg, { by, at = new Date(), location = null } = {}) {
  const text = msg.text || msg.voice?.transcript || '';
  const parsed = parseMessage(text || 'to check');
  const loc = location || extractLocation(text, { rooms: s.rooms.length ? s.rooms : null, areas: s.areas });
  let t = newTicket(s, { parsed: { ...parsed, text: text || '(voice note or photo)' }, loc, msg, sender: staffById(s, msg.from), at });
  t = addEvent(s, t, { at, type: 'note', by, note: 'created by a manager from a chat message' });
  assignByMode(s, t, at, msg);
  if (!msg.ticketIds.includes(t.id)) msg.ticketIds.push(t.id);
  return ticketById(s, t.id);
}

// ------------------------------------------------------------------ reading the record (cheap, no history scans)
// Only the messages behind one ticket: what a model (if ever switched on) or the side panel may look at.
export function relevantMessages(s, ticketId, limit = 20) {
  const t = ticketById(s, ticketId);
  if (!t) return [];
  return t.messageIds.map((id) => s.messages[id]).filter(Boolean).slice(-limit);
}

export function locationHistory(s, loc) {
  const all = s.tickets.filter((t) => !t.archivedAt && sameLocation(t.location, loc)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    open: all.filter(isActive),
    completed: all.filter((t) => ['done', 'verified'].includes(t.state)),
    photos: all.flatMap((t) => t.photos.map((p) => ({ ...p, ticketId: t.id, title: t.title }))).sort((a, b) => b.at.localeCompare(a.at)),
    staff: [...new Set(all.flatMap((t) => [t.assignee, t.reporter]).filter(Boolean))],
    recurring: all.filter((t) => t.recurring).map((t) => ({ ...t.recurring, category: t.category, ticketId: t.id })),
  };
}

export const openAttention = (s) => s.attention.filter((a) => a.status === 'open');
export const automaticActivity = (s, n = 8) => s.audit.filter((e) => e.auto).slice(-n).reverse();
