// settings.js: the Settings page. Everything an owner or manager configures, in one place.
// The demo hotel changes its record in this browser (labelled demo). A real hotel changes its own database: settings,
// staff, rooms and areas through apply_changes (js/data.js); access through set_access; the WhatsApp Bridge through
// bridge_create_pairing / network_bridges / bridge_control; the report link through my_report_link.
// Supervisors and view-only people see only their account and help: settings are the owner's and managers'.
import { icon } from './icons.js?v=24';
import { ctx, esc, $, ago, hhmm, me, managesHotel, signedInUser, actorName, avatar, toast, bridgeStatus, bridgeSends, DEPARTMENTS, CATEGORY_LABELS, LANG_NAMES, toldBy, chosenChats, bridgeReads, READS, chatsRead } from './shell.js?v=24';
import { roomSummary, roomFloors, floorName, floorOf, floorIsDerived } from './rooms.js?v=24';
import * as data from './data.js?v=24';
import { clearAuth } from './session.js?v=24';
import { rpc, select } from './hotel.js?v=24';
import { qrSvg } from './qr.js?v=24';
import { sameDay, shortDate, zoneLabel } from './time.js?v=24';
import { AUTOMATION, isAutomatic, setAutomation, ASSIGN_MODES, assignModeFor } from '../core/policy.js?v=24';
import { CLAIM_LANGS } from '../core/claimtext.js?v=24';
import { APP_ROLES, grant, revoke } from '../core/access.js?v=24';
import { monitor } from '../core/monitor.js?v=24';
import { connectionStatus } from '../core/channels.js?v=24';
import { archiveStaff, restoreStaff, openJobsOf, staffGroup, chatLangs, STAFF_GROUP } from '../core/conversation.js?v=24';
import { COMMON_AREAS } from '../core/locations.js?v=24';
import { planSection, planCardRows, planClick, loadPlan } from './plan.js?v=24';

const S = () => ctx.S;
const ui = ctx.ui;
ui.actFilter = ui.actFilter || 'all';
const real = () => !!ctx.S && !ctx.S.demo;
const act = (label, fn) => data.act(label, fn);
const pushAudit = (s, by, action, detail, at = new Date()) => s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: new Date(at).toISOString(), actor: by, auto: false, action, ticketId: null, messageId: null, detail });

const staffDept = (d) => DEPARTMENTS[d]?.label || d;
// The chat links (the demo's invented Bridge); the staff group entry (pack 23) is where posts go, not a link.
const links = (s) => (s.connections || []).filter((c) => c.kind !== 'group');
// Pack 22: people removed from the team (archivedAt) leave every list; their history stays.
const onTeam = (s) => s.staff.filter((x) => !x.archivedAt);
const archiveReady = () => !real() || !!S().features?.archive;
function staffRemoveBox(s, x) {
  const open = openJobsOf(s, x.id);
  const keep = (w) => `<button class="btn small ghost" type="button" data-sact="staff-remove-ask" data-id="${x.id}">${w}</button>`;
  let body;
  if (!archiveReady()) body = `<p class="small" id="srm-p-${x.id}" data-remove-off>Removing is not switched on for your hotel's database yet (an update for this version has not been applied). Nothing was changed. You can switch off "In use" so ${esc(x.name.split(' ')[0])} gets no new jobs.</p><div class="row">${keep('OK')}</div>`;
  else if (open) body = `<p class="small" id="srm-p-${x.id}">${esc(x.name)} has ${open} open job${open === 1 ? '' : 's'}: reassign ${open === 1 ? 'it' : 'them'} on the Board first. Nothing was changed.</p><div class="row">${keep('OK')}</div>`;
  else body = `<p class="small" id="srm-p-${x.id}"><b>Removed from lists; history kept.</b> ${esc(x.name)} leaves the staff list and the pickers and gets no jobs. Their name stays on past jobs and in the activity log, under your name. Nobody is told: nothing is sent. You can put them back later.</p>
      <div class="row"><button class="btn small danger" type="button" data-sact="staff-remove" data-id="${x.id}">Remove from the team</button>${keep('Keep them')}</div>`;
  return `<div class="card flat fix confirm-box" role="alertdialog" aria-modal="false" aria-labelledby="srm-h-${x.id}" aria-describedby="srm-p-${x.id}" style="grid-column:1/-1"><h3 id="srm-h-${x.id}">Remove ${esc(x.name)} from the team?</h3>${body}</div>`;
}
const toggle = (attr, on, label, { disabled = false, hint = '' } = {}) => `<label class="switch"><input type="checkbox" role="switch" ${attr} ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span><b>${esc(label)}</b>${hint ? `<br><small class="muted">${hint}</small>` : ''}</span></label>`;
const tone = (st) => (st.tone === 'ok' ? 'sage' : st.tone === 'warn' ? 'peach' : 'bad');

// The report link: the demo's own page, or this hotel's link with its secret (my_report_link, owners and managers).
function reportLink() {
  if (!real()) return new URL('report.html', location.href).href;
  return ctx.reportToken ? new URL(`report.html?h=${encodeURIComponent(ctx.reportToken)}`, location.href).href : null;
}
// The sign-in page, for someone the owner or a manager gave access to (Safety & audit, Give access): after Google
// sign-in, accept_invites turns the invitation for their email into membership and the hotel opens.
function signinLink() {
  const u = new URL('signin.html', location.href);
  u.searchParams.set('f', 'invite');
  if (real() && S().name) u.searchParams.set('hotel', S().name);
  return u.href;
}
const signinLinkBox = () => `<p class="small copy-src" style="margin:8px 0 0"><span data-copy-text>${esc(signinLink())}</span></p><div class="row" style="margin-top:6px"><button class="btn small ghost" type="button" data-sact="copy-signin">${icon('link')} Copy sign-in link</button></div>`;
const stickerHref = () => (real() ? `sticker.html?h=${encodeURIComponent(ctx.reportToken || '')}` : 'sticker.html');
async function loadReportToken() {
  if (!real() || ctx.reportToken || ctx.reportTokenAsked) return;
  ctx.reportTokenAsked = true;
  try { ctx.reportToken = await rpc('my_report_link', { pid: S().hotelId }, await ctx.hotelDeps()); } catch (e) { ctx.reportTokenError = e.message; }
  ctx.render();
}
async function loadInvites() {
  if (!real() || !managesHotel() || ctx.invitesLoading) return;
  ctx.invitesLoading = true;
  try { ctx.invites = await select(`member_invites?select=email,role,departments,created_at&property_id=eq.${S().hotelId}&order=created_at.desc`, await ctx.hotelDeps()); ctx.invitesError = null; } catch (e) { ctx.invites = null; ctx.invitesError = e.message; }
  ctx.invitesLoading = false;
  ctx.render();
}

const HONEST = `<div class="card warn-card"><h3>${icon('alert')} How the chat is connected, plainly</h3><ul class="plain">
  <li>Turndown reads your team's WhatsApp group through a <b>linked device</b>: the Bridge, a small program on a computer at your hotel. This is not WhatsApp's official business connection.</li>
  <li><b>WhatsApp may not allow it.</b> It can limit or ban a number it does not like. Use a dedicated hotel number, never a personal one.</li>
  <li>Turndown never assumes it can read every group: only the work chats chosen when the Bridge is set up, and only while the link works. If WhatsApp ends the link, Nudge stops reading and tells you on the Board.</li>
  <li>Your team must be told that the work chat is read by Turndown.</li>
  <li>If WhatsApp ever stops working, the backups still do: the report link and hotel QR (below and in the Staff chat panel), <a href="#new/import">importing an exported chat, list or email</a>, and <a href="#new">creating a ticket yourself</a>.</li></ul></div>`;

function connState(c) {
  const quiet = c.lastSeen ? (Date.now() - new Date(c.lastSeen)) / 60000 : Infinity;
  if (c.status === 'paused') return ['high', 'Paused'];
  if (c.status === 'down' || quiet > (c.offlineMinutes || 10)) return ['urgent', 'Not coming through'];
  return ['clean', 'Working (demo)'];
}

// Room numbers as people write them: "101-110, 112, Garden Suite". Commas, semicolons and new lines separate; a
// range is two whole numbers.
export function parseRoomList(text) {
  const out = [];
  for (const raw of String(text || '').split(/[,;\n]+/)) {
    const x = raw.trim().replace(/^room\s+/i, '');
    if (!x) continue;
    const m = /^(\d{1,5})\s*(?:-|to|–)\s*(\d{1,5})$/i.exec(x);
    if (m) {
      const [a, b] = [+m[1], +m[2]];
      if (b < a || b - a > 299) throw new Error(`"${x}": a range goes up, at most 300 rooms`);
      for (let i = a; i <= b; i++) out.push(String(i));
    } else if (/^[A-Za-z0-9][A-Za-z0-9 -]{0,11}$/.test(x)) out.push(x);
    else throw new Error(`"${x}" is not a room number`);
  }
  return [...new Set(out)];
}

