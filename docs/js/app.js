// Turndown manager app: Board, Rooms, Handover, Settings, and New ticket (reached by its button).
// For the manager and the people the manager authorises. Staff never use it: they talk in their WhatsApp chat.
// Signed out it runs the clearly labelled DEMO hotel kept in this browser (on the demo clock). Signed in it runs the
// person's own hotel from its database (js/data.js), on the real clock in the hotel's time zone, with what their role
// allows (core/access.js).
import * as data from './data.js?v=24';
import { icon, logoMark } from './icons.js?v=24';
import {
  ctx, esc, $, ago, hhmm, dayTime, me, may, mayWork, managesHotel, isPerson, signedInUser, where, actorName, avatar, toast, openSheet, closeSheet, sheetBody,
  thumb, photoOf, hydratePhotos, emptyState, PRIORITY_LABEL, HK_LABEL, LANG_NAMES, DEPARTMENTS,
  isWide, first, ticketNo, taskOf, ACTIVE, waitingItems, checkingItems, awaitingSignoff, isWaiting, statusPill, lastUpdate, bridgeStatus, bridgeSends,
  isHeld, WAIT_WORDS, prioChip, testChip, sourceWords, willQueue,
} from './shell.js?v=24';
import { messageCard, draftsWaiting, approve as approveMsg, reject as rejectMsg, retry as retryMsg, postJob, copyBody, postLine, forTextarea, fromTextarea, quietNow, quietWords } from './messages.js?v=24';
import { setZone, todayStart, wallNow, atWall, ymdOf, dateWords, shortDate, toLocalInput, fromLocalInput, dueWords } from './time.js?v=24';
import { roomFloors, floorName, roomSummary, floorOf, floorIsDerived } from './rooms.js?v=24';
import { viewSettings, settingsDrawer, settingsClick, settingsChange, SETTINGS_KEYS } from './settings.js?v=24';
import { loadPlan, planBanner, planReturn } from './plan.js?v=24';
import {
  ingest, classify, signOff, reopen, correct, cancelTicket, managerAssign, managerComplete, resolveAttention,
  setWaiting, endWaiting, WAIT_REASONS, locationHistory, openAttention, ticketById, archiveTicket,
  claimedBy, POST_KINDS, staffGroup, chatLangs,
} from '../core/conversation.js?v=24';
import { assignModeFor } from '../core/policy.js?v=24';
import { postBody } from '../core/claimtext.js?v=24';
import { monitor, isOverdue, dueAt } from '../core/monitor.js?v=24';
import { draftFromManager, confirmDraft, suggestDepartment } from '../core/create.js?v=24';
import { prepareHandover } from '../core/handover.js?v=24';
import { handSendLinks } from '../core/channels.js?v=24';
import { createDraft, approve } from '../core/outbox.js?v=24';
import { parseChatExport, readList, readEmail } from '../core/ingest.js?v=24';
import { locationLabel, extractLocation } from '../core/locations.js?v=24';
import { sampleChat, SAMPLE_LIST, SAMPLE_EMAIL, SAMPLE_CALL } from './samples.js?v=24';
import { authStorage } from './session.js?v=24';
import { readPhoto, photoBlob } from './photo.js?v=24';
import { readSession, myHotel, createHotel, mountFirstRun, mountNotice, unmountNotice, clearSession, errorWords, loadConfig, rpc, select, uploadPhoto, READ_TIMEOUT } from './hotel.js?v=24';

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__turndownUp = true; // js/boot.js: the app's code has loaded (no "slow" note on the first screen)

const view = $('#view');
const ui = ctx.ui;
Object.assign(ui, {
  q: '', dept: 'all', tab: 'open', sel: null, reassign: null, editing: null, sheet: null,
  roomFilter: 'all', room: null,
  shift: null, hoDate: null, hoText: null, hoKey: null, hoEdit: false,
  nt: null, imp: { source: 'whatsapp', text: '', items: null, result: null },
});
const S = () => ctx.S;
const real = () => !!ctx.S && !ctx.S.demo;
// Every change goes through data.act(label, fn): fn(state) runs now and is saved (the demo: this browser; a real
// hotel: its database, done again on a fresh record if someone saved first). fn must use the state it is given.
const act = (label, fn) => data.act(label, fn);

