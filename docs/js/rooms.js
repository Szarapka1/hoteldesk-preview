// rooms.js: how the hotel's rooms are described, from the one room list (s.rooms) and the common areas (s.areas).
// Settings and the Rooms page both use these, so they always agree.
export const floorName = (f) => (f === 0 ? 'Ground Floor' : `Floor ${f}`);
export function roomFloors(s) { return [...new Set(s.rooms.map((r) => r.floor).filter((x) => x != null))].sort((a, b) => b - a); }
export function roomSummary(s, { short = false } = {}) {
  const n = s.rooms.length;
  const fl = roomFloors(s).length;
  const a = (s.areas || []).length;
  if (short) return `${n} room${n === 1 ? '' : 's'}${a ? `, ${a} common area${a === 1 ? '' : 's'}` : ''}`;
  return `${n} room${n === 1 ? '' : 's'}${fl ? ` on ${fl} floor${fl === 1 ? '' : 's'}` : ''}${a ? `, plus ${a} common area${a === 1 ? '' : 's'}` : ''}`;
}
