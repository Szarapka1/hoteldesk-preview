// settings.js: the Settings page. Everything a manager configures, in one place.
import { icon } from './icons.js?v=15';
import { ctx, esc, $, ago, dayTime, hhmm, me, signedInUser, actorName, avatar, toast, DEPARTMENTS, CATEGORY_LABELS, LANG_NAMES } from './shell.js?v=15';
import { roomSummary, roomFloors, floorName } from './rooms.js?v=15';
import * as store from './store.js?v=15';
import { clearAuth } from './session.js?v=15';
import { AUTOMATION, isAutomatic, setAutomation } from '../core/policy.js?v=15';
import { APP_ROLES, grant, revoke } from '../core/access.js?v=15';
import { monitor } from '../core/monitor.js?v=15';
import { openAttention } from '../core/conversation.js?v=15';
import { connectionStatus } from '../core/channels.js?v=15';

const S = () => ctx.S;
const ui = ctx.ui;
ui.wa = ui.wa || { step: 'intro', sure: false };
ui.actFilter = ui.actFilter || 'all';
const commit = () => store.save();

// The demo's next bill: the first of next month, from the demo clock.
function nextBill() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
const staffDept = (d) => DEPARTMENTS[d]?.label || d;
const toggle = (attr, on, label, { disabled = false, hint = '' } = {}) => `<label class="switch"><input type="checkbox" role="switch" ${attr} ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span><b>${esc(label)}</b>${hint ? `<br><small class="muted">${hint}</small>` : ''}</span></label>`;

const HONEST = `<div class="card warn-card"><h3>${icon('alert')} How the chat is connected, plainly</h3><ul class="plain">
  <li>Turndown reads your team's WhatsApp group through a <b>linked device</b> (the Bridge, a small program on a computer at your hotel) or a <b>dedicated hotel phone</b>. This is not WhatsApp's official business connection.</li>
  <li><b>WhatsApp may not allow it.</b> It can limit or ban a number it does not like. Use a dedicated hotel number, never a personal one.</li>
  <li>Turndown never assumes it can read every group: only the chats you tick below, and only while the link works. If WhatsApp ends the link, Nudge stops reading and tells you on the Board.</li>
  <li>Your team must be told that the work chat is read by Turndown.</li>
  <li>If WhatsApp ever stops working, the backups still do: the report link and hotel QR (below and in the Staff chat panel), <a href="#new/import">importing an exported chat, list or email</a>, and <a href="#new">creating a ticket yourself</a>.</li></ul></div>`;

function connState(c) {
  const quiet = c.lastSeen ? (Date.now() - new Date(c.lastSeen)) / 60000 : Infinity;
  if (c.status === 'paused') return ['high', 'Paused'];
  if (c.status === 'down' || quiet > (c.offlineMinutes || 10)) return ['urgent', 'Not coming through'];
  return ['clean', S().demo ? 'Working (demo)' : 'Working'];
}

