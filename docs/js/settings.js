// settings.js: the Settings page. Everything a manager configures, in one place.
import { icon } from './icons.js';
import { ctx, esc, $, ago, dayTime, me, signedInUser, actorName, avatar, toast, DEPARTMENTS, CATEGORY_LABELS, LANG_NAMES } from './shell.js';
import * as store from './store.js';
import { AUTOMATION, isAutomatic, setAutomation } from '../core/policy.js';
import { APP_ROLES, grant, revoke } from '../core/access.js';
import { monitor } from '../core/monitor.js';
import { openAttention } from '../core/conversation.js';

const S = () => ctx.S;
const ui = ctx.ui;
ui.wa = ui.wa || { step: 'intro', sure: false };
ui.actFilter = ui.actFilter || 'all';
const commit = () => store.save();

const SECTIONS = [
  ['hotel', 'Hotel and rooms', 'rooms', 'Name, rooms, common areas'],
  ['people', 'Employee directory', 'user', 'Who is in the group chat'],
  ['roles', 'Roles and departments', 'key', 'Teams, and who may take over whose jobs'],
  ['connections', 'Group-chat connections', 'chat', 'WhatsApp via the Bridge or a hotel phone, chats Nudge may read'],
  ['backup', 'Staff report link and QR sticker', 'qr', 'Backups that work without WhatsApp'],
  ['automation', 'Nudge automation', 'spark', 'What Nudge does by itself, what waits for you'],
  ['signoff', 'Ticket sign-off rules', 'shield', 'Routine work, safety-critical repairs'],
  ['approvals', 'Approval requirements', 'check', 'When Nudge asks instead of acting'],
  ['monitoring', 'Channel monitoring', 'wifi', 'Is the chat still coming through?'],
  ['permissions', 'Data permissions', 'lock', 'Who can see and manage this hotel'],
  ['activity', 'Activity history', 'clock', 'Every change, automatic or by a person'],
  ['import', 'Import a chat or list', 'share', 'Exported chats, paper lists, emails, call notes'],
  ['subscription', 'Subscription', 'tickets', 'Plan and billing'],
  ['support', 'Support', 'bell', 'Help and contact'],
  ['account', 'Account and demo', 'logout', 'Sign in, sign out, start the demo over'],
];

export function viewSettings(sub) {
  if (sub === 'import') { location.hash = '#create/import'; return ''; }
  const sec = SECTIONS.find((x) => x[0] === sub);
  if (!sec) {
    return `<div class="page-h"><div><h1>Settings</h1><p class="muted">${esc(S().name)}. Only the manager and people you authorise see this.</p></div></div>
      <nav class="menu" aria-label="Settings">${SECTIONS.map(([k, l, ic, d]) => `<a href="${k === 'import' ? '#create/import' : '#settings/' + k}">${icon(ic)}<div><b>${esc(l)}</b><span>${esc(d)}</span></div>${icon('chev', 'i chev')}</a>`).join('')}</nav>`;
  }
  return `<a class="back" href="#settings">${icon('back')} Settings</a><h1>${esc(sec[1])}</h1>${PAGES[sub]()}`;
}

const staffDept = (d) => DEPARTMENTS[d]?.label || d;
const toggle = (attr, on, label, { disabled = false, hint = '' } = {}) => `<label class="switch"><input type="checkbox" role="switch" ${attr} ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span><b>${esc(label)}</b>${hint ? `<br><small class="muted">${hint}</small>` : ''}</span></label>`;

const HONEST = `<div class="card warn-card"><h3>${icon('alert')} How the chat is connected, plainly</h3><ul class="plain">
  <li>Turndown reads your team's WhatsApp group through a <b>linked device</b> (the Bridge, a small program on a computer at your hotel) or a <b>dedicated hotel phone</b>. This is not WhatsApp's official business connection.</li>
  <li><b>WhatsApp may not allow it.</b> It can limit or ban a number it does not like. Use a dedicated hotel number, never a personal one.</li>
  <li>Turndown never assumes it can read every group: only the chats you tick below, and only while the link works. If WhatsApp ends the link, Nudge stops reading and tells you on the Live Board.</li>
  <li>Your team must be told that the work chat is read by Turndown.</li>
  <li>If WhatsApp ever stops working, the backups still do: the <a href="#settings/backup">report link and QR sticker</a>, <a href="#create/import">importing an exported chat, list or email</a>, and <a href="#create">typing a ticket yourself</a>.</li></ul></div>`;

