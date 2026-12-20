// demo.js: the clearly labelled DEMO hotel, "Riverside Hotel": one room list of 24 rooms, every one drawn on the Rooms
// page by its floor (ground floor 5, 7, 8, 9; floor 1 11-16 and 18; floor 2 21-26; floor 3 31-36 and 307), plus six
// common areas. Settings and the Rooms page both count from this list. Every person, number and message is invented (phone numbers are in the 555-01xx range reserved
// for fiction). Nothing here is a real hotel, guest or worker.
// The day is built by running the conversation through the real engine (ingest), plus the manager's own actions
// through the same functions the app uses (confirmDraft, managerComplete), so what the demo shows is what the code does.
import { createHotel, ingest, signOff, managerComplete, NUDGE } from './conversation.js?v=23';
import { draftFromManager, confirmDraft } from './create.js?v=23';
import { monitor } from './monitor.js?v=23';
import { defaultPolicy } from './policy.js?v=23';

export const DEMO_HOTEL_ID = 'demo-riverside';
export const DEMO_HOTEL_NAME = 'Riverside Hotel';
export const DEMO_CHAT = 'Riverside staff chat (WhatsApp, demo)';
export const DEMO_GROUP_JID = '120363000000000001@g.us'; // invented: the demo never sends anything

// The common areas, in the order the Rooms page shows them on the ground floor.
export const RIVERSIDE_AREAS = [
  { id: 'reception', label: 'Lobby', words: ['lobby', 'reception', 'front desk', 'entrance', 'recepcion', 'vestibulo', 'accueil', 'recepcao', 'saguao', 'rezeption', 'empfang', 'foyer', 'ricevimento', 'atrio'] },
  { id: 'restaurant', label: 'Restaurant', words: ['restaurant', 'dining room', 'breakfast room', 'kitchen', 'restaurante', 'cocina', 'cuisine', 'cozinha', 'kuche', 'ristorante', 'cucina'] },
  { id: 'gym', label: 'Gym', words: ['gym', 'fitness', 'gimnasio', 'salle de sport', 'academia', 'fitnessraum', 'palestra'] },
  { id: 'pool', label: 'Pool', words: ['pool', 'swimming pool', 'piscina', 'piscine', 'schwimmbad'] },
  { id: 'laundry', label: 'Laundry', words: ['laundry', 'laundry room', 'lavanderia', 'buanderie', 'blanchisserie', 'wascherei', 'waschkuche'] },
  { id: 'back_office', label: 'Back Office', words: ['back office', 'office', 'oficina', 'bureau', 'escritorio', 'buro', 'ufficio'] },
];

// [id, name, department, language, shift, colour]. Shift: 'day' started about six hours ago, 'maint' starts in about an hour.
export const DEMO_STAFF = [
  ['mg1', 'Sophie Grant', 'management', 'en', 'day', '#2f4a3a'],
  ['hk1', 'Maria Lopez', 'housekeeping', 'es', 'day', '#b8664a'],
  ['hk2', 'Jamie Chen', 'housekeeping', 'en', 'day', '#7a8f5c'],
  ['hk3', 'Ana Silva', 'housekeeping', 'pt', 'day', '#c48a5a'],
  ['hk4', 'Joon Park', 'housekeeping', 'en', 'day', '#5f7f7a'],
  ['mt1', 'Marco Rossi', 'maintenance', 'it', 'maint', '#3f5f4a'],
  ['mt2', 'Sam Fortin', 'maintenance', 'fr', 'maint', '#6b5a7a'],
  ['fd1', 'Priya Shah', 'front_desk', 'en', 'day', '#a7752f'],
];

const TYPES = ['Queen', 'King', 'Twin', 'Queen', 'King', 'Twin', 'Accessible', 'Suite'];
// The one room list. The floor comes from the room number: 5-9 ground floor (0), 11-18 floor 1, 21-26 floor 2,
// 31-36 and 307 floor 3. The design's floor view shows 11-16, 21-26 and 31-36; its board and handover also name
// rooms 9, 18 and 307, and the demo day uses 5, 7 and 8, so those are on the list and drawn on their floors too.
export const DEMO_ROOM_NUMBERS = [5, 7, 8, 9, 11, 12, 13, 14, 15, 16, 18, 21, 22, 23, 24, 25, 26, 31, 32, 33, 34, 35, 36, 307];
export const floorOf = (n) => (n < 10 ? 0 : n < 100 ? Math.floor(n / 10) : Math.floor(n / 100));
export function demoRooms() {
  const cleaning = new Set(['13', '15', '22', '26', '31', '35']);
  return DEMO_ROOM_NUMBERS.map((n, i) => {
    const number = String(n);
    return { number, floor: floorOf(n), type: TYPES[i % 8], hk: cleaning.has(number) ? 'dirty' : n % 5 === 0 ? 'inspected' : 'clean', occupied: n % 3 !== 0, dnd: false, updatedAt: null };
  });
}