const PAGES = {
  hotel: () => {
    const s = S();
    const floors = roomFloors(s);
    const own = ctx.hotel ? `<div class="card"><p style="margin:0"><b>${esc(ctx.hotel.name)}</b>${ctx.hotel.rooms ? `, ${ctx.hotel.rooms} rooms` : ''}${ctx.hotel.tz ? `, ${esc(ctx.hotel.tz.replace(/_/g, ' '))}` : ''}.</p><p class="muted small" style="margin:8px 0 0">Your hotel record. Renaming it and adding your own room numbers are not built yet; the name and room list below belong to the demo sample.</p></div><h2>Demo sample</h2>` : '';
    return `${own}<div class="card"><label>Hotel name<input type="text" id="set-name" value="${esc(s.name)}"></label><button class="btn small" data-sact="save-name" style="margin-top:10px">Save</button></div>
      <h2>Rooms</h2><div class="card"><p style="margin:0"><b>${esc(roomSummary(s))}.</b></p><ul class="plain" style="margin:8px 0 0">${floors.map((f) => `<li><b>${floorName(f)}:</b> ${s.rooms.filter((r) => r.floor === f).map((r) => esc(r.number)).join(', ')}</li>`).join('')}${s.rooms.some((r) => r.floor == null) ? `<li><b>No floor set:</b> ${s.rooms.filter((r) => r.floor == null).map((r) => esc(r.number)).join(', ')}</li>` : ''}</ul><p class="small" style="margin:8px 0 0">The Rooms page draws exactly this list. The board and the staff chat use the room number.</p><p class="muted small" style="margin:8px 0 0">In a real hotel you add rooms once when you sign up. Room numbers are how Nudge knows where a job is.</p></div>
      <h2>Common areas</h2><div class="card"><ul class="plain">${s.areas.map((a) => `<li><b>${esc(a.label)}</b> <small class="muted">recognised as: ${esc(a.words.slice(0, 6).join(', '))}${a.words.length > 6 ? '…' : ''}</small></li>`).join('')}</ul>
        <div class="row" style="margin-top:10px"><label class="grow">New area<input type="text" id="set-area" placeholder="e.g. Car park"></label><button class="btn small" data-sact="add-area">Add</button></div></div>
      <h2>Property system (PMS)</h2><div class="card"><p style="margin:0"><b>Not connected.</b> Cloudbeds and Mews connections are written as skeletons and tested only against fakes. Room status here comes from what the team says in the chat.</p></div>`;
  },
  people: () => {
    const s = S();
    return `<p class="muted">Your team does not sign in or install anything. Nudge recognises them by the name or number they use in the group.</p>
      <div class="table-wrap"><table class="plain-table"><thead><tr><th>Name</th><th>Department</th><th>Language</th><th>Shift</th><th>In use</th></tr></thead><tbody>
      ${s.staff.map((x) => `<tr><td><span class="row tight">${avatar(x.id, 24)}<span><b>${esc(x.name)}</b><br><small class="muted">${esc(x.phone)} (invented)</small></span></span></td><td>${esc(staffDept(x.department))}${x.lead ? ' <span class="badge">Lead</span>' : ''}</td><td>${esc(LANG_NAMES[x.lang] || x.lang || '')}</td><td>${esc(x.shift.start)}–${esc(x.shift.end)}</td><td><input type="checkbox" role="switch" data-staffon="${x.id}" ${x.active !== false ? 'checked' : ''} aria-label="${esc(x.name)} gets jobs"></td></tr>`).join('')}
      </tbody></table></div>
      <h2>Add someone</h2><div class="card form-grid">
        <label>Name<input type="text" id="np-name" placeholder="As shown in WhatsApp"></label>
        <label>Department<select id="np-dept">${Object.entries(DEPARTMENTS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label>
        <label>Language<select id="np-lang">${Object.entries(LANG_NAMES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label>Shift<select id="np-shift"><option value="07:00-15:00">07:00–15:00</option><option value="15:00-23:00">15:00–23:00</option><option value="23:00-07:00">23:00–07:00</option></select></label>
        <button class="btn small" data-sact="add-person">Add to the directory</button></div>`;
  },
  roles: () => {
    const s = S();
    const cc = s.policy.crossCover || {};
    const pairs = [['maintenance', 'front_desk'], ['maintenance', 'housekeeping'], ['housekeeping', 'front_desk'], ['kitchen', 'housekeeping']];
    return `<div class="card"><ul class="plain">${Object.entries(DEPARTMENTS).map(([k, v]) => { const m = s.staff.filter((x) => x.department === k); return `<li><b>${v.label}</b>: ${m.map((x) => esc(x.name)).join(', ') || 'nobody yet'}</li>`; }).join('')}</ul></div>
      <h2>Who may take over a job</h2><p class="muted">When someone in the chat says "I'll take it", Nudge hands the job over by itself only inside the job's own department. Anyone else is a suggestion you confirm. You can widen that here.</p>
      <div class="card stack-s">${pairs.map(([job, from]) => toggle(`data-cover="${job}|${from}"`, (cc[job] || []).includes(from), `${DEPARTMENTS[from].label} may take ${DEPARTMENTS[job].label.toLowerCase()} jobs`)).join('')}</div>`;
  },
  connections: () => {
    const s = S();
    s.chats = s.chats || [
      { id: 'team', name: 'Riverside staff chat', members: 8, read: true },
      { id: 'hk', name: 'Housekeeping', members: 5, read: true },
      { id: 'social', name: 'Staff social chat', members: 12, read: false },
    ];
    const w = ui.wa;
    let link;
    if (w.step === 'intro') link = `<label class="check"><input type="checkbox" id="wa-sure" ${w.sure ? 'checked' : ''}> <span>I manage this hotel, I have read the note above, and the team knows the work chat is read.</span></label>
      <button class="btn small" data-sact="wa-start" ${w.sure ? '' : 'disabled'} style="margin-top:10px">Show the code to scan</button>`;
    else if (w.step === 'qr') link = `<div class="qr-ph" role="img" aria-label="Example only">Example only<br><small>Your own code appears here in a real setup.</small></div>
      <ol><li>On the hotel phone open WhatsApp.</li><li>Settings, then Linked devices.</li><li>Link a device, and scan.</li></ol>
      <p class="muted small">Preview: no real WhatsApp is connected from this page and nothing leaves this device.</p><button class="btn small ghost" data-sact="wa-scan">Pretend I scanned it</button>`;
    else link = `<p><span class="badge clean">Linked (example)</span> Read-only. Sending is off: every message is a draft you approve and send yourself.</p><button class="btn small ghost" data-sact="wa-unlink">Unlink</button>`;
    return `${HONEST}
      <h2>The link</h2>
      ${s.connections.map((c) => { const [cls, label] = connState(c); return `<div class="card"><div class="spread"><div><b>${esc(c.label)}</b><br><small class="muted">Last heard ${c.lastSeen ? ago(c.lastSeen) : 'never'} · reads: ${esc(s.chats.filter((x) => x.read).map((x) => x.name).join(', ') || 'nothing')}</small></div><span class="badge ${cls}">${label}</span></div>
        <div class="row acts"><button class="btn small ghost" data-sact="conn-pause" data-id="${c.id}">${c.status === 'paused' ? 'Resume' : 'Pause'}</button><button class="btn small ghost" data-sact="conn-drop" data-id="${c.id}">${label.startsWith('Working') ? 'Demo: pretend it dropped' : 'Demo: bring it back'}</button></div></div>`; }).join('')}
      <h2>Chats Nudge may read</h2><p class="muted">Only work chats. Private chats are never read. Untick a chat and Nudge stops reading it.</p>
      <div class="card stack-s">${s.chats.map((c) => toggle(`data-chat="${c.id}"`, c.read, c.name, { hint: `${c.members} members (example)` })).join('')}</div>
      <h2>Ways to connect</h2>
      <div class="card"><h3>1. The Bridge, on a computer at the hotel</h3><p>A small program on an always-on office PC, mini PC or Raspberry Pi. The WhatsApp login stays in your building, encrypted; the Bridge only calls out to Turndown. No router settings.</p>
        <p class="muted small">Status: the program and its database side are built and tested. There is no one-click installer yet, and it has not been connected to a real WhatsApp number.</p>
        <div class="pairbox"><small>Example pairing code</small><b>${ui.netCode || '- - - - -'}</b><small>Real codes work once and expire in 10 minutes.</small></div>
        <div class="row acts"><button class="btn small" data-sact="net-code">Show an example code</button><a class="btn small ghost" href="install.html">Install steps</a></div></div>
      <div class="card"><h3>2. Link WhatsApp directly (like WhatsApp Web)</h3>${link}</div>
      <div class="card"><h3>3. A dedicated hotel phone</h3><p>A cheap Android phone that stays at the hotel with the real WhatsApp app signed in. A small Turndown app on it reads the chosen chats.</p><p class="muted small">Status: not built yet. The server side that would receive its reads is built and tested.</p></div>`;
  },
  backup: () => {
    const link = new URL('report.html', location.href).href;
    return `<p class="muted">For when WhatsApp is down, a phone is lost, or someone would rather not use the group. No login, any language.</p>
      <div class="card"><h3>Staff report link</h3><p class="break">${esc(link)}</p><div class="row"><a class="btn small" href="report.html">Open it</a><button class="btn small ghost" data-sact="copy-link">Copy link</button></div></div>
      <div class="card"><h3>QR sticker</h3><p>Print it for the staff room and the housekeeping cart. Scanning opens the report link.</p><a class="btn small" href="sticker.html">Open the printable sticker</a></div>
      <div class="card"><h3>Email and paper</h3><p>An email-in address is <b>not built yet</b>. Meanwhile paste emails, paper lists and call notes into <a href="#new/import">Import</a>.</p></div>`;
  },
  automation: () => {
    const p = S().policy;
    return `<p class="muted">Nudge handles routine work by itself and asks you about anything that leaves Turndown, anything conflicting, and safety. When you switch a row off, Nudge suggests that change instead and waits for you.</p>
      <div class="card stack-s"><h3>Automatic</h3>${AUTOMATION.filter((a) => !a.locked).map((a) => toggle(`data-auto="${a.key}"`, isAutomatic(p, a.key), a.label)).join('')}</div>
      <div class="card stack-s"><h3>${icon('lock')} Always asks you (cannot be switched off)</h3>${AUTOMATION.filter((a) => a.locked).map((a) => `<div class="locked-row">${icon('lock')}<span><b>${esc(a.label)}</b><br><small class="muted">Requires your approval</small></span></div>`).join('')}</div>`;
  },
  signoff: () => {
    const so = S().policy.signoff;
    return `<div class="card stack-s"><h3>Routine work</h3>
      <label class="check"><input type="radio" name="so-mode" value="routine_auto" ${so.mode === 'routine_auto' ? 'checked' : ''}> <span><b>Nudge signs off routine work</b> when the person doing it says it is done.</span></label>
      <label class="check"><input type="radio" name="so-mode" value="manager" ${so.mode === 'manager' ? 'checked' : ''}> <span><b>I sign off everything</b>. Completed jobs wait for me.</span></label></div>
      <div class="card"><h3>What counts as routine</h3><div class="chips">${Object.entries(CATEGORY_LABELS).filter(([k]) => !['room_status', 'other'].includes(k)).map(([k, l]) => `<label class="chip ${so.routineCategories.includes(k) ? 'on' : ''}"><input type="checkbox" class="sr" data-routine="${k}" ${so.routineCategories.includes(k) ? 'checked' : ''}>${esc(l)}</label>`).join('')}</div></div>
      <div class="card warn-card"><h3>${icon('shield')} Safety-critical repairs</h3><p style="margin:0">Gas, sparks and exposed wires, smoke and fire alarms, fire doors, lifts, balconies and railings, boilers, pool chemicals and similar always need a person to check and sign off. A photo is evidence, not proof a repair is safe. This cannot be switched off.</p></div>`;
  },
  approvals: () => {
    const p = S().policy;
    return `<div class="card"><h3>Always needs your approval</h3><ul class="plain"><li>Any message that leaves Turndown: to staff, guests or contractors. You approve the exact words, then send it yourself.</li><li>Deciding between conflicting updates ("fixed" then "still broken").</li><li>Signing off safety-critical repairs.</li></ul></div>
      <div class="card stack-s"><h3>How sure Nudge must be before it acts</h3>
        ${[[0.9, 'Careful', 'acts only when it is very sure, asks you more often'], [0.8, 'Balanced', 'the default'], [0.7, 'Relaxed', 'asks you less often']].map(([v, l, d]) => `<label class="check"><input type="radio" name="conf" value="${v}" ${p.confidence.act === v ? 'checked' : ''}> <span><b>${l}</b>: ${d}</span></label>`).join('')}
        <p class="muted small">Below this, an update is shown to you as uncertain instead of being applied. Nudge never guesses silently.</p></div>
      <div class="card"><label>Tell me when a job has nobody after<select id="unassigned-min">${[10, 15, 30, 60].map((m) => `<option value="${m}" ${p.unassignedMinutes === m ? 'selected' : ''}>${m} minutes</option>`).join('')}</select></label></div>`;
  },
  monitoring: () => {
    const s = S();
    const since = Date.now() - 24 * 3600e3;
    const by = {};
    for (const m of Object.values(s.messages)) if (new Date(m.at) > since) by[m.chat] = (by[m.chat] || 0) + 1;
    return `<p class="muted">If updates stop arriving, the Board says so at once. Jobs reported in the chat meanwhile appear when it is back; staff can use the report link.</p>
      ${s.connections.map((c) => { const [cls, label] = connState(c); return `<div class="card"><div class="spread"><b>${esc(c.label)}</b><span class="badge ${cls}">${label}</span></div><small class="muted">Last heard ${c.lastSeen ? ago(c.lastSeen) : 'never'}. Warns you after ${c.offlineMinutes || 10} minutes of silence from the link itself.</small></div>`; }).join('')}
      <h2>Messages in the last 24 hours</h2><div class="card"><ul class="plain">${Object.entries(by).map(([k, v]) => `<li><b>${esc(k)}</b>: ${v}</li>`).join('') || '<li>None.</li>'}</ul></div>`;
  },
  permissions: () => {
    const s = S();
    const owner = me();
    return `<div class="card"><p style="margin:0">Only the people below see this hotel. Staff in the group chat are <b>not</b> users: they never sign in and never see the record. One hotel never sees another's data.</p></div>
      <div class="table-wrap"><table class="plain-table"><thead><tr><th>Person</th><th>Access</th><th></th></tr></thead><tbody>
      ${s.users.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small class="muted">${esc(u.email)}</small></td><td>${u.role === 'owner' ? 'Owner' : `<select data-urole="${u.id}" aria-label="Access for ${esc(u.name)}">${Object.entries(APP_ROLES).filter(([k]) => k !== 'owner').map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>${u.role === 'supervisor' && u.departments?.length ? `<br><small class="muted">${u.departments.map(staffDept).join(', ')}</small>` : ''}`}</td><td>${u.role === 'owner' ? '' : `<button class="btn small ghost" data-sact="revoke" data-id="${u.id}">Remove</button>`}</td></tr>`).join('')}
      </tbody></table></div>
      <h2>Give someone access</h2><div class="card form-grid"><label>Name<input type="text" id="nu-name"></label><label>Google email<input type="text" id="nu-email" inputmode="email"></label>
        <label>Access<select id="nu-role">${Object.entries(APP_ROLES).filter(([k]) => k !== 'owner').map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label><button class="btn small" data-sact="grant">Give access</button>
        <p class="muted small">Demo: adds them to this list only. No invitation is sent.</p></div>
      <p class="muted small">Owner: ${esc(owner.name)}. Manager: manage and approve. Supervisor: manage their departments. View only: read the board.</p>`;
  },
  activity: () => {
    const s = S();
    const f = ui.actFilter;
    const list = [...s.audit].reverse().filter((e) => f === 'all' || (f === 'auto' ? e.auto : !e.auto)).slice(0, 150);
    return `<p class="muted">Every change, with who made it. Automatic changes are by Nudge; anything can be corrected or reopened from the ticket.</p>
      <div class="chips" role="group" aria-label="Filter">${[['all', 'Everything'], ['auto', 'Nudge, automatic'], ['people', 'People']].map(([k, l]) => `<button type="button" class="chip ${f === k ? 'on' : ''}" data-sact="actf" data-f="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</div>
      <ul class="history act">${list.map((e) => { const t = e.ticketId ? s.tickets.find((x) => x.id === e.ticketId) : null; return `<li><span class="when">${dayTime(e.at)}</span><div><b>${esc(e.action.replace(/_/g, ' '))}</b> · ${e.auto ? '<span class="badge auto">Nudge</span>' : esc(actorName(e.actor))}<br><small>${t ? `<button type="button" class="linkbtn" data-act="open-ticket" data-id="${t.id}">${esc(t.title)}</button>` : esc(e.detail)}</small></div></li>`; }).join('')}</ul>`;
  },
  subscription: () => {
    const n = ctx.hotel?.rooms || S().rooms.length;
    const plan = n <= 30 ? ['Inn', 79] : n <= 60 ? ['Hotel', 99] : ['House', 129];
    return `<div class="card"><h3>${plan[0]} plan: $${plan[1]} a month</h3><p>For ${n} rooms. Flat price per property, every staff member included, month to month.</p><p class="note info" style="margin:0">Billing is not built. Nothing is charged and no card is asked for in this preview.</p><a class="btn small ghost" href="index.html#pricing" style="margin-top:10px">See pricing</a></div>`;
  },
  support: () => `<div class="card"><p>Turndown is in preview. ${S().demo ? 'In the demo hotel the support line reads support@turndown.demo, a made-up address: nothing written there is read yet, because no domain has been chosen.' : 'There is no support address yet (no domain has been chosen).'}</p><ul class="plain"><li><a href="index.html">How Turndown works</a></li><li><a href="privacy.html">Privacy notice (draft)</a></li><li><a href="terms.html">Terms (draft)</a></li><li><a href="install.html">Bridge install steps</a></li></ul></div>`,
  account: () => {
    const u = signedInUser();
    const h = ctx.hotel;
    if (u && h) {
      return `<div class="card"><p>Signed in as <b>${esc(u.name)}</b> (${esc(u.email || '')}).</p><p>Your hotel: <b>${esc(h.name)}</b>${h.rooms ? `, ${h.rooms} room${h.rooms === 1 ? '' : 's'}` : ''}${h.tz ? `, ${esc(h.tz.replace(/_/g, ' '))} time` : ''}. ${h.role && h.role !== 'manager' ? `Your role: ${esc(h.role)}.` : 'You are its manager.'}</p><button class="btn small ghost" data-sact="signout">Sign out</button></div>
      <div class="card"><h3>Demo sample</h3><p>Until your staff chat is connected, the jobs, rooms and people on the board are the demo sample, kept on this device only. Nothing is ever sent.</p><button class="btn small ghost" data-sact="reset">Start the sample over</button></div>`;
    }
    return `<div class="card">${u ? `<p>Signed in as <b>${esc(u.name)}</b> (${esc(u.email || '')}). Your own hotel is not set up yet, so you are looking at the demo hotel.</p><div class="row"><button class="btn small" data-sact="firstrun">Set up my hotel</button><button class="btn small ghost" data-sact="signout">Sign out</button></div>` : `<p>You are looking at the demo hotel without signing in.</p><a class="btn small" href="signin.html">Continue with Google</a>`}</div>
      <div class="card"><h3>Demo hotel</h3><p>Invented people and messages, kept on this device only. Nothing is ever sent.</p><button class="btn small ghost" data-sact="reset">Start the demo over</button></div>`;
  },
};

export function settingsChange(e) {
  const el = e.target;
  const s = S();
  if (!s) return;
  const by = me().id;
  const audit = (action, detail) => s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: new Date().toISOString(), actor: by, auto: false, action, ticketId: null, messageId: null, detail });
  if (el.dataset.auto) { s.policy = setAutomation(s.policy, el.dataset.auto, el.checked); audit('setting_changed', `${el.dataset.auto}: ${el.checked ? 'automatic' : 'suggest only'}`); toast(el.checked ? 'Nudge does this by itself' : 'Nudge will suggest this and wait for you'); return commit(); }
  if (el.dataset.cover) {
    const [job, from] = el.dataset.cover.split('|');
    const cc = { ...(s.policy.crossCover || {}) };
    cc[job] = el.checked ? [...new Set([...(cc[job] || []), from])] : (cc[job] || []).filter((x) => x !== from);
    s.policy = { ...s.policy, crossCover: cc };
    audit('setting_changed', `cover ${from} -> ${job}: ${el.checked}`);
    return commit();
  }
  if (el.dataset.chat) { const c = s.chats.find((x) => x.id === el.dataset.chat); c.read = el.checked; audit('setting_changed', `${c.name}: ${el.checked ? 'read' : 'not read'}`); toast(el.checked ? `Nudge reads "${c.name}"` : `Nudge stops reading "${c.name}"`); return commit(); }
  if (el.dataset.staffon) { const x = s.staff.find((p) => p.id === el.dataset.staffon); x.active = el.checked; audit('setting_changed', `${x.name}: ${el.checked ? 'gets jobs' : 'no new jobs'}`); return commit(); }
  if (el.dataset.routine) {
    const so = s.policy.signoff;
    const cats = el.checked ? [...new Set([...so.routineCategories, el.dataset.routine])] : so.routineCategories.filter((x) => x !== el.dataset.routine);
    s.policy = { ...s.policy, signoff: { ...so, routineCategories: cats } };
    audit('setting_changed', 'routine sign-off: ' + cats.join(', '));
    return commit();
  }
  if (el.name === 'so-mode') { s.policy = { ...s.policy, signoff: { ...s.policy.signoff, mode: el.value } }; audit('setting_changed', 'sign-off: ' + el.value); return commit(); }
  if (el.name === 'conf') { s.policy = { ...s.policy, confidence: { ...s.policy.confidence, act: +el.value } }; audit('setting_changed', 'confidence ' + el.value); return commit(); }
  if (el.id === 'unassigned-min') { s.policy = { ...s.policy, unassignedMinutes: +el.value }; audit('setting_changed', 'unassigned after ' + el.value + ' min'); return commit(); }
  if (el.dataset.urole) { const u = s.users.find((x) => x.id === el.dataset.urole); s.users = grant(s.users, me(), { ...u, role: el.value }, s.hotelId); audit('access_changed', `${u.name}: ${el.value}`); toast('Access changed'); return commit(); }
  if (el.id === 'wa-sure') { ui.wa.sure = el.checked; return ctx.render(); }
}

