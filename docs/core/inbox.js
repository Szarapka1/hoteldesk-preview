// inbox.js: the inbox processor. The Bridge (WhatsApp) and the report link put raw messages into bridge_inbox; this
// turns them into the hotel's record with the real engine, exactly like a message read in the app:
//   load_hotel -> ingest() every unprocessed row in order (message id 'b' || inbox id, so a retry is a no-op)
//   -> monitor(now) -> apply_inbox (apply_changes + mark the rows processed, one transaction).
// Runs in a manager's open app (js/data.js) and in the process-inbox Edge Function (supabase/functions), with the
// same code. The I/O is passed in; nothing here talks to the network.
import { ingest, NUDGE } from './conversation.js?v=23';
import { monitor } from './monitor.js?v=23';
import { fromServer, snapshot, diff, isStale } from './sync.js?v=23';

export const REPORT_CHAT = 'report-link';
const digitsOf = (x) => String(x || '').replace(/\D/g, '');

// A bridge_inbox row as the message the engine reads.
export function inboxMessage(row, s) {
  const report = row.chat === REPORT_CHAT;
  // The Bridge writes "Name (+15550100001)" when WhatsApp gave both, or just the number, or just the name.
  const raw = String(row.sender || '').trim();
  const both = /^(.*\S)\s*\((\+?[\d\s()-]{7,20})\)$/.exec(raw);
  const name = report ? raw : both ? both[1] : /^[\s+\d()-]+$/.test(raw) ? '' : raw;
  const digits = report ? '' : digitsOf(both ? both[2] : /^[\s+\d()-]+$/.test(raw) ? raw : '');
  const byPhone = digits.length >= 7 ? s.staff.find((x) => digitsOf(x.phone) === digits) : null;
  const media = row.media && typeof row.media === 'object' ? row.media : null;
  let photo = null;
  let voice = null;
  if (media?.path) {
    // Only a picture in this hotel's own folder of the photo bucket is linked; anything else is a marker only.
    photo = String(media.path).split('/')[0] === s.hotelId && !String(media.path).includes('..') ? { name: 'photo', path: String(media.path) } : { name: 'Photo (not readable)' };
  } else if (media && /^(image|photo)$/.test(media.kind || '')) {
    photo = { name: 'WhatsApp photo (not downloaded)' };
  } else if (media && /^(voice|audio|ptt)$/.test(media.kind || '')) {
    voice = { seconds: Number(media.seconds) || null };
  }
  return {
    id: 'b' + row.id,
    hotelId: s.hotelId,
    chat: report ? 'Staff report link' : row.chat_name || row.chat || 'WhatsApp chat',
    from: byPhone?.id || null,
    fromName: byPhone?.name || name || (digits ? `+${digits}` : '') || 'Someone',
    at: row.sent_at || row.received_at || new Date().toISOString(),
    text: String(row.body || ''),
    photo,
    voice,
    source: report ? 'web' : 'whatsapp',
  };
}

// Reads the rows into the state (in inbox order) and runs the scheduled checks. Returns what happened per row.
// A row the engine cannot read is still marked processed, with an entry in the activity log (never retried forever).
export function processInbox(s, rows, now = new Date()) {
  const out = [];
  for (const row of [...rows].sort((a, b) => Number(a.id) - Number(b.id))) {
    const msg = inboxMessage(row, s);
    try {
      const r = ingest(s, msg);
      out.push({ id: row.id, outcome: r.outcome || '', skipped: !!r.skipped, ticketId: r.ticket?.id || null });
    } catch (e) {
      s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: new Date(now).toISOString(), actor: NUDGE, auto: true, action: 'inbox_unreadable', ticketId: null, messageId: null, detail: `inbox ${row.id}: ${String(e.message).slice(0, 120)}` });
      out.push({ id: row.id, outcome: 'error: ' + e.message, error: true });
    }
  }
  const flagged = monitor(s, now);
  return { rows: out, flagged: flagged.length };
}

// One hotel, start to end, with a retry when someone saved first.
// io: { load() -> load_hotel json, pending() -> unprocessed rows, save(baseRev, changes, inboxIds) -> new rev, now() }
export async function processHotel(io, { tries = 3 } = {}) {
  for (let attempt = 1; ; attempt++) {
    const s = fromServer(await io.load());
    const base = snapshot(s);
    const rows = await io.pending();
    const result = processInbox(s, rows, io.now ? io.now() : new Date());
    const { changes, empty } = diff(base, s);
    if (empty && !rows.length) return { hotelId: s.hotelId, saved: false, rev: s.rev, state: s, ...result };
    try {
      const rev = await io.save(s.rev, empty ? {} : changes, rows.map((r) => r.id));
      s.rev = Number(rev);
      return { hotelId: s.hotelId, saved: true, rev: s.rev, state: s, attempts: attempt, ...result };
    } catch (e) {
      if (isStale(e) && attempt < tries) continue;
      throw e;
    }
  }
}
