// deadline.js: "by 3pm", "before check-in", "in 2 hours", "tomorrow morning", "mañana", "avant 15h" -> a Date.
// Rules only. Returns null when no deadline is said. Times are the hotel's local time: its own zone when one is
// given (core/tz.js), otherwise the runtime's.
import { wall, zoned } from './tz.js?v=24';

const strip = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[''`]/g, ' ').replace(/-/g, ' ');

function at(base, h, m = 0, addDays = 0, tz = null) {
  const w = wall(base, tz);
  return zoned(w.y, w.m, w.d + addDays, h, m, tz);
}

// The next time this clock time comes round (today, or tomorrow if it has passed).
function nextClock(base, h, m, tz) {
  const d = at(base, h, m, 0, tz);
  return d.getTime() > new Date(base).getTime() ? d : at(base, h, m, 1, tz);
}

const TOMORROW = /\b(tomorrow|tmrw|manana|demain|amanha|morgen|domani)\b/;
const TODAY = /\b(today|end of (the )?day|eod|hoy|aujourd hui|hoje|heute|oggi)\b/;
const TONIGHT = /\b(tonight|esta noche|ce soir|hoje a noite|heute abend|stasera)\b/;

export function parseDeadline(text, now = new Date(), { tz = null } = {}) {
  const t = strip(text);
  const base = new Date(now);
  let m;
  if ((m = /\b(?:in|within|dentro de|en|dans|em|innerhalb von|in|entro)\s+(\d{1,3})\s*(hours?|hrs?|h|horas?|heures?|stunden?|ore|minutes?|mins?|minutos?|minuti|minuten)\b/.exec(t))) {
    const n = +m[1];
    const mins = /^(m)/.test(m[2]) ? n : n * 60;
    return new Date(base.getTime() + mins * 60000);
  }
  if (/\bbefore check ?in\b|\bantes del check ?in\b|\bavant (le |l )?check ?in\b|\bvor dem check ?in\b|\bprima del check ?in\b/.test(t)) return nextClock(base, 15, 0, tz);
  if (/\bbefore check ?out\b|\bantes del check ?out\b/.test(t)) return nextClock(base, 11, 0, tz);
  if ((m = /\b(?:by|before|until|till|antes de las|antes das|avant|bis|entro le|ate as|para las)\s+(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm|a m|p m|uhr|h)?\b/.exec(t))) {
    let h = +m[1];
    const mi = m[2] ? +m[2] : 0;
    const ap = (m[3] || '').replace(' ', '');
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h > 23 || mi > 59) return null;
    if (TOMORROW.test(t)) return at(base, h, mi, 1, tz);
    return nextClock(base, h, mi, tz);
  }
  if (TOMORROW.test(t)) {
    if (/\bmorning\b|\bpor la manana\b|\bmatin\b|\bmorgens\b|\bmattina\b|\bmanha\b/.test(t)) return at(base, 10, 0, 1, tz);
    if (/\bafternoon\b|\btarde\b|\bapres midi\b|\bnachmittag\b|\bpomeriggio\b/.test(t)) return at(base, 15, 0, 1, tz);
    return at(base, 12, 0, 1, tz);
  }
  if (TONIGHT.test(t)) return nextClock(base, 21, 0, tz);
  if (TODAY.test(t)) return nextClock(base, 18, 0, tz);
  if (/\b(asap|right away|right now|immediately|ya mismo|de inmediato|tout de suite|imediatamente|sofort|subito)\b/.test(t)) return new Date(base.getTime() + 60 * 60000);
  return null;
}