export async function settingsClick(e) {
  const el = e.target.closest('[data-sact]');
  if (!el) return;
  const s = S();
  const by = me().id;
  const now = new Date();
  const audit = (action, detail) => s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: now.toISOString(), actor: by, auto: false, action, ticketId: null, messageId: null, detail });
  try {
    switch (el.dataset.sact) {
      case 'open': if (location.hash !== '#settings/' + el.dataset.k) history.replaceState(null, '', '#settings/' + el.dataset.k); return ctx.openSettingsDrawer(el.dataset.k);
      case 'save-name': s.name = $('#set-name').value.trim() || s.name; audit('setting_changed', 'hotel name'); toast('Saved'); return commit();
      case 'add-area': {
        const label = $('#set-area').value.trim();
        if (!label) return toast('Write the name of the area');
        const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        if (s.areas.some((a) => a.id === id)) return toast('Already there');
        s.areas = [...s.areas, { id, label, words: [label.toLowerCase()] }];
        audit('setting_changed', 'area added: ' + label);
        toast(`Added. Nudge now recognises "${label}" in messages.`);
        return commit();
      }
      case 'add-person': {
        const name = $('#np-name').value.trim();
        if (!name) return toast('Write their name as it shows in WhatsApp');
        const [start, end] = $('#np-shift').value.split('-');
        const id = 'p' + (++s.seq).toString(36);
        s.staff.push({ id, name, department: $('#np-dept').value, lang: $('#np-lang').value, shift: { start, end }, phone: '+16045550199', color: '#5f6f6a', active: true });
        audit('setting_changed', 'employee added: ' + name);
        toast(`${name} added. Nobody was messaged.`);
        return commit();
      }
      case 'conn-pause': {
        const c = s.connections.find((x) => x.id === el.dataset.id);
        c.status = c.status === 'paused' ? 'ok' : 'paused';
        if (c.status === 'ok') c.lastSeen = now.toISOString();
        audit('connection_' + (c.status === 'paused' ? 'paused' : 'resumed'), c.label);
        toast(c.status === 'paused' ? 'Paused: Nudge reads nothing from the chat until you resume' : 'Resumed');
        monitor(s, now);
        return commit();
      }
      case 'conn-drop': {
        const c = s.connections.find((x) => x.id === el.dataset.id);
        const working = c.status !== 'down' && (Date.now() - new Date(c.lastSeen)) / 60000 <= (c.offlineMinutes || 10);
        if (working) { c.lastSeen = new Date(now.getTime() - 25 * 60000).toISOString(); } else { c.status = 'ok'; c.lastSeen = now.toISOString(); }
        monitor(s, now);
        toast(working ? 'Demo: pretending the link went quiet. See the warning on the Board' : 'Back to normal');
        return commit();
      }
      case 'net-code': ui.netCode = Array.from(crypto.getRandomValues(new Uint8Array(5))).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase(); return ctx.render();
      case 'wa-start': ui.wa.step = 'qr'; return ctx.render();
      case 'wa-scan': ui.wa.step = 'linked'; return ctx.render();
      case 'wa-unlink': ui.wa = { step: 'intro', sure: false }; toast('Unlinked. The session is wiped.'); return ctx.render();
      case 'copy-link': { const l = new URL('report.html', location.href).href; try { await navigator.clipboard.writeText(l); toast('Link copied'); } catch { toast(l); } return; }
      case 'grant': {
        const name = $('#nu-name').value.trim(); const email = $('#nu-email').value.trim();
        if (!name || !/@/.test(email)) return toast('Add a name and their Google email');
        s.users = grant(s.users, me(), { id: 'u' + (++s.seq).toString(36), name, email, role: $('#nu-role').value }, s.hotelId);
        audit('access_granted', name);
        toast(`${name} can now see this hotel (demo: no invitation sent)`);
        return commit();
      }
      case 'revoke': { const u = s.users.find((x) => x.id === el.dataset.id); s.users = revoke(s.users, me(), el.dataset.id, s.hotelId); audit('access_removed', u?.name || ''); toast('Access removed'); return commit(); }
      case 'actf': ui.actFilter = el.dataset.f; return ctx.render();
      case 'signout': if (ctx.signOut) return ctx.signOut(); clearAuth(); toast('Signed out'); return ctx.render();
      case 'firstrun': return ctx.startFirstRun?.();
      case 'reset': ctx.S = store.reset(); toast('The demo hotel is back to the start'); return;
      case 'copy-invite': toast('Demo: there is no real staff chat, so there is no invite link to copy. A real hotel copies its own WhatsApp invite link here.'); return;
      case 'copy-email': try { await navigator.clipboard.writeText(s.chatEmail || ''); toast('Copied. Demo address: email-in is not built yet'); } catch { toast(s.chatEmail || ''); } return;
      case 'export-csv': {
        const rows = [['ticket', 'where', 'task', 'status', 'assigned to', 'created', 'completed']];
        for (const t of s.tickets) rows.push([t.no ? '#' + t.no : t.id, t.location ? (t.location.kind === 'room' ? 'Room ' + t.location.id : (s.areas.find((a) => a.id === t.location.id) || {}).label || t.location.id) : '', t.task || t.title, t.state, actorName(t.assignee), t.createdAt, t.doneAt || '']);
        const csv = rows.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = 'turndown-demo-tickets.csv';
        document.body.appendChild(a); a.click(); a.remove();
        audit('data_exported', 'tickets CSV');
        toast('Exported the demo tickets as CSV, on this device only');
        return commit();
      }
      default:
    }
  } catch (err) { toast(err.message); }
}