// ---------------------------------------------------------------- chrome
const TABS = [['board', 'Board', 'board'], ['rooms', 'Rooms', 'rooms'], ['handover', 'Handover', 'handover'], ['settings', 'Settings', 'gear']];
function route() {
  const raw = location.hash.slice(1) || 'board';
  const [path, query] = raw.split('?');
  const [page, sub] = path.split('/');
  const q = new URLSearchParams(query || '');
  if (page === 'needs') return { page: 'board', sub: null, q, needs: true };
  const ok = page === 'new' || TABS.some((p) => p[0] === page);
  return { page: ok ? page : 'board', sub: sub || null, q };
}
const footDemo = () => `<b>Demo hotel.</b> ${esc(S().name)} is invented: its people, rooms, messages and photos (AI-made). Kept on this device. Nothing is ever sent.`;
const ROLE_WORD = { owner: 'owner', manager: 'manager', supervisor: 'supervisor', viewer: 'view only' };
function drawChrome(page) {
  const foot = $('.app-foot .bar > span');
  if (foot) foot.innerHTML = real() ? `<b>${esc(S().name)}.</b> Signed in as ${esc(me().name || signedInUser()?.name || 'you')} (${ROLE_WORD[me().role] || me().role}). Times in ${esc((S().tz || '').replace(/_/g, ' '))} time. Turndown sends nothing by itself.` : footDemo();
  $('#reset').hidden = real();
  const chip = $('#hotelname');
  if (chip && real() && !chip.hidden && chip.textContent !== S().name) chip.textContent = S().name;
  $('#nav').innerHTML = TABS.map(([id, label, ic]) => `<a href="#${id}" class="${page === id ? 'on' : ''}" ${page === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('');
  $('#newbtn').classList.toggle('on', page === 'new');
  $('#newbtn').hidden = !may('manage');
  for (const a of document.querySelectorAll('.app-foot a[href="#new/import"]')) a.hidden = !managesHotel();
}

// ---------------------------------------------------------------- BOARD
const sinceMidnight = () => todayStart();
// A removed ticket (pack 22: archivedAt) leaves every list; its history stays (timeline, activity log, export).
const SHOWN = (t) => !t.archivedAt;
function waitingTickets() { const s = S(); return s.tickets.filter((t) => t.state !== 'verified' && t.state !== 'cancelled' && isWaiting(s, t)); }
// Jobs a person marked waiting (for a part, the guest...): still open, not chased.
function heldTickets() { return S().tickets.filter(isHeld); }

function nudgeLine(e) {
  const s = S();
  const t = e.ticketId ? ticketById(s, e.ticketId) : null;
  const what = t ? `${where(t)}` : e.detail;
  switch (e.action) {
    case 'created': return `created ${t ? `ticket ${ticketNo(t)} for ${where(t)}` : 'a ticket'}`;
    case 'assigned': return `gave ${what} to ${t ? first(actorName(t.assignee)) : 'the team'}`;
    case 'reassigned': return `handed ${what} to a volunteer`;
    case 'accepted': return `updated ${what} to Accepted`;
    case 'in_progress': return `updated ${what} to In progress`;
    case 'completed': return `updated ${what} to ${t?.state === 'done' ? 'Awaiting approval' : 'Done'}`;
    case 'signed_off': return `updated ${what} to Done`;
    case 'recorded_in_history': return `updated ${what} to Done`;
    case 'duplicate_flagged': return `folded a repeat report into ${what}`;
    case 'recurring_fault': return `flagged a recurring fault in ${what}`;
    case 'photo_attached': return `logged a photo on ${what}`;
    case 'room_status': return `updated ${e.detail.replace(/: \w+ -> /, ' to ')}`;
    case 'claimed': return `recorded ${t?.assignee ? first(actorName(t.assignee)) : 'someone'} on ${what} (said "on it")`;
    case 'drafted_post': return `drafted a staff chat post for ${what}`;
    default: return e.action.startsWith('flagged_') ? `flagged ${e.detail}` : `${e.action.replace(/_/g, ' ')} ${what || ''}`;
  }
}

// The rows of each Board tab, from the one ticket list. The tab counts are the lengths of these same lists, so a
// tab always shows as many rows as its number says.
//   Open: live jobs (not finished). Waiting: jobs that need your yes (finished and waiting for sign-off, or a
//   suggestion to confirm), and jobs a person marked waiting (for a part, the guest...). Done: jobs finished and
//   signed off today.
function tabTickets(tab) {
  const s = S();
  if (tab === 'waiting') { const a = waitingTickets(); return [...a, ...heldTickets().filter((t) => !a.includes(t))]; }
  if (tab === 'done') { const start = sinceMidnight(); return s.tickets.filter((t) => SHOWN(t) && t.state === 'verified' && new Date(t.doneAt || t.updatedAt) >= start); }
  return s.tickets.filter(ACTIVE);
}
function filteredTickets(tab = ui.tab) {
  const s = S();
  const q = ui.q.trim().toLowerCase();
  let list = tabTickets(tab);
  if (ui.dept === 'unassigned') list = list.filter((t) => !t.assignee);
  else if (ui.dept !== 'all') list = list.filter((t) => t.department === ui.dept);
  if (q) list = list.filter((t) => [taskOf(t), t.title, where(t), ticketNo(t), actorName(t.assignee), t.text, ...t.messageIds.map((id) => s.messages[id]?.text || '')].join(' ').toLowerCase().includes(q));
  // Newest chat update first; within the same minute, live work above finished work.
  const last = (t) => lastUpdate(s, t).at || t.updatedAt;
  const minute = (t) => Math.floor(new Date(last(t)).getTime() / 60000);
  return [...list].sort((a, b) => minute(b) - minute(a) || (ACTIVE(b) - ACTIVE(a)) || last(b).localeCompare(last(a)));
}
// What happened today (the hotel's day), counted from the record itself: tickets created (by anyone, any route),
// status changes on tickets (assigned, accepted, started, completed, signed off, reopened, cancelled; by a person or
// by Nudge), and messages read in from the staff chat, the report link or an import.
const STATUS_EVENTS = new Set(['state', 'reassigned', 'reopened', 'waiting', 'resumed']);
function todayCounts(s) {
  const start = sinceMidnight();
  const today = (at) => !!at && new Date(at) >= start;
  let changes = 0;
  for (const t of s.tickets) for (const e of t.events || []) if (STATUS_EVENTS.has(e.type) && today(e.at)) changes++;
  return { created: s.tickets.filter((t) => today(t.createdAt)).length, changes, messages: Object.values(s.messages || {}).filter((m) => today(m.at)).length };
}
const countWords = ({ created, changes, messages }) => `Today: ${created} ticket${created === 1 ? '' : 's'} created, ${changes} status change${changes === 1 ? '' : 's'}, ${messages} message${messages === 1 ? '' : 's'} read`;

function jobRow(t) {
  const s = S();
  const lu = lastUpdate(s, t);
  return `<tr data-act="open-ticket" data-id="${t.id}" tabindex="0" class="${ui.sel === t.id && isWide() ? 'sel' : ''}">
    <td class="c-rt"><div class="rt"><b>${esc(where(t))}</b><span>${esc(taskOf(t))}</span><span class="chips-mini">${prioChip(t)}${testChip(t)}</span></div></td>
    <td class="c-who">${t.assignee ? `<span class="who-cell">${avatar(t.assignee, 26)}${esc(first(actorName(t.assignee)))}</span>` : '<span class="muted">Unassigned</span>'}</td>
    <td class="c-st"><div class="st-cell">${statusPill(s, t)}</div></td>
    <td class="c-last"><div class="lastup">${lu.photo ? thumb(t) : ''}<div><div class="q">${lu.by ? '“' + esc(lu.text) + '”' : esc(lu.text)}</div><small>${lu.by ? esc(first(lu.by)) + ' · ' : ''}${ago(lu.at)}</small></div></div></td>
  </tr>`;
}

function viewBoard() {
  const s = S();
  const open = tabTickets('open');
  const drafts = draftsWaiting(s);
  // Waiting for approval: jobs that need your yes (including a message about them waiting) and messages about no job.
  const waiting = waitingTickets().length + drafts.filter((m) => !m.ticketId).length;
  const held = heldTickets().length;
  const checking = checkingItems(s);
  const today = todayCounts(s);
  const autos = s.audit.filter((e) => e.auto && !e.action.startsWith('flagged_') && !e.action.startsWith('resolved_'));
  const latest = autos[autos.length - 1];
  const conn = openAttention(s).filter((a) => a.type === 'connection');
  if (real() && !s.tickets.length) return emptyBoard();
  const list = filteredTickets();
  const counts = { open: filteredTickets('open').length, waiting: filteredTickets('waiting').length, done: filteredTickets('done').length };
  if (isWide() && (!ui.sel || !ticketById(s, ui.sel))) ui.sel = (list.find((t) => t.state === 'in_progress' && t.photos.length) || list[0])?.id || null;
  const sel = ui.sel ? ticketById(s, ui.sel) : null;
  const depts = [['all', 'All departments'], ['housekeeping', 'Housekeeping'], ['maintenance', 'Maintenance'], ['front_desk', 'Front desk'], ['unassigned', 'Unassigned']];
  const tab = (k, l, n) => `<button type="button" class="tab ${ui.tab === k ? 'on' : ''}" data-act="tab" data-tab="${k}" aria-pressed="${ui.tab === k}">${l}${n != null ? ` <span class="n">${n}</span>` : ''}</button>`;
  return `
  <div class="page-h"><div><h1>Live board</h1><p id="board-sub">${open.length} open · ${waiting} waiting for approval${held ? ` · ${held} marked waiting` : ''}</p></div></div>
  ${bridgeWarning()}${planBanner()}
  ${conn.map((a) => `<div class="note warn" role="alert">${icon('alert')} <b>${esc(a.title)}</b><br><small>${esc(a.detail)}</small> <button class="linkbtn" data-act="set-open" data-k="chat">Check the chat connection</button></div>`).join('')}
  <section class="nudge-strip" aria-label="What Nudge did">
    <span class="who"><span class="nudge-mark">${icon('spark')}</span>Nudge</span>
    <span class="txt">${countWords(today)} · <button type="button" class="linkbtn strip-link" data-act="needs">${checking.length} issue${checking.length === 1 ? '' : 's'} need${checking.length === 1 ? 's' : ''} checking</button></span>
    ${latest ? `<span class="just">${icon('check')} ${Date.now() - new Date(latest.at) < 120000 ? 'Just now' : ago(latest.at)}: ${esc(nudgeLine(latest))}</span>` : ''}
  </section>
  ${drafts.length ? `<button type="button" class="msg-wait" data-act="messages" aria-label="${drafts.length} message${drafts.length === 1 ? '' : 's'} waiting for approval: open them">${icon('chat')}<span><b>${drafts.length} message${drafts.length === 1 ? '' : 's'} waiting for approval</b><small>${managesHotel() ? 'Approve &amp; queue or reject each one. Nothing is sent before you do.' : 'The owner or a manager approves them.'}</small></span><span class="go">Open</span></button>` : ''}
  <div class="split">
    <div>
      <div class="board-tools">
        <div class="tabs-row" role="group" aria-label="Show">${tab('open', 'Open', counts.open)}${tab('waiting', 'Waiting', counts.waiting)}${tab('done', 'Done', counts.done)}</div>
        <div class="filters">
          <label class="sr" for="dept">Department</label><select id="dept">${depts.map(([k, l]) => `<option value="${k}" ${ui.dept === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <label class="search">${icon('search')}<span class="sr">Search tickets</span><input type="search" id="q" placeholder="Search room, task, person" value="${esc(ui.q)}"></label>
        </div>
      </div>
      ${list.length ? `<p class="muted small phone-only tap-hint">Tap a job to see its photo, chat and timeline.</p>` : ''}
      ${list.length ? `<table class="jobs"><thead><tr><th>Room &amp; task</th><th>Assigned to</th><th>Status</th><th>Last chat update</th></tr></thead><tbody>${list.map(jobRow).join('')}</tbody></table>` : emptyState(ui.q.trim() || ui.dept !== 'all' ? 'Nothing matches.' : ui.tab === 'done' ? 'Nothing finished and signed off today yet.' : ui.tab === 'waiting' ? 'Nothing waiting for your approval, and no job marked waiting.' : 'Nothing open.')}
    </div>
    <aside class="side card" id="side" aria-label="Ticket">${sel ? ticketPanel(sel) : emptyState('Choose a ticket to see its chat and timeline.')}</aside>
  </div>`;
}

// A real hotel's first view: nothing invented, and ONE clear next step (rooms first if there are none, otherwise the
// first ticket). The other ways jobs arrive (the team, WhatsApp, the report link and its QR) are one tap further.
function emptyBoard() {
  const s = S();
  let next = '';
  if (managesHotel() && !s.rooms.length) next = `<p class="next"><b>Next: set up your rooms.</b> Turndown knows where a job is by its room number.</p><a class="btn" href="#rooms">${icon('rooms')} Set up rooms</a>`;
  else if (may('manage')) next = `<p class="next"><b>Next: create the first job.</b> Say what needs doing and where; assigning someone is optional.</p><a class="btn" href="#new">${icon('plus')} Create the first ticket</a>`;
  const more = [];
  if (managesHotel()) {
    if (!s.staff.length) more.push(`<li><b>Add your team</b> in <a href="#settings/staff">Settings, Staff</a>: names as they show in WhatsApp, and their department.</li>`);
    more.push(`<li><b>Let staff report from their phones:</b> the report link and its printable QR are in <a href="#settings">Settings</a>. Reports from it land here.</li>`);
    more.push(`<li><b>Connect the staff WhatsApp chat</b> in <a href="#settings/chat">Settings, Chat connection</a> (a Bridge, paired with a one-time code).</li>`);
  }
  return `<div class="page-h"><div><h1>Live board</h1><p id="board-sub">0 open · 0 waiting for approval</p></div></div>
    ${bridgeWarning()}${planBanner()}
    <div class="card empty-start" style="max-width:720px"><h2 style="margin-top:0">No jobs yet</h2>
      <p style="margin:0">${esc(s.name)}'s board is empty: nothing has been reported in the connected chat or the report link, and nobody has created a job.</p>
      ${next || '<p class="muted">You have view-only access: jobs appear here as soon as they are reported.</p>'}
      ${more.length ? `<details class="later"><summary>Other ways jobs reach this board</summary><ul class="steps">${more.join('')}</ul></details>` : ''}</div>`;
}
// The staff chat link, from the Bridge's own heartbeat (owners and managers can read it).
function bridgeWarning() {
  if (!real() || !ctx.bridges) return '';
  const st = bridgeStatus();
  if (st.state === 'none' || st.state === 'connected' || st.state === 'paused') return '';
  return `<div class="note warn" role="alert">${icon('alert')} <b>Staff chat: ${esc(st.label)}</b><br><small>${esc(st.detail || 'Jobs reported in the chat meanwhile are read when it is back. Staff can use the report link.')}</small> <button class="linkbtn" data-act="set-open" data-k="chat">Check the chat connection</button></div>`;
}

// ---------------------------------------------------------------- the ticket panel (side panel on desktop, bottom sheet on phones)
function timelineFor(t) {
  const s = S();
  const items = [];
  const who = (by) => (by === 'nudge' ? 'Nudge' : actorName(by));
  let lastClaim = null;
  // The manager's own assignment is part of "Manager created ticket"; recurring faults show on the Rooms page.
  for (const e of t.events) {
    const auto = e.by === 'nudge' || e.auto;
    if (e.type === 'recurring') continue;
    const m = e.messageId ? s.messages[e.messageId] : null;
    let title = '';
    let sub = '';
    if (e.type === 'created') { title = auto || t.source !== 'manager' ? 'Nudge created ticket' : 'Manager created ticket'; sub = auto && m ? (m.source === 'web' ? `From ${first(m.fromName)}'s report (staff report link)` : m.source === 'import' ? `From an imported line (${first(m.fromName)})` : `From ${first(m.fromName)}'s message on ${sourceWords(s, m)}`) : t.source === 'manager' ? `${actorName(e.by)} in Turndown` : ''; }
    else if (e.claim && e.type === 'state' && e.to === 'assigned') { title = `${actorName(e.assignee)} is on it`; sub = e.claim === 'chat' ? `Said "on it" in the staff chat${m?.text ? `: “${m.text}”` : ''}` : 'Tapped On it'; lastClaim = e.at; }
    else if (e.claim && e.type === 'state' && e.to === 'in_progress') { if (lastClaim === e.at) continue; title = `${actorName(e.by === 'nudge' ? t.assignee : e.by)} is on it`; sub = e.claim === 'chat' ? 'Said "on it" in the staff chat: in progress' : 'Tapped On it: in progress'; }
    else if (e.claim && e.type === 'note') { title = `${actorName(e.by === 'nudge' ? t.assignee : e.by)} is on it`; sub = e.claim === 'chat' ? 'Said "on it" in the staff chat' : 'Tapped On it'; }
    else if (e.handoff) { const why = { closer: 'someone is closer', break: 'on a break', busy: 'too busy', other: 'other reason' }[e.handoff.reason]; title = e.handoff.to ? `${actorName(e.handoff.from)} handed it to ${actorName(e.handoff.to)}` : `${actorName(e.handoff.from)} handed it back`; sub = [why ? `Why: ${why}` : '', e.handoff.to ? `Waiting for ${first(actorName(e.handoff.to))} to tap On it` : 'Back to unassigned: a new post waits for your approval'].filter(Boolean).join('. '); }
    else if (e.swap && e.type === 'state') continue;
    else if (e.swap && e.type === 'reassigned') { title = `${actorName(e.swap.to)} swapped with ${actorName(e.swap.from)}`; sub = e.swap.take && e.swap.take !== t.id ? `${first(actorName(e.swap.from))} takes ${ticketNo(ticketById(s, e.swap.take) || {}) || 'their job'}` : e.swap.take ? `In return for ${ticketNo(ticketById(s, e.swap.take) || {}) || 'another job'}` : 'Agreed on their own phone'; }
    else if (e.swap && e.type === 'note') { title = e.swap.declined ? `${actorName(e.swap.declined)} said no to a swap` : `${actorName(e.by)} asked ${actorName(e.swap.offered)} to swap`; sub = e.swap.declined ? 'Nothing changed' : 'Nothing changes until they say yes'; }
    else if (e.type === 'photo') { const fromStaff = m && m.from && s.staff.some((x) => x.id === m.from); title = fromStaff && (t.source === 'manager' || t.messageIds[0] !== m.id) ? 'Worker replied with photo' : fromStaff ? 'Worker reported with photo' : 'Photo logged as evidence'; sub = m ? `${first(m.fromName)}${m.text ? ': “' + m.text + '”' : ''}` : ''; }
    else if (e.type === 'state') {
      const to = { assigned: `Assigned to ${actorName(e.assignee)}`, accepted: 'Status set to Accepted', in_progress: 'Status set to In progress, work acknowledged', done: 'Status set to Completed', verified: 'Signed off', open: 'Back to unassigned', cancelled: 'Cancelled' }[e.to] || e.to;
      title = auto ? 'Nudge updated ticket' : `${who(e.by)} updated ticket`;
      sub = to + (m && m.text && !['assigned', 'in_progress'].includes(e.to) ? ` (“${m.text}”)` : '');
      if (e.to === 'done' && e.reason) sub = `${e.unassigned ? 'Completed with nobody assigned' : 'Status set to Completed'}. Reason: ${e.reason}`;
      if (e.to === 'assigned') { title = auto ? `Nudge assigned ${actorName(e.assignee)}` : `${who(e.by)} assigned ${actorName(e.assignee)}`; sub = m && m.text ? `From the message “${m.text}”` : ''; }
    } else if (e.type === 'reassigned') { title = auto ? 'Nudge reassigned ticket' : `${who(e.by)} reassigned ticket`; sub = `To ${actorName(e.assignee)}${e.reassignment === 'confirmed' ? ', a volunteer in the same team' : ''}`; }
    else if (e.type === 'recorded') { title = 'Recorded in room history'; }
    else if (e.type === 'duplicate') { title = 'Same issue reported again'; sub = e.note || ''; }
    else if (e.type === 'conflict') { title = 'Conflicting update'; sub = e.note || ''; }
    else if (e.type === 'suggestion') { title = 'Suggested reassignment'; sub = e.note || ''; }
    else if (e.type === 'recurring') { title = 'Recurring fault flagged'; sub = e.note || ''; }
    else if (e.type === 'waiting') { title = `${who(e.by)} marked it waiting`; sub = e.note || ''; }
    else if (e.type === 'resumed') { title = `${who(e.by)} ended the wait`; sub = e.note || ''; }
    else if (e.type === 'removed') { title = `${who(e.by)} removed it from the lists`; sub = 'History kept'; }
    else if (e.type === 'corrected') { title = `${who(e.by)} corrected the ticket`; sub = e.note || ''; }
    else if (e.type === 'progress' || e.type === 'note') { title = auto ? 'Nudge logged an update' : `${who(e.by)} added a note`; sub = e.note || ''; }
    else { title = e.type; sub = e.note || ''; }
    items.push({ at: e.at, title, sub, cls: auto ? 'nudge' : isPerson(e.by) ? 'mgr' : '', rank: e.type === 'created' ? 0 : e.type === 'photo' ? 2 : 3 });
  }
  for (const d of s.outbox.filter((x) => x.ticketId === t.id)) {
    if (d.createdBy === 'nudge') items.push({ at: d.createdAt, title: POST_KINDS.has(d.kind) ? 'Nudge drafted a staff chat post' : d.kind === 'claim_notice' ? 'Nudge drafted a notice for the staff chat' : 'Nudge drafted a message', sub: `To ${d.toName || 'staff'}${d.state === 'draft' ? ': waiting for your approval' : ''}`, cls: 'nudge', rank: 1 });
    if (d.approvedAt) items.push({ at: d.approvedAt, title: `Outgoing message approved${d.approvedBy && isPerson(d.approvedBy) ? ` by ${actorName(d.approvedBy)}` : ''}`, sub: s.demo ? `To ${first(d.toName)} (demo: nothing is ever sent)` : d.state === 'sent' ? `To ${d.toName}` : `To ${d.toName || 'the next shift'}. Not sent by Turndown${d.state === 'failed' ? ': the Bridge could not send it' : ' yet'}.`, cls: 'mgr', rank: 1 });
    if (d.sentAt && d.state === 'sent') items.push({ at: d.sentAt, title: `Sent via WhatsApp at ${hhmm(d.sentAt)}`, sub: `To ${d.toName}, by the hotel's Bridge`, cls: 'nudge', rank: 1 });
  }
  // Same minute: created, then the message, then the worker's photo, then what Nudge changed.
  items.sort((a, b) => a.at.slice(0, 16).localeCompare(b.at.slice(0, 16)) || a.rank - b.rank || a.at.localeCompare(b.at));
  return items.map((x) => `<li class="${x.cls}"><span class="t">${hhmm(x.at)}</span><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</li>`).join('');
}

function ticketPanel(t) {
  const s = S();
  const lu = lastUpdate(s, t);
  const lastMsg = lu.msg;
  const sender = lastMsg?.from ? s.staff.find((x) => x.id === lastMsg.from) : null;
  const photo = t.photos[t.photos.length - 1];
  const drafts = s.outbox.filter((m) => m.ticketId === t.id);
  const doer = claimedBy(t);
  const offered = !doer && ACTIVE(t) && t.assignee && t.claim?.staffId === t.assignee && ['handoff', 'swap'].includes(t.claim.via) ? t.claim : null;
  // Post to the staff chat (pack 24): every open job nobody has yet that has no post waiting for approval. With a staff
  // group it makes the draft (Approve & queue / Reject under "Messages about it"); without one, a line that goes to
  // Settings > Chat connection. (Assigned jobs keep the approved sheet: their person was told, or is told, directly.)
  const mayPost = work0(t) && managesHotel() && ACTIVE(t) && !t.assignee && !doer && !t.waiting && !s.outbox.some((m) => m.ticketId === t.id && POST_KINDS.has(m.kind) && m.state === 'draft');
  const att = openAttention(s).filter((a) => a.ticketId === t.id);
  const editing = ui.editing === t.id;
  const staffOpts = s.staff.filter((x) => x.department !== 'management' && !x.archivedAt).map((x) => `<option value="${x.id}">${esc(x.name)} · ${esc(DEPARTMENTS[x.department].label)}</option>`).join('');
  const locOpts = [...s.rooms.map((r) => ['room:' + r.number, 'Room ' + r.number]), ...s.areas.map((a) => ['area:' + a.id, a.label])];
  const cur = t.location ? `${t.location.kind}:${t.location.id}` : '';
  const sel = (name, opts, val) => `<select data-fix="${name}" aria-label="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const work = mayWork(t) && !t.archivedAt;
  let third;
  if (!work) third = '';
  else if (t.state === 'done') third = `<button class="btn small" data-act="signoff" data-id="${t.id}">${icon('check')} Approve</button>`;
  else if (t.state === 'verified') third = `<button class="btn small ghost" data-act="reopen" data-id="${t.id}">Reopen</button>`;
  else if (ACTIVE(t)) third = `<button class="btn small" data-act="complete" data-id="${t.id}" aria-expanded="${ui.completeFor === t.id}">${icon('check')} Complete</button>`;
  else third = '<span></span>';
  // Waiting (for a part, the guest...): any open job, assigned or not.
  const waitBtn = work && ACTIVE(t) ? (t.waiting
    ? `<button class="btn small ghost" data-act="wait-end" data-id="${t.id}">End the wait</button>`
    : `<button class="btn small ghost" data-act="wait-toggle" data-id="${t.id}" aria-expanded="${ui.waitFor === t.id}">${icon('clock')} Waiting…</button>`) : '';
  const waitForm = work && ACTIVE(t) && !t.waiting && ui.waitFor === t.id ? `<div class="card flat fix wait-form"><h3>Mark it waiting</h3>
      <label>Waiting for<select data-wait-reason aria-label="Waiting for">${Object.entries(WAIT_REASONS).map(([k, v]) => `<option value="${k}">${esc(v[0].toUpperCase() + v.slice(1))}</option>`).join('')}</select></label>
      <label>Note <small class="muted">(needed for "Something else")</small><input type="text" id="wait-note-${t.id}" data-wait-note maxlength="200" placeholder="e.g. compressor ordered, due Tuesday"></label>
      <div class="row" style="margin-top:10px"><button class="btn small" data-act="wait-save" data-id="${t.id}">Mark waiting</button><button class="btn small ghost" data-act="wait-toggle" data-id="${t.id}">Cancel</button></div>
      <p class="muted small" style="margin:8px 0 0">The job stays open${t.assignee ? ' with ' + esc(first(actorName(t.assignee))) : ''}; Nudge stops chasing it until you end the wait. Kept in the timeline and the activity log. Nothing is sent to anyone.</p></div>` : '';
  const doneForm = work && ACTIVE(t) && !t.assignee && ui.completeFor === t.id ? `<div class="card flat fix done-form"><h3>Complete with nobody assigned</h3>
      <p class="small" style="margin:4px 0 0">Nobody is assigned to this job. Say briefly why it is complete: the reason is kept in the ticket timeline and the activity log, under your name.</p>
      <label>Reason<input type="text" id="done-reason-${t.id}" data-done-reason maxlength="200" placeholder="e.g. I fixed it myself; guest no longer needs it"></label>
      <div class="row" style="margin-top:10px"><button class="btn small" data-act="complete-confirm" data-id="${t.id}">${icon('check')} Mark complete</button><button class="btn small ghost" data-act="complete" data-id="${t.id}">Cancel</button></div></div>` : '';
  const fromLine = lastMsg
    ? `From: ${esc(sourceWords(s, lastMsg))} (${sender ? (sender.department === 'management' ? 'Manager' : 'Worker') : 'Sender'}, ${esc(first(lastMsg.fromName))})`
    : `From: Turndown (${esc(t.reporterName || 'Manager')}, ${esc(ROLE_WORD[s.users.find((u) => u.id === t.reporter)?.role] || 'manager')})`;
  return `<div class="tp">
    <div class="spread"><h2>${esc(where(t))} · ${esc(taskOf(t))}</h2><span class="row tight">${testChip(t)}${statusPill(s, t)}</span></div>
    <dl class="kv">
      <dt>Assigned to</dt><dd>${t.assignee ? `<span class="who-cell">${avatar(t.assignee, 22)}${esc(actorName(t.assignee))}</span>` : 'Unassigned'}</dd>
      <dt>Priority</dt><dd>${prioChip(t)}${t.no ? ` <small class="muted">${esc(ticketNo(t))}</small>` : ''}</dd>
      <dt>Department</dt><dd>${t.department ? esc(DEPARTMENTS[t.department].label) : 'Not sure yet'}</dd>
    </dl>
    ${doer ? `<p class="note ok small claim-line">${icon('check')} <span><b>${esc(actorName(doer))} is on it</b> since ${esc(hhmm(t.claim.at))}<br><small class="muted">${t.claim.via === 'chat' ? 'Said "on it" in the staff chat.' : t.claim.via === 'swap' ? 'Swapped it on their own phone.' : 'Tapped On it in the staff chat post.'} They can hand it off from the same link.</small></span></p>` : ''}
    ${offered ? `<p class="note info small claim-line">${icon('clock')} <span><b>Handed to ${esc(actorName(t.assignee))}</b>${offered.from ? ' by ' + esc(actorName(offered.from)) : ''}<br><small class="muted">Waiting for ${esc(first(actorName(t.assignee)))} to tap On it.</small></span></p>` : ''}
    ${postLine(t)}
    ${photo ? `<figure class="photo-big">${photoOf(t, photo, { cls: 'dphoto', alt: `${photo.purpose === 'completion' ? 'Completion photo' : 'Photo'} from ${first(photo.byName || actorName(photo.by))}, ${dayTime(photo.at)}` })}</figure>` : ''}
    <div class="from">${icon('chat')} ${fromLine}</div>
    ${lastMsg && (lastMsg.text || lastMsg.photo) ? `<div class="reply">${lastMsg.text ? esc(lastMsg.text) : `${icon('camera')} Photo`}<small>Latest reply · ${esc(lastMsg.fromName)} · ${ago(lastMsg.at)}${lastMsg.extract?.language && lastMsg.extract.language !== 'en' ? ' · ' + LANG_NAMES[lastMsg.extract.language] : ''}</small></div>` : ''}
    ${t.safety ? `<p class="note warn">${icon('shield')} Safety-critical. A person must check and sign it off. A photo is evidence, not proof the repair is safe.</p>` : ''}
    ${att.length ? `<p class="note warn">${icon('alert')} ${esc(att[0].title)}</p>` : ''}
    ${isHeld(t) ? `<p class="note info wait-note">${icon('clock')} <span><b>${esc(WAIT_WORDS[t.waiting.reason] || 'Waiting')}</b>${t.waiting.note ? ': ' + esc(t.waiting.note) : ''}<br><small class="muted">Since ${esc(dayTime(t.waiting.since))}${t.waiting.by ? ', set by ' + esc(actorName(t.waiting.by)) : ''}. Nudge does not chase it while it waits.</small></span></p>` : ''}
    ${work ? `<div class="tp-acts${waitBtn ? ' four' : ''}">
      <button class="btn small ghost" data-act="review" data-id="${t.id}">Review</button>
      <button class="btn small ghost" data-act="reassign-toggle" data-id="${t.id}" ${ACTIVE(t) ? '' : 'disabled'}>${t.assignee ? 'Reassign' : 'Assign'}</button>
      ${waitBtn}${third}
    </div>${waitForm}${doneForm}` : `<p class="muted small">${me().role === 'viewer' ? 'View only: you can see this job but not change it.' : 'This job belongs to another department: you can see it but not change it.'}</p>`}
    ${mayPost ? (staffGroup(s) ? `<div class="row" style="margin:10px 0 0"><button type="button" class="btn small tp-post" data-act="post-claim" data-id="${t.id}">${icon('chat')} Post to the staff chat</button></div>` : noGroupLine()) : ''}
    ${work && !editing && t.state !== 'cancelled' ? `<button type="button" class="linkbtn small tp-fix" data-act="edit" data-id="${t.id}">Correct details${ACTIVE(t) ? ' or cancel' : ''}</button>` : ''}
    ${work && t.state === 'cancelled' && managesHotel() && ui.removeAsk !== t.id ? `<button type="button" class="linkbtn small tp-fix" data-act="remove-ask" data-id="${t.id}">Remove ticket…</button>` : ''}
    ${t.archivedAt ? `<p class="note info small" data-removed>${icon('undo')} Removed from lists ${esc(dayTime(t.archivedAt))}${t.archivedBy ? ' by ' + esc(actorName(t.archivedBy)) : ''}. History kept: the timeline below, the activity log and the export still have it.</p>` : ''}
    ${work && !editing && ui.removeAsk === t.id ? removeBox(t) : ''}
    ${work && ui.reassign === t.id && ACTIVE(t) && !staffOpts ? `<p class="note info small">Nobody is on the staff list yet, so there is nobody to give it to. ${managesHotel() ? `<button type="button" class="linkbtn" data-act="set-open" data-k="staff">Add your team</button>` : 'The owner or a manager adds the team.'}</p>` : ''}
    ${work && ui.reassign === t.id && ACTIVE(t) && staffOpts ? `<label class="sr" for="re-${t.id}">Assign to</label><select id="re-${t.id}" data-reassign="${t.id}"><option value="">Choose a person…</option>${staffOpts}</select><small class="muted">Nothing is sent to them: tell them in the chat, or approve a message from New ticket.</small>` : ''}
    ${work && editing ? `<div class="card flat fix"><h3>Correct what Nudge understood</h3>
      <label>Task<input type="text" data-fix="task" value="${esc(taskOf(t))}"></label>
      <label>Where ${sel('location', locOpts, cur)}</label>
      <label>Department ${sel('department', [['', 'None'], ...Object.entries(DEPARTMENTS).map(([k, v]) => [k, v.label])], t.department || '')}</label>
      <label>Priority ${sel('priority', Object.entries(PRIORITY_LABEL), t.priority)}</label>
      <label class="check"><input type="checkbox" data-fix="safety" ${t.safety ? 'checked' : ''}> <span>Safety-critical (needs a person's sign-off)</span></label>
      <label class="check"><input type="checkbox" data-fix="test" ${t.test ? 'checked' : ''}> <span>Test data (made while trying Turndown out, not a real job)</span></label>
      <div class="row" style="margin-top:10px"><button class="btn small" data-act="save-fix" data-id="${t.id}">Save correction</button>${t.state === 'done' ? `<button class="btn small ghost" data-act="reopen" data-id="${t.id}">Reopen</button>` : ''}${ACTIVE(t) ? `<button class="btn small ghost" data-act="cancel" data-id="${t.id}">Cancel ticket</button>` : ''}</div><p class="muted small">What it was before is kept in the history.</p>${managesHotel() ? (ui.removeAsk === t.id ? removeBox(t) : `<button type="button" class="linkbtn small" data-act="remove-ask" data-id="${t.id}">Remove ticket…</button>`) : ''}</div>` : ''}
    <h3>Ticket timeline</h3><ul class="timeline">${timelineFor(t)}</ul>
    ${drafts.length ? `<h3>Messages about it</h3>${drafts.map((d) => messageCard(d)).join('')}` : ''}
  </div>`;
}
// Remove a ticket (pack 22): a confirm step that says what happens. Owners and managers only (the database refuses
// anyone else). A real hotel whose database has not had out/pack22-data.sql.txt yet says so and changes nothing.
const archiveReady = () => !real() || !!S().features?.archive;
const work0 = (t) => mayWork(t) && !t.archivedAt;
function removeBox(t) {
  const head = `<h3 id="rm-h-${t.id}">Remove ${esc(ticketNo(t))}, ${esc(where(t))} · ${esc(taskOf(t))}?</h3>`;
  const keep = `<button class="btn small ghost" type="button" data-act="remove-ask" data-id="${t.id}">Keep it</button>`;
  let body;
  if (!archiveReady()) body = `<p class="small" id="rm-p-${t.id}" data-remove-off>Removing is not switched on for your hotel's database yet (an update for this version has not been applied). Nothing was changed.${ACTIVE(t) ? ' You can still cancel the ticket.' : ''}</p><div class="row">${keep.replace('Keep it', 'OK')}</div>`;
  else if (t.state === 'done') body = `<p class="small" id="rm-p-${t.id}">It is waiting for your approval: approve it or reopen it first, then remove it. Nothing was changed.</p><div class="row">${keep.replace('Keep it', 'OK')}</div>`;
  else body = `<p class="small" id="rm-p-${t.id}"><b>Removed from lists; history kept.</b> It leaves the board, the rooms and the handover.${ACTIVE(t) ? ' It is cancelled first.' : ''} Its timeline, the activity log and the export keep everything, under your name. Nobody is told: nothing is sent.</p>
      <div class="row"><button class="btn small danger" type="button" data-act="remove" data-id="${t.id}">Remove ticket</button>${keep}</div>`;
  return `<div class="card flat fix confirm-box" role="alertdialog" aria-modal="false" aria-labelledby="rm-h-${t.id}" aria-describedby="rm-p-${t.id}">${head}${body}</div>`;
}
function openTicket(id) {
  const t = ticketById(S(), id);
  if (!t) return;
  ui.sel = id;
  if (route().page !== 'board' || !isWide()) {
    ui.sheet = { kind: 'ticket', id };
    openSheet(ticketPanel(t), { label: `${where(t)} ${taskOf(t)}`, panel: true, kind: 'ticket' });
  } else render();
}

// ---------------------------------------------------------------- NEEDS CHECKING (a drawer from Board and Handover)
const ATT_LABEL = { connection: 'Chat connection', safety_signoff: 'Safety sign-off', conflict: 'Conflicting updates', escalation: 'Escalated', uncertain: 'Not sure', suggestion: 'Suggestion to confirm', unassigned: 'Nobody assigned', external_message: 'Message to approve', overdue: 'Overdue' };
const ATT_TONE = { connection: 'bad', safety_signoff: 'terra', conflict: 'bad', escalation: 'terra', uncertain: 'peach', suggestion: 'sand', unassigned: 'peach', external_message: 'sand', overdue: 'peach' };
function attentionCard(a) {
  const s = S();
  const t = a.ticketId ? ticketById(s, a.ticketId) : null;
  const m = a.messageId ? s.messages[a.messageId] : null;
  const draft = a.draftId ? s.outbox.find((x) => x.id === a.draftId) : null;
  const staffOpts = (pick) => s.staff.filter((x) => x.department !== 'management').map((x) => `<option value="${x.id}" ${x.id === pick ? 'selected' : ''}>${esc(x.name)} · ${esc(DEPARTMENTS[x.department]?.label || '')}</option>`).join('');
  const cands = (a.candidates || []).map((id) => ticketById(s, id)).filter(Boolean);
  const pickList = cands.length ? cands : s.tickets.filter(ACTIVE);
  const btn = (act, label, cls = 'small') => `<button class="btn ${cls}" type="button" data-act="att" data-att="${a.id}" data-choice="${act}">${label}</button>`;
  let body = '';
  if (m) body += `<blockquote class="orig">${avatar(m.from, 24)}<span><b>${esc(m.fromName)}</b> <small class="muted">${dayTime(m.at)}</small><br>${m.text ? esc(m.text) : m.photo ? `${icon('camera')} Photo, no words` : m.voice ? `${icon('mic')} Voice note, ${m.voice.seconds || '?'} s` : ''}</span></blockquote>`;
  if (a.detail && a.type !== 'external_message') body += `<p class="att-detail">${esc(a.detail)}</p>`;
  let acts = '';
  switch (a.type) {
    case 'external_message':
      body += `<label class="sr" for="ed-${a.id}">Message</label><textarea id="ed-${a.id}" rows="3" data-editbody="${a.id}">${esc(draft?.body || a.detail)}</textarea><small class="muted">To ${esc(draft?.toName || '')}. ${real() && bridgeSends() && draft?.to ? 'Once approved, the hotel\'s Bridge sends it; it shows as Sent only when the Bridge reports it sent.' : 'Turndown does not send it: once approved you send it yourself.'}</small>`;
      acts = btn('approve', `${icon('check')} ${real() && bridgeSends() && draft?.to ? 'Approve, the Bridge sends it' : 'Approve, send by hand'}`) + btn('dismiss', "Don't send", 'small ghost');
      break;
    case 'safety_signoff': acts = btn('signoff', `${icon('shield')} Checked, sign off`) + btn('reopen', 'Not right, reopen', 'small ghost'); break;
    case 'conflict': acts = btn('reopen', 'Reopen the job') + btn('keep', 'Keep it completed', 'small ghost'); break;
    case 'suggestion': acts = btn('confirm', `${icon('check')} Confirm`) + btn('decline', 'Decline', 'small ghost'); break;
    case 'unassigned':
      // Nobody on the staff list yet (a new hotel): say so and go where people are added, never an empty picker.
      acts = staffOpts(a.suggest) ? `<label class="sr" for="as-${a.id}">Assign to</label><select id="as-${a.id}" data-assignpick="${a.id}">${staffOpts(a.suggest)}</select>` + btn('assign', 'Assign')
        : (managesHotel() ? `<button class="btn small" type="button" data-act="set-open" data-k="staff">${icon('users')} Add your team first</button>` : '') + btn('ack', 'Got it', 'small ghost');
      if (!staffOpts(a.suggest)) body += '<p class="att-detail muted">There is nobody on the staff list to give it to yet.</p>';
      break;
    case 'uncertain':
      if ((a.options || []).some((o) => o === 'attach' || o === 'complete') && pickList.length) {
        acts += `<label class="sr" for="pk-${a.id}">Which job</label><select id="pk-${a.id}" data-jobpick="${a.id}">${pickList.map((x) => `<option value="${x.id}">${esc(where(x))} · ${esc(taskOf(x))}</option>`).join('')}</select>`;
        if (a.options.includes('attach')) acts += btn('attach', 'Attach to this job');
        if (a.options.includes('complete')) acts += btn('complete', 'Mark this job completed');
      }
      if ((a.options || []).includes('create')) acts += btn('create', 'Make it a ticket', 'small ghost');
      acts += btn('dismiss', 'Nothing to do', 'small ghost');
      break;
    default: acts = btn('ack', 'Got it', 'small ghost');
  }
  if (!(t ? mayWork(t) : managesHotel())) acts = '';
  if (t) acts += `<button class="btn small ghost" type="button" data-act="open-ticket" data-id="${t.id}">Open ticket</button>`;
  return `<article class="att card flat" data-attcard="${a.id}" data-type="${a.type}">
    <div class="spread"><span class="pill ${ATT_TONE[a.type] || ''}">${esc(ATT_LABEL[a.type] || a.type)}</span><small class="muted">${ago(a.at)}</small></div>
    <h3>${esc(a.title)}</h3>${body}<div class="row acts">${acts}</div></article>`;
}
function signoffCard(t) {
  const s = S();
  const lu = lastUpdate(s, t);
  return `<article class="att card flat" data-signoff="${t.id}"><div class="spread"><span class="pill terra">Awaiting approval</span><small class="muted">${ago(t.doneAt || t.updatedAt)}</small></div>
    <h3>${esc(where(t))} · ${esc(taskOf(t))} <span class="muted small">${ticketNo(t)}</span></h3>
    ${lu.by ? `<blockquote class="orig">${avatar(lu.msg?.from, 24)}<span><b>${esc(lu.by)}</b><br>${esc(lu.text)}</span></blockquote>` : ''}
    <p class="att-detail">Reported done. Your sign-off closes it and records it in the room history.</p>
    <div class="row acts">${mayWork(t) ? `<button class="btn small" data-act="signoff" data-id="${t.id}">${icon('check')} Approve &amp; close</button><button class="btn small ghost" data-act="reopen" data-id="${t.id}">Reopen</button>` : ''}<button class="btn small ghost" data-act="open-ticket" data-id="${t.id}">Open ticket</button></div></article>`;
}
const ATT_ORDER = ['connection', 'safety_signoff', 'conflict', 'escalation', 'uncertain', 'suggestion', 'unassigned', 'external_message', 'overdue'];
function needsDrawer() {
  const s = S();
  const focus = ui.sheet?.focus || null;
  const byOrder = (a, b) => ATT_ORDER.indexOf(a.type) - ATT_ORDER.indexOf(b.type);
  // Messages waiting for approval are listed as messages (with Approve & queue / Reject), not twice as items.
  let msgs = draftsWaiting(s);
  const asMsg = new Set(msgs.map((m) => m.id));
  if (focus === 'messages') {
    return `<h2>Messages waiting for approval</h2><p class="muted">Nothing is sent before you approve it. <button class="linkbtn" data-act="needs">Show everything that needs checking</button></p>
      <section class="drawer-sec" id="msg-list">${msgs.length ? msgs.map((d) => messageCard(d, { ticket: true })).join('') : emptyState('No message is waiting.')}</section>`;
  }
  let wait = waitingItems(s).filter((a) => !(a.type === 'external_message' && asMsg.has(a.draftId))).sort(byOrder);
  let check = checkingItems(s).sort(byOrder);
  let signoffs = awaitingSignoff(s);
  if (focus) { wait = wait.filter((a) => a.ticketId === focus); check = check.filter((a) => a.ticketId === focus); signoffs = signoffs.filter((t) => t.id === focus); msgs = msgs.filter((m) => m.ticketId === focus); }
  const nW = wait.length + signoffs.length;
  return `<h2>Needs checking</h2><p class="muted">What Nudge would not decide by itself. Nothing here is sent to anyone.${focus ? ' <button class="linkbtn" data-act="needs">Show everything</button>' : ''}</p>
    ${msgs.length ? `<section class="drawer-sec"><h3>${icon('chat')} Messages waiting for approval <span class="pill">${msgs.length}</span></h3>${msgs.map((d) => messageCard(d, { ticket: !focus })).join('')}</section>` : ''}
    <section class="drawer-sec"><h3>${icon('check')} Waiting for your approval <span class="pill">${nW}</span></h3>${nW ? signoffs.map(signoffCard).join('') + wait.map(attentionCard).join('') : emptyState('Nothing waiting.')}</section>
    <section class="drawer-sec"><h3>${icon('alert')} Needs checking <span class="pill">${check.length}</span></h3>${check.length ? check.map(attentionCard).join('') : emptyState('Nothing to check.')}</section>`;
}
function openNeeds(focus = null) {
  ui.sheet = { kind: 'needs', focus };
  openSheet(needsDrawer(), { label: 'Needs checking', panel: true, kind: 'needs' });
}

// ---------------------------------------------------------------- ROOMS
function roomState(s, r) {
  const open = s.tickets.filter((t) => t.room === r.number && (ACTIVE(t) || t.state === 'done'));
  if (r.hk === 'out_of_service' || open.some((t) => t.department === 'maintenance' || t.conflict)) return 'attention';
  if (r.hk === 'dirty') return 'cleaning';
  return 'ready';
}
const ROOM_WORD = { ready: ['Ready', 'check'], cleaning: ['Cleaning', 'broom'], attention: ['Attention', 'wrench'] };
const locExists = (key) => { const [kind, id] = String(key).split(':'); return kind === 'room' ? S().rooms.some((r) => r.number === id) : S().areas.some((a) => a.id === id); };
// A real hotel with no room list yet (the test hotel has none): make rooms 1..N, or set them up in Settings.
function emptyRooms() {
  const n = ctx.hotel?.rooms || 0;
  return `<div class="page-h"><div><h1>Rooms</h1><p>No rooms yet. Turndown knows where a job is by its room number, so the list comes first.</p></div></div>
    <div class="card" style="max-width:720px">${managesHotel() ? `${n ? `<p>Your hotel was set up with <b>${n} rooms</b>. Create rooms numbered 1 to ${n} now, then rename them or put them on floors in Settings.</p>
      <div class="row"><button class="btn" type="button" data-act="rooms-create" data-n="${n}">Create rooms 1 to ${n}</button><a class="btn ghost" href="#settings/hotel">Enter my own room numbers</a></div>` : `<p>Add your room numbers in Settings.</p><a class="btn" href="#settings/hotel">Add rooms</a>`}` : '<p class="muted">The hotel\'s owner or manager adds the room list.</p>'}</div>`;
}
function viewRooms() {
  const s = S();
  if (!s.rooms.length && !s.areas.length && real()) return emptyRooms();
  const f = ui.roomFilter;
  const openAt = (kind, id) => s.tickets.filter((t) => (ACTIVE(t) || t.state === 'done') && t.location && t.location.kind === kind && String(t.location.id) === String(id));
  // Every room on the one room list is drawn on its floor; the ground floor also has the common areas.
  const floors = roomFloors(s);
  // On a phone the panel is a sheet that opens on a tap, so no tile looks chosen until then.
  const selKey = isWide() ? ui.room : null;
  if (!ui.room || !locExists(ui.room)) {
    const firstAttention = s.rooms.find((r) => roomState(s, r) === 'attention' && s.tickets.some((t) => t.room === r.number && t.recurring && ACTIVE(t))) || s.rooms.find((r) => roomState(s, r) === 'attention');
    ui.room = firstAttention ? 'room:' + firstAttention.number : s.rooms[0] ? 'room:' + s.rooms[0].number : s.areas[0] ? 'area:' + s.areas[0].id : null;
  }
  const chip = (k, l) => `<button type="button" class="chip ${f === k ? 'on' : ''}" data-act="room-filter" data-f="${k}" aria-pressed="${f === k}">${l}</button>`;
  const tile = (r) => {
    const st = roomState(s, r);
    const o = openAt('room', r.number);
    const show = f === 'all' || f === st;
    if (!show) return '';
    const [w, ic] = ROOM_WORD[st];
    return `<button type="button" class="tile ${st} ${selKey === 'room:' + r.number ? 'sel' : ''}" data-act="room" data-loc="room:${r.number}" aria-label="Room ${r.number}, ${w}${o.length ? ', ' + o.length + ' open tasks' : ''}"><b>${r.number}</b><small>${icon(ic)}${w}</small></button>`;
  };
  const areaTile = (a) => {
    const o = openAt('area', a.id);
    const st = o.some((t) => t.department === 'maintenance') ? 'attention' : o.length ? 'cleaning' : 'ready';
    return `<button type="button" class="tile area ${st} ${selKey === 'area:' + a.id ? 'sel' : ''}" data-act="room" data-loc="area:${a.id}" aria-label="${esc(a.label)}${o.length ? ', ' + o.length + ' open tasks' : ''}"><b>${esc(a.label)}</b><small>${o.length ? `${o.length} open` : 'All clear'}</small></button>`;
  };
  const roomTiles = (fl) => (f === 'areas' ? '' : s.rooms.filter((r) => floorOf(r) === fl).sort((x, y) => (parseInt(x.number, 10) || 0) - (parseInt(y.number, 10) || 0) || String(x.number).localeCompare(String(y.number))).map(tile).join(''));
  const floorsHtml = floors.filter((fl) => fl !== 0).map((fl) => { const tiles = roomTiles(fl); return tiles ? `<section class="floor"><h2>${floorName(fl)}</h2><div class="tiles">${tiles}</div></section>` : ''; }).join('');
  const groundRooms = roomTiles(0);
  const groundAreas = f === 'all' || f === 'areas' ? s.areas.map(areaTile).join('') : '';
  const areasHtml = groundRooms || groundAreas ? `<section class="floor"><h2>${floorName(0)}</h2>${groundRooms ? `<div class="tiles">${groundRooms}</div>` : ''}${groundAreas ? `<div class="tiles areas"${groundRooms ? ' style="margin-top:10px"' : ''}>${groundAreas}</div>` : ''}</section>` : '';
  // A room's floor is the one set for it, else the one its number says (101-199 floor 1, 307 floor 3, rooms 1-99
  // floor 1: js/rooms.js). Only a room with no number in its name ("Garden Suite") and no floor set has none: it is
  // drawn too, never left out.
  const noFloor = f === 'areas' ? '' : s.rooms.filter((r) => floorOf(r) == null).map(tile).join('');
  const noFloorHtml = noFloor ? `<section class="floor"><h2>Other rooms</h2><div class="tiles">${noFloor}</div>${managesHotel() ? '<p class="muted small" style="margin:8px 0 0">Tap a room to set its floor.</p>' : ''}</section>` : '';
  const derived = managesHotel() && s.rooms.some(floorIsDerived) ? `<p class="muted small floor-note">Floors come from the room numbers (307 is on floor 3; rooms 1 to 99 on floor 1). Tap a room to change its floor, or set many at once in <a href="#settings/hotel">Settings</a>.</p>` : '';
  return `<div class="page-h"><div><h1>Rooms</h1><p>${esc(roomSummary(s))}. Live room status from the staff chat, open tasks and each room's history.</p><p class="muted small phone-only tap-hint">Tap a room to see its tasks and history.</p></div></div>
    <div class="rooms-grid">
      <div><div class="chips" role="group" aria-label="Show">${chip('all', 'All')}${chip('ready', 'Ready')}${chip('attention', 'Attention')}${chip('cleaning', 'Cleaning')}${chip('areas', 'Common Areas')}</div>${derived}${floorsHtml}${areasHtml || ''}${noFloorHtml}${!floorsHtml && !areasHtml && !noFloorHtml ? emptyState(f === 'areas' && !s.areas.length ? 'No common areas yet.' : 'No rooms match.') : ''}
        </div>
      <aside class="side card" id="room-side" aria-label="Room">${ui.room ? roomPanel(ui.room) : emptyState('Choose a room.')}</aside>
    </div>`;
}
const SHORT_CAT = { hvac: 'AC', hot_water: 'hot water', plumbing: 'plumbing', electrical: 'electrical', tv_wifi: 'TV / Wi-Fi', lock: 'lock', appliance: 'appliance', furniture: 'fixtures', pest: 'pest' };
function roomPanel(locKey) {
  const s = S();
  const [kind, id] = locKey.split(':');
  const loc = { kind, id };
  const h = locationHistory(s, loc);
  const room = kind === 'room' ? s.rooms.find((r) => r.number === id) : null;
  const label = locationLabel(loc, s.areas);
  const st = room ? roomState(s, room) : null;
  const PR = { urgent: 0, high: 1, normal: 2, low: 3 };
  const open = s.tickets.filter((t) => (ACTIVE(t) || t.state === 'done') && t.location && t.location.kind === kind && String(t.location.id) === String(id)).sort((a, b) => PR[a.priority] - PR[b.priority] || b.updatedAt.localeCompare(a.updatedAt));
  const msgs = Object.values(s.messages).filter((m) => m.photo && m.ticketIds.some((tid) => { const t = ticketById(s, tid); return t && t.location?.kind === kind && String(t.location.id) === String(id); })).sort((a, b) => b.at.localeCompare(a.at));
  const latest = msgs[0];
  const lt = latest ? ticketById(s, latest.ticketIds[0]) : null;
  const rec = h.recurring[0];
  const fixes = s.tickets.filter((t) => SHOWN(t) && t.state === 'verified' && t.location && t.location.kind === kind && String(t.location.id) === String(id)).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  const recText = rec ? (rec.category === 'hvac' || SHORT_CAT[rec.category] ? `${rec.in30 || rec.in90} ${SHORT_CAT[rec.category] || rec.category} reports ${rec.in30 ? 'this month' : 'in 90 days'}, recurring issue, consider a deeper check or service` : rec.advice) : '';
  // The panel names the state in words: a room with a maintenance job open "Needs repair" (design P5).
  const needsRepair = st === 'attention' && open.some((t) => t.department === 'maintenance');
  const stWord = st ? (needsRepair ? 'Needs repair' : ROOM_WORD[st][0]) : '';
  return `<div class="spread"><h2 style="margin:0">${esc(label)}</h2>${st ? `<span class="pill ${st === 'ready' ? 'sage' : st === 'cleaning' ? 'peach' : 'terra'}">${icon(ROOM_WORD[st][1])} ${stWord}</span>` : ''}</div>
    <h3 style="margin-top:16px">Open tasks (${open.length})</h3>
    ${open.length ? `<ul class="tasklist">${open.map((t) => `<li><button type="button" class="linkbtn" data-act="open-ticket" data-id="${t.id}">${esc(taskOf(t))}</button><span class="row tight">${t.assignee ? `${avatar(t.assignee, 22)}<small>${esc(first(actorName(t.assignee)))}</small>` : '<small class="muted">Unassigned</small>'}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing open.</p>'}
    <h3>Latest update from worker</h3>
    ${latest ? `<figure class="photo-big">${photoOf(lt, lt?.photos.find((p) => p.messageId === latest.id) || { ...latest.photo, at: latest.at }, { cls: 'dphoto', alt: 'Latest photo from the worker' })}<figcaption><b>${esc(latest.fromName)}</b>${latest.text ? `: “${esc(latest.text)}”` : ''}<br><small class="muted">${icon('chat')} ${latest.source === 'web' ? 'Via the report link' : latest.source === 'import' ? 'Imported' : 'Via WhatsApp'} · ${dayTime(latest.at)}</small></figcaption></figure>` : '<p class="muted">No photos yet.</p>'}
    ${rec ? `<div class="insight">${icon('spark')}<span><b>Nudge insight:</b> ${esc(recText)}</span></div>` : ''}
    <h3>Past fixes (${fixes.length})</h3>
    ${fixes.length ? `<ul class="tasklist">${fixes.slice(0, 6).map((t) => `<li><button type="button" class="linkbtn" data-act="open-ticket" data-id="${t.id}">${esc(taskOf(t))}</button><small class="muted">${shortDate(t.doneAt || t.updatedAt)} · ${esc(first(actorName(t.assignee)))}</small></li>`).join('')}</ul>` : '<p class="muted">Nothing recorded yet.</p>'}
    ${room && managesHotel() ? `<h3>Floor</h3><div class="row tight floor-edit"><label class="sr" for="room-floor">Floor of room ${esc(id)}</label><input type="number" id="room-floor" data-roomfloor="${esc(id)}" inputmode="numeric" min="0" max="200" step="1" value="${floorOf(room) ?? ''}" placeholder="Floor"><small class="muted">${room.floor == null ? (floorOf(room) == null ? 'Not set yet.' : 'From the room number.') : 'Set by hand.'} 0 is the ground floor.</small></div>` : ''}
    ${room && managesHotel() ? `<h3>Housekeeping status</h3><label class="sr" for="room-hk">Housekeeping status of room ${esc(id)}</label><select id="room-hk" data-roomhk="${esc(id)}">${Object.entries(HK_LABEL).map(([k, l]) => `<option value="${k}" ${room.hk === k ? 'selected' : ''}>${l}</option>`).join('')}</select><small class="muted">Changes the room's status on this board (recorded under your name). Nothing is sent.</small>` : ''}
    ${may('manage') ? `<a class="btn big block" style="margin-top:12px" href="#new?loc=${encodeURIComponent(locKey)}">${icon('plus')} Ticket for ${room ? 'room ' + esc(id) : esc(label)}</a>` : ''}`;
}

// ---------------------------------------------------------------- HANDOVER
const SHIFTS = { morning: ['Morning shift', 6, 14, 'evening shift'], evening: ['Evening shift', 14, 22, 'night shift'], night: ['Night shift', 22, 30, 'morning shift'] };
const pad = (n) => String(n).padStart(2, '0');
// The shift now, on the hotel's clock (a real hotel: its time zone; the demo: the demo clock).
function currentShift(now = new Date()) {
  const w = wallNow(now);
  if (w.h >= 6 && w.h < 14) return ['morning', ymdOf(now)];
  if (w.h >= 14 && w.h < 22) return ['evening', ymdOf(now)];
  return ['night', w.h < 6 ? ymdOf(atWall(w.y, w.m, w.d - 1, 12)) : ymdOf(now)];
}
const PRIO_PILL = { urgent: ['Urgent', 'terra'], high: ['High', 'peach'], normal: ['Medium', 'sand'], low: ['Low', ''] };
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
// The handover note, written from the same lists the Handover tables show (so its numbers are the tables' numbers).
function handoverNote({ s, name, next, day, done, todo, reports, checks, label, progress }) {
  const who = (id) => (id ? actorName(id) : 'nobody yet');
  const later = s.tickets.filter(ACTIVE).length - todo.length;
  const waiting = waitingTickets().length;
  const L = [];
  L.push(`${s.name}: ${name} handover to the ${next}, ${dateWords(day)}`);
  L.push(`${plural(done.length, 'task')} completed, ${plural(todo.length, 'task')} still to do, ${plural(reports.length, 'new worker report')}, ${plural(checks.length, 'item')} needing checking.`);
  L.push('');
  L.push(`COMPLETED THIS SHIFT (${done.length})`);
  if (!done.length) L.push('- nothing completed this shift');
  for (const t of done) L.push(`- ${where(t)}, ${taskOf(t)} (${who(t.assignee)}${t.state === 'verified' ? ', signed off' : ', waiting for sign-off'})`);
  L.push('');
  L.push(`STILL TO DO (${todo.length})`);
  if (!todo.length) L.push('- nothing due in this shift');
  for (const t of todo) L.push(`- ${where(t)}, ${taskOf(t)}: ${PRIO_PILL[t.priority][0]}, ${who(t.assignee)}, ${progress(t)[0].toLowerCase()}, due ${dayTime(dueAt(t, s.policy))}${isOverdue(t, s.policy) ? ', OVERDUE' : ''}`);
  L.push('');
  L.push(`NEW WORKER REPORTS (${reports.length})`);
  if (!reports.length) L.push('- none');
  for (const t of reports) L.push(`- ${where(t)}, ${taskOf(t)} (${t.reporterName || 'staff'}), ticket ${ticketNo(t)}`);
  L.push('');
  L.push(`NEEDS CHECKING (${checks.length})`);
  if (!checks.length) L.push('- nothing');
  for (const x of checks) { const t = x.ticketId ? ticketById(s, x.ticketId) : null; L.push(`- ${label(x)}${t ? `: ${where(t)}, ${taskOf(t)}` : x.title ? `: ${x.title}` : ''}`); }
  if (later > 0 || waiting > 0) {
    L.push('');
    L.push(`Also on the Board: ${[later > 0 ? `${plural(later, 'more open job')} due after this shift` : '', waiting > 0 ? `${waiting} waiting for approval` : ''].filter(Boolean).join(', ')}.`);
  }
  return L.join('\n');
}
function viewHandover() {
  const s = S();
  const [cKey, cDate] = currentShift();
  const key = ui.shift || cKey;
  const date = ui.hoDate || cDate;
  const [name, a, b, next] = SHIFTS[key];
  const [yy, mm, dd] = date.split('-').map(Number);
  const base = atWall(yy, mm, dd);
  const from = atWall(yy, mm, dd, a);
  const to = atWall(yy, mm, dd, b);
  const now = new Date();
  const h = prepareHandover(s, { from, to, shiftName: name, nextShiftName: next, now: to < now ? to : now });
  ui.handover = h;
  ui.hoShift = { shiftKey: key, day: date };
  const inShift = (d) => d && new Date(d) >= from && new Date(d) < to;
  const done = s.tickets.filter((t) => SHOWN(t) && ['done', 'verified'].includes(t.state) && inShift(t.doneAt)).sort((x, y) => x.doneAt.localeCompare(y.doneAt));
  // Still to do: open jobs due by the end of this shift (later ones belong to the next shift's list).
  const todo = s.tickets.filter((t) => ACTIVE(t) && dueAt(t, s.policy) < to).sort((x, y) => ({ urgent: 0, high: 1, normal: 2, low: 3 }[x.priority] - { urgent: 0, high: 1, normal: 2, low: 3 }[y.priority]) || x.createdAt.localeCompare(y.createdAt));
  const reports = s.tickets.filter((t) => SHOWN(t) && inShift(t.createdAt) && t.source !== 'manager' && t.reporter && s.staff.some((x) => x.id === t.reporter)).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  // Needs checking: the same items the Board counts (conflicts, unclear updates, nobody assigned, late jobs).
  const checks = checkingItems(s);
  const progress = (t) => (isHeld(t) ? [WAIT_WORDS[t.waiting.reason] || 'Waiting', 'outline'] : ['in_progress', 'accepted'].includes(t.state) ? ['In progress', 'peach'] : ['Not started', '']);
  const CHECK_LABEL = { conflict: 'Status conflict', uncertain: 'Not sure', unassigned: 'Nobody assigned', overdue: 'Overdue', escalation: 'Escalated', connection: 'Chat connection' };
  // The handover note is written from exactly these lists (the tables on this page), never counted separately, and
  // is rewritten whenever they change, until the manager edits it by hand.
  const k = key + date;
  if (ui.hoKey !== k) { ui.hoKey = k; ui.hoEdit = false; ui.hoEdited = false; ui.hoText = null; }
  if (ui.hoText == null || !ui.hoEdited) ui.hoText = handoverNote({ s, name, next, day: base, done, todo, reports, checks, label: (x) => CHECK_LABEL[x.type] || ATT_LABEL[x.type] || x.type, progress });
  const checkCard = (x) => {
    const t = x.ticketId ? ticketById(s, x.ticketId) : null;
    const m = x.messageId ? s.messages[x.messageId] : null;
    return `<div class="check-card"><span class="ic">${icon('alert')}</span><div><b>${esc(CHECK_LABEL[x.type] || ATT_LABEL[x.type] || x.type)}${t ? ` · ${esc(where(t))}, ${esc(taskOf(t))}` : ''}</b><small>${x.type === 'conflict' && t ? `${esc(first(actorName(t.assignee)))} said it was fixed, then ${esc(first(m?.fromName || 'someone'))}: “${esc(m?.text || '')}”` : esc(x.detail || x.title)}</small></div><button class="btn small forest" type="button" data-act="ho-review" data-id="${t ? t.id : ''}">Review</button></div>`;
  };
  return `<div class="page-h"><div><h1>Handover</h1></div>
      <div class="ho-controls">
        <label class="picker">${icon('calendar')}<span>${esc(dateWords(base))}</span><span class="sr">Date</span><input type="date" id="ho-date" value="${date}"></label>
        <label class="picker"><span class="sr">Shift</span><select id="ho-shift">${Object.entries(SHIFTS).map(([kk, [l, x, y]]) => `<option value="${kk}" ${kk === key ? 'selected' : ''}>${l} ${pad(x)}:00 to ${pad(y % 24)}:00</option>`).join('')}</select></label></div></div>
    <div class="prepared"><span class="nudge-mark">${icon('spark')}</span><span>Nudge prepared this handover, based on ticket updates and staff replies</span></div>
    <div class="ho-grid">
      <div class="stack">
        <section class="card"><div class="panel-h"><h2>Completed this shift (${plural(done.length, 'task')})</h2></div>
          ${done.length ? `<table class="simple"><thead><tr><th>Room</th><th>Task</th><th>Worker</th></tr></thead><tbody>${done.map((t) => `<tr data-act="open-ticket" data-id="${t.id}" style="cursor:pointer"><td><b>${esc(where(t))}</b></td><td>${esc(taskOf(t))}${t.state === 'done' ? ' <span class="pill terra">Awaiting approval</span>' : ''}</td><td>${t.assignee ? `<span class="who-cell">${avatar(t.assignee, 22)}${esc(first(actorName(t.assignee)))}</span>` : '<span class="muted">Unassigned</span>'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nothing completed in this shift yet.</p>'}</section>
        <section class="card"><div class="panel-h"><h2>Still to do (${plural(todo.length, 'task')})</h2></div>
          ${todo.length ? `<table class="simple todo stack-s"><thead><tr><th>Room</th><th>Task</th><th>Priority</th><th>Responsible</th><th class="hide-s">Due</th><th>Progress</th></tr></thead><tbody>${todo.map((t) => { const [pl, pt] = PRIO_PILL[t.priority]; const [gl, gt] = progress(t); const due = dueAt(t, s.policy); return `<tr data-act="open-ticket" data-id="${t.id}" style="cursor:pointer"><td class="c-room"><b>${esc(where(t))}</b></td><td class="c-task">${esc(taskOf(t))}</td><td class="c-prio"><span class="pill ${pt}">${pl}</span></td><td class="c-resp">${t.assignee ? esc(first(actorName(t.assignee))) : '<span class="muted">Unassigned</span>'}</td><td class="c-due hide-s ${isOverdue(t, s.policy) ? 'late' : ''}">${dayTime(due)}</td><td class="c-prog"><span class="pill ${gt}">${gl}</span></td></tr>`; }).join('')}</tbody></table>` : '<p class="muted">Nothing due in this shift.</p>'}</section>
      </div>
      <div class="stack">
        <section class="card"><div class="panel-h"><h2>New worker reports (${plural(reports.length, 'new report')})</h2></div>
          ${reports.length ? reports.slice(0, 4).map((t) => { const m = s.messages[t.messageIds[0]]; return `<div class="report-card">${t.photos.length ? thumb(t) : `<span class="thumb" style="display:grid;place-items:center;background:var(--cream-2)">${icon('chat')}</span>`}<div><b>${esc(t.reporterName || '')}</b>: “${esc(m?.text || taskOf(t))}”<br><small class="nudge-made">${icon('spark')} Nudge created ticket ${ticketNo(t)}</small> <small class="muted">· ${hhmm(t.createdAt)}</small> <button class="linkbtn small" data-act="open-ticket" data-id="${t.id}">Open</button></div></div>`; }).join('') + (reports.length > 4 ? `<p class="muted small" style="margin:8px 0 0">and ${reports.length - 4} more on the board.</p>` : '') : '<p class="muted">No new reports from staff in this shift.</p>'}</section>
        <section class="card"><div class="panel-h"><h2>Needs checking (${plural(checks.length, 'item')})</h2></div>
          ${checks.length ? checks.slice(0, 4).map(checkCard).join('') : '<p class="muted">Nothing.</p>'}</section>
        ${real() && !s.tickets.length ? `<p class="muted small">Nothing has happened in ${esc(s.name)} yet: the handover fills in as jobs are reported and done.</p>` : ''}
        <section class="card"><div class="panel-h"><h2>Handover note</h2>${may('manage') ? `<button class="btn small ghost" data-act="ho-edit">${ui.hoEdit ? 'Done editing' : 'Edit'}</button>` : ''}</div>
          <label class="sr" for="ho-text">Handover note</label><textarea id="ho-text" class="note-box" rows="12" ${ui.hoEdit ? '' : 'readonly'}>${esc(ui.hoText)}</textarea>
          ${may('manage') ? `<div class="row" style="margin-top:10px"><button class="btn" type="button" data-act="ho-approve">Approve &amp; share</button></div>
          <p class="muted small ho-what" style="margin:8px 0 0">${s.demo ? 'Demo: approving keeps the note on this device, under Approved handovers. It stays inside the app. Nothing is sent to anyone.' : `Approving saves this note in ${esc(s.name)}'s record under your name (listed below under Approved handovers). It stays inside the app: Turndown sends it to nobody, not even through a Bridge. If you want to, share it yourself (WhatsApp, SMS, email or copy) from your own phone.`}</p>` : ''}
</section>
        ${(s.handovers || []).length ? `<section class="card"><h2>Approved handovers</h2><ul class="plain">${s.handovers.slice(0, 5).map((x) => `<li><b>${esc(x.shiftName)}</b> <small class="muted">${dayTime(x.at)} · ${esc(actorName(x.by))}</small></li>`).join('')}</ul></section>` : ''}
      </div>
    </div>`;
}

// ---------------------------------------------------------------- NEW TICKET (and Import, as a small link inside it)
function freshNt(loc = '') { return { what: '', loc, who: '', dept: '', due: '', prio: 'normal', photo: null, msg: '', edited: false, touched: {}, result: null }; }
// New ticket's Department (pack 24): suggested from the words (or the chosen person's team) until the manager picks one.
const NT_DEPTS = ['housekeeping', 'maintenance', 'front_desk', 'kitchen'];
function ntAutoDept(n) {
  const s = S();
  const p = s.staff.find((x) => x.id === n.who);
  if (p && NT_DEPTS.includes(p.department)) return { dept: p.department, why: `${first(p.name)}'s team` };
  if (!n.what.trim()) return { dept: '', why: '' };
  const [kind, id] = (n.loc || ':').split(':');
  const d = suggestDepartment(s, `${n.what} ${n.loc ? locationLabel({ kind, id }, s.areas) : ''}`, n.loc ? { kind, id } : null);
  return NT_DEPTS.includes(d) ? { dept: d, why: 'suggested from the words' } : { dept: '', why: '' };
}
// Does a Bridge that sends read this group? (Then an approved post is queued for it; the database checks the same.)
const groupQueues = (g) => !!g && willQueue(g.jid);
// The first visit shows the example from the design (Marco, the AC in room 12, today by 4pm); change any of it.
// (Demo only: a real hotel's form starts empty.)
function exampleNt() {
  const n = freshNt('room:12');
  const w = wallNow();
  let due = atWall(w.y, w.m, w.d, 16);
  if (due < new Date()) due = atWall(w.y, w.m, w.d + 1, 16);
  Object.assign(n, { what: 'Fix the AC', who: 'mt1', due: toLocalInput(due.toISOString()), example: true });
  return n;
}
const CHAT = '@chat'; // New ticket's "first to tap On it": post the job to the staff chat instead of messaging one person
function ntMessage(n) {
  const s = S();
  const [kind, id] = (n.loc || ':').split(':');
  if (n.who === CHAT) {
    const what0 = n.what.trim().replace(/[.!?]+$/, '');
    if (!what0) return '';
    return forTextarea(postBody({ langs: chatLangs(s), no: s.nextNo, where: n.loc ? locationLabel({ kind, id }, s.areas) : '', task: what0, priority: n.prio, kind: 'claim_post' }));
  }
  const p = s.staff.find((x) => x.id === n.who);
  const place = kind === 'room' ? `room ${id}` : kind === 'area' ? `the ${locationLabel({ kind, id }, s.areas)}` : '';
  let what = n.what.trim().replace(/[.!?]+$/, '');
  // No person chosen: no draft. Save ticket sends nothing, so a ready-made message would only mislead.
  if (!what || !p) return '';
  // The place, the time and the urgency are said once, at the end ("Leaking tap room 23 urgent" read
  // "could you leaking tap room 23 urgent today by 4pm?" before).
  const reEsc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (kind === 'room') what = what.replace(new RegExp(`(\\b(in|at|for|to)\\s+)?\\b(room|rm|habitaci[oó]n|chambre|zimmer|quarto|camera)?\\s*#?${reEsc(id)}\\b`, 'ig'), ' ');
  else if (kind === 'area') what = what.replace(new RegExp(`(\\b(in|at)\\s+)?(\\bthe\\s+)?\\b${reEsc(locationLabel({ kind, id }, s.areas))}\\b`, 'ig'), ' ');
  what = what.replace(/\b(urgent(ly)?|asap|right away|today|tonight|tomorrow|(by|before)\s+\d{1,2}(:\d{2})?\s*(am|pm)?)\b/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '');
  const lower = what ? what[0].toLowerCase() + what.slice(1) : '';
  let ask; let prep = ' in ';
  if (!lower) ask = 'take a look';
  else if (/^(extra|more|fresh|spare|new)\b/.test(lower)) { ask = `bring ${lower}`; prep = ' to '; }
  else if (ASK_VERB.test(lower)) ask = lower;
  else ask = `look at the ${lower.replace(/^(the|a|an)\s+/, '')}`;
  const due = dueWords(fromLocalInput(n.due));
  const urgent = n.prio === 'urgent' ? 'It is urgent. ' : '';
  return `${p ? `Hi ${first(p.name)}, ` : ''}could you ${ask}${place ? prep + place : ''}${due ? ' ' + due : ''}? ${urgent}Please send a photo and a short update when done.`;
}
const ASK_VERB = /^(fix|clean|check|replace|repair|take|bring|change|deliver|restock|refill|mop|tighten|install|look|set|make|empty|move|remove|open|close|turn|unblock|vacuum|hoover|prepare|put|send|collect|hang|paint|test|reset|bleed|service|swap|top up|wipe|tidy|strip|order|call|help|sort|get|do|drop|inspect|lock|unlock|switch|plug|unplug|reboot|restart|adjust|charge|wash|dry|iron|fold|polish|dust|spray|treat|patch|seal|glue|oil|grease|unclog|descale|defrost|shampoo)\b/;
function ntSmartFill(n) {
  // Nudge reads what the manager typed and fills what is still empty: the place, who, when, how urgent.
  const s = S();
  if (!n.what.trim()) return;
  const d = draftFromManager(s, n.what, new Date());
  if (!d.ok) return;
  if (!n.touched.loc && d.location && !d.location.unknown) n.loc = `${d.location.kind}:${d.location.id}`;
  if (!n.touched.due && d.deadline) n.due = toLocalInput(d.deadline);
  if (!n.touched.prio && d.priority === 'urgent') n.prio = 'urgent';
  if (!n.touched.who) {
    let dept = d.department;
    if (!dept && n.loc) dept = null;
    const pick = dept ? d.suggested.staffId : null;
    if (pick) n.who = pick;
  }
}
// No staff group chosen: one line and a way to Settings > Chat connection (New ticket, the ticket sheet, the result).
const noGroupLine = () => `<p class="note info small no-group" data-no-group style="margin:10px 0 0">${icon('chat')} <span>No staff group is chosen, so Nudge cannot post jobs to the staff chat. <button type="button" class="linkbtn" data-act="set-open" data-k="chat">Choose the staff group</button></span></p>`;
// What really happened after New ticket (pack 24): one account that is true in each case. Nothing is "posted" until
// the Bridge sent it; approving only queues it (or, with sending off, leaves it for the manager to send by hand).
function ntOutcome(t, d, r) {
  const s = S();
  const head = `<b>${esc(where(t))} · ${esc(taskOf(t))}</b>${t.department ? ` (${esc(DEPARTMENTS[t.department]?.label || t.department)})` : ''}`;
  const who = t.assignee ? `assigned to ${esc(actorName(t.assignee))}` : 'not assigned yet';
  const p = (x) => `<p class="small" style="margin:0 0 8px" data-outcome>${x}</p>`;
  const post = d && POST_KINDS.has(d.kind);
  if (!d) {
    if (r.post && !staffGroup(s)) return p(`${head}, ${who}. No staff group is chosen, so no post was made. Nobody was told.`) + (real() ? noGroupLine() : '');
    return p(`${head}, ${who}. Saved without a message. Nobody was told.${!t.assignee && staffGroup(s) ? ' You can post it to the staff chat from the ticket.' : ''}`);
  }
  if (d.state === 'draft') return p(`${head}, ${who}. ${post ? `The post to ${esc(d.toName || 'the staff chat')} waits for your approval: Approve &amp; queue or Reject it here or on the ticket.` : 'The message waits for your approval.'} Nothing has been sent.`) + messageCard(d);
  if (d.state === 'rejected') return p(`${head}, ${who}. The ${post ? 'post' : 'message'} was rejected: nothing was sent.`) + messageCard(d);
  const queued = post ? !s.demo && groupQueues(staffGroup(s)) && !!d.to : !!r.queued;
  if (post) {
    return p(`${head}, not assigned yet: the first to tap On it takes it. ${queued ? 'The post is approved and queued for the hotel\'s Bridge. It shows Sent once the Bridge posted it.' : `The post is approved but not sent: ${s.demo ? 'the demo hotel never sends messages.' : 'post it in the group yourself (below).'}`}`) + messageCard(d);
  }
  if (queued) return p(`${head}, ${who}. The message is approved and queued for the hotel's Bridge, which sends it from the hotel's WhatsApp. It shows Sent once the Bridge sent it.`) + messageCard(d);
  return p(`${head}, ${who}. Message approved. <b>Nothing has been sent</b>: ${s.demo ? 'the demo hotel never sends messages' : 'Turndown sends nothing by itself here (no Bridge with sending switched on)'}. Send it yourself from your phone:`)
    + (d.to ? `<div class="row">${handSendLinks({ phone: d.to, body: d.body }).map((l) => `<a class="btn small ghost" href="${esc(l.href)}" target="_blank" rel="noopener">${l.label}</a>`).join('')}</div>` : `<p class="small muted" style="margin:0">${esc(actorName(t.assignee))} has no WhatsApp number in Settings: copy the message instead.</p>`);
}
const notForYou = (what) => `<a class="back" href="#board">${icon('back')} Back to board</a><div class="page-h"><div><h1>${esc(what)}</h1><p>${me().role === 'viewer' ? 'You have view-only access to this hotel: you can see the board but not change it.' : 'Importing is for the hotel\'s owner or a manager.'}</p></div></div>`;
function viewNew(sub) {
  if (sub === 'import') return managesHotel() ? viewImport() : notForYou('Import');
  if (!may('manage')) return notForYou('New ticket');
  const s = S();
  const q = route().q;
  if (!ui.nt) ui.nt = q.get('loc') || real() ? freshNt(q.get('loc') || '') : exampleNt();
  if (q.get('loc') && !ui.nt.touched.loc && ui.nt.loc !== q.get('loc')) { ui.nt.loc = q.get('loc'); ui.nt.touched.loc = true; }
  const n = ui.nt;
  // First to tap On it (the hotel's default): a new job is posted to the staff chat unless a person is chosen.
  if (!n.touched.who && !n.example && !n.who && assignModeFor(s.policy, null) === 'first_tap') n.who = CHAT;
  if (!n.edited) n.msg = ntMessage(n);
  const auto = ntAutoDept(n);
  if (!n.touched.dept) n.dept = auto.dept;
  const p = s.staff.find((x) => x.id === n.who);
  const toChat = n.who === CHAT;
  const group = staffGroup(s);
  // The main button says what it does (pack 24): "Approve & queue" only when approving puts it in a Bridge's queue (the
  // demo shows the real flow, labelled); otherwise "by hand". Nothing is "posted" until the Bridge sent it.
  const queues = s.demo ? toChat && !!group : toChat ? groupQueues(group) : bridgeSends();
  const quietAsk = n.quietAsk && (toChat || p);
  const rooms = s.rooms.map((r) => `<option value="room:${r.number}" ${n.loc === 'room:' + r.number ? 'selected' : ''}>Room ${r.number}</option>`).join('');
  const areas = s.areas.map((a) => `<option value="area:${a.id}" ${n.loc === 'area:' + a.id ? 'selected' : ''}>${esc(a.label)}</option>`).join('');
  const people = Object.entries(DEPARTMENTS).filter(([k]) => k !== 'management' && may('manage', k)).map(([k, v]) => { const xs = s.staff.filter((x) => x.department === k && x.active !== false); return xs.length ? `<optgroup label="${v.label}">${xs.map((x) => `<option value="${x.id}" ${n.who === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>` : ''; }).join('');
  let result = '';
  const made = n.result ? ticketById(s, n.result.id) : null;
  if (made) {
    const t = made;
    const d = n.result.draftId ? s.outbox.find((x) => x.id === n.result.draftId) : null;
    result = `<div class="card ok-card fade-in" id="nt-result" style="margin-bottom:18px"><div class="label">${icon('check')} Ticket ${ticketNo(t)} created</div>
      ${ntOutcome(t, d, n.result)}
      <div class="row" style="margin-top:10px"><button class="btn small" data-act="nt-open" data-id="${t.id}">Open on the board</button><button class="btn small ghost" data-act="nt-another">New ticket</button></div></div>`;
  }
  return `<a class="back" href="#board">${icon('back')} Back to board</a>
    <div class="page-h"><div><h1>New ticket</h1><p>Create a task, assign it to a team member, and (optional) send a WhatsApp message with Nudge.</p></div></div>
    ${result}
    <div class="nt-grid">
      <form class="card" id="nt-form" autocomplete="off" onsubmit="return false">
        <div class="field"><label for="nt-what">What needs doing?</label><input type="text" id="nt-what" placeholder="e.g. Fix the AC" value="${esc(n.what)}" maxlength="140"></div>
        <div class="form-grid field">
          <label>Room<select id="nt-loc"><option value="">Choose…</option><optgroup label="Rooms">${rooms}</optgroup><optgroup label="Common areas">${areas}</optgroup></select></label>
          <label>Assign to<select id="nt-who"><option value="${CHAT}" ${toChat ? 'selected' : ''}>First to tap On it (post to the staff chat)</option><option value="" ${!n.who ? 'selected' : ''}>Nobody yet</option>${people}</select></label>
        </div>
        <div class="field"><label for="nt-dept">Department</label><select id="nt-dept">${['', ...NT_DEPTS].filter((k) => !k || may('manage', k)).map((k) => `<option value="${k}" ${n.dept === k ? 'selected' : ''}>${k ? esc(DEPARTMENTS[k].label) : 'Not sure yet'}</option>`).join('')}</select>${!n.touched.dept && n.dept && auto.why ? `<small class="muted" id="nt-dept-why">${esc(auto.why[0].toUpperCase() + auto.why.slice(1))}: change it if it is wrong.</small>` : ''}</div>
        <div class="form-grid field">
          <label>Due<input type="datetime-local" id="nt-due" value="${esc(n.due)}"></label>
          <div><label id="prio-l">Priority</label><div class="prio" role="radiogroup" aria-labelledby="prio-l">
            <label class="${n.prio === 'normal' ? 'on' : ''}"><input type="radio" name="nt-prio" value="normal" ${n.prio === 'normal' ? 'checked' : ''}>Normal</label>
            <label class="urgent ${n.prio === 'urgent' ? 'on' : ''}"><input type="radio" name="nt-prio" value="urgent" ${n.prio === 'urgent' ? 'checked' : ''}>Urgent</label></div></div>
        </div>
        <div class="field"><span class="label" style="margin:0">Photo (optional)</span><label class="upload" for="nt-photo">${icon('camera')} <span id="nt-photo-name">${n.photo ? esc(n.photo.name) : 'Add a photo'}</span></label><input type="file" id="nt-photo" accept="image/*" hidden>${real() ? '<small class="muted">Kept in your hotel\'s private photo store; only your hotel\'s people see it.</small>' : ''}</div>
      </form>
      <div class="card assist">
        <h2>${icon('spark')} Nudge message assist</h2>
        <span class="label" style="margin:12px 0 0">Recipient</span>
        <div class="recipient">${toChat ? `<span class="avatar" style="background:var(--forest);width:30px;height:30px" aria-hidden="true">${icon('users')}</span><span><b>${esc(group?.label || 'Staff chat')}</b><br><small class="muted">${group ? `WhatsApp group <span class="break">${esc(group.jid)}</span> · whoever taps On it first is doing it` : 'No staff group chosen yet: you would post it yourself'}</small></span>` : p ? `${avatar(p.id, 30)}<span><b>${esc(p.name)}</b><br><small class="muted">${esc(DEPARTMENTS[p.department].label)} · WhatsApp</small></span>` : '<span class="muted">Choose who to assign, and Nudge writes to them.</span>'}</div>
        ${toChat || p ? `<label for="nt-msg" style="margin-top:14px">Draft message, nothing is sent until you approve it</label>
        <textarea id="nt-msg" rows="${toChat ? 8 : 5}" placeholder="Nudge drafts this once you say what needs doing.">${esc(n.msg)}</textarea>
        <small class="muted">A draft only. You approve these exact words with the button below; Save ticket sends nothing. Edit them as you like.${toChat ? ' [On it link] is where the link goes: it is made when you approve.' : ''}</small>` : `<p class="muted small" id="nt-nodraft" style="margin:14px 0 0">No draft message. Choose who to assign and Nudge drafts one for you to approve. Save ticket sends nothing either way.</p>`}
        ${toChat && !group && real() ? noGroupLine() : ''}
        ${quietAsk ? `<p class="note warn small quiet-note" style="margin:10px 0 0">${icon('clock')} Quiet hours (${esc(quietWords())}): approve anyway? Tap the button again; the override is recorded.</p>` : ''}
        <div class="next-box"><b>What happens next</b><ol>
          ${toChat ? `<li>${queues ? `Once approved, it is queued for the hotel's Bridge, which posts it in ${esc(group.label)} with its On it link. It shows Sent only once the Bridge sent it.` : 'Once approved, you post it in the staff chat yourself with one tap; it carries its On it link.'}</li>
          <li>Whoever taps the green On it first is doing it: the board shows their name at once. They can hand it off from the same link.</li>
          <li>Nobody after ${esc(String(s.policy.assignment?.remindMinutes || 5))} minutes? Nudge drafts a reminder, then asks you.</li></ol>` : `${bridgeSends() ? `<li>Once approved, the hotel's Bridge sends it to ${p ? esc(first(p.name)) : 'them'} from the hotel's WhatsApp.</li>` : `<li>Once approved, you send it to ${p ? esc(first(p.name)) : 'them'} yourself with one tap (WhatsApp or SMS on your phone).</li>`}
          <li>Nudge reads ${p ? 'the' : 'their'} reply in the staff chat and records the update on the ticket.</li>
          <li>Anything unclear is flagged for your review.</li></ol>`}
          <p class="muted small" style="margin:8px 0 0">${icon('alert')} ${s.demo ? 'Demo hotel: nothing leaves this device.' : bridgeSends() ? 'Shown as Sent only once the Bridge reports it sent.' : 'Turndown sends nothing by itself until a Bridge with sending switched on is connected (Settings, Chat connection).'}</p></div>
        <div class="nt-acts">
          <button class="btn ghost two-line" type="button" data-act="nt-save">Save ticket<span class="sub">${toChat && group ? 'Create the ticket; the post waits for your approval' : 'Create the ticket now, no message'}</span></button>
          <button class="btn two-line" type="button" data-act="nt-send">${toChat ? (queues ? `Approve &amp; queue<span class="sub">${s.demo ? 'Demo: create the ticket and approve the post; nothing is sent' : 'Create the ticket; the post is queued for the Bridge'}</span>` : 'Approve, post by hand<span class="sub">Create the ticket and approve the post; you post it</span>') : queues ? 'Approve &amp; queue<span class="sub">Create the ticket; the message is queued for the Bridge</span>' : 'Approve, send by hand<span class="sub">Create the ticket and approve this message; you send it</span>'}</button>
        </div>
      </div>
    </div>`;
}

const IMP = {
  whatsapp: { label: 'WhatsApp export', ph: 'In WhatsApp: open the chat, tap its name, Export chat, Without media. Paste the text here.', sample: () => sampleChat(new Date()) },
  paper: { label: 'Paper list', ph: 'One job per line. Ticks, crosses and crossed-out lines count as done.', sample: () => SAMPLE_LIST },
  email: { label: 'Email', ph: 'Paste a forwarded email: From, Subject, then the message.', sample: () => SAMPLE_EMAIL },
  call: { label: 'Call notes', ph: 'One line per call: who called and what they said.', sample: () => SAMPLE_CALL },
};
function importItems(source, text) {
  const now = new Date();
  if (source === 'whatsapp') return parseChatExport(text);
  if (source === 'email') return readEmail(text, { at: now });
  if (source === 'call') return readList(text, { at: now, source: 'call', sender: 'Call note' });
  return readList(text, { at: now, source: 'paper' });
}
const INTENT_WORDS = { issue: 'New job or a repeat report', done: 'Says something is done', accept: 'Takes a job', volunteer: 'Offers to take a job', progress: 'Progress', room_status: 'Room status', still_broken: 'Still a problem', chatter: 'Chat, ignored', unknown: 'Not sure', decline: 'Cannot do it', photo: 'Photo', voice: 'Voice note', empty: 'Empty' };
function viewImport() {
  const m = ui.imp;
  const cur = IMP[m.source];
  let preview = '';
  if (m.items) {
    const rows = m.items.map((it) => {
      const text = it.done && !/done|fixed|clean/i.test(it.text) ? it.text + ' done' : it.text;
      const c = classify(text);
      const loc = extractLocation(text, { rooms: S().rooms, areas: S().areas });
      return `<li><small>${esc(it.sender)}${it.at ? ' · ' + dayTime(it.at) : ''}</small><div>“${esc(it.text.split('\n')[0].slice(0, 90))}”</div><b>${esc(INTENT_WORDS[c.intent] || c.intent)}${loc ? ' · ' + esc(locationLabel(loc, S().areas)) : ''}</b></li>`;
    }).join('');
    preview = `<div class="card fade-in" style="margin-top:16px"><div class="label">What Nudge will read (${m.items.length} lines)</div><ul class="imp-list">${rows || '<li>Nothing found.</li>'}</ul>
      <button class="btn block" style="margin-top:12px" type="button" data-act="imp-add" ${m.items.length ? '' : 'disabled'}>Add to the record</button>
      <p class="muted small" style="margin:8px 0 0">The same rules as the live chat: duplicates are folded in, unclear lines come to you, nothing is sent.</p></div>`;
  }
  const res = m.result ? `<div class="card fade-in ok-card" style="margin-top:16px"><div class="label">${icon('check')} Added</div><ul class="imp-list">${m.result.map((r) => `<li><div>“${esc(r.text.slice(0, 80))}”</div><b>${esc(r.outcome || '')}</b></li>`).join('')}</ul><a class="btn small" style="margin-top:10px" href="#board">See the board</a></div>` : '';
  return `<a class="back" href="#new">${icon('back')} Back to New ticket</a>
    <div class="page-h"><div><h1>Import</h1><p>For what happened outside the connected chat: an exported WhatsApp chat, a paper list, a guest email or call notes.</p></div></div>
    <div class="card" style="max-width:860px">
    <div class="chips" role="group" aria-label="Source">${Object.entries(IMP).map(([k, v]) => `<button type="button" class="chip ${m.source === k ? 'on' : ''}" data-act="imp-src" data-src="${k}" aria-pressed="${m.source === k}">${v.label}</button>`).join('')}</div>
    <label class="sr" for="imp-text">${esc(cur.label)}</label><textarea id="imp-text" rows="8" style="margin-top:12px" placeholder="${esc(cur.ph)}">${esc(m.text)}</textarea>
    <div class="row" style="margin-top:10px"><button class="btn" type="button" data-act="imp-read">Read it</button><button class="btn ghost" type="button" data-act="imp-sample">Use an example</button></div>
    <p class="muted small" style="margin:10px 0 0">Reading a photo of a list, or listening to a voice note: coming soon. Meanwhile paste or type the words.</p></div>
    <div style="max-width:860px">${preview}${res}</div>`;
}

// ---------------------------------------------------------------- render + events
const VIEWS = { board: viewBoard, rooms: viewRooms, handover: viewHandover, settings: viewSettings, new: viewNew };
const TITLES = { board: 'Board', rooms: 'Rooms', handover: 'Handover', settings: 'Settings', new: 'New ticket' };
function refreshSheet() {
  const body = sheetBody();
  if (!body || !ui.sheet) return;
  const s = S();
  // What someone is typing in a drawer survives a redraw (another person's save, the inbox being read).
  const typed = {};
  for (const el of body.querySelectorAll('input[id]:not([type=checkbox]):not([type=radio]):not([type=file]), textarea[id]')) typed[el.id] = el.value;
  const focusId = document.activeElement && body.contains(document.activeElement) ? document.activeElement.id : null;
  if (ui.sheet.kind === 'needs') body.innerHTML = needsDrawer();
  else if (ui.sheet.kind === 'ticket') { const t = ticketById(s, ui.sheet.id); if (t) body.innerHTML = ticketPanel(t); }
  else if (ui.sheet.kind === 'room') body.innerHTML = locExists(ui.sheet.loc) ? roomPanel(ui.sheet.loc) : emptyState('This room is no longer on the list.');
  else if (ui.sheet.kind === 'settings') body.innerHTML = settingsDrawer(ui.sheet.key);
  for (const [id, v] of Object.entries(typed)) { const el = body.querySelector('#' + CSS.escape(id)); if (el && el.value !== v) el.value = v; }
  if (focusId) body.querySelector('#' + CSS.escape(focusId))?.focus();
  hydratePhotos(body);
}
function render() {
  if (!ctx.S) return;
  const { page, sub } = route();
  drawChrome(page);
  const keepScroll = window.scrollY;
  const focusId = document.activeElement?.id;
  const caret = document.activeElement?.selectionStart;
  view.innerHTML = VIEWS[page](sub);
  view.removeAttribute('aria-busy');
  document.title = `${TITLES[page]} · ${real() ? S().name : 'Turndown'}`;
  if (focusId && ['q', 'nt-what', 'nt-msg', 'ho-text', 'imp-text'].includes(focusId)) { const el = document.getElementById(focusId); if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* */ } } }
  window.scrollTo(0, keepScroll);
  hydratePhotos(view);
  refreshSheet();
}
ctx.render = render;
ctx.openSettingsDrawer = (key) => {
  ui.sheet = { kind: 'settings', key };
  openSheet(settingsDrawer(key), { label: 'Settings', panel: true, wide: true, kind: 'settings', url: '#settings/' + key });
};
// The phone's Back button closed a sheet (js/shell.js): forget it.
ctx.onSheetBack = () => { ui.sheet = null; };

function shareSheet(title, body, extra = '', intro = 'Turndown sends nothing by itself. Pick how to send it from your own phone or computer.') {
  const t = encodeURIComponent(body);
  ui.sheet = null;
  openSheet(`<h2>${esc(title)}</h2><p class="muted">${esc(intro)}</p>
    <div class="row"><a class="btn small" href="https://wa.me/?text=${t}" target="_blank" rel="noopener">WhatsApp</a><a class="btn small ghost" href="sms:?body=${t}">SMS</a><a class="btn small ghost" href="mailto:?body=${t}">Email</a><button class="btn small ghost" type="button" data-copy>Copy</button></div>${extra}`, {
    label: title,
    onClick: async (e) => { if (e.target.closest('[data-copy]')) { try { await navigator.clipboard.writeText(body); toast('Copied'); } catch { toast('Copy is not allowed here; select the text instead'); } } },
  });
}

document.addEventListener('input', (e) => {
  const id = e.target.id;
  if (id === 'q') { ui.q = e.target.value; render(); }
  if (id === 'ho-text') { ui.hoText = e.target.value; ui.hoEdited = true; }
  if (id === 'imp-text') ui.imp.text = e.target.value;
  if (id === 'nt-what') { ui.nt.what = e.target.value; ntSmartFill(ui.nt); render(); }
  if (id === 'nt-msg') { ui.nt.msg = e.target.value; ui.nt.edited = true; }
});

// A manager sets a room's housekeeping status by hand (recorded under their name, like a status from the chat).
function setRoomStatus(s, number, hk, { by, at }) {
  const room = s.rooms.find((r) => r.number === number);
  if (!room) throw new Error(`room ${number} is no longer on the list`);
  if (!HK_LABEL[hk]) throw new Error('unknown status ' + hk);
  const before = room.hk;
  room.hk = hk;
  if (hk !== 'clean' && hk !== 'inspected') room.dnd = false;
  room.updatedAt = new Date(at).toISOString();
  s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: room.updatedAt, actor: by, auto: false, action: 'room_status', ticketId: null, messageId: null, detail: `Room ${number}: ${before} -> ${hk}` });
}

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'dept') { ui.dept = el.value; ui.sel = null; return render(); }
  if (el.dataset.reassign && el.value) {
    const id = el.dataset.reassign; const to = el.value; const by = me().id; const at = new Date();
    ui.reassign = null;
    act(`assign to ${actorName(to)}`, (s) => managerAssign(s, id, to, { by, at }));
    toast(`Assigned to ${actorName(to)}. Nothing was sent.`);
    return;
  }
  if (el.dataset.roomfloor) {
    const number = el.dataset.roomfloor; const raw = el.value.trim(); const by = me().id; const at = new Date().toISOString();
    const floor = raw === '' ? null : Number(raw);
    if (floor != null && (!Number.isInteger(floor) || floor < 0 || floor > 200)) { toast('A floor is a whole number from 0 (ground) to 200.'); return render(); }
    act(`room ${number} floor`, (s) => {
      const r = s.rooms.find((x) => x.number === number);
      if (!r) throw new Error(`room ${number} is no longer on the list`);
      r.floor = floor;
      s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at, actor: by, auto: false, action: 'rooms_changed', ticketId: null, messageId: null, detail: `${number}: ${floor == null ? 'floor from its number' : floorName(floor)}` });
    });
    toast(`Room ${number}: ${floor == null ? 'floor from its number' : floorName(floor)}.`);
    return;
  }
  if (el.dataset.roomhk) {
    const number = el.dataset.roomhk; const hk = el.value; const by = me().id; const at = new Date();
    act(`room ${number} status`, (s) => setRoomStatus(s, number, hk, { by, at }));
    toast(`Room ${number}: ${HK_LABEL[hk]}. Nothing was sent.`);
    return;
  }
  if (el.id === 'ho-date') { ui.hoDate = el.value || null; ui.hoText = null; return render(); }
  if (el.id === 'ho-shift') { ui.shift = el.value; ui.hoText = null; return render(); }
  if (ui.nt && ['nt-loc', 'nt-who', 'nt-due', 'nt-dept'].includes(el.id)) {
    const k = { 'nt-loc': 'loc', 'nt-who': 'who', 'nt-due': 'due', 'nt-dept': 'dept' }[el.id];
    ui.nt[k] = el.value; ui.nt.touched[k] = true;
    return render();
  }
  if (ui.nt && el.name === 'nt-prio') { ui.nt.prio = el.value; ui.nt.touched.prio = true; return render(); }
  if (ui.nt && el.id === 'nt-photo') {
    const f = el.files[0];
    if (!f) { ui.nt.photo = null; return render(); }
    readPhoto(f).then((p) => { ui.nt.photo = p; render(); }).catch((err) => { ui.nt.photo = null; toast(err.message); render(); });
    return;
  }
  settingsChange(e);
});

let creating = false;
async function createFromNew(withMessage) {
  if (creating) return;
  const s = S();
  const n = ui.nt;
  const what = n.what.trim();
  if (!what) { toast('Say what needs doing first'); $('#nt-what')?.focus(); return; }
  if (!n.loc) { toast('Choose the room or area'); $('#nt-loc')?.focus(); return; }
  if (withMessage && !n.who) { toast('Choose who to assign: the message goes to them'); $('#nt-who')?.focus(); return; }
  if (withMessage && !n.msg.trim()) { toast('Write the message first'); return; }
  const toChat = n.who === CHAT;
  // Quiet hours (Settings > Nudge rules): a message to staff needs a second tap, and the override is recorded.
  const quiet = withMessage && quietNow();
  if (quiet && !n.quietAsk) { n.quietAsk = true; render(); toast(`Quiet hours (${quietWords()}). Tap the button again to approve anyway.`); return; }
  const [kind, id] = n.loc.split(':');
  const location = { kind, id };
  const person = toChat ? null : s.staff.find((x) => x.id === n.who) || null;
  const guess = draftFromManager(s, `${what} ${locationLabel(location, s.areas)}`, new Date());
  // Department (pack 24): what the form shows (picked, or suggested from the words / the person's team) is what is saved.
  const department = (n.touched.dept ? n.dept || null : n.dept || person?.department || guess.department || null) || (me().role === 'supervisor' && me().departments.length === 1 ? me().departments[0] : null);
  if (!may('manage', department || '')) { toast(`You manage ${me().departments.map((d) => DEPARTMENTS[d]?.label || d).join(', ')} jobs only: choose a person from your team.`); $('#nt-who')?.focus(); return; }
  const by = me().id;
  // First to tap On it with a staff group chosen: the post is always made, as a draft. Save ticket leaves it waiting for
  // approval (Approve & queue / Reject on the ticket); the main button approves it at once (below).
  const postDraft = toChat && (withMessage || !!staffGroup(s));
  const opts = { message: toChat ? (n.edited ? fromTextarea(n.msg) : null) : n.msg, priority: n.prio === 'urgent' ? 'urgent' : 'normal', deadline: fromLocalInput(n.due), task: what, withMessage: withMessage || postDraft, post: toChat, quiet };
  let photo = n.photo;
  creating = true;
  try {
    if (photo && real()) {
      // The picture goes to the hotel's private bucket first: <hotel>/<ticket id>/<random>.jpg
      const name = `${s.hotelId}/t${(s.seq + 1).toString(36)}/${crypto.randomUUID()}.jpg`;
      toast('Uploading the photo…');
      try { await uploadPhoto(name, photoBlob(photo), await hotelDeps()); } catch (err) { toast(`The photo could not be uploaded (${err.message}). Nothing was created: try again, or remove the photo.`); return; }
      photo = { name: photo.name, path: name };
    }
    const queued = real() && withMessage && !toChat && bridgeSends() && !!person?.phone;
    const r = act(withMessage ? 'new ticket with message' : 'new ticket', (st) => {
      const d = draftFromManager(st, `${what} ${locationLabel(location, st.areas)}`, new Date());
      Object.assign(d, { location, department, title: `${what}, ${locationLabel(location, st.areas)}`, task: what });
      return confirmDraft(st, d, { ...opts, by, at: new Date(), assignee: toChat ? null : n.who || null, photo });
    });
    ui.nt = freshNt();
    ui.nt.result = { id: r.ticket.id, draftId: r.draft?.id || null, queued, post: toChat };
    render();
    window.scrollTo(0, 0);
    // The post is created as a draft, then approved here (its On it link is signed now). If that fails it waits on the ticket.
    if (toChat && withMessage && r.draft) { creating = false; await approveMsg(r.draft.id, { quiet }); render(); }
  } finally { creating = false; }
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return settingsClick(e);
  const a = el.dataset.act;
  const s = S();
  if (!s) return;
  const by = me().id;
  const now = new Date();
  const tid = el.dataset.id;
  try {
    switch (a) {
      case 'open-ticket': e.preventDefault(); if (isWide() && route().page === 'board') closeSheet(); ui.reassign = null; ui.waitFor = null; ui.completeFor = null; ui.removeAsk = null; return openTicket(tid);
      case 'tab': ui.tab = el.dataset.tab; ui.sel = null; return render();
      case 'needs': return openNeeds(null);
      case 'messages': return openNeeds('messages');
      case 'msg-approve': { const box = el.closest('.msg'); return approveMsg(el.dataset.id, { quiet: el.dataset.quiet === '1', body: box?.querySelector('textarea')?.value ?? null }); }
      case 'msg-nolink': return approveMsg(el.dataset.id, { quiet: ui.quietAsk === el.dataset.id || !quietNow(), withoutLink: true });
      case 'msg-reject': return rejectMsg(el.dataset.id);
      case 'msg-retry': return retryMsg(el.dataset.id);
      case 'msg-copy': return copyBody(el.dataset.id);
      case 'post-claim': return postJob(tid);
      case 'review': {
        const has = openAttention(s).some((x) => x.ticketId === tid) || ticketById(s, tid)?.state === 'done';
        if (has) return openNeeds(tid);
        ui.editing = ui.editing === tid ? null : tid;
        toast('Nothing waiting on this ticket. Correct it below if Nudge got something wrong.');
        render(); return;
      }
      case 'reassign-toggle': ui.reassign = ui.reassign === tid ? null : tid; render(); return;
      case 'att': {
        const id = el.dataset.att;
        const choice = { action: el.dataset.choice };
        if (choice.action === 'approve') choice.body = $(`[data-editbody="${id}"]`)?.value;
        if (choice.action === 'assign') { choice.staffId = $(`[data-assignpick="${id}"]`)?.value; if (!choice.staffId) return toast('Choose who to give it to first.'); }
        if (['attach', 'complete'].includes(choice.action)) choice.ticketId = $(`[data-jobpick="${id}"]`)?.value;
        const item = s.attention.find((x) => x.id === id);
        act(ATT_LABEL[item?.type] ? `${ATT_LABEL[item.type].toLowerCase()}: ${choice.action}` : choice.action, (st) => resolveAttention(st, id, choice, { by, at: now }));
        if (choice.action === 'approve' && item?.draftId) {
          const m = S().outbox.find((x) => x.id === item.draftId);
          const bridge = real() && bridgeSends() && m?.to;
          if (bridge) toast('Approved: the hotel\'s Bridge sends it. It shows as Sent once the Bridge reports it sent.');
          else if (m) shareSheet('Approved. Send it yourself', m.body, m.to ? `<p class="small">To ${esc(m.toName)}: <a href="${esc(handSendLinks({ phone: m.to, body: m.body })[0].href)}" target="_blank" rel="noopener">open their WhatsApp chat</a></p>` : '');
        } else toast({ signoff: 'Signed off and recorded in the room history', reopen: 'Reopened', keep: 'Kept as completed', confirm: 'Confirmed', decline: 'Declined: nothing changed', assign: 'Assigned. Nothing was sent.', attach: 'Attached', complete: 'Marked completed', create: 'Ticket created', dismiss: 'Done', ack: 'Noted' }[choice.action] || 'Done');
        return;
      }
      case 'signoff': act('sign off', (st) => signOff(st, tid, { by, at: now })); return toast('Approved, closed and recorded in the room history');
      case 'complete': {
        const t = ticketById(s, tid);
        // Nobody assigned: ask for a short reason first (it goes on the event and in the activity log).
        if (t && !t.assignee && ACTIVE(t)) { ui.completeFor = ui.completeFor === tid ? null : tid; ui.waitFor = null; render(); if (ui.completeFor) el.closest('.tp')?.querySelector('[data-done-reason]')?.focus(); return; }
        act('complete', (st) => managerComplete(st, tid, { by, at: now })); return toast('Completed and signed off by you');
      }
      case 'complete-confirm': {
        const reason = el.closest('.tp')?.querySelector('[data-done-reason]')?.value.trim() || '';
        if (!reason) { el.closest('.tp')?.querySelector('[data-done-reason]')?.focus(); return toast('Say briefly why it is complete (nobody is assigned)'); }
        ui.completeFor = null;
        act('complete (nobody assigned)', (st) => managerComplete(st, tid, { by, at: now, reason }));
        return toast('Completed and signed off by you. The reason is in the timeline.');
      }
      case 'wait-toggle': ui.waitFor = ui.waitFor === tid ? null : tid; ui.completeFor = null; render(); if (ui.waitFor) el.closest('.tp')?.querySelector('[data-wait-reason]')?.focus(); return;
      case 'wait-save': {
        const root = el.closest('.tp');
        const reason = root?.querySelector('[data-wait-reason]')?.value || 'other';
        const note = root?.querySelector('[data-wait-note]')?.value.trim() || '';
        if (reason === 'other' && !note) { root?.querySelector('[data-wait-note]')?.focus(); return toast('Say what it is waiting for'); }
        ui.waitFor = null;
        act('mark waiting', (st) => setWaiting(st, tid, { by, at: now, reason, note }));
        return toast(`Marked ${(WAIT_WORDS[reason] || 'waiting').toLowerCase()}. Nothing was sent.`);
      }
      case 'wait-end': act('end the wait', (st) => endWaiting(st, tid, { by, at: now })); return toast('No longer waiting: Nudge follows it up again');
      case 'reopen': act('reopen', (st) => reopen(st, tid, { by, at: now })); return toast('Reopened');
      case 'cancel': act('cancel the ticket', (st) => cancelTicket(st, tid, { by, at: now })); return toast('Cancelled');
      case 'remove-ask': {
        ui.removeAsk = ui.removeAsk === tid ? null : tid;
        render();
        if (ui.removeAsk) (document.querySelector('.sheet-body [role="alertdialog"] [data-act="remove-ask"]') || document.querySelector('[role="alertdialog"] [data-act="remove-ask"]'))?.focus();
        return;
      }
      case 'remove': {
        ui.removeAsk = null; ui.editing = null;
        if (!managesHotel()) return toast('Only the owner or a manager removes a ticket.');
        if (!archiveReady()) { render(); return toast('Removing is not switched on for your hotel\'s database yet. Nothing was changed.'); }
        try { act('remove the ticket', (st) => archiveTicket(st, tid, { by, at: now })); } catch (e) { render(); return toast(`Not removed: ${e.message}`); }
        closeSheet(); ui.sel = null; render();
        return toast('Removed from lists. History kept: timeline, activity log and export.');
      }
      case 'edit': ui.editing = ui.editing === tid ? null : tid; ui.removeAsk = null; return render();
      case 'save-fix': {
        const root = el.closest('.tp');
        const v = (k) => root.querySelector(`[data-fix="${k}"]`);
        const [kind, id] = v('location').value.split(':');
        const task = v('task').value.trim();
        const testNow = v('test').checked;
        const patch = { location: { kind, id }, department: v('department').value || null, priority: v('priority').value, safety: v('safety').checked, ...(testNow !== !!ticketById(s, tid)?.test ? { test: testNow } : {}) };
        ui.editing = null;
        act('correct the ticket', (st) => {
          correct(st, tid, { ...patch, title: `${task || taskOf(ticketById(st, tid))}, ${locationLabel({ kind, id }, st.areas)}` }, { by, at: now });
          if (task) ticketById(st, tid).task = task;
        });
        return toast('Corrected. The history keeps what it was before.');
      }
      case 'room-filter': ui.roomFilter = el.dataset.f; return render();
      case 'room': {
        ui.room = el.dataset.loc;
        if (isWide()) return render();
        ui.sheet = { kind: 'room', loc: el.dataset.loc };
        render();
        return openSheet(roomPanel(el.dataset.loc), { label: 'Room', panel: true, kind: 'room' });
      }
      case 'rooms-create': {
        const n = Number(el.dataset.n);
        act(`create rooms 1 to ${n}`, (st) => {
          if (st.rooms.length) throw new Error('the hotel has rooms already');
          const at = now.toISOString();
          for (let i = 1; i <= n; i++) st.rooms.push({ number: String(i), floor: null, type: null, hk: 'clean', occupied: null, dnd: false, updatedAt: at });
          st.audit.push({ id: 'a' + (++st.seq).toString(36), hotelId: st.hotelId, at, actor: by, auto: false, action: 'rooms_added', ticketId: null, messageId: null, detail: `rooms 1 to ${n}` });
        });
        return toast(`Rooms 1 to ${n} created. Put them on floors or renumber them in Settings.`);
      }
      case 'ho-edit': ui.hoEdit = !ui.hoEdit; render(); if (ui.hoEdit) $('#ho-text')?.focus(); return;
      case 'ho-review': return openNeeds(el.dataset.id || null);
      case 'ho-approve': {
        const text = $('#ho-text').value.trim();
        const shiftName = ui.handover.structured.shiftName;
        const { shiftKey, day } = ui.hoShift;
        act('approve the handover', (st) => {
          const d = approve(createDraft({ propertyId: st.hotelId, audience: 'staff', channel: 'whatsapp', kind: 'handover', toName: 'Next shift', body: text, by, at: now }), { by, role: 'manager', at: now });
          st.outbox.push(d);
          st.handovers = [{ id: d.id, shiftName, shiftKey, day, at: now.toISOString(), by, text }, ...(st.handovers || [])];
          st.audit.push({ id: 'a' + (++st.seq).toString(36), hotelId: st.hotelId, at: now.toISOString(), actor: by, auto: false, action: 'handover_approved', ticketId: null, messageId: null, detail: shiftName });
        });
        ui.hoEdit = false;
        shareSheet('Handover approved. Share it', text);
        return;
      }
      case 'nt-save': return createFromNew(false);
      case 'nt-send': return createFromNew(true);
      case 'nt-another': ui.nt = freshNt(); return render();
      case 'nt-open': ui.sel = tid; ui.tab = 'open'; ui.dept = 'all'; ui.q = ''; location.hash = '#board'; setTimeout(() => openTicket(tid), 0); return;
      case 'imp-src': ui.imp = { source: el.dataset.src, text: '', items: null, result: null }; return render();
      case 'imp-sample': ui.imp.text = IMP[ui.imp.source].sample(); ui.imp.items = null; ui.imp.result = null; return render();
      case 'imp-read': {
        ui.imp.text = $('#imp-text').value;
        ui.imp.items = importItems(ui.imp.source, ui.imp.text);
        ui.imp.result = null;
        if (!ui.imp.items.length) toast('Nothing to read yet. Paste the text first.');
        return render();
      }
      case 'imp-add': {
        const stamp = Date.now().toString(36);
        const chat = 'Imported ' + IMP[ui.imp.source].label.toLowerCase();
        const items = ui.imp.items;
        ui.imp.items = null;
        ui.imp.result = act(`import ${items.length} lines`, (st) => {
          const out = items.map((it, i) => {
            const text = it.done && !/done|fixed|clean/i.test(it.text) ? it.text + ' done' : it.text;
            const r = ingest(st, { id: `imp-${stamp}-${i}`, hotelId: st.hotelId, chat, fromName: it.sender, at: it.at, text, source: 'import' });
            return { text, outcome: r.outcome };
          });
          monitor(st, now);
          return out;
        });
        return render();
      }
      case 'set-open': {
        const k = el.dataset.k;
        if (route().page === 'settings') { closeSheet(); return ctx.openSettingsDrawer(k); }
        // From inside a sheet: closing it goes Back in history, which would undo a new address. Put the Settings
        // drawer in the sheet's own history entry instead.
        if (document.querySelector('.sheet-bg')) { closeSheet({ keepEntry: true }); history.replaceState(null, '', '#settings/' + k); return onRoute(); }
        location.hash = '#settings/' + k; return;
      }
      default: return settingsClick(e);
    }
  } catch (err) {
    toast(err.message);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('tr[data-act]')) e.target.click();
});
// Closing a drawer: forget it. (A settings drawer's own address, #settings/<card>, goes with its history entry.)
document.addEventListener('click', (e) => { if (e.target.classList?.contains('sheet-bg') || e.target.closest?.('[data-close]')) ui.sheet = null; }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ui.sheet = null; });

let lastPage = null;
function onRoute() {
  if (!ctx.S) return;
  closeSheet({ keepEntry: true });
  ui.sheet = null;
  ui.reassign = null; ui.waitFor = null; ui.completeFor = null;
  const r = route();
  if (r.page === 'new' && r.q.get('loc')) ui.nt = freshNt(r.q.get('loc'));
  render();
  if (r.page !== lastPage) window.scrollTo(0, 0); // a drawer closing back to its page keeps the place
  lastPage = r.page;
  if (r.needs) { history.replaceState(null, '', '#board'); openNeeds(null); }
  // Back from Stripe Checkout: #settings/billing?checkout=done|cancelled (js/plan.js reads the plan again).
  if (r.page === 'settings' && r.q.get('checkout')) planReturn(r.q.get('checkout'));
  // A deep link to a drawer: the page underneath, then the drawer with its own entry, so Back or Close leaves #settings.
  if (r.page === 'settings' && r.sub && SETTINGS_KEYS.includes(r.sub)) { history.replaceState(null, '', '#settings'); ctx.openSettingsDrawer(r.sub); }
}
function resetUi() { Object.assign(ui, { sel: null, room: null, nt: null, hoText: null, hoEdited: false, q: '', dept: 'all', tab: 'open', editing: null }); }

// ---------------------------------------------------------------- boot
$('#logo').insertAdjacentHTML('afterbegin', logoMark);
$('#newbtn').innerHTML = `${icon('plus')}<span class="full">New ticket</span><span class="short">New</span>`;
$('#reset').addEventListener('click', () => { if (!data.isDemo()) return; ctx.S = data.reset(); resetUi(); closeSheet(); toast('The demo hotel is back to the start'); });
window.addEventListener('hashchange', onRoute);
// Crossing the desktop width: wide screens show the Board and Rooms panels beside the list; phones show them as a
// sheet that slides up when a job or room is tapped. Close a panel sheet when the screen becomes wide.
matchMedia('(min-width: 1024px)').addEventListener('change', (e) => {
  if (e.matches && (ui.sheet?.kind === 'ticket' || ui.sheet?.kind === 'room') && ['board', 'rooms'].includes(route().page)) { closeSheet(); ui.sheet = null; }
  render();
});
data.subscribe((s) => { ctx.S = s; render(); });

// The demo: the invented Riverside Hotel, on the demo clock, in this browser. Its scheduled checks run here.
let demoChecks = null;
function startDemo() {
  data.useDemo();
  ctx.hotel = null; ctx.bridges = null; ctx.queued = null; ctx.delivery = null; ctx.plan = null;
  setZone(null);
  ctx.S = data.load();
  monitor(ctx.S, new Date());
  data.save({ quiet: true });
  if (!demoChecks) demoChecks = setInterval(() => { if (data.isDemo() && monitor(ctx.S, new Date()).length) data.save({ quiet: true }); }, 60000);
  applyHotel();
  onRoute();
}
// Something shared from the phone's Share sheet (share.html) lands in Import, ready to read.
try {
  const raw = sessionStorage.getItem('turndown-share');
  if (raw) {
    sessionStorage.removeItem('turndown-share');
    const d = JSON.parse(raw);
    const chat = parseChatExport(d.text || '');
    ui.imp = { source: chat.length ? 'whatsapp' : 'paper', text: d.text || '', items: chat.length ? chat : importItems('paper', d.text || ''), result: null };
  }
} catch { /* private mode */ }

// ---------------------------------------------------------------- the signed-in person's own hotel
// Signed out: the demo. Signed in: invitations for this Google email become memberships (accept_invites), then
// my_hotel(); none yet: the first-run card creates it (create_hotel). With a hotel, its own record (load_hotel).
ctx.hotel = null;
const auth = authStorage(); // localStorage first, the preview-14 sessionStorage copy moved over (js/session.js)
let depsOnce = null;
async function hotelDeps() {
  if (!depsOnce) depsOnce = { fetch: (...a) => window.fetch(...a), storage: auth, config: await loadConfig() };
  return depsOnce;
}
ctx.hotelDeps = hotelDeps;
function applyHotel() {
  const h = ctx.hotel;
  const chip = $('#hotelname');
  if (chip) { chip.hidden = !h; chip.textContent = h ? (ctx.S?.name || h.name) : ''; }
  document.body.classList.toggle('has-hotel', !!h);
  document.title = h ? `${ctx.S?.name || h.name} · Turndown` : 'Turndown';
  syncNote(false);
}
// A line under the header while a change is waiting for the connection.
function syncNote(on, text = '') {
  let n = $('#sync-note');
  if (on && !n) { n = document.createElement('div'); n.id = 'sync-note'; n.className = 'demo-strip'; n.setAttribute('role', 'status'); $('.appbar').after(n); }
  if (n && on) n.innerHTML = `<div class="bar"><span>${esc(text)}</span> <button type="button" class="linkbtn" id="sync-retry">Try again now</button></div>`;
  if (n && !on) n.remove();
}
document.addEventListener('click', (e) => { if (e.target.id === 'sync-retry') data.hotel()?.tick(); });
function notify(kind, text) {
  if (kind === 'signin') return askToSignIn({ kind: 'signin', message: text });
  if (kind === 'offline') return syncNote(true, text);
  if (kind === 'back') { syncNote(false); return toast(text); }
  if (kind === 'redo' || kind === 'refused') { syncNote(false); closeSheet(); return toast(text, 9000); }
  return toast(text);
}
function signOutToDemo(toSignin) {
  clearSession(auth);
  unmountNotice();
  if (toSignin) { location.href = 'signin.html'; return; }
  resetUi();
  startDemo();
  toast('Signed out');
}
function askToSignIn(e) {
  mountNotice({ title: 'Please sign in again', text: errorWords(e), logo: logoMark, actions: [
    { label: 'Sign in again', run: () => signOutToDemo(true) },
    { label: 'Look at the demo hotel', run: () => signOutToDemo(false) }] });
}
function showDemoForSignedIn() { unmountNotice(); resetUi(); startDemo(); }
ctx.signOut = () => signOutToDemo(false);
ctx.openSignedIn = () => openSignedIn();
ctx.startFirstRun = () => {
  closeSheet();
  unmountNotice();
  mountFirstRun({
    user: signedInUser(),
    logo: logoMark,
    create: async (input) => createHotel(input, await hotelDeps()),
    onDone: (h) => { location.hash = '#board'; openHotel(h).then(() => toast(`${h.name} is set up. You are its owner.`)); },
    onDemo: showDemoForSignedIn,
    onSignOut: signOutToDemo,
  });
};
// Opening a hotel never sits on a spinner for ever (pack 24): after SLOW_MS the notice says it is slow and offers a
// reload; every read gives up after READ_TIMEOUT (js/hotel.js), and then "Try again" is offered.
const SLOW_MS = 8000;
function slowWatch(what) {
  const t = setTimeout(() => mountNotice({ title: 'Still opening your hotel…', text: `${what} is taking longer than usual: a slow connection, or the server is busy. Turndown keeps trying for a little longer, then lets you try again.`, logo: logoMark, actions: [{ label: 'Reload the page', run: () => location.reload() }] }), SLOW_MS);
  return () => clearTimeout(t);
}
function failed(e, retry) {
  if (e.kind === 'signin') return askToSignIn(e);
  mountNotice({ title: e.code === 'timeout' ? 'Your hotel is slow to open' : 'Your hotel could not be opened', text: e.kind === 'network' ? (e.code === 'timeout' ? 'Turndown took too long to answer. Check the connection and try again: nothing was changed.' : errorWords(e)) : `The server answered: ${e.message}`, logo: logoMark, actions: [
    { label: 'Try again', run: retry },
    { label: 'Look at the demo hotel meanwhile', run: showDemoForSignedIn }] });
}
async function openHotel(h) {
  mountNotice({ title: 'Opening your hotel…', text: `Loading ${h.name}.`, logo: logoMark });
  const done = slowWatch(`Loading ${h.name}`);
  try {
    ctx.hotel = h;
    setZone(h.tz);
    resetUi();
    ctx.S = await data.useHotel({ pid: h.id, deps: await hotelDeps(), notify });
    setZone(ctx.S.tz || h.tz);
    unmountNotice();
    applyHotel();
    onRoute();
    refreshBridges();
    loadPlan({ force: true }); // owners and managers only (js/plan.js); the board never waits for it
  } catch (e) { done(); failed(e, () => openHotel(h)); } finally { done(); }
}
async function openSignedIn() {
  mountNotice({ title: 'Opening your hotel…', text: 'Checking your hotel record.', logo: logoMark });
  let done = slowWatch('Checking your hotel record');
  try {
    const deps = await hotelDeps();
    try { await rpc('accept_invites', {}, deps, { timeout: READ_TIMEOUT }); } catch (e) { if (e.kind === 'signin' || e.kind === 'network') throw e; }
    const h = await myHotel(deps);
    done(); done = () => {};
    if (h) return openHotel(h);
    ctx.startFirstRun();
  } catch (e) { done(); failed(e, openSignedIn); }
}

// The hotel's Bridges (heartbeat, sending switch) and which approved messages wait in the Bridge's queue. Only
// owners and managers can read them; refreshed every minute while the page is visible.
async function refreshBridges() {
  if (!real() || !managesHotel()) { ctx.bridges = null; ctx.queued = null; ctx.delivery = null; return; }
  const pid = S().hotelId;
  try {
    const deps = await hotelDeps();
    const list = await rpc('network_bridges', {}, deps, { timeout: READ_TIMEOUT });
    ctx.bridges = (list || []).filter((b) => b.property_id === pid && b.name !== 'report-link');
    try {
      // What the Bridge's queue says about each approved message: queued / leased / sent / failed (with its reason).
      const out = (await select(`bridge_outbox?select=message_id,state,result,done_at&property_id=eq.${pid}&order=created_at.desc&limit=300`, deps)) || [];
      const byId = new Map(out.map((o) => [o.message_id, o]));
      const msgs = byId.size ? (await select(`messages?select=id,local_id&property_id=eq.${pid}&order=created_at.desc&limit=300`, deps)) || [] : [];
      ctx.delivery = new Map(msgs.filter((m) => m.local_id && byId.has(m.id)).map((m) => { const o = byId.get(m.id); return [m.local_id, { state: o.state, result: o.result || '', at: o.done_at || null }]; }));
      ctx.queued = new Set([...ctx.delivery].filter(([, v]) => v.state === 'queued' || v.state === 'leased').map(([k]) => k));
    } catch { ctx.queued = null; ctx.delivery = null; }
    ctx.bridgesError = null;
  } catch (e) { ctx.bridgesError = e.message; }
  render();
}
ctx.refreshBridges = refreshBridges;
setInterval(() => { if (document.visibilityState === 'visible' && real()) refreshBridges(); }, 60000);

if (readSession(auth)) await openSignedIn();
else startDemo();
const open = new URLSearchParams(location.search).get('ticket');
if (open && ctx.S && !document.getElementById('firstrun')) openTicket(open);