function shiftsFor(now) {
  const hh = (h) => String(((Math.floor(h) % 24) + 24) % 24).padStart(2, '0') + ':00';
  const h = new Date(now).getHours();
  return { day: { start: hh(h - 6), end: hh(h + 2) }, maint: { start: hh(h + 1), end: hh(h + 9) } };
}

export function demoStaff(now = new Date()) {
  const sh = shiftsFor(now);
  return DEMO_STAFF.map(([id, name, department, lang, k, color], i) => ({ id, name, department, lang, color, shift: sh[k], phone: '+1604555' + String(101 + i).padStart(4, '0'), invented: true, active: true, lead: id === 'hk1' || id === 'mt1' }));
}

export const DEMO_USERS = [
  { id: 'u1', name: 'Sophie Grant', email: 'sophie@riverside.example', role: 'owner', hotelId: DEMO_HOTEL_ID, departments: [] },
  { id: 'u2', name: 'Daniel Brooks', email: 'daniel@riverside.example', role: 'manager', hotelId: DEMO_HOTEL_ID, departments: [] },
  { id: 'u3', name: 'Maria Lopez', email: 'maria@riverside.example', role: 'supervisor', hotelId: DEMO_HOTEL_ID, departments: ['housekeeping'] },
];

// Earlier weeks: room 12's air conditioning keeps failing, and some ordinary history for the room panels.
// [days ago, minutes later, reporter, report, fixer, fix text, photo]
const HISTORY = [
  [21, 70, 'hk1', 'room 12 AC not working', 'mt1', '12 AC fixed, filter cleaned', 'IMG_1880.jpg'],
  [9, 50, 'fd1', 'AC broken room 12, guest complaining', 'mt2', 'AC 12 fixed again, reset the unit', 'IMG_2011.jpg'],
  [33, 30, 'hk3', 'toilet blocked room 22', 'mt1', '22 toilet unblocked, done', null],
  [15, 20, 'fd1', 'room 33 TV remote not working', 'mt2', 'room 33 remote replaced', null],
  [12, 40, 'hk2', 'room 9 tap dripping', 'mt1', 'room 9 tap washer replaced', 'IMG_2050.jpg'],
];

// The demo moment: today's real date at 14:28:50, early in the evening shift (14:00 to 22:00), the time the design
// shows. (The design's own date, 21 January 2025, is in the past, so the demo uses the real day instead.)
// The app runs the demo on a clock that starts here (js/clock.js); the day below is written relative to `now`,
// so it reads the same whatever clock it is given.
export function demoMoment(today = new Date()) {
  return [today.getFullYear(), today.getMonth(), today.getDate(), 14, 28, 50];
}
export const DEMO_MOMENT = demoMoment();