// ---------------------------------------------------------------- the Settings page: six cards and the Staff chat panel
export const SETTINGS_KEYS = ['hotel', 'staff', 'chat', 'rules', 'safety', 'billing'];
const lastReceived = (s) => { const m = Object.values(s.messages).sort((a, b) => b.at.localeCompare(a.at))[0]; if (!m) return 'Nothing yet'; const today = new Date().toDateString() === new Date(m.at).toDateString(); return `${today ? 'Today' : new Date(m.at).toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${hhmm(m.at)}`; };
export function chatStatus(s) {
  const c = s.connections[0] || {};
  return connectionStatus({ demo: !!s.demo, status: c.status, lastSeen: c.lastSeen, offlineMinutes: c.offlineMinutes, heartbeatAt: c.heartbeatAt, bridgeStatus: c.bridgeStatus });
}
const onOff = (on) => `<span class="pill ${on ? 'sage' : ''}">${on ? 'On' : 'Off'}</span>`;
function card(key, ic, title, desc, rows, btn = 'Edit') {
  return `<article class="card scard" data-card="${key}"><div class="head"><span class="ic">${icon(ic)}</span><div><h3>${esc(title)}</h3><p>${esc(desc)}</p></div></div>
    <div class="sum">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><span>${v}</span></div>`).join('')}</div>
    <div class="foot"><button class="btn small ghost" type="button" data-sact="open" data-k="${key}">${esc(btn)}</button></div></article>`;
}
export function viewSettings() {
  const s = S();
  const n = (d) => s.staff.filter((x) => x.department === d).length;
  const st = chatStatus(s);
  const c = s.connections[0] || {};
  const p = s.policy;
  const cards = [
    card('hotel', 'hotel', 'Hotel details & room list', 'Hotel info, contact details and rooms.', ctx.hotel ? [['Hotel', esc(ctx.hotel.name)], ['Rooms', ctx.hotel.rooms ? `${ctx.hotel.rooms} (sample list below)` : 'Not set'], ['Time zone', esc((ctx.hotel.tz || 'Not set').replace(/_/g, ' '))]] : [['Hotel', esc(s.name)], ['Rooms', esc(roomSummary(s, { short: true }))]]),
    card('staff', 'users', 'Staff & assignments', 'Add staff, roles, and room or area assignments.', [['Staff', `${s.staff.length} staff`], ['Roles', `${n('management')} manager, ${n('housekeeping')} housekeeping, ${n('maintenance')} maintenance, ${n('front_desk')} front desk`]]),
    card('chat', 'chat', 'Chat connection', 'The authorised WhatsApp chat for staff updates and reports.', [['Status', `<span class="pill ${st.tone === 'ok' ? 'sage' : st.tone === 'warn' ? 'peach' : 'bad'}" data-conn-status>${esc(st.label)}</span>`], ['Last received', esc(lastReceived(s))]]),
    card('rules', 'spark', 'Nudge rules', 'How Nudge understands, records and updates tickets.', [['Auto-create', onOff(isAutomatic(p, 'routine_tickets'))], ['Auto-match', onOff(isAutomatic(p, 'photo_matching') && isAutomatic(p, 'duplicates'))], ['Reminders', onOff(isAutomatic(p, 'overdue') && isAutomatic(p, 'followup_drafts'))], ['Approval required', `<span class="pill sage">${icon('lock')}On</span>`], ['Pause', onOff(c.status === 'paused')]]),
    card('safety', 'shield', 'Safety & audit', 'Access, permissions, activity log and data export.', [['Role-based access', `${s.users.length} people`], ['Audit log', `${s.audit.length} entries`], ['Export (CSV)', 'Ready']]),
    card('billing', 'card', 'Billing & help', 'Plan, usage, invoices and support.', [['Plan', s.demo ? 'Demo plan' : 'Not chosen'], ['Next bill date', s.demo ? `${nextBill()} (demo)` : 'None: billing is not built'], ['Help centre', '<a href="index.html#how">How it works</a>'], ['Contact support', s.demo ? 'support@turndown.demo' : 'Not set up yet']], 'Manage'),
  ];
  const report = new URL('report.html', location.href).href;
  const mail = `mailto:?subject=${encodeURIComponent(`Join the ${s.name} staff chat`)}&body=${encodeURIComponent(`Hello,\n\nPlease join our staff chat for job updates, photos and new issues.\n\nIf WhatsApp is not working, you can report a problem here without logging in:\n${report}\n`)}`;
  return `<div class="page-h"><div><h1>Settings</h1><p>Set up your hotel, team, chat, Nudge rules and access.</p></div></div>
    <div class="set-grid">
      <div class="cards6">${cards.join('')}</div>
      <aside class="card chatpanel" aria-label="Staff chat">
        <h2>${icon('chat')} Staff chat</h2>
        <p class="small" style="margin:0">The authorised staff chat where your team sends updates, photos and new issues to Turndown.</p>
        <div class="sec"><h3>Invite staff to the chat</h3><p class="small muted">Share the join link, or use the hotel QR as a fallback.</p>
          <div class="row"><button class="btn small" type="button" data-sact="copy-invite">${icon('link')} Copy invite link</button><a class="btn small ghost" href="${esc(mail)}">${icon('mail')} Email invite</a></div></div>
        <div class="sec"><h3>Hotel QR (fallback)</h3><div class="qrbox"><span class="qr"><img src="img/qr-report.svg" alt="QR code to the staff report page"></span><div><p class="small" style="margin:0 0 8px">Staff scan it to report a problem without WhatsApp. No app, no login.</p><a class="btn small ghost" href="img/qr-report.svg" download="turndown-hotel-qr.svg">${icon('download')} Download QR</a></div></div></div>
        <div class="sec health"><h3>Connection health</h3>
          <div><span>Status</span><span class="row tight"><i class="dot ${st.tone === 'ok' ? '' : st.tone === 'warn' ? 'warn' : 'bad'}"></i><b>${esc(s.demo ? st.label.replace(/ \(demo\)$/, '') : st.label)}</b>${s.demo ? '<span class="pill demo">Demo</span>' : ''}</span></div>
          <div><span>Last received</span><span>${esc(lastReceived(s))}</span></div>
          <div><span>Incoming source</span><span>Staff chat (authorised WhatsApp)</span></div>
