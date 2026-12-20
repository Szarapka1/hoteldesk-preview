// time.js: how the app reads and writes times. A real hotel: the real time, in the hotel's own time zone (setZone()
// once its record is loaded), wherever the manager's browser is. The demo hotel: the browser's zone, on the demo clock.
import { wall, zoned, dayStart, ymd, validZone } from '../core/tz.js?v=19';

let zone = null;
export function setZone(tz) { zone = tz && validZone(tz) ? tz : null; }
export const getZone = () => zone;
export const zoneLabel = () => (zone ? zone.replace(/_/g, ' ') : '');
const opt = (o) => (zone ? { ...o, timeZone: zone } : o);
const pad = (n) => String(n).padStart(2, '0');

export const hhmm = (iso) => new Date(iso).toLocaleTimeString([], opt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
export const shortDate = (iso) => new Date(iso).toLocaleDateString([], opt({ day: 'numeric', month: 'short' }));
export const sameDay = (a, b = new Date()) => ymd(a, zone) === ymd(b, zone);
export const dayTime = (iso) => (sameDay(iso) ? hhmm(iso) : `${shortDate(iso)} ${hhmm(iso)}`);
export function ago(iso, now = new Date()) {
  const m = Math.round((now - new Date(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' h ago';
  const d = Math.floor(h / 24);
  return d + (d === 1 ? ' day ago' : ' days ago');
}

// The hotel's wall clock now, the start of its day, an instant from its wall clock, 'YYYY-MM-DD'.
export const wallNow = (d = new Date()) => wall(d, zone);
export const todayStart = () => dayStart(new Date(), zone);
export const atWall = (y, m, d, h = 0, mi = 0) => zoned(y, m, d, h, mi, zone);
export const ymdOf = (d) => ymd(d, zone);
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dateWords = (d) => { const w = wall(d, zone); return `${DAY[w.dow]} ${w.d} ${MON[w.m - 1]} ${w.y}`; }; // "Sat 19 Dec 2026"

// <input type="datetime-local"> values are the hotel's wall clock.
export function toLocalInput(iso) {
  if (!iso) return '';
  const w = wall(iso, zone);
  return `${w.y}-${pad(w.m)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}`;
}
export function fromLocalInput(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || '');
  return m ? zoned(+m[1], +m[2], +m[3], +m[4], +m[5], zone).toISOString() : null;
}
// "today by 4pm", "tomorrow by 11am", "by Tue 9am"
export function dueWords(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const w = wall(d, zone);
  const t = d.toLocaleTimeString('en-US', opt({ hour: 'numeric', minute: w.mi ? '2-digit' : undefined })).replace(' ', '').toLowerCase();
  if (sameDay(d)) return `today by ${t}`;
  if (sameDay(d, new Date(Date.now() + 864e5))) return `tomorrow by ${t}`;
  return `by ${d.toLocaleDateString('en-US', opt({ weekday: 'short' }))} ${t}`;
}