const PAGES = {
  hotel: () => {
    const s = S();
    const floors = roomFloors(s);
    const unfloored = s.rooms.filter((r) => floorOf(r) == null);
    const missingAreas = COMMON_AREAS.filter((c) => !s.areas.some((a) => a.id === c.id));
    return `<div class="card"><label>Hotel name<input type="text" id="set-name" maxlength="80" value="${esc(s.name)}"></label><button class="btn small" data-sact="save-name" style="margin-top:10px">Save</button>
        ${real() ? `<p class="muted small" style="margin:8px 0 0">Time zone: <b>${esc(zoneLabel() || 'not set')}</b> (chosen when the hotel was created; every time in Turndown is shown in it). Changing it is not available in the app yet.</p>` : ''}</div>
      <h2>Rooms</h2><div class="card"><p style="margin:0"><b>${esc(roomSummary(s))}.</b></p><ul class="plain" style="margin:8px 0 0">${floors.map((f) => `<li><b>${floorName(f)}:</b> ${s.rooms.filter((r) => floorOf(r) === f).map((r) => esc(r.number)).join(', ')}</li>`).join('')}${unfloored.length ? `<li><b>Other rooms (no floor yet):</b> ${unfloored.map((r) => esc(r.number)).join(', ')}</li>` : ''}</ul>
        ${s.rooms.some(floorIsDerived) ? '<p class="muted small" style="margin:8px 0 0">Where no floor is set, it comes from the room number: 307 is on floor 3, 1205 on floor 12, rooms 1 to 99 on floor 1. Set a floor below (or on the room\'s own panel) to change it, for example to put 31 to 36 on floor 3.</p>' : ''}
        <p class="small" style="margin:8px 0 0">The Rooms page draws exactly this list. The board and the staff chat use the room number.</p>
        <div class="form-grid" style="margin-top:12px"><label>Room numbers<input type="text" id="rm-list" placeholder="e.g. 101-110, 112, Garden Suite" autocomplete="off"></label><label>Floor<input type="number" id="rm-floor" inputmode="numeric" min="0" max="200" placeholder="0 = ground"></label></div>
        <div class="row" style="margin-top:10px"><button class="btn small" type="button" data-sact="rooms-add">Add these rooms</button><button class="btn small ghost" type="button" data-sact="rooms-floor">Put them on this floor</button><button class="btn small ghost" type="button" data-sact="rooms-remove">Remove them</button></div>
        <p class="muted small" style="margin:8px 0 0">Ranges like 101-110 work. A room with open jobs cannot be removed.</p></div>
      <h2>Common areas</h2><div class="card">${s.areas.length ? `<ul class="plain">${s.areas.map((a) => `<li><b>${esc(a.label)}</b> <small class="muted">recognised as: ${esc(a.words.slice(0, 6).join(', '))}${a.words.length > 6 ? '…' : ''}</small></li>`).join('')}</ul>` : '<p class="muted" style="margin:0 0 8px">None yet. Messages about a lobby, pool or kitchen are recognised only once the area is here.</p>'}
        <div class="row" style="margin-top:10px"><label class="grow">New area<input type="text" id="set-area" placeholder="e.g. Car park"></label><button class="btn small" data-sact="add-area">Add</button></div>
        ${missingAreas.length ? `<button class="btn small ghost" type="button" data-sact="areas-usual" style="margin-top:10px">Add the usual areas (${missingAreas.map((c) => c.label).join(', ')})</button>` : ''}
        <p class="muted small" style="margin:8px 0 0">Removing an area is not available yet.</p></div>
      <h2>Property system (PMS)</h2><div class="card"><p style="margin:0"><span class="pill soon">Coming soon</span> Connecting Cloudbeds, Mews or another property system. Until then, room status here comes from what the team says in the chat and from you.</p></div>`;
  },
  people: () => {
    const s = S();
    const editing = ui.staffEdit ? s.staff.find((x) => x.id === ui.staffEdit) : null;
    const shifts = ['07:00-15:00', '15:00-23:00', '23:00-07:00', '00:00-24:00'];
    const cur = editing?.shift?.start ? `${editing.shift.start}-${editing.shift.end}` : '07:00-15:00';
    if (!shifts.includes(cur)) shifts.push(cur);
    const shiftWord = (v) => (v === '00:00-24:00' ? 'All day' : v.replace('-', '–'));
    const team = onTeam(s);
    const gone = s.staff.filter((x) => x.archivedAt);
    return `<p class="muted">Your team does not sign in or install anything. Nudge recognises them by the name (or number) they use in the group.</p>
      ${team.length ? `<div class="table-wrap"><table class="plain-table"><thead><tr><th>Name</th><th>Department</th><th>Language</th><th>Shift</th><th>In use</th><th></th></tr></thead><tbody>
      ${team.map((x) => `<tr><td><span class="row tight">${avatar(x.id, 24)}<span><b>${esc(x.name)}</b><br><small class="muted">${x.phone ? `${esc(x.phone)}${x.invented ? ' (invented)' : ''}` : 'no number'}</small></span></span></td><td>${esc(staffDept(x.department))}${x.lead ? ' <span class="badge">Lead</span>' : ''}</td><td>${esc(LANG_NAMES[x.lang] || x.lang || '')}</td><td>${x.shift?.start ? `${esc(x.shift.start)}–${esc(x.shift.end)}` : '<span class="muted">not set</span>'}</td><td><input type="checkbox" role="switch" data-staffon="${x.id}" ${x.active !== false ? 'checked' : ''} aria-label="${esc(x.name)} gets jobs"></td><td><button class="btn small ghost" type="button" data-sact="staff-edit" data-id="${x.id}" aria-label="Edit ${esc(x.name)}">Edit</button></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="card"><p style="margin:0">Nobody yet. Add the people in your staff chat: Nudge then knows who reported a job and who can take it.</p></div>`}
      <h2 id="np-h">${editing ? `Edit ${esc(editing.name)}` : 'Add someone'}</h2><div class="card form-grid">
        <label>Name<input type="text" id="np-name" maxlength="80" placeholder="As shown in WhatsApp" value="${esc(editing?.name || '')}"></label>
        <label>Department<select id="np-dept">${Object.entries(DEPARTMENTS).map(([k, v]) => `<option value="${k}" ${editing?.department === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
        <label>Language<select id="np-lang">${Object.entries(LANG_NAMES).map(([k, v]) => `<option value="${k}" ${editing?.lang === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>WhatsApp number<input type="tel" id="np-phone" inputmode="tel" placeholder="+44 7700 900123" autocomplete="off" value="${esc(editing?.phone || '')}"></label>
        <label>Shift<select id="np-shift">${shifts.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${shiftWord(v)}</option>`).join('')}</select></label>
        <div class="row"><button class="btn small" data-sact="add-person">${editing ? 'Save changes' : 'Add to the directory'}</button>${editing ? '<button class="btn small ghost" type="button" data-sact="staff-edit-cancel">Cancel</button>' : ''}</div>
        ${editing && ui.staffRemoveAsk !== editing.id ? `<button type="button" class="linkbtn small" style="grid-column:1/-1;justify-self:start" data-sact="staff-remove-ask" data-id="${editing.id}">Remove ${esc(editing.name)} from the team…</button>` : ''}
        ${editing && ui.staffRemoveAsk === editing.id ? staffRemoveBox(s, editing) : ''}</div>
      ${gone.length ? `<details class="card removed-staff" style="margin-top:14px"><summary><b>Removed from the team (${gone.length})</b></summary><p class="muted small" style="margin:8px 0 0">They get no jobs and are not on any list. Their name stays on past jobs and in the activity log.</p><ul class="plain removed-list">${gone.map((x) => `<li><span>${esc(x.name)} <small class="muted">${esc(staffDept(x.department))}, removed ${esc(shortDate(x.archivedAt))}</small></span><button class="btn small ghost" type="button" data-sact="staff-restore" data-id="${x.id}">Put back</button></li>`).join('')}</ul></details>` : ''}`;
  },
  roles: () => {
    const s = S();
    const cc = s.policy.crossCover || {};
    const pairs = [['maintenance', 'front_desk'], ['maintenance', 'housekeeping'], ['housekeeping', 'front_desk'], ['kitchen', 'housekeeping']];
    return `<div class="card"><ul class="plain">${Object.entries(DEPARTMENTS).map(([k, v]) => { const m = onTeam(s).filter((x) => x.department === k); return `<li><b>${v.label}</b>: ${m.map((x) => esc(x.name)).join(', ') || 'nobody yet'}</li>`; }).join('')}</ul></div>
      <h2>Who may take over a job</h2><p class="muted">When someone in the chat says "I'll take it", Nudge hands the job over by itself only inside the job's own department. Anyone else is a suggestion you confirm. You can widen that here.</p>
      <div class="card stack-s">${pairs.map(([job, from]) => toggle(`data-cover="${job}|${from}"`, (cc[job] || []).includes(from), `${DEPARTMENTS[from].label} may take ${DEPARTMENTS[job].label.toLowerCase()} jobs`)).join('')}</div>`;
  },
  connections: () => (real() ? bridgeCards() : demoConnections()) + groupCard() + inviteCard() + `
      <h2>Ways to connect</h2>
      <div class="card"><h3>The Bridge, on a computer at the hotel</h3><p>A small program on an always-on office PC, mini PC or Raspberry Pi. The WhatsApp login stays in your building, encrypted; the Bridge only calls out to Turndown. No router settings. It also chooses which work chats Nudge may read: private chats are never read.</p>
        <p class="muted small">Status: the program, its database side and pairing from this page are built and tested on a test database. A one-click installer and a test on a real WhatsApp number are not done yet.</p>
        <div class="row acts"><a class="btn small ghost" href="install.html">Install steps</a></div></div>
      <div class="card"><h3>Linking WhatsApp directly from this page, or a dedicated hotel phone</h3><p><span class="pill soon">Coming soon</span> Neither is available yet. The Bridge above is the way in.</p></div>`,
  backup: () => {
    const link = reportLink();
    if (real() && !link) loadReportToken();
    return `<p class="muted">For when WhatsApp is down, a phone is lost, or someone would rather not use the group. No login, any language.</p>
      <div class="card"><h3>Staff report link</h3>${link ? `<p class="break">${esc(link)}</p><div class="row"><a class="btn small" href="${esc(link)}" target="_blank" rel="noopener">Open it</a><button class="btn small ghost" data-sact="copy-link">Copy link</button></div>
        <p class="muted small" style="margin:8px 0 0">${real() ? 'This link is your hotel\'s own: a report sent from it reaches this board. Keep it to your staff: anyone with it can report a problem (30 reports per 10 minutes at most).' : 'Demo: reports from this page stay in the browser they were written in.'}</p>` : `<p class="muted">${ctx.reportTokenError ? `The link could not be read (${esc(ctx.reportTokenError)}).` : 'Reading your hotel\'s link…'}</p>`}</div>
      <div class="card"><h3>QR sticker</h3><p>Print it for the staff room and the housekeeping cart. Scanning opens the report link.</p>${link ? `<a class="btn small" href="${esc(stickerHref())}" target="_blank" rel="noopener">Open the printable sticker</a>` : ''}</div>
      <div class="card"><h3>Email and paper</h3><p><span class="pill soon">Coming soon</span> An email-in address for the hotel. Meanwhile paste emails, paper lists and call notes into <a href="#new/import">Import</a>.</p></div>`;
  },
  // Ticket assignment (pack 23): how a new job finds its person. Changeable any time and per department.
  assignment: () => {
    const p = S().policy;
    const a = p.assignment || {};
    const mode = assignModeFor(p, null);
    const depts = Object.entries(DEPARTMENTS).filter(([k]) => k !== 'management');
    const by = a.autoNotices?.on && a.autoNotices.by ? actorName(a.autoNotices.by) : null;
    const hours = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0') + ':00');
    const sel = (id, list, val, label) => `<label class="sr" for="${id}">${esc(label)}</label><select id="${id}" aria-label="${esc(label)}">${list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    return `<h2 style="margin-top:6px" id="assign-h">Ticket assignment</h2><p class="muted">How a new job finds its person. Change it any time; a department can have its own way.</p>
      <div class="card stack-s" role="radiogroup" aria-labelledby="assign-h">${Object.entries(ASSIGN_MODES).map(([k, v]) => `<label class="check"><input type="radio" name="as-mode" value="${k}" ${mode === k ? 'checked' : ''}> <span><b>${esc(v.label)}</b>${k === 'first_tap' ? ' <span class="pill sage">Default</span>' : ''}<br><small class="muted">${esc(v.hint)}</small></span></label>`).join('')}</div>
      <div class="card"><h3>By department</h3><div class="form-grid">${depts.map(([k, v]) => `<label>${esc(v.label)}${sel('as-dept-' + k, [['', 'Same as the hotel'], ...Object.entries(ASSIGN_MODES).map(([m, x]) => [m, x.label])], a.byDepartment?.[k] || '', v.label + ' assignment')}</label>`).join('')}</div></div>
      <div class="card stack-s"><h3>When nobody taps On it</h3>
        <label>Remind if nobody taps On it within ${sel('as-remind', [2, 5, 10, 15, 30].map((m) => [m, m + ' minutes']), a.remindMinutes || 5, 'Remind after')}</label>
        ${toggle('data-as-escalate', a.escalate !== false, 'Then ask the manager to choose someone', { hint: 'After twice that time it shows in Needs checking. Reminders are drafts too: nothing is sent by itself.' })}</div>
      <div class="card stack-s"><h3>Notices in the staff chat</h3>
        ${toggle('data-as-auto', !!a.autoNotices?.on, 'Auto-post chat notices ("Maria is on it")', { hint: by ? `On: your standing approval, given by ${esc(by)}${a.autoNotices.at ? ' on ' + esc(shortDate(a.autoNotices.at)) : ''}. Only these short notices, only to the staff group the Bridge reads, never in quiet hours. Job posts and everything else still wait for you.` : 'Off (the default): every notice waits as a draft for your approval. On: a standing approval under your name for these short notices only, to the chosen staff group only, never in quiet hours.' })}</div>
      <div class="card"><h3>Quiet hours</h3><p class="small muted" style="margin:0 0 8px">Messages to staff in these hours need a second tap to approve ("approve anyway"), and the override is kept with the message. The hotel's Bridge also holds messages overnight by itself.</p>
        <div class="form-grid"><label>From${sel('qh-start', hours.map((h) => [h, h]), p.quietHours?.start || '22:00', 'Quiet from')}</label><label>Until${sel('qh-end', hours.map((h) => [h, h]), p.quietHours?.end || '07:00', 'Quiet until')}</label></div></div>`;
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
    return `<div class="card"><h3>Always needs your approval</h3><ul class="plain"><li>Any message that leaves Turndown: to staff, guests or contractors. You approve the exact words; then you send it yourself, or the hotel's Bridge sends it if sending is switched on.</li><li>Deciding between conflicting updates ("fixed" then "still broken").</li><li>Signing off safety-critical repairs.</li></ul></div>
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
    const conns = real() ? '' : links(s).map((c) => { const [cls, label] = connState(c); return `<div class="card"><div class="spread"><b>${esc(c.label)}</b><span class="badge ${cls}">${label}</span></div><small class="muted">Last heard ${c.lastSeen ? ago(c.lastSeen) : 'never'}. Warns you after ${c.offlineMinutes || 10} minutes of silence from the link itself.</small></div>`; }).join('');
    const inbox = real() ? data.status().inbox : null;
    const word = !inbox ? '' : inbox.state === 'read' ? `New messages from the Bridge and the report link are read into the board by this app every 20 seconds while an owner or manager has it open${inbox.lastRun ? ` (last ${hhmm(inbox.lastRun)})` : ''}, and by the server every minute once its scheduled job is switched on.${inbox.lastError ? ` Last problem: ${inbox.lastError}` : ''}` : inbox.state === 'checks' ? 'This app cannot read the inbox yet: the database update it needs (turndown-data-2.sql) is not applied. Messages wait safely in the inbox until it is.' : 'The owner\'s or a manager\'s app (or the server) reads new messages into the board.';
    return `<p class="muted">If updates stop arriving, the Board says so. Jobs reported in the chat meanwhile appear when it is back; staff can use the report link.</p>
      ${conns}${inbox ? `<div class="card"><b>Reading the inbox</b><p class="small" style="margin:6px 0 0">${esc(word)}</p></div>` : ''}
      <h2>Messages in the last 24 hours</h2><div class="card"><ul class="plain">${Object.entries(by).map(([k, v]) => `<li><b>${esc(k)}</b>: ${v}</li>`).join('') || '<li>None.</li>'}</ul></div>`;
  },
  permissions: () => (real() ? realPermissions() : demoPermissions()),
  activity: () => {
    const s = S();
    const f = ui.actFilter;
    const list = [...s.audit].reverse().filter((e) => f === 'all' || (f === 'auto' ? e.auto : !e.auto)).slice(0, 150);
    return `<p class="muted">Every change, with who made it. Automatic changes are by Nudge; anything can be corrected or reopened from the ticket.</p>
      <div class="chips" role="group" aria-label="Filter">${[['all', 'Everything'], ['auto', 'Nudge, automatic'], ['people', 'People']].map(([k, l]) => `<button type="button" class="chip ${f === k ? 'on' : ''}" data-sact="actf" data-f="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</div>
      ${list.length ? `<ul class="history act">${list.map((e) => { const t = e.ticketId ? s.tickets.find((x) => x.id === e.ticketId) : null; return `<li><span class="when">${sameDay(e.at) ? hhmm(e.at) : `${shortDate(e.at)} ${hhmm(e.at)}`}</span><div><b>${esc(e.action.replace(/_/g, ' '))}</b> · ${e.auto ? '<span class="badge auto">Nudge</span>' : esc(actorName(e.actor))}<br><small>${t ? `<button type="button" class="linkbtn" data-act="open-ticket" data-id="${t.id}">${esc(t.title)}</button>` : esc(e.detail)}</small></div></li>`; }).join('')}</ul>` : '<p class="muted">Nothing yet.</p>'}`;
  },
  // Plan and billing (js/plan.js): owners and managers of a real hotel; a labelled demo card in the demo; nothing
  // for supervisors and view-only people. No price is written in the app: Stripe's own page shows it.
  subscription: () => planSection(),
  support: () => `<div class="card"><p>Turndown is in preview. ${S().demo ? 'In the demo hotel the support line reads support@turndown.demo, a made-up address: nothing written there is read, because no domain has been chosen.' : 'There is no support address yet (no domain has been chosen).'}</p><ul class="plain"><li><a href="index.html">How Turndown works</a></li><li><a href="privacy.html">Privacy notice (draft)</a></li><li><a href="terms.html">Terms (draft)</a></li><li><a href="install.html">Bridge install steps</a></li></ul></div>`,
  account: () => {
    const u = signedInUser();
    const h = ctx.hotel;
    if (u && h && real()) {
      const m = me();
      return `<div class="card"><p>Signed in as <b>${esc(u.name || m.name)}</b>${u.email ? ` (${esc(u.email)})` : ''}.</p><p>Your hotel: <b>${esc(S().name)}</b>, ${S().rooms.length} room${S().rooms.length === 1 ? '' : 's'}, ${esc(zoneLabel())} time. Your access: <b>${esc(APP_ROLES[m.role]?.label || m.role)}</b>${m.role === 'supervisor' && m.departments.length ? ` (${esc(m.departments.map(staffDept).join(', '))})` : ''}.</p><button class="btn small ghost" data-sact="signout">Sign out</button></div>`;
    }
    return `<div class="card">${u ? `<p>Signed in as <b>${esc(u.name)}</b> (${esc(u.email || '')}). Your own hotel is not open here, so you are looking at the demo hotel.</p><div class="row"><button class="btn small" data-sact="firstrun">Open or set up my hotel</button><button class="btn small ghost" data-sact="signout">Sign out</button></div>` : `<p>You are looking at the demo hotel without signing in.</p><a class="btn small" href="signin.html">Continue with Google</a>`}</div>
      <div class="card"><h3>Demo hotel</h3><p>Invented people and messages, kept on this device only. Nothing is ever sent.</p><button class="btn small ghost" data-sact="reset">Start the demo over</button></div>`;
  },
};

// While a pairing code is open, look for the new Bridge every 10 seconds (it appears once the computer ran pair).
let pairWatch = null;
function watchPairing() {
  clearInterval(pairWatch);
  pairWatch = setInterval(async () => {
    const p = ctx.pairing;
    if (!p || p.until < Date.now() || !real()) { clearInterval(pairWatch); return; }
    await ctx.refreshBridges();
    if ((ctx.bridges || []).some((b) => !b.revoked && !p.known.has(b.bridge_id))) { ctx.pairing = null; clearInterval(pairWatch); toast('The Bridge is paired. Next: run it and scan the WhatsApp code on that computer.'); ctx.render(); }
  }, 10000);
}
// ---- the chat connection of a real hotel: the Bridge's heartbeat, pairing, the chats it reads, pause/resume, revoke.
// Status words (core/channels.js + shell.js): Connected only when a Bridge reported in within 3 minutes AND says
// WhatsApp is linked; otherwise Waiting to pair / No heartbeat / Not linked / Paused. Sending: this app never
// switches it on (it stays OFF for the first real test); the Bridge itself also needs it switched on on its computer.
const sendPill = (on) => `<span class="pill ${on ? 'peach' : 'sage'}" data-send-state>${on ? 'Send is ON' : 'Send is OFF'}</span>`;
const staffNumbers = () => [...new Set(S().staff.filter((x) => x.active !== false && x.phone).map((x) => String(x.phone).replace(/\D/g, '')).filter((d) => d.length >= 7))];
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
function chatsCard(b) {
  const groups = Array.isArray(b.state?.groups) ? b.state.groups : [];
  const draft = ui.listenDraft?.[b.bridge_id];
  const chosen = chosenChats(b);
  const told = toldBy(b);
  const on = new Set(draft ? draft.groups : chosen?.groups || []);
  const staffOn = draft ? draft.staff : !!chosen?.staff;
  const nums = staffNumbers();
  const nameOf = (jid) => chosen?.rec?.groups?.find((g) => g.jid === jid)?.label || groups.find((g) => g.id === jid)?.name || jid;
  // The groups the Bridge's WhatsApp is in, plus any chosen group it no longer lists (so a saved tick never vanishes).
  const rows = [...groups.map((g) => [g.id, g.name || 'Unnamed group', '']), ...(chosen?.groups || []).filter((j) => !groups.some((g) => g.id === j)).map((j) => [j, nameOf(j), ' (not in this WhatsApp\'s list now)'])];
  const list = rows.length
    ? `<div class="stack-s" role="group" aria-label="WhatsApp groups">${rows.map(([id, name, note]) => `<label class="check"><input type="checkbox" data-listen-group="${esc(id)}" data-bid="${esc(b.bridge_id)}" ${on.has(id) ? 'checked' : ''}> <span>${esc(name)}${note ? `<small class="muted">${esc(note)}</small>` : ''}</span></label>`).join('')}</div>`
    : `<p class="muted small" style="margin:0">${b.state?.whatsapp === 'ok' ? 'This WhatsApp is in no groups yet. Create the work group on the hotel phone; it appears here within a minute.' : 'The groups appear here once WhatsApp is linked on the Bridge computer.'}</p>`;
  const n = chosen ? chosen.groups.length : 0;
  const nowLine = chosen && (n || chosen.staff) ? `Now: ${n} group${n === 1 ? '' : 's'}${n ? ` (${chosen.groups.map(nameOf).join(', ')})` : ''}${chosen.staff ? ', and 1-to-1 chats from staff in the directory' : ''}.` : 'Nothing chosen yet, so it reads nothing.';
  const confirmLine = !chosen?.rec ? '' : told && sameSet(told.groups, chosen.groups) && !!told.staff === !!chosen.staff
    ? `The Bridge confirmed this at its last heartbeat${b.last_seen_at ? ` (${hhmm(b.last_seen_at)})` : ''}.`
    : `Saved${chosen.rec.at ? ` at ${hhmm(chosen.rec.at)}` : ''}. The Bridge takes it at its next heartbeat and confirms it here within about 2 minutes.`;
  return `<div class="chats-pick" style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px"><b>Chats it reads</b>
      <p class="muted small" style="margin:4px 0 8px" data-reads-now>${esc(nowLine)} Private chats and other groups are never read.${confirmLine ? `<br><span data-reads-confirm>${esc(confirmLine)}</span>` : ''}</p>
      ${list}
      ${toggle(`data-listen-staff data-bid="${esc(b.bridge_id)}"`, staffOn, 'Also read 1-to-1 chats from staff', { hint: nums.length ? `${nums.length} ${nums.length === 1 ? 'person' : 'people'} in Staff have a WhatsApp number.` : 'Nobody in Staff has a WhatsApp number yet.', disabled: !nums.length })}
      <div class="row" style="margin-top:8px"><button class="btn small" type="button" data-sact="listen-save" data-id="${esc(b.bridge_id)}">Save chats</button></div></div>`;
}
function bridgeCards() {
  const st = bridgeStatus();
  const all = ctx.bridges || [];
  const live = all.filter((b) => !b.revoked).sort((a, b) => String(b.last_seen_at || '').localeCompare(String(a.last_seen_at || '')));
  const gone = all.filter((b) => b.revoked);
  const sending = live.some((b) => b.send_enabled && !b.paused);
  const one = (b) => {
    const wa = b.state?.whatsapp;
    const bs = connectionStatus({ demo: false, status: b.paused ? 'paused' : 'ok', heartbeatAt: b.last_seen_at, bridgeStatus: wa === 'ok' ? 'linked' : wa || 'unknown' });
    const confirm = ui.revokeAsk === b.bridge_id;
    const waWord = wa === 'ok' ? 'linked' : wa === 'needs_scan' ? 'waiting for the scan' : wa ? String(wa).replace(/_/g, ' ') : 'not reported';
    return `<div class="card" data-bridge="${esc(b.bridge_id)}"><div class="spread"><div><b>${esc(b.name)}</b>${b.version ? ` <small class="muted">v${esc(b.version)}</small>` : ''}</div><span class="pill ${tone(bs)}">${esc(bs.label)}</span></div>
      <div class="sum" style="margin-top:8px"><div><span>Last heartbeat</span><span>${b.last_seen_at ? `${ago(b.last_seen_at)} (${hhmm(b.last_seen_at)})` : 'never'}</span></div><div><span>WhatsApp</span><span>${esc(waWord)}${b.state?.number_end ? ` · number ending ${esc(b.state.number_end)}` : ''}</span></div><div><span>Sending</span><span>${sendPill(!!b.send_enabled)}</span></div>${Number(b.state?.buffered) ? `<div><span>Waiting to upload</span><span>${Number(b.state.buffered)}</span></div>` : ''}</div>
      ${bs.detail ? `<p class="muted small" style="margin:8px 0 0">${esc(bs.detail)}</p>` : ''}
      ${chatsCard(b)}
      <p class="muted small" style="margin:10px 0 0">${b.send_enabled ? 'Sending is on in Turndown for this Bridge: messages you approve go to its queue, and it sends them only if sending is also allowed on its computer.' : 'Send is OFF: this Bridge only reads. Messages you approve are sent by you, by hand. Switching sending on is not in the app.'}</p>
      <div class="row acts"><button class="btn small ghost" type="button" data-sact="bridge-pause" data-id="${esc(b.bridge_id)}" data-on="${b.paused ? 'resume' : 'pause'}">${b.paused ? 'Resume reading' : 'Pause reading'}</button>${confirm ? `<button class="btn small" type="button" data-sact="bridge-revoke" data-id="${esc(b.bridge_id)}">Yes, revoke it</button><button class="btn small ghost" type="button" data-sact="bridge-revoke-no">Keep it</button>` : `<button class="btn small ghost" type="button" data-sact="bridge-revoke-ask" data-id="${esc(b.bridge_id)}">Revoke</button>`}</div>
      ${confirm ? '<p class="small" style="margin:6px 0 0">Revoking stops this Bridge at once: its key stops working, it reads and sends nothing more. To connect again you pair a new one.</p>' : ''}</div>`;
  };
  const code = ctx.pairing && ctx.pairing.until > Date.now() ? ctx.pairing : null;
  const cmd = code ? `turndown-bridge pair ${code.code}` : '';
  return `<h2>The link</h2>
    <div class="card flat"><div class="spread"><b>Status</b><span class="row" style="gap:6px;margin:0"><span class="pill ${tone(st)}" data-conn-status>${esc(st.label)}</span>${sendPill(sending)}</span></div>
      <p class="muted small" style="margin:8px 0 0">${esc(st.detail || '')} Connected only when a Bridge reported in within the last 3 minutes and says WhatsApp is linked.${ctx.bridgesError ? ` (Could not read the Bridges: ${esc(ctx.bridgesError)})` : ''}</p></div>
    ${live.map(one).join('')}
    <div class="card"><h3>${live.length ? 'Pair another Bridge' : 'Pair a Bridge'}</h3>${code ? `<p style="margin:0 0 4px">Pairing code</p><p class="pair-code" data-pair-code style="font:700 1.6rem/1.2 ui-monospace,Menlo,monospace;letter-spacing:.12em;margin:0 0 8px">${esc(code.code)}</p>
      <ol class="small" style="margin:0 0 8px;padding-left:20px"><li>On the hotel computer, in the Bridge folder, run <code class="copy-src">${esc(cmd)}</code></li><li>Then run <code>turndown-bridge run</code> and leave it running.</li><li>On that computer open <code>127.0.0.1:8788</code> and scan the code with the hotel phone (WhatsApp, Linked devices).</li></ol>
      <p class="muted small" style="margin:0">Works once, until ${hhmm(new Date(code.until).toISOString())}. This page checks for the new Bridge every 10 seconds.</p>` : '<p style="margin:0">A one-time code links a Bridge to this hotel only. It works for 10 minutes. The Bridge starts with sending OFF.</p>'}
      <div class="row" style="margin-top:10px"><button class="btn small${code ? ' ghost' : ''}" type="button" data-sact="pair-code">${code ? 'Make a new code' : 'Create pairing code'}</button>${code ? `<button class="btn small" type="button" data-sact="copy-pair">${icon('copy')} Copy command</button>` : ''}<button class="btn small ghost" type="button" data-sact="bridges-refresh">Check the status now</button></div></div>
    ${gone.length ? `<details class="card"><summary><b>Revoked Bridges (${gone.length})</b></summary><ul class="plain small" style="margin:8px 0 0">${gone.map((b) => `<li>${esc(b.name)}: its key no longer works${b.last_seen_at ? `, last heartbeat ${shortDate(b.last_seen_at)} ${hhmm(b.last_seen_at)}` : ''}.</li>`).join('')}</ul></details>` : ''}
    ${HONEST}`;
}
function demoConnections() {
  const s = S();
  return `${HONEST}
    <h2>The link</h2>
    ${links(s).map((c) => { const [cls, label] = connState(c); return `<div class="card"><div class="spread"><div><b>${esc(c.label)}</b><br><small class="muted">Last heard ${c.lastSeen ? ago(c.lastSeen) : 'never'}</small></div><span class="badge ${cls}">${label}</span></div>
      <div class="row acts"><button class="btn small ghost" data-sact="conn-pause" data-id="${c.id}">${c.status === 'paused' ? 'Resume' : 'Pause'}</button><button class="btn small ghost" data-sact="conn-drop" data-id="${c.id}">${label.startsWith('Working') ? 'Demo: pretend it dropped' : 'Demo: bring it back'}</button></div></div>`; }).join('')}
    <div class="card"><h3>Pair a Bridge</h3><p style="margin:0">Demo hotel: there is nothing to pair. A signed-in owner or manager creates a one-time pairing code here for their own hotel.</p></div>`;
}
// Where Nudge posts jobs (pack 23): the staff WhatsApp group, chosen from the groups the Bridge reads (its allow-list:
// the Bridge never posts anywhere else, and the database queues a group post only for such a group). Its address is the
// group's id (120363...@g.us), never a phone number. Kept with the hotel's connections as { id: 'staff-group', kind: 'group' }.
function groupCard() {
  const s = S();
  const g = staffGroup(s);
  const langs = ui.groupLangs || chatLangs(s);
  let pick = '';
  if (!s.demo) {
    // Pack 24: the choices are the groups ticked under "Chats it reads" and saved (the hotel's record, else what the
    // Bridge reports), for Bridges that are not revoked. Nothing else can be picked: the Bridge never posts to a group
    // it does not read (its own allow-list on its computer is checked again there), and the database queues a group
    // post only for a group in a live Bridge's listen list.
    const live = (ctx.bridges || []).filter((b) => !b.revoked);
    const named = new Map(live.flatMap((b) => (Array.isArray(b.state?.groups) ? b.state.groups : []).map((x) => [x.id, x.name])));
    for (const r of chatsRead(s)) for (const x of r.groups || []) if (!named.get(x.jid) && x.label) named.set(x.jid, x.label);
    const reading = [...new Set(live.flatMap((b) => chosenChats(b)?.groups || []))].filter((id) => /@g\.us$/.test(id));
    const options = reading.map((id) => [id, named.get(id) || 'Unnamed group']);
    if (g && !options.some(([id]) => id === g.jid)) options.unshift([g.jid, `${g.label} (the Bridge does not read it now)`]);
    const sel = ui.groupPick !== undefined ? ui.groupPick : g?.jid || '';
    pick = options.length ? `<label>Staff group<select id="sg-pick"><option value="">None: I post jobs by hand</option>${options.map(([id, n]) => `<option value="${esc(id)}" data-label="${esc(n.replace(/ \(the Bridge does not read it now\)$/, ''))}" ${sel === id ? 'selected' : ''}>${esc(n)} · ${esc(id)}</option>`).join('')}</select></label>
      <p class="small muted" style="margin:0" data-sg-to>${sel ? `Posts go to the group id <b class="break">${esc(sel)}</b> (never a phone number).` : 'No group: Nudge drafts no posts; you post jobs by hand.'}</p>`
      : `<p class="small muted" style="margin:0" data-sg-none>No group to choose yet: tick the work group under "Chats it reads" above and press Save chats. ${live.length ? 'The Bridge only posts to a group it reads.' : 'First pair a Bridge (above).'}</p>`;
  }
  return `<h2>Where Nudge posts jobs</h2><div class="card stack-s" data-group-card>
    <p style="margin:0">New jobs get a post for the staff WhatsApp group, with a green On it link. Each post waits for your approval; only then is it queued for the Bridge, which sends it.</p>
    ${g ? `<p class="small" style="margin:0">Now: <b>${esc(g.label)}</b>${s.demo ? ' <span class="pill demo">Demo</span>' : ''} <small class="muted break">${esc(g.jid)}</small></p>` : '<p class="small" style="margin:0">Now: <b>none chosen</b>. Nudge drafts posts once a group is chosen; meanwhile you can post a job by hand from its ticket.</p>'}
    ${pick}
    <fieldset class="chips" style="border:0;padding:0;margin:0"><legend class="small">Languages of the posts (up to 3; the claim page speaks each phone's own)</legend>${Object.entries(CLAIM_LANGS).map(([k, v]) => `<label class="chip ${langs.includes(k) ? 'on' : ''}"><input type="checkbox" class="sr" data-sg-lang="${k}" ${langs.includes(k) ? 'checked' : ''}>${esc(v)}</label>`).join('')}</fieldset>
    <div class="row"><button class="btn small" type="button" data-sact="group-save">Save</button></div></div>`;
}
function inviteCard() {
  const inv = S().inviteLink || '';
  return `<h2>Staff chat invite link</h2>
    <div class="card"><p style="margin:0 0 8px">Paste your staff group's invite link (in WhatsApp: the group's name, then Invite via link, then Copy link). "Copy invite link" and "Email invite" then use it.</p>
      <div class="row"><label class="grow">Invite link<input type="url" id="set-invite" inputmode="url" placeholder="https://chat.whatsapp.com/..." value="${esc(inv)}"></label><button class="btn small" data-sact="save-invite">Save</button></div>
      <p class="muted small" style="margin:8px 0 0">${real() ? 'Kept with your hotel\'s record.' : 'Kept with the demo hotel on this device.'} Turndown does not join or read the group from this link.</p></div>`;
}

// ---- who may see the hotel
function demoPermissions() {
  const s = S();
  const owner = me();
  return `<div class="card"><p style="margin:0">Only the people below see this hotel. Staff in the group chat are <b>not</b> users: they never sign in and never see the record. One hotel never sees another's data.</p></div>
    <div class="table-wrap"><table class="plain-table"><thead><tr><th>Person</th><th>Access</th><th></th></tr></thead><tbody>
    ${s.users.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small class="muted">${esc(u.email)}</small></td><td>${u.role === 'owner' ? 'Owner' : `<select data-urole="${u.id}" aria-label="Access for ${esc(u.name)}">${Object.entries(APP_ROLES).filter(([k]) => k !== 'owner').map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>${u.role === 'supervisor' && u.departments?.length ? `<br><small class="muted">${u.departments.map(staffDept).join(', ')}</small>` : ''}`}</td><td>${u.role === 'owner' ? '' : `<button class="btn small ghost" data-sact="revoke" data-id="${u.id}">Remove</button>`}</td></tr>`).join('')}
    </tbody></table></div>
    <h2>Give someone access</h2><div class="card form-grid"><label>Name<input type="text" id="nu-name"></label><label>Google email<input type="text" id="nu-email" inputmode="email"></label>
      <label>Access<select id="nu-role">${Object.entries(APP_ROLES).filter(([k]) => k !== 'owner').map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label><button class="btn small" data-sact="grant">Give access</button>
      <p class="muted small">Demo: adds them to this list only. No invitation is sent. A real hotel's people sign in here:</p>${signinLinkBox()}</div>
    <p class="muted small">Owner: ${esc(owner.name)}. Manager: manage and approve. Supervisor: manage their departments. View only: read the board.</p>`;
}
const deptChecks = () => `<fieldset class="chips" style="border:0;padding:0;margin:10px 0 0"><legend class="small">Departments (for a supervisor)</legend>${Object.entries(DEPARTMENTS).filter(([k]) => k !== 'management').map(([k, v]) => `<label class="chip"><input type="checkbox" class="sr" data-nudept="${k}">${esc(v.label)}</label>`).join('')}</fieldset>`;
function realPermissions() {
  const s = S();
  const mine = me();
  if (ctx.invites === undefined) loadInvites();
  const roleSel = (u) => `<select data-mrole="${esc(u.email)}" aria-label="Access for ${esc(u.name)}">${Object.entries(APP_ROLES).filter(([k]) => k !== 'owner').map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>`;
  // members.email is filled by create_hotel and accept_invites; for yourself, the Google email you signed in with.
  const emailOf = (u) => u.email || (u.id === mine.id ? signedInUser()?.email || '' : '');
  const row = (u) => {
    const fixed = u.role === 'owner' || u.id === mine.id || !u.email;
    return `<tr><td><b>${esc(u.name)}</b>${u.id === mine.id ? ' <small class="muted">(you)</small>' : ''}<br><small class="muted" data-member-email>${esc(emailOf(u) || 'email not on record')}</small></td><td>${fixed ? esc(APP_ROLES[u.role]?.label || u.role) : roleSel(u)}${u.role === 'supervisor' && u.departments?.length ? `<br><small class="muted">${u.departments.map(staffDept).join(', ')}</small>` : ''}</td><td>${fixed ? '' : `<button class="btn small ghost" data-sact="m-remove" data-email="${esc(u.email)}">Remove</button>`}</td></tr>`;
  };
  const inv = ctx.invites || [];
  return `<div class="card"><p style="margin:0">Only the people below see ${esc(s.name)}. Staff in the group chat are <b>not</b> users: they never sign in and never see the record. One hotel never sees another's data.</p></div>
    <div class="table-wrap"><table class="plain-table"><thead><tr><th>Person</th><th>Access</th><th></th></tr></thead><tbody>${s.users.map(row).join('')}</tbody></table></div>
    <h2>Waiting to sign in</h2>${ctx.invites === undefined ? '<p class="muted">Reading…</p>' : inv.length ? `<div class="table-wrap"><table class="plain-table"><thead><tr><th>Google email</th><th>Access</th><th></th></tr></thead><tbody>${inv.map((i) => `<tr><td>${esc(i.email)}<br><small class="muted">invited ${shortDate(i.created_at)}</small></td><td>${esc(APP_ROLES[i.role]?.label || i.role)}${i.departments?.length ? `<br><small class="muted">${i.departments.map(staffDept).join(', ')}</small>` : ''}</td><td><button class="btn small ghost" data-sact="m-remove" data-email="${esc(i.email)}">Withdraw</button></td></tr>`).join('')}</tbody></table></div>` : `<p class="muted">${ctx.invitesError ? `Could not read the invitations (${esc(ctx.invitesError)}).` : 'Nobody.'}</p>`}
    <h2>Give someone access</h2><div class="card"><div class="form-grid"><label>Google email<input type="email" id="nu-email" inputmode="email" autocomplete="off" placeholder="name@gmail.com"></label>
      <label>Access<select id="nu-role">${Object.entries(APP_ROLES).filter(([k]) => k !== 'owner').map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label></div>
      ${deptChecks()}
      <div class="row" style="margin-top:10px"><button class="btn small" data-sact="grant-real">Give access</button></div>
      <p class="muted small" style="margin:8px 0 0">Turndown sends no email: tell them yourself. When they sign in with Google using this address, they see ${esc(s.name)} with this access. Send them this sign-in link:</p>${signinLinkBox()}</div>
    <p class="muted small">Owner: everything. Manager: manage, approve and change settings. Supervisor: manage their departments' jobs. View only: read the board.</p>`;
}

// ---------------------------------------------------------------- what the controls do
const by = () => me().id;
export function settingsChange(e) {
  const el = e.target;
  const s = S();
  if (!s) return;
  // The chats a Bridge reads: ticks are kept as a draft until "Save chats", so the status refresh does not undo them.
  if (el.dataset.listenGroup != null || el.dataset.listenStaff != null) {
    const bid = el.dataset.bid;
    const box = (sel) => [...document.querySelectorAll(`${sel}[data-bid="${CSS.escape(bid)}"]`)];
    ui.listenDraft = { ...(ui.listenDraft || {}), [bid]: { groups: box('[data-listen-group]').filter((x) => x.checked).map((x) => x.dataset.listenGroup), staff: !!box('[data-listen-staff]')[0]?.checked } };
    return;
  }
  const who = by();
  const at = new Date();
  if (el.dataset.auto) {
    const key = el.dataset.auto; const on = el.checked;
    act('Nudge rules', (st) => { st.policy = setAutomation(st.policy, key, on); pushAudit(st, who, 'setting_changed', `${key}: ${on ? 'automatic' : 'suggest only'}`, at); });
    return toast(on ? 'Nudge does this by itself' : 'Nudge will suggest this and wait for you');
  }
  if (el.dataset.cover) {
    const [job, from] = el.dataset.cover.split('|'); const on = el.checked;
    act('who may take over', (st) => {
      const cc = { ...(st.policy.crossCover || {}) };
      cc[job] = on ? [...new Set([...(cc[job] || []), from])] : (cc[job] || []).filter((x) => x !== from);
      st.policy = { ...st.policy, crossCover: cc };
      pushAudit(st, who, 'setting_changed', `cover ${from} -> ${job}: ${on}`, at);
    });
    return;
  }
  if (el.dataset.staffon) {
    const id = el.dataset.staffon; const on = el.checked;
    act('staff in use', (st) => { const x = st.staff.find((p) => p.id === id); if (!x) throw new Error('that person is no longer on the list'); x.active = on; pushAudit(st, who, 'setting_changed', `${x.name}: ${on ? 'gets jobs' : 'no new jobs'}`, at); });
    return;
  }
  if (el.dataset.routine) {
    const cat = el.dataset.routine; const on = el.checked;
    act('routine sign-off', (st) => {
      const so = st.policy.signoff;
      const cats = on ? [...new Set([...so.routineCategories, cat])] : so.routineCategories.filter((x) => x !== cat);
      st.policy = { ...st.policy, signoff: { ...so, routineCategories: cats } };
      pushAudit(st, who, 'setting_changed', 'routine sign-off: ' + cats.join(', '), at);
    });
    return;
  }
  // Ticket assignment (pack 23)
  const asg = (label, fn) => act(label, (st) => { const a = { ...st.policy.assignment, byDepartment: { ...(st.policy.assignment?.byDepartment || {}) } }; const detail = fn(a); st.policy = { ...st.policy, assignment: a }; pushAudit(st, who, 'setting_changed', detail, at); });
  if (el.name === 'as-mode') { const v = el.value; asg('ticket assignment', (a) => { a.mode = v; return 'assignment: ' + ASSIGN_MODES[v].label; }); return toast(`New jobs: ${ASSIGN_MODES[v].label.toLowerCase()}.`); }
  if (el.id?.startsWith('as-dept-')) { const d = el.id.slice(8); const v = el.value; asg('assignment by department', (a) => { if (v) a.byDepartment[d] = v; else delete a.byDepartment[d]; return `assignment ${d}: ${v ? ASSIGN_MODES[v].label : 'same as the hotel'}`; }); return toast(`${staffDept(d)}: ${v ? ASSIGN_MODES[v].label : 'same as the hotel'}.`); }
  if (el.id === 'as-remind') { const v = +el.value; asg('On it reminder', (a) => { a.remindMinutes = v; return `remind after ${v} min`; }); return; }
  if (el.dataset.asEscalate !== undefined) { const on = el.checked; asg('On it escalation', (a) => { a.escalate = on; return `ask the manager when nobody takes it: ${on}`; }); return; }
  if (el.dataset.asAuto !== undefined) {
    const on = el.checked; const me0 = me().id; const iso = at.toISOString();
    asg('auto-post chat notices', (a) => { a.autoNotices = on ? { on: true, by: me0, at: iso } : { on: false, by: null, at: null }; return on ? 'auto-post chat notices ON (standing approval)' : 'auto-post chat notices off'; });
    return toast(on ? 'On: your standing approval for "is on it" notices, recorded under your name.' : 'Off: every notice waits for your approval.');
  }
  if (el.id === 'qh-start' || el.id === 'qh-end') { const k = el.id === 'qh-start' ? 'start' : 'end'; const v = el.value; act('quiet hours', (st) => { st.policy = { ...st.policy, quietHours: { ...(st.policy.quietHours || {}), [k]: v } }; pushAudit(st, who, 'setting_changed', `quiet hours ${k} ${v}`, at); }); return; }
  if (el.id === 'sg-pick') {
    ui.groupPick = el.value;
    const to = document.querySelector('[data-sg-to]');
    if (to) to.innerHTML = el.value ? `Posts go to the group id <b class="break">${esc(el.value)}</b> (never a phone number).` : 'No group: Nudge drafts no posts; you post jobs by hand.';
    return;
  }
  if (el.dataset.sgLang) {
    const cur = [...document.querySelectorAll('[data-sg-lang]')].filter((x) => x.checked).map((x) => x.dataset.sgLang);
    if (cur.length > 3) { el.checked = false; return toast('Up to three languages per post.'); }
    ui.groupLangs = cur; el.closest('.chip')?.classList.toggle('on', el.checked); return;
  }
  if (el.name === 'so-mode') { const v = el.value; act('sign-off rule', (st) => { st.policy = { ...st.policy, signoff: { ...st.policy.signoff, mode: v } }; pushAudit(st, who, 'setting_changed', 'sign-off: ' + v, at); }); return; }
  if (el.name === 'conf') { const v = +el.value; act('how sure Nudge must be', (st) => { st.policy = { ...st.policy, confidence: { ...st.policy.confidence, act: v } }; pushAudit(st, who, 'setting_changed', 'confidence ' + v, at); }); return; }
  if (el.id === 'unassigned-min') { const v = +el.value; act('unassigned warning', (st) => { st.policy = { ...st.policy, unassignedMinutes: v }; pushAudit(st, who, 'setting_changed', 'unassigned after ' + v + ' min', at); }); return; }
  if (el.dataset.urole) {
    const id = el.dataset.urole; const role = el.value; const actor = me();
    act('access (demo)', (st) => { const u = st.users.find((x) => x.id === id); st.users = grant(st.users, actor, { ...u, role }, st.hotelId); pushAudit(st, who, 'access_changed', `${u.name}: ${role}`, at); });
    return toast('Access changed (demo)');
  }
  if (el.dataset.mrole) {
    const email = el.dataset.mrole; const role = el.value;
    const depts = role === 'supervisor' ? s.users.find((u) => u.email === email)?.departments || [] : [];
    if (role === 'supervisor' && !depts.length) { toast('To make someone a supervisor, give access again below with their departments chosen'); return ctx.render(); }
    setAccess(email, role, depts);
    return;
  }
  if (el.dataset.nudept !== undefined) el.closest('.chip')?.classList.toggle('on', el.checked);
}

// set_access(pid, email, role, departments): role null removes the person (or withdraws an invitation).
async function setAccess(email, role, departments = []) {
  if (role === 'supervisor' && !departments.length) { toast('Choose the departments a supervisor manages'); return false; }
  try {
    await rpc('set_access', { pid: S().hotelId, p_email: email, p_role: role, p_departments: role === 'supervisor' ? departments : [] }, await ctx.hotelDeps());
    await data.hotel()?.reload();
    await loadInvites();
    toast(role ? `${email}: ${APP_ROLES[role].label}. Nothing was sent: tell them to sign in with Google.` : `${email} no longer has access`);
    return true;
  } catch (e) { toast(`Not changed: ${e.message}`); ctx.render(); return false; }
}

async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); return; } catch { /* clipboard blocked (some in-app browsers): select it instead */ }
  const el = [...document.querySelectorAll('[data-report-url], [data-copy-text]')].find((x) => x.textContent === text);
  if (!el) return toast(text);
  const r = document.createRange(); r.selectNodeContents(el);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* old API */ }
  toast(ok ? done : 'The link is selected: copy it from your phone\'s menu.');
}

// The report QR as a PNG picture (drawn from the same SVG the page shows). Falls back to the SVG itself.
async function qrPng(text, size = 800) {
  const img = new Image();
  await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('the QR picture could not be drawn')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qrSvg(text, { margin: 2, width: size })); });
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, size, size);
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('the QR picture could not be made'))), 'image/png'));
}

