// demo.js: the clearly labelled DEMO hotel, "Riverside Hotel" (24 rooms, 1 to 24, on three floors, and six
// common areas). Every person, number and message is invented (phone numbers are in the 555-01xx range reserved
// for fiction). Nothing here is a real hotel, guest or worker.
// The day is built by running the conversation through the real engine (ingest), plus the manager's own actions
// through the same functions the app uses (confirmDraft, managerAssign), so what the demo shows is what the code does.
import { createHotel, ingest, signOff, managerAssign, NUDGE } from './conversation.js';
import { draftFromManager, confirmDraft } from './create.js';
import { monitor } from './monitor.js';
import { defaultPolicy } from './policy.js';

export const DEMO_HOTEL_ID = 'demo-riverside';
export const DEMO_HOTEL_NAME = 'Riverside Hotel';
export const DEMO_CHAT = 'Riverside staff chat (WhatsApp, demo)';

// The common areas, in the order the Rooms page shows them on the ground floor.
export const RIVERSIDE_AREAS = [
  { id: 'reception', label: 'Lobby', words: ['lobby', 'reception', 'front desk', 'entrance', 'recepcion', 'vestibulo', 'accueil', 'recepcao', 'saguao', 'rezeption', 'empfang', 'foyer', 'ricevimento', 'atrio'] },
  { id: 'restaurant', label: 'Restaurant', words: ['restaurant', 'dining room', 'breakfast room', 'kitchen', 'restaurante', 'cocina', 'cuisine', 'cozinha', 'kuche', 'ristorante', 'cucina'] },
  { id: 'gym', label: 'Gym', words: ['gym', 'fitness', 'gimnasio', 'salle de sport', 'academia', 'fitnessraum', 'palestra'] },
  { id: 'pool', label: 'Pool', words: ['pool', 'swimming pool', 'piscina', 'piscine', 'schwimmbad'] },
  { id: 'laundry', label: 'Laundry', words: ['laundry', 'laundry room', 'lavanderia', 'buanderie', 'blanchisserie', 'wascherei', 'waschkuche'] },
  { id: 'back_office', label: 'Back Office', words: ['back office', 'office', 'oficina', 'bureau', 'escritorio', 'buro', 'ufficio'] },
];

// [id, name, department, language, shift, colour]. Shift: 'day' started about six hours ago, 'maint' about one.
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
export function demoRooms() {
  const rooms = [];
  const cleaning = new Set(['3', '6', '11', '15', '20', '23']);
  for (let n = 1; n <= 24; n++) {
    const number = String(n);
    rooms.push({ number, floor: Math.ceil(n / 8), type: TYPES[(n - 1) % 8], hk: cleaning.has(number) ? 'dirty' : n % 5 === 0 ? 'inspected' : 'clean', occupied: n % 3 !== 0, dnd: false, updatedAt: null });
  }
  return rooms;
}

function shiftsFor(now) {
  const hh = (h) => String(((Math.floor(h) % 24) + 24) % 24).padStart(2, '0') + ':00';
  const h = new Date(now).getHours();
  return { day: { start: hh(h - 6), end: hh(h + 2) }, maint: { start: hh(h - 1), end: hh(h + 7) } };
}

export function demoStaff(now = new Date()) {
  const sh = shiftsFor(now);
  return DEMO_STAFF.map(([id, name, department, lang, k, color], i) => ({ id, name, department, lang, color, shift: sh[k], phone: '+1604555' + String(101 + i).padStart(4, '0'), active: true, lead: id === 'hk1' || id === 'mt1' }));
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
  [15, 20, 'fd1', 'room 3 TV remote not working', 'mt2', 'room 3 remote replaced', null],
  [12, 40, 'hk2', 'room 9 tap dripping', 'mt1', 'room 9 tap washer replaced', 'IMG_2050.jpg'],
];

