// demo.js: a clearly labelled DEMO hotel. Every person, number and message is invented
// (phone numbers are in the 555-01xx range reserved for fiction). Used by the web app's demo mode and by tests.
// The conversation is run through the real engine, so what the demo shows is what the code does.
import { createHotel, ingest, signOff, NUDGE } from './conversation.js';
import { monitor } from './monitor.js';
import { defaultPolicy } from './policy.js';

export const DEMO_HOTEL_ID = 'demo-harbour-inn';
export const DEMO_HOTEL_NAME = 'Harbour Inn (demo)';
export const DEMO_CHAT = 'Harbour Inn team (WhatsApp group)';

// k = which shift team: 0 is on now, 1 and 2 are off.
export const DEMO_STAFF = [
  ['hk1', 'Maria Lopez', 'housekeeping', 'es', 0, '#4f7d5e'],
  ['hk2', 'Ana Silva', 'housekeeping', 'pt', 0, '#6d8f5a'],
  ['hk3', 'Joon Park', 'housekeeping', 'en', 1, '#5a7f8f'],
  ['mt1', 'Luis Ortega', 'maintenance', 'es', 0, '#3c6a8a'],
  ['mt2', 'Sam Fortin', 'maintenance', 'fr', 0, '#2c6a64'],
  ['mt3', 'Ravi Nair', 'maintenance', 'en', 2, '#4a5f7a'],
  ['fd1', 'Priya Shah', 'front_desk', 'en', 0, '#b9863b'],
  ['fd2', 'Tom Becker', 'front_desk', 'de', 1, '#a7752f'],
  ['kt1', 'Dario Rossi', 'kitchen', 'it', 0, '#8a6a3c'],
  ['mg1', 'Helen Ward', 'management', 'en', 0, '#6d4a6b'],
  ['mg2', 'Odile Marchand', 'management', 'fr', 2, '#7a4f5f'],
];

const TYPES = ['Queen', 'King', 'Twin', 'Queen', 'King', 'Twin', 'Queen', 'King', 'Accessible', 'Suite'];
function rng(seed) { let s = seed; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); }

export function demoRooms() {
  const rand = rng(7);
  const rooms = [];
  for (let n = 1; n <= 40; n++) {
    const occupied = rand() < 0.6;
    const x = rand();
    const hk = occupied ? (x < 0.5 ? 'dirty' : 'clean') : x < 0.35 ? 'dirty' : x < 0.75 ? 'clean' : 'inspected';
    rooms.push({ number: String(n), floor: Math.ceil(n / 10), type: TYPES[(n - 1) % 10], hk, occupied, dnd: false, updatedAt: null });
  }
  Object.assign(rooms[35 - 1], { hk: 'out_of_service', occupied: false, note: 'Guest moved out: socket repair' });
  Object.assign(rooms[7 - 1], { hk: 'dirty', occupied: false });
  return rooms;
}

function shiftsFor(now) {
  const hh = (h) => String(((Math.floor(h) % 24) + 24) % 24).padStart(2, '0') + ':00';
  const start = new Date(now).getHours() - 6;
  return (k) => ({ start: hh(start + k * 8), end: hh(start + k * 8 + 8) });
}

export function demoStaff(now) {
  const sh = shiftsFor(now);
  return DEMO_STAFF.map(([id, name, department, lang, k, color], i) => ({ id, name, department, lang, color, shift: sh(k), phone: '+1604555' + String(101 + i).padStart(4, '0'), active: true, lead: id === 'hk1' || id === 'mt1' }));
}

export const DEMO_USERS = [
  { id: 'u1', name: 'Helen Ward', email: 'helen@harbourinn.example', role: 'owner', hotelId: DEMO_HOTEL_ID, departments: [] },
  { id: 'u2', name: 'Odile Marchand', email: 'odile@harbourinn.example', role: 'manager', hotelId: DEMO_HOTEL_ID, departments: [] },
  { id: 'u3', name: 'Maria Lopez', email: 'maria@harbourinn.example', role: 'supervisor', hotelId: DEMO_HOTEL_ID, departments: ['housekeeping'] },
  { id: 'u4', name: 'Priya Shah', email: 'priya@harbourinn.example', role: 'viewer', hotelId: DEMO_HOTEL_ID, departments: [] },
];

// [minutes ago, sender id, text, extra]
export const DEMO_HISTORY = [
  // Past weeks (for room history, photos and the recurring fault in room 12).
  [24 * 1440, 'hk1', 'room 12 AC not working', {}], [24 * 1440 - 70, 'mt1', '12 AC fixed, filter cleaned', { photo: { name: 'IMG_1880.jpg' } }],
  [9 * 1440, 'fd1', 'AC broken room 12, guest complaining', {}], [9 * 1440 - 50, 'mt2', 'AC 12 fixed again', { photo: { name: 'IMG_2011.jpg' } }],
  [40 * 1440, 'hk2', 'toilet blocked room 27', {}], [40 * 1440 - 30, 'mt1', '27 toilet unblocked, done', {}],
  [15 * 1440, 'fd1', 'room 3 TV remote not working', {}], [15 * 1440 - 20, 'mt2', 'room 3 remote replaced', {}],
];