export function makeDemoHotel(now = new Date()) {
  const policy = defaultPolicy();
  policy.unassignedMinutes = 30;
  // The demo day was recorded with Nudge giving jobs out itself; from the demo moment on it runs the default
  // (first to tap On it), with its invented staff group (below).
  policy.assignment = { ...policy.assignment, mode: 'auto' };
  const s = createHotel({
    hotelId: DEMO_HOTEL_ID, name: DEMO_HOTEL_NAME, staff: demoStaff(now), rooms: demoRooms(), areas: RIVERSIDE_AREAS, policy, users: DEMO_USERS, firstTicketNo: 4170,
    connections: [
      { id: 'bridge1', kind: 'bridge', label: 'Staff chat (authorised WhatsApp)', chat: DEMO_CHAT, status: 'ok', lastSeen: new Date(now.getTime() - 60000).toISOString(), offlineMinutes: 10 },
    ],
  });
  s.demo = true;
  const ago = (m) => new Date(now.getTime() - m * 60000);
  // A clock time today (or `day` days earlier), placed relative to now as if now were 14:28:50.
  const NOW_S = 14 * 3600 + 28 * 60 + 50;
  const at = (h, m, sec = 0, day = 0) => new Date(now.getTime() - (NOW_S - (h * 3600 + m * 60 + sec)) * 1000 - day * 864e5);
  let n = 0;
  const say = (when, from, text, extra = {}) => {
    const id = 'wa' + (++n);
    ingest(s, { id, hotelId: s.hotelId, chat: extra.chat || DEMO_CHAT, from, at: when, text, source: extra.source || 'whatsapp', ...extra });
    return id;
  };
  const byMsg = (id) => s.tickets.find((t) => t.messageIds.includes(id));
  // The manager's own work, through the same functions as the New ticket screen.
  const managerTicket = (when, text, { what, staffId, message, category, department, priority }) => {
    const d = draftFromManager(s, text, when);
    if (category) d.category = category;
    if (department) d.department = department;
    if (d.priority === 'low') d.priority = 'normal';
    if (priority) d.priority = priority;
    d.title = `${what}, ${d.title.split(', ').pop()}`;
    return confirmDraft(s, d, { by: 'u1', at: when, assignee: staffId, message, task: what }).ticket;
  };
  const patch = (t, p) => Object.assign(s.tickets.find((x) => x.id === t.id), p);

  for (const [days, later, who, report, fixer, fix, photo] of HISTORY) {
    say(ago(days * 1440), who, report);
    say(ago(days * 1440 - later), fixer, fix, photo ? { photo: { name: photo } } : {});
  }
  const FIX_NAMES = { 'room 12 AC not working': 'Clean AC filter', 'AC broken room 12, guest complaining': 'Reset AC unit', 'toilet blocked room 22': 'Unblock toilet', 'room 33 TV remote not working': 'Replace TV remote', 'room 9 tap dripping': 'Replace tap washer' };
  for (const t of s.tickets) { const m = s.messages[t.messageIds[0]]; if (m && FIX_NAMES[m.text]) t.task = FIX_NAMES[m.text]; }
  for (const t of s.tickets) if (t.state === 'done') signOff(s, t.id, { by: 'u1', at: new Date(new Date(t.doneAt).getTime() + 3 * 3600e3), note: 'checked on the walk-round' });

  // Yesterday: room 307's light bulb, replaced and signed off, and this morning someone says it is still out (a status conflict).
  const bulb307 = say(at(16, 30, 0, 1), 'hk4', 'room 307 light bulb not working');
  say(at(18, 10, 0, 1), 'mt1', 'room 307 light bulb replaced');
  { const t = byMsg(bulb307); if (t.state === 'done') signOff(s, t.id, { by: 'u1', at: at(19, 0, 0, 1), note: 'checked on the walk-round' }); }
  say(at(9, 30), 'hk4', 'room 307 light bulb still not working');
  patch(byMsg(bulb307), { task: 'Replace light bulb' });

  // This morning: jobs for tomorrow, given out by the manager with an approved message each.
  const tomorrow = (h) => at(h, 0, 0, -1).toISOString();
  // Room 12's second open task (the Rooms panel shows Open tasks (2)).
  patch(managerTicket(at(9, 5), 'Extra pillows room 12', { what: 'Extra pillows', staffId: 'hk2', category: 'amenities', department: 'housekeeping', message: 'Hi Jamie, could you take two extra pillows to room 12 before tomorrow 9am? Please send a short update when done.' }), { deadline: tomorrow(9) });
  patch(managerTicket(at(9, 20), 'Restock gym towels', { what: 'Restock towels', staffId: 'hk4', category: 'linen', department: 'housekeeping', message: 'Hi Joon, could you restock the gym towels before it opens tomorrow at 7am? Please send a short update when done.' }), { deadline: tomorrow(7) });
  patch(managerTicket(at(9, 40), 'Mop the restaurant floor', { what: 'Mop the floor', staffId: 'hk3', category: 'cleaning', department: 'housekeeping', message: 'Hi Ana, could you mop the restaurant floor after service, before tomorrow 7am? Please send a short update when done.' }), { deadline: tomorrow(7) });
  patch(managerTicket(at(10, 0), 'Fix shower room 16', { what: 'Fix shower', staffId: 'mt2', message: 'Hi Sam, could you fix the dripping shower in room 16 tomorrow by 11am? The part arrives in the morning. Please send a photo when done.' }), { deadline: tomorrow(11) });
  // Small jobs the manager closes herself this afternoon, after seeing them done.
  const bulb = managerTicket(at(10, 30), 'Fix curtain rail room 33', { what: 'Fix curtain rail', staffId: 'mt2', category: 'furniture', department: 'maintenance', message: 'Hi Sam, could you fix the curtain rail in room 33? Please send a short update when done.' });
  const minibar = managerTicket(at(10, 45), 'Restock minibar room 32', { what: 'Restock minibar', staffId: 'hk4', category: 'amenities', department: 'housekeeping', message: 'Hi Joon, could you restock the minibar in room 32? Please send a short update when done.' });
  const dryer = managerTicket(at(11, 15), 'Replace hair dryer room 15', { what: 'Replace hair dryer', staffId: 'hk3', category: 'amenities', department: 'housekeeping', message: 'Hi Ana, could you swap the hair dryer in room 15 for a new one? Please send a short update when done.' });

  managerTicket(at(13, 0), 'Clean and prepare room 18 for arrival', { what: 'Clean and prepare', staffId: 'hk1', category: 'cleaning', department: 'housekeeping', message: 'Hi Maria, could you clean and prepare room 18 for the next arrival? Reply "ready" when it is done.' });
  const towels7 = say(at(13, 5), 'hk3', 'quarto 7 precisa de toalhas');
  patch(byMsg(towels7), { task: 'Extra towels', deadline: tomorrow(10) });
  say(at(13, 8), 'fd1', 'I can take the towels up to room 7');
  // Marco reports the tap in room 9 before his shift (nobody from maintenance is on yet), then fixes it himself.
  const tap = say(at(13, 20), 'mt1', 'Leaking tap room 9.', { photo: { name: 'IMG_3107.jpg' } });
  say(at(13, 40), 'mt1', 'Fixed the tap. Can I close this ticket?', { replyTo: tap, photo: { name: 'IMG_3109.jpg' } });
  {
    // Nobody was ever given this job: it waits for the manager to approve closing it.
    const t = byMsg(tap);
    patch(t, { task: 'Fix tap', priority: 'high', assignee: null, events: t.events.filter((e) => !(e.type === 'state' && e.to === 'assigned')) });
  }
  managerComplete(s, bulb.id, { by: 'u1', at: at(14, 4) });
  const ac = managerTicket(at(14, 5), 'Fix AC room 12 today by 4pm', { what: 'Fix AC', staffId: 'mt1', priority: 'high', message: 'Hi Marco, could you fix the AC in room 12 today by 4pm? Please send a photo and a short update when done.' });
  managerComplete(s, minibar.id, { by: 'u1', at: at(14, 9) });
  const lobby = say(at(14, 12), 'fd1', 'Lobby door handle is loose', { photo: { name: 'IMG_3115.jpg' } });
  patch(byMsg(lobby), { task: 'Loose door handle' });
  managerComplete(s, dryer.id, { by: 'u1', at: at(14, 15) });
  managerTicket(at(14, 16), 'Extra towels room 24 by 3pm', { what: 'Extra towels', staffId: 'hk2', message: 'Hi Jamie, could you take extra towels to room 24 by 3pm? Please send a short update when done.' });
  say(at(14, 27, 5), 'mt1', 'Checking now', { photo: { name: 'IMG_3120.jpg' } });
  say(at(14, 27, 55), 'hk1', 'Ready', { photo: { name: 'IMG_3122.jpg' }, _intent: 'done' });

  // Ticket numbers in the order the tickets were made, so the lobby report is T-4187 as on the handover.
  const order = [...s.tickets].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const base = 4187 - order.indexOf(byMsg(lobby));
  order.forEach((t, i) => { t.no = base + i; });
  s.nextNo = base + order.length;
  s.policy.assignment = { ...s.policy.assignment, mode: 'first_tap' };
  s.connections.push({ id: 'staff-group', kind: 'group', jid: DEMO_GROUP_JID, label: DEMO_CHAT, langs: ['en', 'es'] });
  monitor(s, now);
  return s;
}

export { NUDGE };