export function makeDemoHotel(now = new Date()) {
  const s = createHotel({
    hotelId: DEMO_HOTEL_ID, name: DEMO_HOTEL_NAME, staff: demoStaff(now), rooms: demoRooms(), areas: RIVERSIDE_AREAS, policy: defaultPolicy(), users: DEMO_USERS, firstTicketNo: 1001,
    connections: [
      { id: 'bridge1', kind: 'bridge', label: 'Staff chat (authorised WhatsApp)', chat: DEMO_CHAT, status: 'ok', lastSeen: new Date(now.getTime() - 60000).toISOString(), offlineMinutes: 10 },
    ],
  });
  s.demo = true;
  s.chatEmail = 'updates@riverside.turndown.demo';
  const ago = (m) => new Date(now.getTime() - m * 60000);
  let n = 0;
  const say = (m, from, text, extra = {}) => {
    const id = 'wa' + (++n);
    ingest(s, { id, hotelId: s.hotelId, chat: extra.chat || DEMO_CHAT, from, at: ago(m), text, source: extra.source || 'whatsapp', ...extra });
    return id;
  };
  // The manager's own work, through the same functions as the New ticket screen.
  const managerTicket = (m, text, { what, staffId, message, category, department }) => {
    const d = draftFromManager(s, text, ago(m));
    if (category) d.category = category;
    if (department) d.department = department;
    if (d.priority === 'low') d.priority = 'normal';
    d.title = `${what}, ${d.title.split(', ').pop()}`;
    return confirmDraft(s, d, { by: 'u1', at: ago(m), assignee: staffId, message, task: what });
  };

  for (const [days, later, who, report, fixer, fix, photo] of HISTORY) {
    say(days * 1440, who, report);
    say(days * 1440 - later, fixer, fix, photo ? { photo: { name: photo } } : {});
  }
  for (const t of s.tickets) if (t.state === 'done') signOff(s, t.id, { by: 'u1', at: new Date(new Date(t.doneAt).getTime() + 3 * 3600e3), note: 'checked on the walk-round' });

  // Today. Ticket numbers continue from the hotel's own sequence (the towel rail is #1042, the tap #1043).
  s.nextNo = 1039;
  say(240, 'hk1', 'Buenos días equipo ☀️');
  say(205, 'hk1', 'Habitación 16 la ducha gotea');
  say(150, 'fd1', 'guest in room 21 wants extra pillows');
  say(130, 'fd1', 'Lobby door handle is loose');
  // Nobody from maintenance was on shift yet: the manager gives the shower to Sam; the lobby handle is still waiting.
  managerAssign(s, s.tickets.find((t) => t.room === '16' && t.state === 'open').id, 'mt2', { by: 'u1', at: ago(125) });
  managerTicket(118, 'Tighten towel rail room 14', { what: 'Tighten towel rail', staffId: 'mt1', message: 'Please fix the loose towel rail in room 14.' });
  say(90, 'mt2', 'chambre 16 je commence, la douche');
  say(65, 'mt1', 'Tightened. All done.', { photo: { name: 'IMG_3102.jpg' } });
  const tap = say(60, 'mt1', 'Leaking tap room 9.', { photo: { name: 'IMG_3107.jpg' } });
  say(55, 'hk3', 'quarto 7 precisa de toalhas');
  say(50, 'fd1', 'I can take the towels up to room 7');
  say(40, 'hk4', 'Gym needs fresh towels');
  say(35, 'mt1', 'Fixed the tap. Can I close this ticket?', { replyTo: tap });
  managerTicket(30, 'Extra towels room 24', { what: 'Extra towels', staffId: 'hk2', message: 'Hi Jamie, could you take extra towels to room 24? Please send a short update when done.' });
  managerTicket(25, 'Clean and prepare room 18 for arrival', { what: 'Clean and prepare', staffId: 'hk1', category: 'cleaning', department: 'housekeeping', message: 'Hi Maria, could you clean and prepare room 18 for the next arrival? Reply "ready" when it is done.' });
  say(22, 'fd1', 'Restaurant floor is sticky, needs mopping after breakfast');
  managerTicket(20, 'Fix AC room 12', { what: 'Fix AC', staffId: 'mt1', message: 'Marco, please fix the AC in room 12.' });
  say(2, 'mt1', 'Checking now', { photo: { name: 'IMG_3120.jpg' } });
  say(1, 'hk1', '18 ready');
  monitor(s, now);
  return s;
}

export { NUDGE };