function connState(c) {
  const quiet = c.lastSeen ? (Date.now() - new Date(c.lastSeen)) / 60000 : Infinity;
  if (c.status === 'paused') return ['high', 'Paused'];
  if (c.status === 'down' || quiet > (c.offlineMinutes || 10)) return ['urgent', 'Not coming through'];
  return ['clean', 'Working'];
}

const PAGES = {
  hotel: () => {
    const s = S();
    const floors = [...new Set(s.rooms.map((r) => r.floor))];
    return `<div class="card"><label>Hotel name<input type="text" id="set-name" value="${esc(s.name)}"></label><button class="btn small" data-sact="save-name" style="margin-top:10px">Save</button></div>
      <h2>Rooms</h2><div class="card"><p style="margin:0">${s.rooms.length} rooms on ${floors.length} floors (${floors.map((f) => `floor ${f}: ${s.rooms.filter((r) => r.floor === f).map((r) => r.number)[0]}–${s.rooms.filter((r) => r.floor === f).slice(-1)[0].number}`).join(', ')}).</p><p class="muted small" style="margin:8px 0 0">In a real hotel you add rooms once when you sign up. Room numbers are how Nudge knows where a job is.</p></div>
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
      { id: 'team', name: 'Harbour Inn team', members: 14, read: true },
      { id: 'hk', name: 'Housekeeping', members: 6, read: true },
      { id: 'social', name: 'Staff social chat', members: 22, read: false },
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
      <h2>Connected now</h2>
      ${s.connections.map((c) => { const [cls, label] = connState(c); return `<div class="card"><div class="spread"><div><b>${esc(c.label)}</b><br><small class="muted">Last heard ${c.lastSeen ? ago(c.lastSeen) : 'never'} · reads: ${esc(s.chats.filter((x) => x.read).map((x) => x.name).join(', ') || 'nothing')}</small></div><span class="badge ${cls}">${label}</span></div>
        <div class="row acts"><button class="btn small ghost" data-sact="conn-pause" data-id="${c.id}">${c.status === 'paused' ? 'Resume' : 'Pause'}</button><button class="btn small ghost" data-sact="conn-drop" data-id="${c.id}">${label === 'Working' ? 'Demo: pretend it dropped' : 'Demo: bring it back'}</button></div></div>`; }).join('')}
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
      <div class="card"><h3>Email and paper</h3><p>An email-in address is <b>not built yet</b>. Meanwhile paste emails, paper lists and call notes into <a href="#create/import">Import</a>.</p></div>`;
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
    return `<p class="muted">If updates stop arriving, the Live Board says so at once. Jobs reported in the chat meanwhile appear when it is back; staff can use the report link.</p>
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
    const n = S().rooms.length;
    const plan = n <= 30 ? ['Inn', 79] : n <= 60 ? ['Hotel', 99] : ['House', 129];
    return `<div class="card"><h3>${plan[0]} plan: $${plan[1]} a month</h3><p>For ${n} rooms. Flat price per property, every staff member included, month to month.</p><p class="note info" style="margin:0">Billing is not built. Nothing is charged and no card is asked for in this preview.</p><a class="btn small ghost" href="index.html#pricing" style="margin-top:10px">See pricing</a></div>`;
  },
  support: () => `<div class="card"><p>Turndown is in preview. There is no support address yet (no domain has been chosen), so this page does not offer a form that would go nowhere.</p><ul class="plain"><li><a href="index.html">How Turndown works</a></li><li><a href="privacy.html">Privacy notice (draft)</a></li><li><a href="terms.html">Terms (draft)</a></li><li><a href="install.html">Bridge install steps</a></li></ul></div>`,
  account: () => {
    const u = signedInUser();
    return `<div class="card">${u ? `<p>Signed in as <b>${esc(u.name)}</b> (${esc(u.email || '')}). Your own hotel is not set up yet, so you are looking at the demo hotel.</p><button class="btn small ghost" data-sact="signout">Sign out</button>` : `<p>You are looking at the demo hotel without signing in.</p><a class="btn small" href="signin.html">Continue with Google</a>`}</div>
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
        toast(working ? 'Pretending the link went quiet: see the warning on the Live Board' : 'Back to normal');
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
      case 'signout': sessionStorage.removeItem('turndown-user'); toast('Signed out'); return ctx.render();
      case 'reset': ctx.S = store.reset(); toast('The demo hotel is back to the start'); return;
      default:
    }
  } catch (err) { toast(err.message); }
}

export const attentionCount = () => openAttention(S()).length;
