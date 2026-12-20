// locations.js: where a job is (a room or a common area) and which department owns it.
// Pure functions, no model. Words are normalised the same way parse.js normalises messages.
import { normalise, extractRoom, MAINTENANCE_CATEGORIES } from './parse.js?v=23';

export const DEPARTMENTS = {
  housekeeping: { label: 'Housekeeping' },
  maintenance: { label: 'Maintenance' },
  front_desk: { label: 'Front desk' },
  kitchen: { label: 'Kitchen' },
  management: { label: 'Management' },
};

// The common areas every hotel has. A hotel can rename or add its own in Settings.
export const COMMON_AREAS = [
  { id: 'reception', label: 'Reception', words: ['reception', 'front desk', 'lobby', 'recepcion', 'vestibulo', 'accueil', 'recepcao', 'saguao', 'rezeption', 'empfang', 'foyer', 'ricevimento', 'atrio'] },
  { id: 'kitchen', label: 'Kitchen', words: ['kitchen', 'cocina', 'cuisine', 'cozinha', 'kuche', 'cucina'] },
  { id: 'pool', label: 'Pool', words: ['pool', 'swimming pool', 'piscina', 'piscine', 'schwimmbad', 'pool'] },
  { id: 'gym', label: 'Gym', words: ['gym', 'fitness', 'gimnasio', 'salle de sport', 'academia', 'fitnessraum', 'palestra'] },
  { id: 'corridors', label: 'Corridors', words: ['corridor', 'corridors', 'hallway', 'hall way', 'landing', 'stairs', 'stairwell', 'pasillo', 'escalera', 'couloir', 'escalier', 'corredor', 'escada', 'flur', 'treppe', 'corridoio'] },
  { id: 'laundry', label: 'Laundry', words: ['laundry', 'laundry room', 'lavanderia', 'buanderie', 'blanchisserie', 'wascherei', 'waschkuche'] },
];

const ROOM_WORD = /(?:^| )(?:room|rooms|rm|habitacion|hab|cuarto|chambre|quarto|zimmer|camera|stanza|suite|unit)(?: #)? \d/;

// A hotel's own areas (Settings) are recognised too: their words are normalised the same way.
export function extractArea(text, areas = COMMON_AREAS) {
  const norm = ' ' + normalise(text) + ' ';
  for (const a of areas) if ((a.words || [a.label]).some((w) => norm.includes(' ' + normalise(w) + ' '))) return a.id;
  return null;
}

// { kind: 'room', id: '14' } | { kind: 'area', id: 'pool' } | null
// A named area wins over a bare number ("pool gate before 10am", "corridor floor 3"); "room 14" always wins.
export function extractLocation(text, { rooms = null, areas = COMMON_AREAS } = {}) {
  const norm = normalise(text);
  const area = extractArea(text, areas);
  const room = extractRoom(text);
  const explicitRoom = ROOM_WORD.test(' ' + norm) || /(?:^| )# \d/.test(norm);
  if (room && (explicitRoom || !area)) {
    if (rooms && !rooms.some((r) => String(r.number) === String(room))) {
      return area ? { kind: 'area', id: area } : { kind: 'room', id: room, unknown: true };
    }
    return { kind: 'room', id: room };
  }
  if (area && areas.some((a) => a.id === area)) return { kind: 'area', id: area };
  return null;
}

export function locationLabel(loc, areas = COMMON_AREAS) {
  if (!loc) return 'No location';
  if (loc.kind === 'room') return 'Room ' + loc.id;
  return (areas.find((a) => a.id === loc.id) || {}).label || loc.id;
}

export const sameLocation = (a, b) => !!a && !!b && a.kind === b.kind && String(a.id) === String(b.id);

// Which department owns a job. null = Turndown cannot tell; the ticket stays unassigned for the manager.
export function departmentFor(parsed, loc) {
  const c = parsed.category;
  if (MAINTENANCE_CATEGORIES.has(c)) return 'maintenance';
  if (loc?.kind === 'area' && loc.id === 'kitchen' && ['cleaning', 'amenities'].includes(c)) return 'kitchen';
  if (['linen', 'amenities', 'cleaning', 'guest_request'].includes(c)) return 'housekeeping';
  if (parsed.kind === 'housekeeping' || parsed.kind === 'request') return 'housekeeping';
  return null;
}
