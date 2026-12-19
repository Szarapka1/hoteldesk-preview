// A fake 40-room hotel for demo mode. Every name, number and phone is invented
// (phone numbers use the 555-01xx range reserved for fiction).
import { handleMessage, moveTicket } from './agent.js';
import { approve, send, WhatsAppTwilioStub } from '../core/outbox.js';

export const HOTEL_NAME = 'The Harbour Inn';

export const STAFF = [
  { id: 'hk1', name: 'Maria Lopez', role: 'housekeeper', lang: 'es', shift: { start: '07:00', end: '15:00' }, phone: '+16045550101', color: '#4f7d5e' },
  { id: 'hk2', name: 'Ana Silva', role: 'housekeeper', lang: 'pt', shift: { start: '07:00', end: '15:00' }, phone: '+16045550102', color: '#6d8f5a' },
  { id: 'hk3', name: 'Joon Park', role: 'housekeeper', lang: 'en', shift: { start: '15:00', end: '23:00' }, phone: '+16045550103', color: '#5a7f8f' },
  { id: 'mt1', name: 'Luis Ortega', role: 'maintenance', lang: 'es', shift: { start: '07:00', end: '15:00' }, phone: '+16045550111', color: '#3c6a8a' },
  { id: 'mt2', name: 'Sam Fortin', role: 'maintenance', lang: 'fr', shift: { start: '15:00', end: '23:00' }, phone: '+16045550112', color: '#2c6a64' },
  { id: 'mt3', name: 'Ravi Nair', role: 'maintenance', lang: 'en', shift: { start: '23:00', end: '07:00' }, phone: '+16045550113', color: '#4a5f7a' },
  { id: 'fd1', name: 'Priya Shah', role: 'front_desk', lang: 'en', shift: { start: '07:00', end: '15:00' }, phone: '+16045550121', color: '#b9863b' },
  { id: 'fd2', name: 'Tom Becker', role: 'front_desk', lang: 'de', shift: { start: '15:00', end: '23:00' }, phone: '+16045550122', color: '#a7752f' },
  { id: 'mg1', name: 'Helen Ward', role: 'manager', lang: 'en', shift: { start: '07:00', end: '19:00' }, phone: '+16045550131', color: '#6d4a6b' },
  { id: 'mg2', name: 'Odile Marchand', role: 'manager', lang: 'fr', shift: { start: '19:00', end: '07:00' }, phone: '+16045550132', color: '#7a4f5f' },
];

// Who you "are" in demo mode for each role.
export const ROLE_PERSON = { housekeeper: 'hk1', maintenance: 'mt1', front_desk: 'fd1', manager: 'mg1' };
export const ROLE_INFO = {
  housekeeper: { label: 'Housekeeper', blurb: 'Your rooms and jobs, mark rooms clean', icon: 'broom' },
  maintenance: { label: 'Maintenance', blurb: 'Faults assigned to you, start and finish them', icon: 'wrench' },
  front_desk: { label: 'Front desk', blurb: 'What guests will ask about, room readiness', icon: 'bell' },
  manager: { label: 'Manager', blurb: 'Everything, approvals, handover and repeat faults', icon: 'key' },
};

const TYPES = ['Queen', 'King', 'Twin', 'Queen', 'King', 'Twin', 'Queen', 'King', 'Accessible', 'Suite'];

// Small seeded random so every reset gives the same hotel.
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

export function makeRooms() {
  const rand = rng(42);
  const rooms = [];
  for (let floor = 1; floor <= 4; floor++) {
    for (let i = 1; i <= 10; i++) {
      const number = String(floor * 100 + i);
      const occupied = rand() < 0.65;
      const x = rand();
      const hk = occupied ? (x < 0.55 ? 'dirty' : 'clean') : x < 0.35 ? 'dirty' : x < 0.75 ? 'clean' : 'inspected';
      rooms.push({ number, floor, type: TYPES[i - 1], hk, occupied, dnd: false, updatedAt: null });
    }
  }
  const oos = rooms.find((r) => r.number === '309');
  Object.assign(oos, { hk: 'out_of_service', occupied: false });
  for (const n of ['204', '308', '107', '401']) rooms.find((r) => r.number === n).occupied = true;
  rooms.find((r) => r.number === '110').occupied = false;
  rooms.find((r) => r.number === '110').hk = 'clean';
  return rooms;
}

