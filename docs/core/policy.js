// policy.js: what Turndown may do by itself for one hotel, and what always waits for a person.
// The table mirrors the product promise. Approval-required rows are LOCKED: no setting turns them automatic.
import { normalise } from './parse.js?v=24';

// Only rows the engine really reads (core/conversation.js, core/monitor.js, signoffRoute below). Reading six languages
// and preparing the handover are not switches: they always happen.
export const AUTOMATION = [
  { key: 'routine_tickets', label: 'Create routine tickets from the group chat', mode: 'automatic' },
  { key: 'photo_matching', label: 'Attach photos to a ticket when the match is clear', mode: 'automatic' },
  { key: 'progress', label: 'Record accepted, started and progress updates', mode: 'automatic' },
  { key: 'reassign_within_role', label: 'Hand a job to a volunteer in the same department', mode: 'automatic' },
  { key: 'completion', label: 'Mark a job completed when the person doing it says so', mode: 'automatic' },
  { key: 'routine_signoff', label: 'Sign off routine work (by your sign-off rules)', mode: 'automatic' },
  { key: 'duplicates', label: 'Fold repeat reports of the same issue into one ticket', mode: 'automatic' },
  { key: 'recurring', label: 'Warn about faults that keep coming back', mode: 'automatic' },
  { key: 'overdue', label: 'Watch deadlines and unassigned jobs', mode: 'automatic' },
  { key: 'followup_drafts', label: 'Draft follow-ups for late jobs', mode: 'automatic' },
  { key: 'external_messages', label: 'Any message that leaves Turndown (staff, guests, contractors)', mode: 'approval', locked: true },
  { key: 'resolve_conflicts', label: 'Decide between conflicting updates', mode: 'approval', locked: true },
  { key: 'safety_signoff', label: 'Sign off safety-critical repairs', mode: 'approval', locked: true },
];

// Repairs where a photo or a "done" is not enough: a person signs them off.
const SAFETY_WORDS = [
  'gas', 'smell of gas', 'spark', 'sparks', 'sparking', 'exposed wire', 'exposed wires', 'live wire', 'shock', 'electric shock', 'burning smell',
  'smoke alarm', 'smoke detector', 'fire alarm', 'fire door', 'fire exit', 'extinguisher', 'carbon monoxide', 'co alarm', 'boiler',
  'lift stuck', 'lift broken', 'elevator', 'balcony', 'railing', 'handrail', 'banister', 'ceiling collapsed', 'ceiling falling', 'pool chemical', 'chlorine', 'legionella',
  'emergency light', 'emergency lighting',
  'chispas', 'chispa', 'olor a gas', 'cable pelado', 'descarga', 'alarma de humo', 'puerta cortafuegos', 'ascensor', 'barandilla', 'caldera',
  'etincelles', 'etincelle', 'odeur de gaz', 'fil denude', 'detecteur de fumee', 'porte coupe feu', 'ascenseur', 'garde corps', 'chaudiere',
  'faiscas', 'faisca', 'cheiro de gas', 'fio desencapado', 'choque', 'detetor de fumo', 'elevador', 'corrimao', 'caldeira',
  'funken', 'gasgeruch', 'rauchmelder', 'brandschutztur', 'aufzug', 'gelander', 'heizkessel', 'stromschlag',
  'scintille', 'odore di gas', 'filo scoperto', 'rilevatore di fumo', 'porta tagliafuoco', 'ascensore', 'ringhiera', 'caldaia', 'scossa',
];

export function isSafetyCritical(textOrTicket, policy = defaultPolicy()) {
  const text = typeof textOrTicket === 'string' ? textOrTicket : `${textOrTicket.text || ''} ${textOrTicket.title || ''}`;
  const norm = ' ' + normalise(text) + ' ';
  const words = [...SAFETY_WORDS, ...(policy.signoff?.extraSafetyWords || [])];
  if (words.some((w) => norm.includes(' ' + w + ' '))) return true;
  if (typeof textOrTicket === 'object' && (policy.signoff?.safetyCategories || []).includes(textOrTicket.category)) return true;
  return false;
}