export async function settingsClick(e) {
  const el = e.target.closest('[data-sact]');
  if (!el) return;
  const s = S();
  const who = by();
  const now = new Date();
  try {
    switch (el.dataset.sact) {
      case 'open': if (el.dataset.k === 'billing') loadPlan({ force: true }); return ctx.openSettingsDrawer(el.dataset.k); // the drawer gets #settings/<card> as its own history entry
      case 'plan-subscribe': case 'plan-manage': return planClick(el.dataset.sact);
      case 'save-name': {
        const v = $('#set-name').value.replace(/\s+/g, ' ').trim();
        if (!v) return toast('Write the hotel\'s name');
        if (v.length > 80) return toast('Keep the name under 80 characters');
        act('hotel name', (st) => { st.name = v; pushAudit(st, who, 'setting_changed', 'hotel name', now); });
        if (ctx.hotel) { ctx.hotel.name = v; const chip = $('#hotelname'); if (chip) chip.textContent = v; }
        return toast('Saved');
      }
      case 'rooms-add': case 'rooms-floor': case 'rooms-remove': {
        const list = parseRoomList($('#rm-list').value);
        if (!list.length) { $('#rm-list').focus(); return toast('Write the room numbers first, like 101-110, 112'); }
        const floorRaw = $('#rm-floor').value.trim();
        const floor = floorRaw === '' ? null : Number(floorRaw);
        if (floor != null && (!Number.isInteger(floor) || floor < 0 || floor > 200)) return toast('The floor is a whole number from 0 (ground) to 200');
        const kind = el.dataset.sact;
        if (kind === 'rooms-add') {
          const fresh = list.filter((n) => !s.rooms.some((r) => r.number === n));
          if (!fresh.length) return toast('Those rooms are on the list already');
          if (s.rooms.length + fresh.length > 300) return toast('At most 300 rooms');
          $('#rm-list').value = '';
          act(`add ${fresh.length} rooms`, (st) => {
            for (const n of fresh) if (!st.rooms.some((r) => r.number === n)) st.rooms.push({ number: n, floor, type: null, hk: 'clean', occupied: null, dnd: false, updatedAt: now.toISOString() });
            pushAudit(st, who, 'rooms_added', fresh.join(', '), now);
          });
          return toast(`${fresh.length} room${fresh.length === 1 ? '' : 's'} added${floor != null ? ` on ${floorName(floor)}` : ''}.`);
        }
        const known = list.filter((n) => s.rooms.some((r) => r.number === n));
        const missing = list.filter((n) => !known.includes(n));
        if (!known.length) return toast(`Not on the list: ${missing.join(', ')}`);
        if (kind === 'rooms-floor') {
          if (floor == null) { $('#rm-floor').focus(); return toast('Write the floor number (0 for the ground floor)'); }
          $('#rm-list').value = '';
          act(`rooms on floor ${floor}`, (st) => { for (const r of st.rooms) if (known.includes(r.number)) r.floor = floor; pushAudit(st, who, 'rooms_changed', `${known.join(', ')}: ${floorName(floor)}`, now); });
          return toast(`${known.length} room${known.length === 1 ? '' : 's'} on ${floorName(floor)}${missing.length ? `. Not on the list: ${missing.join(', ')}` : ''}`);
        }
        const busy = known.filter((n) => s.tickets.some((t) => t.location?.kind === 'room' && String(t.location.id) === n && !['verified', 'cancelled'].includes(t.state)));
        if (busy.length) return toast(`Room ${busy.join(', ')} ha${busy.length === 1 ? 's' : 've'} open jobs: finish or cancel them first`);
        $('#rm-list').value = '';
        act(`remove ${known.length} rooms`, (st) => { st.rooms = st.rooms.filter((r) => !known.includes(r.number)); pushAudit(st, who, 'rooms_removed', known.join(', '), now); });
        return toast(`${known.length} room${known.length === 1 ? '' : 's'} removed. Their history stays.`);
      }
      case 'add-area': {
        const label = $('#set-area').value.trim();
        if (!label) return toast('Write the name of the area');
        const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'area';
        if (s.areas.some((a) => a.id === id)) return toast('Already there');
        $('#set-area').value = '';
        act('add an area', (st) => { if (st.areas.some((a) => a.id === id)) throw new Error('that area is there already'); st.areas = [...st.areas, { id, label, words: [label.toLowerCase()] }]; pushAudit(st, who, 'setting_changed', 'area added: ' + label, now); });
        return toast(`Added. Nudge now recognises "${label}" in messages.`);
      }
      case 'areas-usual': {
        act('add the usual areas', (st) => { const add = COMMON_AREAS.filter((c) => !st.areas.some((a) => a.id === c.id)); st.areas = [...st.areas, ...add.map((a) => ({ ...a, words: [...a.words] }))]; pushAudit(st, who, 'setting_changed', 'areas added: ' + add.map((a) => a.label).join(', '), now); });
        return toast('Added. Nudge now recognises them in messages, in six languages.');
      }
      case 'staff-edit': ui.staffEdit = el.dataset.id; for (const f of ['#np-name', '#np-phone']) { const x = $(f); if (x) x.value = ''; } ctx.render(); { const p = s.staff.find((x) => x.id === el.dataset.id); if ($('#np-name') && p) { $('#np-name').value = p.name; $('#np-phone').value = p.phone || ''; } } $('#np-h')?.scrollIntoView({ block: 'start' }); $('#np-name')?.focus(); return;
      case 'staff-remove-ask': {
        ui.staffRemoveAsk = ui.staffRemoveAsk === el.dataset.id ? null : el.dataset.id;
        ctx.render();
        if (ui.staffRemoveAsk) $('[role="alertdialog"] [data-sact="staff-remove-ask"]')?.focus();
        return;
      }
      case 'staff-remove': {
        const id = el.dataset.id;
        ui.staffRemoveAsk = null;
        if (!managesHotel()) return toast('Only the owner or a manager removes someone from the team.');
        if (!archiveReady()) { ctx.render(); return toast('Removing is not switched on for your hotel\'s database yet. Nothing was changed.'); }
        const name = s.staff.find((x) => x.id === id)?.name || 'They';
        try { act(`remove ${name}`, (st) => archiveStaff(st, id, { by: who, at: now })); } catch (e) { ctx.render(); return toast(`Not removed: ${e.message}`); }
        ui.staffEdit = null; for (const f of ['#np-name', '#np-phone']) { const x = $(f); if (x) x.value = ''; }
        ctx.render();
        return toast(`${name} removed from the team lists. History kept. Nobody was messaged.`);
      }
      case 'staff-restore': {
        const id = el.dataset.id;
        if (!managesHotel()) return toast('Only the owner or a manager puts someone back.');
        if (!archiveReady()) return toast('Not switched on for your hotel\'s database yet. Nothing was changed.');
        const name = s.staff.find((x) => x.id === id)?.name || 'They';
        try { act(`put back ${name}`, (st) => restoreStaff(st, id, { by: who, at: now })); } catch (e) { return toast(`Not changed: ${e.message}`); }
        ctx.render();
        return toast(`${name} is back on the team and gets jobs again. Nobody was messaged.`);
      }
      case 'staff-edit-cancel': ui.staffEdit = null; for (const f of ['#np-name', '#np-phone']) { const x = $(f); if (x) x.value = ''; } return ctx.render();
      case 'add-person': {
        const name = $('#np-name').value.replace(/\s+/g, ' ').trim();
        if (!name) return toast('Write their name as it shows in WhatsApp');
        if (name.length > 80) return toast('Keep the name under 80 characters');
        const [start, end] = $('#np-shift').value.split('-');
        const phoneRaw = $('#np-phone').value.trim();
        const digits = phoneRaw.replace(/[^\d]/g, '');
        if (phoneRaw && (digits.length < 7 || digits.length > 15)) return toast('Write the number with its country code, like +44 7700 900123');
        const fields = { name, department: $('#np-dept').value, lang: $('#np-lang').value, shift: { start, end }, phone: digits ? '+' + digits : null };
        const editId = ui.staffEdit;
        $('#np-name').value = ''; $('#np-phone').value = '';
        ui.staffEdit = null;
        if (editId) {
          act(`edit ${name}`, (st) => { const x = st.staff.find((p) => p.id === editId); if (!x) throw new Error('that person is no longer on the list'); Object.assign(x, fields); delete x.invented; pushAudit(st, who, 'setting_changed', 'employee changed: ' + name, now); });
          return toast(`${name} saved. Nobody was messaged.`);
        }
        act(`add ${name}`, (st) => { st.staff.push({ id: 'p' + (++st.seq).toString(36), ...fields, color: '#5f6f6a', active: true, lead: false }); pushAudit(st, who, 'setting_changed', 'employee added: ' + name, now); });
        return toast(`${name} added. Nobody was messaged.`);
      }
      case 'conn-pause': {
        if (real()) return;
        const id = el.dataset.id;
        const paused = s.connections.find((x) => x.id === id)?.status !== 'paused';
        act(paused ? 'pause the chat' : 'resume the chat', (st) => {
          const c = st.connections.find((x) => x.id === id);
          c.status = paused ? 'paused' : 'ok';
          if (!paused) c.lastSeen = now.toISOString();
          pushAudit(st, who, 'connection_' + (paused ? 'paused' : 'resumed'), c.label, now);
          monitor(st, now);
        });
        return toast(paused ? 'Paused: Nudge reads nothing from the chat until you resume (demo)' : 'Resumed (demo)');
      }
      case 'conn-drop': {
        if (real()) return;
        const id = el.dataset.id;
        const c0 = s.connections.find((x) => x.id === id);
        const working = c0.status !== 'down' && (Date.now() - new Date(c0.lastSeen)) / 60000 <= (c0.offlineMinutes || 10);
        act('demo connection', (st) => {
          const c = st.connections.find((x) => x.id === id);
          if (working) c.lastSeen = new Date(now.getTime() - 25 * 60000).toISOString(); else { c.status = 'ok'; c.lastSeen = now.toISOString(); }
          monitor(st, now);
        });
        return toast(working ? 'Demo: pretending the link went quiet. See the warning on the Board' : 'Back to normal');
      }
      case 'group-save': {
        const cur = staffGroup(s);
        const langs = [...document.querySelectorAll('[data-sg-lang]')].filter((x) => x.checked).map((x) => x.dataset.sgLang).slice(0, 3);
        const pickEl = $('#sg-pick');
        const jid = pickEl ? pickEl.value : cur?.jid || '';
        if (jid && !/^[0-9]{6,30}@g\.us$/.test(jid)) return toast('That is not a WhatsApp group id.');
        const label = pickEl ? pickEl.selectedOptions[0]?.dataset.label || 'Staff chat' : cur?.label || 'Staff chat';
        act('staff group', (st) => {
          const others = (st.connections || []).filter((c) => c.id !== STAFF_GROUP);
          st.connections = jid ? [...others, { id: STAFF_GROUP, kind: 'group', jid, label, langs: langs.length ? langs : ['en'] }] : others;
          pushAudit(st, who, 'setting_changed', jid ? `staff group: ${label}; posts in ${(langs.length ? langs : ['en']).join(', ')}` : 'no staff group: jobs posted by hand', now);
        });
        ui.groupLangs = null; ui.groupPick = undefined;
        ctx.render();
        return toast(jid ? `New jobs get a draft post for ${label}. Each is queued for the Bridge only when you approve it.` : 'No staff group: post jobs by hand from their tickets.');
      }
      case 'save-invite': {
        const v = $('#set-invite').value.trim();
        if (v && !/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{8,}$/.test(v)) return toast('That is not a WhatsApp group invite link (it starts https://chat.whatsapp.com/)');
        act('staff chat invite link', (st) => { st.inviteLink = v || null; pushAudit(st, who, 'setting_changed', v ? 'staff chat invite link saved' : 'staff chat invite link removed', now); });
        return toast(v ? 'Saved. "Copy invite link" now copies it.' : 'Invite link removed');
      }
      case 'copy-link': { const l = reportLink(); if (!l) return toast('The report link is still being read'); return copyText(l, 'Link copied'); }
      case 'grant': {
        const name = $('#nu-name').value.trim(); const email = $('#nu-email').value.trim(); const role = $('#nu-role').value; const actor = me();
        if (!name || !/@/.test(email)) return toast('Add a name and their Google email');
        act('access (demo)', (st) => { st.users = grant(st.users, actor, { id: 'u' + (++st.seq).toString(36), name, email, role }, st.hotelId); pushAudit(st, who, 'access_granted', name, now); });
        return toast(`${name} can now see this hotel (demo: no invitation sent)`);
      }
      case 'grant-real': {
        const email = $('#nu-email').value.trim().toLowerCase();
        const role = $('#nu-role').value;
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('#nu-email').focus(); return toast('Write their Google email address'); }
        if (s.users.some((u) => (u.email || '').toLowerCase() === email && u.role === 'owner')) return toast('That is the owner');
        const depts = [...document.querySelectorAll('[data-nudept]:checked')].map((x) => x.dataset.nudept);
        el.disabled = true;
        const done = await setAccess(email, role, depts);
        el.disabled = false;
        if (done && $('#nu-email')) $('#nu-email').value = '';
        return;
      }
      case 'm-remove': return setAccess(el.dataset.email, null);
      case 'revoke': { const id = el.dataset.id; const actor = me(); act('access (demo)', (st) => { const u = st.users.find((x) => x.id === id); st.users = revoke(st.users, actor, id, st.hotelId); pushAudit(st, who, 'access_removed', u?.name || '', now); }); return toast('Access removed (demo)'); }
      case 'pair-code': {
        el.disabled = true;
        try {
          const code = await rpc('bridge_create_pairing', { pid: s.hotelId }, await ctx.hotelDeps());
          ctx.pairing = { code, until: Date.now() + 10 * 60000, known: new Set((ctx.bridges || []).map((b) => b.bridge_id)) };
          toast('Pairing code ready: it works once, for 10 minutes');
          watchPairing();
        } catch (err) { toast(`No code: ${err.message}`); }
        el.disabled = false;
        return ctx.render();
      }
      case 'copy-pair': return ctx.pairing ? copyText(`turndown-bridge pair ${ctx.pairing.code}`, 'Command copied') : null;
      case 'listen-save': {
        const bid = el.dataset.id;
        const groups = [...document.querySelectorAll(`[data-listen-group][data-bid="${CSS.escape(bid)}"]:checked`)].map((x) => x.dataset.listenGroup);
        const staffBox = document.querySelector(`[data-listen-staff][data-bid="${CSS.escape(bid)}"]`);
        const val = { groups, staff: staffBox?.checked ? staffNumbers() : [] };
        const b = (ctx.bridges || []).find((x) => x.bridge_id === bid);
        const names = new Map((Array.isArray(b?.state?.groups) ? b.state.groups : []).map((g) => [g.id, g.name]));
        for (const r of chatsRead(s, bid)) for (const g of r.groups || []) if (!names.get(g.jid)) names.set(g.jid, g.label);
        el.disabled = true;
        try {
          // 1. The Bridge's own list (bridges.listen): the gate the Bridge reads at its heartbeat.
          await rpc('bridge_control', { bid, action: 'listen', val }, await ctx.hotelDeps());
          // 2. The hotel's record of the choice (pack 24), saved with apply_changes like every setting, so the ticks and
          //    "Where Nudge posts jobs" survive a reload. Staff numbers are not copied here (they are in Staff).
          const at = new Date().toISOString();
          act('chats the Bridge reads', (st) => {
            const others = (st.connections || []).filter((c) => c.id !== READS + bid);
            st.connections = [...others, { id: READS + bid, kind: 'group', reads: true, bridge: bid, groups: groups.map((jid) => ({ jid, label: String(names.get(jid) || 'Unnamed group').slice(0, 60) })), staff: val.staff.length, at, by: who }];
            pushAudit(st, who, 'setting_changed', `chats the Bridge reads: ${groups.length ? groups.map((j) => names.get(j) || j).join(', ') : 'no groups'}${val.staff.length ? `, 1-to-1 chats from ${val.staff.length} staff` : ''}`, at);
          });
          if (ui.listenDraft) delete ui.listenDraft[bid];
          toast(groups.length || val.staff.length ? 'Saved: the Bridge reads only these chats from its next heartbeat (within a minute or two)' : 'Saved: the Bridge reads no chats');
        } catch (err) { toast(`Not saved: ${err.message}`); }
        el.disabled = false;
        return ctx.render();
      }
      case 'bridges-refresh': await ctx.refreshBridges(); return toast('Status read from the Bridge\'s heartbeat');
      case 'bridge-pause': {
        const action = el.dataset.on;
        try { await rpc('bridge_control', { bid: el.dataset.id, action }, await ctx.hotelDeps()); toast(action === 'pause' ? 'Paused: the Bridge reads nothing until you resume' : 'Resumed'); } catch (err) { toast(`Not changed: ${err.message}`); }
        return ctx.refreshBridges();
      }
      case 'bridge-revoke-ask': ui.revokeAsk = el.dataset.id; return ctx.render();
      case 'bridge-revoke-no': ui.revokeAsk = null; return ctx.render();
      case 'bridge-revoke': {
        ui.revokeAsk = null;
        try { await rpc('bridge_control', { bid: el.dataset.id, action: 'revoke' }, await ctx.hotelDeps()); toast('Revoked: that Bridge\'s key no longer works. On its computer, run turndown-bridge unlink.'); } catch (err) { toast(`Not revoked: ${err.message}`); }
        return ctx.refreshBridges();
      }
      case 'actf': ui.actFilter = el.dataset.f; return ctx.render();
      case 'signout': if (ctx.signOut) return ctx.signOut(); clearAuth(); toast('Signed out'); return ctx.render();
      case 'firstrun': return ctx.openSignedIn ? ctx.openSignedIn() : ctx.startFirstRun?.();
      case 'reset': if (!data.isDemo()) return; ctx.S = data.reset(); toast('The demo hotel is back to the start'); return;
      case 'copy-invite': {
        // The WhatsApp group's own link, once someone saved it. Without one there is nothing real to copy: say so on
        // the page (no jump to another screen), with the way to add it and the sign-in link for managers.
        if (!s.inviteLink) { ui.inviteHelp = true; ctx.render(); document.querySelector('.invite-help')?.scrollIntoView({ block: 'nearest' }); return toast('No staff group link saved yet: see the note under the button'); }
        return copyText(s.inviteLink, 'Invite link copied');
      }
      case 'copy-signin': return copyText(signinLink(), 'Sign-in link copied');
      case 'qr-download': {
        const l = reportLink();
        if (!l) return toast('The report link is still being read');
        const base = `${s.demo ? 'turndown-demo' : (s.name || 'hotel').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'hotel'}-report-qr`;
        let blob; let name;
        try { blob = await qrPng(l); name = base + '.png'; } catch { blob = new Blob([qrSvg(l, { margin: 2, width: 600 })], { type: 'image/svg+xml' }); name = base + '.svg'; }
        const href = URL.createObjectURL(blob);
        const a = document.createElement('a');
        if ('download' in a) {
          a.href = href; a.download = name;
          document.body.appendChild(a); a.click(); a.remove();
          ui.qrDone = { name, href, opened: false };
          toast(`QR downloaded: ${name}`);
        } else {
          // No downloads in this browser (some in-app browsers): show the picture in a new tab to save or print.
          window.open(href, '_blank', 'noopener');
          ui.qrDone = { name, href, opened: true };
          toast('QR opened in a new tab: save or print it from there');
        }
        return ctx.render();
      }
      case 'export-csv': {
        const rows = [['ticket', 'where', 'task', 'status', 'assigned to', 'created', 'completed']];
        for (const t of s.tickets) rows.push([t.no ? '#' + t.no : t.id, t.location ? (t.location.kind === 'room' ? 'Room ' + t.location.id : (s.areas.find((a) => a.id === t.location.id) || {}).label || t.location.id) : '', t.task || t.title, t.state, actorName(t.assignee), t.createdAt, t.doneAt || '']);
        const csv = rows.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = `${s.demo ? 'turndown-demo' : (s.name || 'hotel').replace(/[^\w]+/g, '-').toLowerCase()}-tickets.csv`;
        document.body.appendChild(a); a.click(); a.remove();
        act('export', (st) => pushAudit(st, who, 'data_exported', 'tickets CSV', now));
        return toast(`Exported ${s.tickets.length} tickets as CSV${s.demo ? ' (the demo, on this device only)' : ''}`);
      }
      default:
    }
  } catch (err) { toast(err.message); }
}


