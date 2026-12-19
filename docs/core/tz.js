// tz.js: the hotel's own clock. A real hotel's times (deadlines, shifts, "today", the handover) are its own time
// zone's wall clock, wherever the code runs (a manager's browser abroad, the server in UTC).
// No zone given (the demo hotel, older tests): the runtime's local time, exactly as before.
const fmts = new Map();
function fmt(tz) {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short' });
    fmts.set(tz, f);
  }
  return f;
}
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function validZone(tz) {
  if (!tz) return false;
  try { fmt(tz); return true; } catch { return false; }
}

// The wall clock in `tz` at an instant: { y, m (1-12), d, h, mi, s, dow (0 = Sunday) }.
export function wall(date, tz = null) {
  const x = new Date(date);
  if (!tz) return { y: x.getFullYear(), m: x.getMonth() + 1, d: x.getDate(), h: x.getHours(), mi: x.getMinutes(), s: x.getSeconds(), dow: x.getDay() };
  const p = {};
  for (const part of fmt(tz).formatToParts(x)) p[part.type] = part.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second, dow: WD[p.weekday] };
}

// How far the zone's wall clock is ahead of UTC at an instant, in ms.
function offset(ms, tz) {
  const w = wall(ms, tz);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
}

// The instant when the wall clock in `tz` shows y-m-d h:mi. Days and months that overflow roll over like Date's.
// A time that does not exist (skipped by a DST change) lands just after the gap.
export function zoned(y, m, d, h = 0, mi = 0, tz = null) {
  if (!tz) return new Date(y, m - 1, d, h, mi, 0, 0);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const first = guess - offset(guess, tz);
  const second = guess - offset(first, tz);
  const w = wall(second, tz);
  if (w.h === new Date(guess).getUTCHours() && w.mi === new Date(guess).getUTCMinutes()) return new Date(second);
  return new Date(Math.max(first, second)); // the wall time does not exist that day
}

// Midnight that starts the day (in tz) containing `date`, plus `addDays`.
export function dayStart(date, tz = null, addDays = 0) {
  const w = wall(date, tz);
  return zoned(w.y, w.m, w.d + addDays, 0, 0, tz);
}

// 'YYYY-MM-DD' of the day in tz.
export function ymd(date, tz = null) {
  const w = wall(date, tz);
  return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
}