</div>
        <div class="sec"><h3>Backup options</h3>
          <div class="copyrow"><span class="small" style="font-weight:600">Email</span><code>${esc(s.chatEmail || 'not set')}</code><button class="btn small ghost" data-sact="copy-email">${icon('copy')} Copy</button></div>
          <div class="copyrow"><span class="small" style="font-weight:600">Hotel QR</span><code>report.html</code><a class="btn small ghost" href="img/qr-report.svg" download="turndown-hotel-qr.svg">${icon('download')} Download</a></div></div>
      </aside>
    </div>`;
}

const DRAWERS = {
  hotel: ['Hotel details & room list', () => PAGES.hotel()],
  staff: ['Staff & assignments', () => PAGES.people() + '<h2 style="margin-top:22px">Teams and who may take over</h2>' + PAGES.roles()],
  chat: ['Chat connection', () => {
    const st = chatStatus(S());
    return `<div class="card flat"><div class="spread"><b>Status</b><span class="pill ${st.tone === 'ok' ? 'sage' : st.tone === 'warn' ? 'peach' : 'bad'}">${esc(st.label)}</span></div><p class="muted small" style="margin:8px 0 0">${S().demo ? 'This is the demo hotel, so the status is labelled demo. ' : ''}A real hotel's status comes only from its Bridge heartbeat: it says Connected only when the Bridge has reported in within the last 3 minutes and WhatsApp is linked.</p></div>`
      + PAGES.connections()
      + `<h2>Test with a throwaway number</h2><div class="card flat"><p style="margin:0">Before any real hotel, the Bridge must be tested on a spare WhatsApp number that nobody depends on. <b>Not done yet</b>: it needs that number. Nothing on this page links a real WhatsApp.</p></div>`
      + '<h2>Monitoring</h2>' + PAGES.monitoring() + '<h2>Backups that work without WhatsApp</h2>' + PAGES.backup();
  }],
  rules: ['Nudge rules', () => PAGES.automation() + '<h2 style="margin-top:22px">Sign-off rules</h2>' + PAGES.signoff() + '<h2 style="margin-top:22px">When Nudge asks you</h2>' + PAGES.approvals()],
  safety: ['Safety & audit', () => `<div class="card flat"><div class="spread"><div><b>Export (CSV)</b><br><small class="muted">Every ticket in this demo, downloaded on this device.</small></div><button class="btn small" data-sact="export-csv">${icon('download')} Export</button></div></div>` + '<h2 style="margin-top:18px">Who can see this hotel</h2>' + PAGES.permissions() + '<h2 style="margin-top:22px">Activity log</h2>' + PAGES.activity()],
  billing: ['Billing & help', () => PAGES.subscription() + '<h2 style="margin-top:18px">Help</h2>' + PAGES.support() + '<h2 style="margin-top:18px">Account and demo</h2>' + PAGES.account()],
};
export function settingsDrawer(key) {
  const d = DRAWERS[key];
  if (!d) return '';
  return `<p class="eyebrow">Settings</p><h1 style="font-size:1.5rem">${esc(d[0])}</h1><div class="drawer-body" data-drawer="${key}">${d[1]()}</div>`;
}