// ---------------------------------------------------------------- the Settings page: six cards and the Staff chat panel
export const SETTINGS_KEYS = ['hotel', 'staff', 'chat', 'rules', 'safety', 'billing'];
const lastReceived = (s) => { const m = Object.values(s.messages).sort((a, b) => b.at.localeCompare(a.at))[0]; if (!m) return 'Nothing yet'; return `${sameDay(m.at) ? 'Today' : shortDate(m.at)}, ${hhmm(m.at)}`; };
export function chatStatus(s) {
  if (!s.demo) return ctx.bridges ? bridgeStatus() : ctx.bridgesError ? { state: 'unknown', label: 'Could not check', tone: 'warn' } : { state: 'unknown', label: 'Checking…', tone: 'warn' };
  const c = links(s)[0] || {};
  return connectionStatus({ demo: true, status: c.status, lastSeen: c.lastSeen, offlineMinutes: c.offlineMinutes });
}
const onOff = (on) => `<span class="pill ${on ? 'sage' : ''}">${on ? 'On' : 'Off'}</span>`;
function card(key, ic, title, desc, rows, btn = 'Edit') {
  return `<article class="card scard" data-card="${key}"><div class="head"><span class="ic">${icon(ic)}</span><div><h3>${esc(title)}</h3><p>${esc(desc)}</p></div></div>
    <div class="sum">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><span>${v}</span></div>`).join('')}</div>
    <div class="foot"><button class="btn small ghost" type="button" data-sact="open" data-k="${key}">${esc(btn)}</button></div></article>`;
}
export function viewSettings() {
  const s = S();
  if (real() && !managesHotel()) {
    return `<div class="page-h"><div><h1>Settings</h1><p>${esc(s.name)}'s settings, staff, rooms, chat link and access are changed by its owner or a manager.</p></div></div>
      <div class="cards6">${card('billing', 'card', 'Account & help', 'Your sign-in, your access and help.', [['Signed in as', esc(me().name || signedInUser()?.name || '')], ['Access', esc(APP_ROLES[me().role]?.label || me().role)]], 'Open')}</div>`;
  }
  if (real()) loadReportToken();
  const n = (d) => onTeam(s).filter((x) => x.department === d).length;
  const st = chatStatus(s);
  const p = s.policy;
  const link = reportLink();
  const cards = [
    card('hotel', 'hotel', 'Hotel details & room list', 'Hotel name, rooms, floors, common areas and your property system (PMS).', [['Hotel', esc(s.name)], ['Rooms', esc(roomSummary(s, { short: true }))], ...(real() ? [['Time zone', esc(zoneLabel())]] : []), ['PMS', '<span class="pill soon">Coming soon</span>']]),
    card('staff', 'users', 'Staff & assignments', 'Add staff, departments and who may take over.', [['Staff', `${onTeam(s).length} staff`], ['Teams', `${n('management')} management, ${n('housekeeping')} housekeeping, ${n('maintenance')} maintenance, ${n('front_desk')} front desk`]]),
    card('chat', 'chat', 'Chat connection', 'The authorised WhatsApp chat for staff updates and reports.', [['Status', `<span class="pill ${tone(st)}" data-conn-status>${esc(st.label)}</span>`], ...(st.state === 'none' && !s.demo ? [['Next step', '<button type="button" class="linkbtn" data-sact="open" data-k="chat">Create pairing code</button>']] : []), ...(!s.demo && ctx.bridges ? [['Sending', sendPill(bridgeSends())]] : []), ['Last received', esc(lastReceived(s))]]),
    card('rules', 'spark', 'Nudge rules', 'How Nudge understands, records and updates tickets.', [['Auto-create', onOff(isAutomatic(p, 'routine_tickets'))], ['Auto-match', onOff(isAutomatic(p, 'photo_matching') && isAutomatic(p, 'duplicates'))], ['Reminders', onOff(isAutomatic(p, 'overdue') && isAutomatic(p, 'followup_drafts'))], ['Assignment', esc(ASSIGN_MODES[assignModeFor(p, null)].label)], ['Approval required', `<span class="pill sage">${icon('lock')}On</span>`], ...(s.demo ? [['Pause', onOff((links(s)[0] || {}).status === 'paused')]] : [])]),
    card('safety', 'shield', 'Safety & audit', 'Access, permissions, activity log and data export.', [['Role-based access', `${s.users.length} ${s.users.length === 1 ? 'person' : 'people'}`], ['Audit log', `${s.audit.length} entries`], ['Export (CSV)', 'Ready']]),
    card('billing', 'card', 'Plan and billing', 'Your plan, receipts, payment details and help.', [...planCardRows(), ['Help centre', '<a href="index.html#how">How it works</a>'], ['Contact support', s.demo ? 'support@turndown.demo' : '<span class="pill soon">Coming soon</span>']], 'Open'),
  ];
  const mail = `mailto:?subject=${encodeURIComponent(`Join the ${s.name} staff chat`)}&body=${encodeURIComponent(`Hello,\n\nPlease join our staff chat for job updates, photos and new issues${s.inviteLink ? `:\n${s.inviteLink}` : '.'}\n${link ? `\nIf WhatsApp is not working, you can report a problem here without logging in:\n${link}\n` : ''}`)}`;
  const qr = link ? qrSvg(link) : '';
  const reportCard = `<section class="card report-url" aria-label="Staff report link"><div class="spread"><h2 style="margin:0;font-size:1.05rem">${icon('link')} Staff report link</h2>${s.demo ? '<span class="pill demo">Demo</span>' : ''}</div>
      ${link ? `<p class="url" data-report-url>${esc(link)}</p><div class="row"><button class="btn small" type="button" data-sact="copy-link">${icon('copy')} Copy link</button><a class="btn small ghost" href="${esc(link)}" target="_blank" rel="noopener">Open</a><a class="btn small ghost" href="${esc(stickerHref())}" target="_blank" rel="noopener">${icon('qr')} Printable QR</a></div>
      <p class="muted small" style="margin:0">Staff open it on their phone to report a problem: no app, no login, any language. ${s.demo ? 'Demo: reports stay in the browser they were written in.' : 'Reports from it land on this board. Keep it to your staff.'}</p>` : `<p class="muted small" style="margin:0">${ctx.reportTokenError ? `Your hotel's link could not be read (${esc(ctx.reportTokenError)}). Reload the page to try again.` : 'Reading your hotel\'s link…'}</p>`}</section>`;
  return `<div class="page-h"><div><h1>Settings</h1><p>Set up your hotel, team, chat, Nudge rules and access.</p></div></div>
    <div class="set-grid">
      <div class="cards6">${cards.join('')}</div>
      <aside class="card chatpanel" aria-label="Staff chat">
        <h2>${icon('chat')} Staff chat</h2>
        <p class="small" style="margin:0">The authorised staff chat where your team sends updates, photos and new issues to Turndown.</p>
        <div class="sec"><h3>Invite staff to the chat</h3><p class="small muted">${s.inviteLink ? 'Share the join link' : 'Add the group\'s join link in Chat connection'}, or use the hotel QR as a fallback.</p>
          <div class="row"><button class="btn small" type="button" data-sact="copy-invite">${icon('link')} Copy invite link</button><a class="btn small ghost" href="${esc(mail)}">${icon('mail')} Email invite</a></div>
          ${ui.inviteHelp && !s.inviteLink ? `<div class="note info small invite-help" role="status"><p style="margin:0">No WhatsApp group link is saved yet, so there is no chat invite to copy. Staff join the group in WhatsApp itself (the group's name, then Invite via link). Paste that link in Chat connection and this button copies it.</p><button type="button" class="linkbtn" data-sact="open" data-k="chat">Add the group link</button>
            <p style="margin:8px 0 0">Inviting a manager or supervisor to Turndown itself? Give them access in Safety &amp; audit, then send them the sign-in link:</p>${signinLinkBox()}</div>` : ''}</div>
        <div class="sec"><h3>Hotel QR (fallback)</h3><div class="qrbox"><span class="qr" role="img" aria-label="QR code to ${s.demo ? 'the demo' : 'your hotel\'s'} staff report page">${qr || '<small class="muted">Reading…</small>'}</span><div><p class="small" style="margin:0 0 8px">Staff scan it to report a problem without WhatsApp. No app, no login.${s.demo ? ' (Demo: reports stay in that browser.)' : ''}</p><button class="btn small ghost" type="button" data-sact="qr-download">${icon('download')} Download QR</button>${ui.qrDone ? `<p class="small qr-done" role="status" data-qr-done>${icon('check')} ${ui.qrDone.opened ? 'QR opened in a new tab' : `QR downloaded as <b>${esc(ui.qrDone.name)}</b> (in your Downloads)`}. <a href="${esc(ui.qrDone.href)}" target="_blank" rel="noopener">Open the picture</a></p>` : ''}</div></div></div>
        <div class="sec health"><h3>Connection health</h3>
          <div><span>Status</span><span class="row tight"><i class="dot ${st.tone === 'ok' ? '' : st.tone === 'warn' ? 'warn' : 'bad'}"></i><b>${esc(s.demo ? st.label.replace(/ \(demo\)$/, '') : st.label)}</b>${s.demo ? '<span class="pill demo">Demo</span>' : ''}</span></div>
          <div><span>Last received</span><span>${esc(lastReceived(s))}</span></div>
          <div><span>Incoming source</span><span>Staff chat (authorised WhatsApp) and the report link</span></div>
</div>
        <div class="sec"><h3>Backup options</h3>
          <div class="copyrow"><span class="small" style="font-weight:600">Email</span><span class="small muted"><span class="pill soon">Coming soon</span> Meanwhile paste emails into <a href="#new/import">Import</a>.</span></div>
          <div class="copyrow"><span class="small" style="font-weight:600">Report link</span><button class="btn small ghost" type="button" data-sact="copy-link">${icon('link')} Copy</button>${link ? `<a class="btn small ghost" href="${esc(stickerHref())}" target="_blank" rel="noopener">Sticker</a>` : ''}</div></div>
      </aside>
    </div>
    ${reportCard}`;
}

