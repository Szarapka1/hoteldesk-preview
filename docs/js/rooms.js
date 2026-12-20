// rooms.js: how the hotel's rooms are described, from the one room list (s.rooms) and the common areas (s.areas).
// Settings and the Rooms page both use these, so they always agree.
export const floorName = (f) => (f === 0 ? 'Ground Floor' : `Floor ${f}`);
// A room's floor when nobody has set one: from its number. Three or more digits: the number without its last two
// (101 -> 1, 307 -> 3, 1205 -> 12). One or two digits (a small hotel's 1-24): floor 1. No number at all
// ("Garden Suite"): unknown, until someone sets it.
export function derivedFloor(number) {
  const m = /^\d+/.exec(String(number ?? '').trim());
  if (!m) return null;
  const n = Number(m[0]);
  return n >= 100 ? Math.floor(n / 100) : 1;
}
// The floor a room is drawn on: the one set for it (Settings or the room's panel), else the one from its number.
export const floorOf = (r) => (r.floor != null ? r.floor : derivedFloor(r.number));
export const floorIsDerived = (r) => r.floor == null && derivedFloor(r.number) != null;
export function roomFloors(s) { return [...new Set(s.rooms.map(floorOf).filter((x) => x != null))].sort((a, b) => b - a); }
export function roomSummary(s, { short = false } = {}) {
  const n = s.rooms.length;
  const fl = roomFloors(s).length;
  const a = (s.areas || []).length;
  if (short) return `${n} room${n === 1 ? '' : 's'}${a ? `, ${a} common area${a === 1 ? '' : 's'}` : ''}`;
  return `${n} room${n === 1 ? '' : 's'}${fl ? ` on ${fl} floor${fl === 1 ? '' : 's'}` : ''}${a ? `, plus ${a} common area${a === 1 ? '' : 's'}` : ''}`;
}
