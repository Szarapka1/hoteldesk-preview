// channels.js: which ways in does the hotel use, and are they alive? WhatsApp can be restricted at any time,
// so the board must keep working from the other inputs and tell the manager, calmly, when one goes quiet.
export const CHANNEL_LABELS = {
  whatsapp: 'WhatsApp (linked or exported chat)',
  device: 'Hotel phone (real WhatsApp app)',
  share: 'Shared to Turndown',
  web: 'Staff web app',
  email: 'Email',
  paper: 'Paper list',
  call: 'Phone calls',
  typed: 'Typed in Turndown',
};
const HOUR = 3600e3;

export function recordChannel(world, channel, at = new Date()) {
  world.channelLog = world.channelLog || [];
  world.channelLog.push({ channel, at: new Date(at).toISOString() });
  if (world.channelLog.length > 2000) world.channelLog = world.channelLog.slice(-1500);
}

// status: ok | quiet | down | unused
//   down  = the connection itself reported a problem (e.g. WhatsApp unlinked or restricted)
//   quiet = it normally carries traffic, there has been none for `quietHours`, while other inputs are still busy
export function channelHealth(world, now = new Date(), { quietHours = 4, minUsual = 5 } = {}) {
  const t = new Date(now).getTime();
  const log = (world.channelLog || []).map((e) => ({ c: e.channel, t: new Date(e.at).getTime() }));
  const flags = world.channelFlags || {};
  const names = new Set([...log.map((e) => e.c), ...Object.keys(flags)]);
  const recent = (c, ms) => log.filter((e) => e.c === c && t - e.t < ms);
  const out = [];
  for (const c of names) {
    const mine = log.filter((e) => e.c === c);
    const last = mine.length ? Math.max(...mine.map((e) => e.t)) : null;
    const others = log.filter((e) => e.c !== c && t - e.t < quietHours * HOUR).length;
    const usual = mine.filter((e) => t - e.t < 7 * 24 * HOUR && t - e.t >= quietHours * HOUR).length;
    let status = 'ok';
    let note = '';
    if (flags[c] === 'down') { status = 'down'; note = 'The connection stopped (unlinked or restricted). Jobs still arrive from the other routes.'; }
    else if (usual >= minUsual && recent(c, quietHours * HOUR).length === 0 && others >= 2) { status = 'quiet'; note = `Nothing for ${quietHours}+ hours while other routes are busy. Worth checking.`; }
    out.push({ channel: c, label: CHANNEL_LABELS[c] || c, status, last: last ? new Date(last).toISOString() : null, last24h: recent(c, 24 * HOUR).length, note });
  }
  const order = { down: 0, quiet: 1, ok: 2, unused: 3 };
  return out.sort((a, b) => order[a.status] - order[b.status] || b.last24h - a.last24h);
}

export function alive(health) { return health.filter((h) => h.status === 'ok' && h.last24h > 0).map((h) => h.channel); }
export function trouble(health) { return health.filter((h) => h.status === 'down' || h.status === 'quiet'); }

// Links a person taps to send a message BY HAND. Turndown never sends these itself.
export function handSendLinks({ phone, body, email }) {
  const digits = String(phone || '').replace(/\D/g, '');
  const text = encodeURIComponent(body || '');
  const out = [];
  if (digits) out.push({ id: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/${digits}?text=${text}` }, { id: 'sms', label: 'SMS', href: `sms:+${digits}?body=${text}` });
  if (email) out.push({ id: 'email', label: 'Email', href: `mailto:${email}?body=${text}` });
  return out;
}

// What the manager is told about the staff chat connection. The honesty rule:
//  - the demo hotel says "Connected (demo)" (never plain "Connected"), because nothing real is linked;
//  - a real hotel's status comes ONLY from the Bridge heartbeat (public.bridges.last_seen_at and state; online = within 3 minutes, as bridge.sql);
//    it says "Connected" only when a heartbeat arrived within `freshMinutes` and the Bridge reports itself linked.
// Real labels: Connected | Not linked (heartbeat fresh, WhatsApp not linked) | No heartbeat (never, or over 3 minutes)
// | Paused; "Waiting to pair" (no Bridge at all) is decided by the caller (js/shell.js bridgeStatus).
// conn: { demo, status, lastSeen (demo: last message), heartbeatAt, bridgeStatus }
export function connectionStatus(conn = {}, now = new Date(), { freshMinutes = 3 } = {}) {
  const t = new Date(now).getTime();
  const mins = (iso) => (iso ? (t - new Date(iso).getTime()) / 60000 : Infinity);
  if (conn.demo) {
    if (conn.status === 'paused') return { state: 'paused', label: 'Paused (demo)', tone: 'warn' };
    if (conn.status === 'down' || mins(conn.lastSeen) > (conn.offlineMinutes || 10)) return { state: 'down', label: 'Not receiving (demo)', tone: 'bad' };
    return { state: 'connected', label: 'Connected (demo)', tone: 'ok' };
  }
  if (conn.status === 'paused') return { state: 'paused', label: 'Paused', tone: 'warn', detail: 'Paused in Turndown: the Bridge reads nothing until you resume it.' };
  if (!conn.heartbeatAt) return { state: 'never', label: 'No heartbeat', tone: 'warn', detail: 'Paired, but the Bridge has not reported in yet: start it on the hotel computer (turndown-bridge run).' };
  const age = mins(conn.heartbeatAt);
  if (age > freshMinutes) return { state: 'stale', label: 'No heartbeat', tone: 'bad', detail: `Last heartbeat ${Math.round(age)} min ago: the Bridge computer is off, asleep or offline, or the program stopped.` };
  if (conn.bridgeStatus && conn.bridgeStatus !== 'linked') return { state: 'unlinked', label: 'Not linked', tone: 'warn', detail: conn.bridgeStatus === 'logged_out' ? 'The Bridge is running, but WhatsApp unlinked it. Restart it on the hotel computer and scan the new code at 127.0.0.1:8788.' : 'The Bridge is running, but WhatsApp is not linked yet: on the hotel computer open 127.0.0.1:8788 and scan the code with the hotel phone.' };
  return { state: 'connected', label: 'Connected', tone: 'ok' };
}