export function defaultPolicy() {
  return {
    automation: Object.fromEntries(AUTOMATION.map((a) => [a.key, a.mode === 'automatic'])),
    signoff: {
      // 'routine_auto': routine categories are signed off when completed; everything else waits for a manager.
      // 'manager': every completed job waits for a manager.
      mode: 'routine_auto',
      routineCategories: ['linen', 'amenities', 'cleaning', 'guest_request', 'tv_wifi', 'furniture'],
      safetyCategories: [],
      extraSafetyWords: [],
    },
    confidence: { act: 0.8, progress: 0.7 }, // below these, an update is shown to the manager instead of applied
    contextMinutes: 20, // how far back "on it" or "I'll take it" may reach for the latest job in the chat
    unassignedMinutes: 15,
    slaMinutes: { urgent: 60, high: 180, normal: 480, low: 2880 },
    escalateFactor: 2, // overdue by this many times the allowed time: the manager is told
    crossCover: {}, // e.g. { maintenance: ['front_desk'] } lets front desk volunteers take maintenance jobs
    // How a new job finds its person (pack 23). mode is the hotel's; byDepartment overrides it for one department.
    // remindMinutes: nobody tapped On it this long after the post went out -> a reminder post is DRAFTED;
    // escalate: twice that long -> the manager is asked (an item in Needs checking). Nothing is ever sent by itself.
    // autoNotices: "Maria is on it" notices go out without a per-message approval ONLY while a named owner or manager
    // has switched this on (their standing approval, kept with their id), only to the chosen staff group, never in
    // quiet hours. Off by default: every notice waits as a draft.
    assignment: { mode: 'first_tap', byDepartment: {}, remindMinutes: 5, escalate: true, autoNotices: { on: false, by: null, at: null } },
    // Drafts to staff chats in these hours (the hotel's own clock) need a second tap to approve.
    quietHours: { start: '22:00', end: '07:00' },
  };
}

// How tickets are assigned (Settings > Nudge rules). Changeable any time, and per department.
export const ASSIGN_MODES = {
  first_tap: { label: 'First to tap On it', hint: 'Nudge posts the job to the staff chat with an On it link. Whoever taps first is doing it.' },
  manager: { label: 'Manager assigns', hint: 'Nothing is posted. New jobs wait for you to choose someone.' },
  auto: { label: 'Auto by department and area', hint: 'Nudge gives it to someone on shift in that department, fewest open jobs first, nearest first when it is a tie. The post tells them.' },
  round_robin: { label: 'Round robin', hint: 'Nudge takes turns through the people on shift in that department. The post tells them.' },
};
export function assignModeFor(policy, department) {
  const a = policy?.assignment || {};
  const own = department ? a.byDepartment?.[department] : null;
  const m = own && ASSIGN_MODES[own] ? own : a.mode;
  return ASSIGN_MODES[m] ? m : 'first_tap';
}

const minutesOf = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
// Is `at` inside the hotel's quiet hours (its own wall clock, `wallOf(at)` -> { h, mi })? Overnight ranges allowed.
export function inQuietHours(policy, wallClock) {
  const q = policy?.quietHours;
  const s = minutesOf(q?.start); const e = minutesOf(q?.end);
  if (s == null || e == null || s === e) return false;
  const now = wallClock.h * 60 + wallClock.mi;
  return s < e ? now >= s && now < e : now >= s || now < e;
}

export const isLocked = (key) => !!AUTOMATION.find((a) => a.key === key)?.locked;

// true = Turndown may do it by itself. Locked approval rows are always false, whatever the stored setting says.
export function isAutomatic(policy, key) {
  const row = AUTOMATION.find((a) => a.key === key);
  if (!row) throw new Error('unknown automation ' + key);
  if (row.locked) return false;
  return policy?.automation?.[key] !== false;
}

export function setAutomation(policy, key, on) {
  if (isLocked(key)) throw new Error(`${key} always needs approval and cannot be switched to automatic`);
  if (!AUTOMATION.some((a) => a.key === key)) throw new Error('unknown automation ' + key);
  return { ...policy, automation: { ...policy.automation, [key]: !!on } };
}

// After a job is completed: 'auto' (signed off now), 'manager' (waits, no alarm) or 'approval' (safety: must be signed by a person).
export function signoffRoute(policy, ticket) {
  if (ticket.safety) return 'approval';
  if (!isAutomatic(policy, 'routine_signoff')) return 'manager';
  if (policy.signoff.mode === 'manager') return 'manager';
  return policy.signoff.routineCategories.includes(ticket.category) ? 'auto' : 'manager';
}