const DRAWERS = {
  hotel: ['Hotel details & room list', () => PAGES.hotel()],
  staff: ['Staff & assignments', () => PAGES.people() + '<h2 style="margin-top:22px">Teams and who may take over</h2>' + PAGES.roles()],
  chat: ['Chat connection', () => {
    const st = chatStatus(S());
    return (S().demo ? `<div class="card flat"><div class="spread"><b>Status</b><span class="pill ${tone(st)}">${esc(st.label)}</span></div><p class="muted small" style="margin:8px 0 0">This is the demo hotel, so the status is labelled demo. A real hotel's status comes only from its Bridge heartbeat: it says Connected only when the Bridge has reported in within the last 3 minutes and WhatsApp is linked.</p></div>` : '')
      + PAGES.connections()
      + `<h2>Test with a throwaway number</h2><div class="card flat"><p style="margin:0">Before any real hotel, the Bridge must be tested on a spare WhatsApp number that nobody depends on. <b>Not done yet.</b></p></div>`
      + '<h2>Monitoring</h2>' + PAGES.monitoring() + '<h2>Backups that work without WhatsApp</h2>' + PAGES.backup();
  }],
  rules: ['Nudge rules', () => PAGES.assignment() + '<h2 style="margin-top:22px">What Nudge does by itself</h2>' + PAGES.automation() + '<h2 style="margin-top:22px">Sign-off rules</h2>' + PAGES.signoff() + '<h2 style="margin-top:22px">When Nudge asks you</h2>' + PAGES.approvals()],
  safety: ['Safety & audit', () => `<div class="card flat"><div class="spread"><div><b>Export (CSV)</b><br><small class="muted">Every ticket ${S().demo ? 'in this demo' : 'in the board\'s record'}, downloaded on this device.</small></div><button class="btn small" data-sact="export-csv">${icon('download')} Export</button></div></div>` + '<h2 style="margin-top:18px">Who can see this hotel</h2>' + PAGES.permissions() + '<h2 style="margin-top:22px">Activity log</h2>' + PAGES.activity()],
  // Owners and managers (and the demo): Plan and billing first. Supervisors and view-only people: account and help.
  billing: [() => (real() && !managesHotel() ? 'Account & help' : 'Plan and billing'), () => {
    const plan = real() && !managesHotel() ? '' : PAGES.subscription() + '<h2 style="margin-top:18px">Help</h2>';
    return plan + PAGES.support() + `<h2 style="margin-top:18px">${S().demo ? 'Account and demo' : 'Account'}</h2>` + PAGES.account();
  }],
};
export function settingsDrawer(key) {
  const d = DRAWERS[key];
  if (!d) return '';
  const title = typeof d[0] === 'function' ? d[0]() : d[0];
  if (real() && !managesHotel() && key !== 'billing') return `<p class="eyebrow">Settings</p><h1 style="font-size:1.5rem">${esc(title)}</h1><p class="muted">Only the hotel's owner or a manager can see and change this.</p>`;
  return `<p class="eyebrow">Settings</p><h1 style="font-size:1.5rem">${esc(title)}</h1><div class="drawer-body" data-drawer="${key}">${d[1]()}</div>`;
}
