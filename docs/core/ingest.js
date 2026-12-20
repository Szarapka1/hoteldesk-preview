// ingest.js: read what a hotel ALREADY does (a WhatsApp group chat, a paper list, an email, a call note)
// and turn it into jobs, closed jobs and room statuses, without anyone changing how they work.
// Pure functions. Nothing here sends anything or touches a PMS; applying is done by the caller.
import { parseMessage, MAINTENANCE_CATEGORIES } from './parse.js?v=23';

export const SOURCES = {
  whatsapp: 'WhatsApp group',
  paper: 'Paper list or notebook',
  email: 'Email',
  call: 'Phone call note',
  share: 'Shared to Turndown',
  web: 'Staff web app',
  typed: 'Typed',
};

const SYSTEM_LINE = /(end-to-end encrypted|<media omitted>|<attached:|image omitted|video omitted|audio omitted|sticker omitted|created group|added you|joined using|changed the (group|subject)|messages and calls|you were added|this message was deleted|missed voice call|missed video call)/i;

// "12/18/26, 9:41 PM - Maria: text" | "18/12/2026, 21:41 - Maria: text" | "[18/12/2026, 21:41:05] Maria: text"
const LINE = /^\u200e?\[?(\d{1,2})[/.](\d{1,2})[/.](\d{2,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*([AaPp])?\.?[Mm]?\.?\]?\s*(?:-\s*)?([^:\n]{1,40}?):\s?(.*)$/;

export function parseChatExport(text) {
  const raw = String(text || '').replace(/\r/g, '').split('\n');
  const rows = [];
  for (const line of raw) {
    const m = LINE.exec(line);
    if (m) {
      rows.push({ a: +m[1], b: +m[2], y: +m[3], h: +m[4], mi: +m[5], ap: m[6] ? m[6].toLowerCase() : null, sender: m[7].trim(), text: m[8] });
    } else if (rows.length && line.trim() && !SYSTEM_LINE.test(line)) {
      rows[rows.length - 1].text += '\n' + line.trim();
    }
  }
  // Decide day-first or month-first by looking for a number above 12.
  const dayFirst = rows.some((r) => r.a > 12) || (!rows.some((r) => r.b > 12) && false);
  const out = [];
  for (const r of rows) {
    if (SYSTEM_LINE.test(r.text)) continue;
    const day = dayFirst ? r.a : r.b;
    const month = (dayFirst ? r.b : r.a) - 1;
    const year = r.y < 100 ? 2000 + r.y : r.y;
    let h = r.h;
    if (r.ap === 'p' && h < 12) h += 12;
    if (r.ap === 'a' && h === 12) h = 0;
    const at = new Date(year, month, day, h, r.mi);
    if (Number.isNaN(at.getTime())) continue;
    out.push({ at, sender: r.sender, text: r.text.trim(), source: 'whatsapp' });
  }
  return out.filter((x) => x.text);
}

const DONE_MARK = /^(?:\[\s*[xX✓✔]\s*\]|[✓✔☑✅]|~[^~]+~)/;
const DONE_TAIL = /(?:\s[-–:]?\s*(?:done|ok|fixed|finished)|\s[✓✔☑✅])\s*$/i;

// A paper list or notebook: one job per line. Ticks, crosses and strike-through mean "done".
export function readList(text, { at = new Date(), source = 'paper', sender = 'Paper list' } = {}) {
  const out = [];
  for (let line of String(text || '').replace(/\r/g, '').split('\n')) {
    line = line.trim();
    if (!line) continue;
    line = line.replace(/^[-*•·>\d]+[.)]\s+(?=\D)/, '').replace(/^[-*•·]\s*/, '');
    let done = false;
    if (DONE_MARK.test(line)) { done = true; line = (line.startsWith('~') ? line.replace(/~/g, '') : line.replace(DONE_MARK, '')).trim(); }
    if (DONE_TAIL.test(line)) { done = true; line = line.replace(DONE_TAIL, '').trim(); }
    if (/^[xX]\s+\S/.test(line)) { done = true; line = line.replace(/^[xX]\s+/, ''); }
    if (!line) continue;
    // Housekeeping shorthand: "14 stayover", "9 c/o", "22 departure".
    const sh = /^(?:rm\.?|room|hab\.?)?\s*#?(\d{1,4})\s*[-–:]?\s*(stay\s?over|so|c\/o|checkout|check out|departure|dep)\b\s*(.*)$/i.exec(line);
    if (sh) {
      const stay = /^(stay\s?over|so)$/i.test(sh[2]);
      line = `room ${sh[1]} ${stay ? 'is dirty, stayover' : 'guest checked out'} ${sh[3]}`.trim();
      if (done) line = `room ${sh[1]} clean done`;
    }
    out.push({ at: new Date(at), sender, text: line, done, source });
  }
  return out;
}

// A forwarded email: "From:", "Subject:" and a body. One job per email, subject + first lines.
export function readEmail(text, { at = new Date() } = {}) {
  const body = String(text || '').replace(/\r/g, '');
  const from = /^from:\s*(.+)$/im.exec(body)?.[1]?.replace(/<.*>/, '').trim() || 'Email';
  const subject = /^subject:\s*(.+)$/im.exec(body)?.[1]?.trim() || '';
  const rest = body.split('\n').filter((l) => !/^(from|to|cc|date|subject|sent):/i.test(l.trim())).join(' ').replace(/\s+/g, ' ').trim();
  const t = [subject, rest].filter(Boolean).join('. ').slice(0, 400);
  return t ? [{ at: new Date(at), sender: from, text: t, source: 'email' }] : [];
}

const CHATTER = /^(ok|okay|k|thanks|thank you|thx|gracias|merci|obrigad[oa]|danke|grazie|lol|haha+|👍|🙏|yes|no|si|oui|on my way|omw|coming|ok👍)[.!\s]*$/i;

// What would Turndown do with this line? No change is made here.
export function understand(items) {
  return items.map((it) => {
    const p = parseMessage(it.text);
    let action;
    if (CHATTER.test(it.text.trim())) action = 'skip';
    else if (p.kind === 'unknown') action = p.room ? 'review' : 'skip';
    else if (p.kind === 'status') action = !p.room ? 'review' : p.status === 'fixed' ? 'close' : p.status === 'dnd' ? 'dnd' : 'room_status';
    else action = p.room && p.confidence >= 0.6 ? (it.done ? 'ticket_done' : 'ticket') : 'review';
    if (action === 'ticket' && it.done) action = 'ticket_done';
    return { ...it, parsed: p, action };
  });
}

export function summarize(understood) {
  const n = (...a) => understood.filter((u) => a.includes(u.action)).length;
  return {
    total: understood.length,
    jobs: n('ticket', 'ticket_done'),
    closes: n('close') + n('ticket_done'),
    rooms: n('room_status', 'dnd'),
    review: n('review'),
    skipped: n('skip'),
    maintenance: understood.filter((u) => ['ticket', 'ticket_done'].includes(u.action) && MAINTENANCE_CATEGORIES.has(u.parsed.category)).length,
  };
}

// The line shown to the manager for each thing that was understood.
export function describe(u) {
  const p = u.parsed;
  const r = p.room ? 'room ' + p.room : 'no room';
  switch (u.action) {
    case 'ticket': return `New job: ${p.title}${p.priority === 'urgent' ? ' (urgent)' : ''}`;
    case 'ticket_done': return `Job already done: ${p.title}`;
    case 'close': return `Closes the open fault in ${r}`;
    case 'room_status': return `Room ${p.room} is ${p.status === 'dirty' ? 'dirty (checked out)' : p.status}`;
    case 'dnd': return `Room ${p.room} do not disturb`;
    case 'review': return 'Not sure, left for you to check';
    default: return 'Chat, no action';
  }
}