// In the demo the people you play are always on shift, whatever time you visit;
// the rest of the team covers the other two shifts.
const TEAM = { hk1: 0, hk2: 0, mt1: 0, fd1: 0, mg1: 0, hk3: 1, mt2: 1, fd2: 1, mt3: 2, mg2: 2 };
function demoShifts(now) {
  const hh = (h) => String(((Math.floor(h) % 24) + 24) % 24).padStart(2, '0') + ':00';
  const start = now.getHours() - 6;
  return STAFF.map((s) => {
    const k = TEAM[s.id];
    return { ...s, shift: { start: hh(start + k * 8), end: hh(start + k * 8 + 8) } };
  });
}

export async function makeDemoWorld(now = new Date()) {
  const rooms = makeRooms();
  const world = {
    version: 1,
    propertyId: 'demo-harbour-inn',
    hotelName: HOTEL_NAME,
    createdAt: now.toISOString(),
    staff: demoShifts(now),
    rooms,
    pmsRooms: Object.fromEntries(rooms.map((r) => [r.number, { hk: r.hk, occupied: r.occupied }])),
    tickets: [],
    messages: [],
    syncLog: [],
    handovers: [],
    settings: { dryRun: true },
    role: 'manager',
  };
  const ago = (min) => new Date(now.getTime() - min * 60000);
  const DAY = 1440;
  const say = async (text, min, from) => (await handleMessage(world, text, { from, at: ago(min) })).ticket;
  const move = (t, to, min, by, extra = {}) => moveTicket(world, t.id, to, { by, at: ago(min), ...extra });

  // History (fake) that makes repeat faults visible.
  for (const [text, d, from] of [
    ['AC not working room 204', 41, 'hk1'], ['AC broken room 204', 12, 'fd1'],
    ['toilet blocked room 308', 84, 'hk2'], ['toilet blocked rm 308', 47, 'hk1'], ['toilet blocked room 308 again', 19, 'fd1'],
    ['TV remote not working room 401', 9, 'fd2'], ['lights out room 402', 2, 'hk3'], ['Zimmer 205 Heizung kaputt', 5, 'fd2'],
  ]) {
    const t = await say(text, d * DAY, from);
    const tech = t.assignee || 'mt1';
    move(t, 'in_progress', d * DAY - 10, tech);
    move(t, 'done', d * DAY - 45, tech);
    move(t, 'verified', d * DAY - 90, 'mg1', { role: 'manager' });
  }

  world.messages = []; // old drafts are not interesting in the demo

  // Today.
  const remote = await say('room 103 TV remote not working', 300, 'fd1');
  move(remote, 'in_progress', 290, remote.assignee);
  move(remote, 'done', 270, remote.assignee);
  const ac = await say('AC broken room 204', 95, 'hk1');
  move(ac, 'in_progress', 80, ac.assignee);
  await say('habitación 107 sin agua caliente', 55, 'hk1');
  await say('water leak room 308 flooding bathroom', 26, 'hk2');
  await say('guest in 210 wants extra towels', 14, 'fd1');
  await say('quarto 108 precisa toalhas por favor', 9, 'hk2');
  await say('chambre 305 prête', 40, 'hk1');
  await say('room 110 checked out', 20, 'fd1');
  await say('room 406 curtain rail loose, no rush', 130, 'hk3');
  world.pmsRooms['110'].hk = 'dirty'; // the PMS records a check-out by itself

  // A couple of drafts already approved and recorded by the stub (nothing real is sent).
  const stub = new WhatsAppTwilioStub();
  const older = world.messages.filter((m) => m.audience === 'staff').slice(-2);
  for (const m of older) {
    const a = approve(m, { by: 'mg1', role: 'manager', at: ago(200) });
    const s = await send(a, stub, { at: ago(199) });
    world.messages[world.messages.indexOf(m)] = s;
  }
  // Where the day's reports came from: the hotel's WhatsApp group has been busy for days.
  world.channelLog = [];
  for (let h = 72; h >= 1; h -= 2.5) world.channelLog.push({ channel: 'whatsapp', at: ago(h * 60).toISOString() });
  world.channelFlags = {};
  return world;
}