export const DEMO_TODAY = [
  [300, 'mg1', 'Pool gate latch is broken, needs fixing in 2 hours before the pool opens', {}],
  [240, 'fd1', 'Good morning team ☀️', {}],
  [232, 'hk1', 'Habitación 12 el aire acondicionado no funciona, el huésped se queja', {}],
  [229, 'mt2', "J'arrive", {}],
  [215, 'hk2', 'quarto 33 vazamento no banheiro, água no chão', { photo: { name: 'IMG_2093.jpg' } }],
  [212, 'fd1', 'Guest in 33 just called, water all over the bathroom floor', {}],
  [205, 'mt1', 'voy a la 33', {}],
  [200, 'hk2', 'quarto 9 sem água quente', {}],
  [190, 'mt2', '12 compressor is dead, waiting for the part', {}],
  [182, 'mt1', 'I can take room 12, I have a spare compressor in the van', {}],
  [176, 'mt1', 'working on 12 now, compressor going in', {}],
  [170, 'kt1', 'Cucina: la lavastoviglie non funziona', {}],
  [160, 'hk1', 'Room 14 towel rail is loose', {}],
  [150, 'hk2', 'Room 21 replaced the reading light', {}],
  [140, 'fd1', 'Room 35 socket by the desk is sparking, guest moved to room 36', {}],
  [128, 'mt1', 'voy a la 35', {}],
  [110, 'hk1', 'habitación 7 limpia', {}],
  [100, 'mt1', '', { photo: { name: 'IMG_2101.jpg' } }],
  [95, 'mt1', '35 socket replaced, all working', { photo: { name: 'IMG_2104.jpg' } }],
  [85, 'mt1', '33 fixed, pipe joint resealed', { photo: { name: 'IMG_2107.jpg' } }],
  [75, 'fd1', 'guest in 18 says the TV remote does not work', {}],
  [70, 'mt2', 'chambre 9 eau chaude réparée', {}],
  [65, 'fd1', 'guest in 16 wants extra towels please', {}],
  [60, 'fd1', 'can someone look at the thing in the lobby', {}],
  [55, 'hk2', 'towels in 16 done', {}],
  [50, 'hk1', 'I can fix the TV remote in 18, I have spare batteries', {}],
  [45, 'hk2', 'Laundry: dryer 2 is broken', {}],
  [40, 'hk1', 'la 9 todavía sin agua caliente, el huésped llamó otra vez', {}],
  [35, 'fd1', 'guest in room 4 needs extra pillows', {}],
  [30, 'kt1', 'grazie', {}],
  [28, 'mt2', 'laundry dryer: started, the belt is worn', {}],
  [25, 'fd1', 'Corridor floor 3 light out near the lift', { source: 'web', chat: 'Staff report link' }],
  [20, 'hk2', '', { voice: { seconds: 14 } }],
];

export function makeDemoHotel(now = new Date()) {
  const s = createHotel({
    hotelId: DEMO_HOTEL_ID, name: DEMO_HOTEL_NAME, staff: demoStaff(now), rooms: demoRooms(), policy: defaultPolicy(), users: DEMO_USERS,
    connections: [
      { id: 'bridge1', kind: 'bridge', label: 'WhatsApp via the Bridge (office PC)', chat: DEMO_CHAT, status: 'ok', lastSeen: new Date(now.getTime() - 60000).toISOString(), offlineMinutes: 10 },
    ],
  });
  s.demo = true;
  const ago = (m) => new Date(now.getTime() - m * 60000);
  let n = 0;
  const say = ([m, from, text, extra]) => ingest(s, { id: 'wa' + (++n), hotelId: s.hotelId, chat: extra.chat || DEMO_CHAT, from, at: ago(m), text, source: extra.source || 'whatsapp', ...extra });
  const hist = [...DEMO_HISTORY].sort((a, b) => b[0] - a[0]);
  for (const h of hist) say(h);
  // The manager signed off the old repairs that were not routine.
  for (const t of s.tickets) if (t.state === 'done') signOff(s, t.id, { by: 'u1', at: new Date(new Date(t.doneAt).getTime() + 3 * 3600e3), note: 'checked on the walk-round' });
  for (const t of DEMO_TODAY) say(t);
  monitor(s, now);
  return s;
}

export { NUDGE };
