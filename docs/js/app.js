// HotelDesk app shell: demo mode on this device, role switch, bottom tabs.
import * as store from './store.js';
import { icon, logoMark, googleG } from './icons.js';
import { keyTagArt } from './art.js';
import { handleMessage, listenIn, runChase, moveTicket, setRoomStatus, pmsFor, staffById, roomByNo, CATEGORY_LABELS } from './agent.js';
import { ROLE_PERSON, ROLE_INFO } from './demo-data.js';
import { esc, ago, hhmm, LANG_NAMES, ROLE_LABEL, STATE_LABEL, HK_LABEL, pmsExplain, ticketBadges } from './render.js';
import { ACTIVE_STATES, canRoleMove, sortTickets } from '../core/tickets.js';
import { createDraft, approve, reject, editDraft, send, canApprove, WhatsAppTwilioStub } from '../core/outbox.js';
import { repeatFaults } from '../core/faults.js';
import { writeHandover } from '../core/handover.js';
import { parseChatExport, readList, readEmail, understand, summarize, describe, SOURCES } from '../core/ingest.js';
import { channelHealth, trouble, alive, recordChannel, handSendLinks, CHANNEL_LABELS } from '../core/channels.js';
import { sampleChat, SAMPLE_LIST, SAMPLE_EMAIL, SAMPLE_CALL } from './samples.js';

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
let W; // the demo world
const ui = { ticketFilter: 'active', openTicket: null, outboxTab: 'draft', editing: null, lastResult: null, shift: null, wa: { step: 'intro', sure: false, picked: { housekeeping: true, maintenance: true, staff: false }, result: null }, alo: { source: 'whatsapp', text: '', items: null, result: null } };
const whatsapp = new WhatsAppTwilioStub();
const inApp = { name: 'in-app', deliver: async () => ({ stub: false, id: 'in-app' }) };

const me = () => staffById(W, ROLE_PERSON[W.role]);
const role = () => W.role;
const firstName = (s) => (s?.name || '').split(' ')[0];
const initials = (s) => (s?.name || '?').split(' ').map((x) => x[0]).join('').slice(0, 2);
const avatar = (s, size = 28) => `<span class="avatar" style="background:${s?.color || '#7b8687'};width:${size}px;height:${size}px">${esc(initials(s))}</span>`;

function toast(msg) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}
function commit() { store.save(); }

// ---------------------------------------------------------------- chrome
const TABS = [
  ['home', 'Home', 'home'], ['tickets', 'Jobs', 'tickets'], ['rooms', 'Rooms', 'rooms'], ['outbox', 'Outbox', 'outbox'], ['more', 'More', 'more'],
];
function drawChrome(route) {
  const p = me();
  $('#rolepick').innerHTML = `${avatar(p)}<span>${esc(firstName(p))} · ${ROLE_INFO[role()].label}</span>`;
  const drafts = W.messages.filter((m) => m.state === 'draft' && canApprove(m, role())).length;
  const mine = W.tickets.filter((t) => t.assignee === p.id && ACTIVE_STATES.has(t.state)).length;
  const tabRoute = ['handover', 'faults', 'alongside', 'whatsapp', 'channels', 'phone', 'network'].includes(route) ? 'more' : route;
  $('#tabbar').innerHTML = TABS.map(([r, label, ic]) => {
    const n = r === 'outbox' ? drafts : r === 'tickets' && ['housekeeper', 'maintenance'].includes(role()) ? mine : 0;
    return `<a href="#${r}" class="${tabRoute === r ? 'on' : ''}" ${tabRoute === r ? 'aria-current="page"' : ''}>${icon(ic)}${label}${n ? `<span class="dot">${n}</span>` : ''}</a>`;
  }).join('');
  const user = signedInUser();
  $('#demo-text').textContent = user
    ? `Signed in as ${user.name}. You're in the demo hotel until your own is set up.`
    : 'Demo hotel: invented data, kept on this device only.';
}
function signedInUser() {
  try { return JSON.parse(sessionStorage.getItem('hoteldesk-user') || 'null'); } catch { return null; }
}

// ---------------------------------------------------------------- shared pieces
function ticketCard(t, { open = false } = {}) {
  const who = staffById(W, t.assignee);
  const closed = !ACTIVE_STATES.has(t.state);
  return `<article class="tk ${t.priority} ${closed ? 'closed' : ''}" data-ticket="${t.id}">
    <div class="spread"><div class="row">${t.room ? `<span class="room">${esc(t.room)}</span>` : ''}<span class="t">${esc(t.title.replace(/, (no )?room.*$/i, ''))}</span></div>
    <span class="badge ${t.state === 'done' || t.state === 'verified' ? 'clean' : ''}">${STATE_LABEL[t.state]}</span></div>
    <div class="meta">${ticketBadges(t)}<span>${who ? esc(who.name) : 'Unassigned'}</span><span>· ${ago(t.createdAt)}</span>${t.source && t.source !== 'typed' && SOURCES[t.source] ? `<span class="badge via">via ${esc(SOURCES[t.source])}</span>` : ''}${t.escalationLevel ? `<span class="badge urgent">Escalated</span>` : ''}</div>
    ${open ? ticketDetail(t) : ''}
  </article>`;
}

function ticketDetail(t) {
  const r = role();
  const p = me();
  const mine = t.assignee === p.id;
  const btn = (to, label, cls = '') => `<button class="btn small ${cls}" data-move="${to}" data-id="${t.id}">${label}</button>`;
  const acts = [];
  const staffFor = W.staff.filter((s) => s.role === t.role || s.role === 'manager');
  const assignSel = `<select data-assign="${t.id}" aria-label="Assign to" style="max-width:220px">
      <option value="">${t.assignee ? 'Reassign to…' : 'Assign to…'}</option>
      ${staffFor.map((s) => `<option value="${s.id}">${esc(s.name)} (${ROLE_LABEL[s.role]})</option>`).join('')}
    </select>`;
  if (t.state === 'assigned' && (mine || r === 'manager')) acts.push(btn('in_progress', 'Start'));
  if (t.state === 'in_progress' && (mine || r === 'manager')) acts.push(btn('done', 'Mark done', 'brass'));
  if (t.state === 'done' && canRoleMove(r, 'verified')) acts.push(btn('verified', 'Check and close'));
  if (t.state === 'done' && (mine || r === 'manager')) acts.push(btn('in_progress', 'Reopen', 'ghost'));
  if (['open', 'assigned'].includes(t.state) && canRoleMove(r, 'assigned')) acts.push(assignSel);
  if (ACTIVE_STATES.has(t.state) && canRoleMove(r, 'cancelled')) acts.push(btn('cancelled', 'Cancel', 'ghost'));
  const events = t.events.map((e) => {
    const by = e.by === 'agent' ? 'HotelDesk' : staffById(W, e.by)?.name || e.by || '';
    const what = {
      created: 'Reported', state: `${STATE_LABEL[e.to]}${e.assignee ? ': ' + (staffById(W, e.assignee)?.name || '') : ''}`,
      reassigned: `Reassigned to ${staffById(W, e.assignee)?.name || ''}`, reopened: 'Reopened', note: 'Note',
      chase: 'Reminder drafted', escalate: 'Manager told (no progress)',
    }[e.type] || e.type;
    return `<li><b>${hhmm(e.at)}</b> ${esc(what)}${by ? ' · ' + esc(by) : ''}${e.note ? ` <span class="muted">(${esc(e.note)})</span>` : ''}</li>`;
  }).join('');
  return `<div class="detail">
    <p class="note" style="margin-bottom:10px">"${esc(t.text)}" <small>· ${LANG_NAMES[t.language] || t.language}</small></p>
    ${acts.length ? `<div class="row">${acts.join('')}</div>` : `<p class="muted" style="font-size:14px;margin:0">${ACTIVE_STATES.has(t.state) ? 'Assigned to someone else. Switch role to act on it.' : 'Nothing left to do.'}</p>`}
    <ul class="timeline">${events}</ul>
  </div>`;
}

function emptyState(text) {
  return `<div class="empty">${keyTagArt}<p>${esc(text)}</p></div>`;
}

function resultCard(r) {
  if (!r) return '';
  const p = r.parsed;
  const ex = r.pms !== undefined ? pmsExplain(r.pms, 'the PMS') : null;
  let main;
  if (r.ticket) {
    const who = staffById(W, r.ticket.assignee);
    main = `<b>Job created:</b> ${esc(r.ticket.title)}. ${who ? `Given to ${esc(who.name)}.` : ''} <small class="muted">(${esc(r.pick?.reason || '')})</small>`;
  } else if (r.closed) {
    main = `<b>Closed:</b> ${esc(r.closed.title)}.`;
  } else if (p.kind === 'status') {
    main = `<b>Room update:</b> ${esc(p.title)}.`;
  } else {
    main = `<b>Not sure what to do with that.</b> Add a room number and what's wrong.`;
  }
  return `<div class="card fade-in" style="margin-top:12px">
    <div class="row" style="margin-bottom:6px"><span class="badge">${icon('globe')}${LANG_NAMES[p.language]}</span>${p.room ? `<span class="badge">Room ${esc(p.room)}</span>` : ''}</div>
    <p style="margin:0 0 8px">${main}</p>
    ${r.note ? `<p class="note" style="margin:0 0 8px">${esc(r.note)}</p>` : ''}
    ${p.kind === 'status' && ex && p.status !== 'fixed' && p.status !== 'dnd' ? `<p class="note ${ex.cls}" style="margin:0 0 8px"><b>PMS: ${esc(ex.title)}.</b> ${esc(ex.text)}</p>` : ''}
    ${r.drafts?.length ? `<a href="#outbox" class="muted" style="font-size:14px">${r.drafts.length} message${r.drafts.length > 1 ? 's' : ''} drafted for approval →</a>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- views
function greet() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function viewHome() {
  const p = me();
  const r = role();
  const active = W.tickets.filter((t) => ACTIVE_STATES.has(t.state));
  const urgent = active.filter((t) => t.priority === 'urgent').length;
  const dirty = W.rooms.filter((x) => x.hk === 'dirty').length;
  const ready = W.rooms.filter((x) => !x.occupied && (x.hk === 'clean' || x.hk === 'inspected')).length;
  const drafts = W.messages.filter((m) => m.state === 'draft' && canApprove(m, r)).length;
  const mine = sortTickets(active.filter((t) => t.assignee === p.id));
  const placeholder = { housekeeper: 'e.g. room 204 clean', maintenance: 'e.g. room 204 AC fixed', front_desk: 'e.g. guest in 210 wants extra towels', manager: 'e.g. toilet blocked room 108' }[r];

  let section = '';
  if (r === 'housekeeper' || r === 'maintenance') {
    section = `<h2>Your jobs</h2>${mine.length ? mine.map((t) => ticketCard(t, { open: ui.openTicket === t.id })).join('') : emptyState('Nothing assigned to you right now.')}`;
    if (r === 'housekeeper') {
      const toClean = W.rooms.filter((x) => x.hk === 'dirty').sort((a, b) => a.occupied - b.occupied);
      section += `<h2>Rooms to clean</h2><p class="muted" style="font-size:14px">Empty rooms first. Tap one to mark it clean, or text "room 204 clean".</p>
        <div class="roomgrid">${toClean.map((x) => `<button class="rm dirty" data-room="${x.number}" aria-label="Room ${x.number}">${x.occupied ? icon('user', 'occ') : ''}${x.number}<small>${x.occupied ? 'Stayover' : 'Vacant'}</small></button>`).join('')}</div>`;
    }
  } else if (r === 'front_desk') {
    const notes = W.messages.filter((m) => m.audience === 'front_desk').slice(0, 5);
    section = `<h2>For the desk</h2>${notes.length ? notes.map((m) => `<div class="card"><div class="spread"><small>${ago(m.createdAt)}</small><span class="badge ${m.state}">${m.state === 'draft' ? 'New' : 'Seen'}</span></div><p style="margin:6px 0 0">${esc(m.body)}</p></div>`).join('') : emptyState('No notes for the desk yet.')}
      <h2>Rooms ready to sell</h2><div class="chips">${W.rooms.filter((x) => !x.occupied && (x.hk === 'clean' || x.hk === 'inspected')).map((x) => `<span class="chip">${x.number} · ${HK_LABEL[x.hk]}</span>`).join('') || '<span class="muted">None yet.</span>'}</div>`;
  } else {
    const esc_ = active.filter((t) => t.escalationLevel);
    const faults = repeatFaults(W.tickets);
    section = `<h2>Needs you</h2>
      <div class="card"><div class="spread"><div><h3 style="margin:0">Stuck jobs</h3><small>Reminders, then you hear about anything that stalls.</small></div><button class="btn small" id="chase">Check now</button></div></div>
      ${esc_.map((t) => ticketCard(t, { open: ui.openTicket === t.id })).join('')}
      ${sortTickets(active.filter((t) => !t.escalationLevel)).slice(0, 3).map((t) => ticketCard(t, { open: ui.openTicket === t.id })).join('')}
      <a class="card" href="#faults" style="display:block;text-decoration:none;color:inherit"><div class="spread"><div><h3 style="margin:0">Repeat faults</h3><small>${faults.length} room${faults.length === 1 ? '' : 's'} with the same trouble again</small></div>${icon('repeat')}</div></a>
      <a class="card" href="#handover" style="display:block;text-decoration:none;color:inherit"><div class="spread"><div><h3 style="margin:0">Shift handover</h3><small>Written from today's jobs</small></div>${icon('handover')}</div></a>`;
  }

  return `
    <h1>${greet()}, ${esc(firstName(p))}</h1>
    <p class="muted">${esc(W.hotelName)} · ${ROLE_INFO[r].label} · ${W.rooms.length} rooms</p>
    <div class="compose">
      <form id="compose" autocomplete="off">
        <label class="sr" for="msg">Message to HotelDesk</label>
        <input type="text" id="msg" placeholder="${placeholder}" maxlength="240">
        <button class="iconbtn go" type="submit" aria-label="Send">${icon('send')}</button>
      </form>
      <div class="voice"><button class="iconbtn" type="button" disabled aria-label="Voice note (coming soon)">${icon('mic')}</button><span>Voice notes come with the WhatsApp channel. For now, type it here in any of six languages.</span></div>
      <div id="compose-result">${resultCard(ui.lastResult)}</div>
    </div>
    <a class="card alo-card" href="#alongside"><div class="spread"><div><h3 style="margin:0">Keep your WhatsApp group, paper list and phone calls</h3><small>HotelDesk reads them and builds the board. Nobody changes anything.</small></div>${icon('share')}</div></a>
    ${channelCard()}
    <h2>Right now</h2>
    <div class="stats">
      <a class="stat" href="#tickets"><b>${active.length}</b><span>Open jobs</span></a>
      <a class="stat ${urgent ? 'alert' : ''}" href="#tickets"><b>${urgent}</b><span>Urgent</span></a>
      <a class="stat" href="#rooms"><b>${dirty}</b><span>Rooms to clean</span></a>
      ${r === 'manager' || r === 'front_desk' ? `<a class="stat ${drafts ? 'alert' : ''}" href="#outbox"><b>${drafts}</b><span>To approve</span></a>` : `<a class="stat" href="#rooms"><b>${ready}</b><span>Ready to sell</span></a>`}
    </div>
    ${section}`;
}

function viewTickets() {
  const p = me();
  const f = ui.ticketFilter;
  let list = W.tickets;
  if (f === 'active') list = list.filter((t) => ACTIVE_STATES.has(t.state));
  if (f === 'mine') list = list.filter((t) => t.assignee === p.id && ACTIVE_STATES.has(t.state));
  if (f === 'done') list = list.filter((t) => t.state === 'done' || t.state === 'verified').sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  else list = f === 'all' ? [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : sortTickets(list);
  const chips = [['active', 'Open'], ['mine', 'Mine'], ['done', 'Done'], ['all', 'All']];
  return `<h1>Jobs</h1>
    <div class="chips" style="margin-bottom:14px">${chips.map(([k, l]) => `<button class="chip ${f === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}</div>
    ${list.length ? list.slice(0, 60).map((t) => ticketCard(t, { open: ui.openTicket === t.id })).join('') : emptyState(f === 'mine' ? 'Nothing assigned to you.' : 'No jobs here.')}`;
}

function viewRooms() {
  const r = role();
  const faultRooms = new Set(W.tickets.filter((t) => ACTIVE_STATES.has(t.state) && t.kind === 'maintenance').map((t) => t.room));
  const floors = [...new Set(W.rooms.map((x) => x.floor))];
  const counts = (s) => W.rooms.filter((x) => x.hk === s).length;
  const log = [...W.syncLog].reverse().slice(0, 12);
  return `<h1>Rooms</h1>
    <div class="legend">
      <span><i style="background:var(--brass-soft);border:1px solid #e7d2ad"></i>Dirty ${counts('dirty')}</span>
      <span><i style="background:var(--sage-soft);border:1px solid #c4dbc9"></i>Clean ${counts('clean')}</span>
      <span><i style="background:var(--sky-soft);border:1px solid #c6d8e6"></i>Inspected ${counts('inspected')}</span>
      <span><i style="background:#ece6ed"></i>Out of service ${counts('out_of_service')}</span>
      <span>${icon('user', 'i')} Guest in</span><span><i style="background:var(--clay);border-radius:50%"></i>Open fault</span>
    </div>
    <div class="floors">${floors.map((fl) => `<div><div class="floor-h">Floor ${fl}</div><div class="roomgrid">
      ${W.rooms.filter((x) => x.floor === fl).map((x) => `<button class="rm ${x.hk}" data-room="${x.number}" aria-label="Room ${x.number}, ${HK_LABEL[x.hk]}${x.occupied ? ', guest in' : ''}">
        ${x.occupied ? icon('user', 'occ') : ''}${faultRooms.has(x.number) ? '<span class="fault"></span>' : ''}${x.number}<small>${x.dnd ? 'DND' : HK_LABEL[x.hk].split(' ')[0]}</small></button>`).join('')}
    </div></div>`).join('')}</div>

    <h2>PMS updates</h2>
    <div class="card">
      <div class="spread"><div><h3 style="margin:0">Demo PMS</h3><small>A stand-in for Cloudbeds or Mews. Those connections are coming soon.</small></div>${icon('sync')}</div>
      <label class="switch" style="margin-top:12px"><input type="checkbox" id="dryrun" ${W.settings.dryRun ? 'checked' : ''} ${r === 'manager' ? '' : 'disabled'}>
        <span><b>Practice mode</b><br><small class="muted">${W.settings.dryRun ? 'On: HotelDesk shows each change it would make and writes nothing.' : 'Off: changes are written to the demo PMS, logged, and can be undone.'}${r === 'manager' ? '' : ' Only a manager can change this.'}</small></span></label>
      <p class="note safe" style="margin:12px 0 0">${icon('shield')} Rooms with a guest in them are never changed. Only everyday moves are allowed (dirty → clean → inspected, back to dirty), and each one is read again just before writing.</p>
    </div>
    ${log.length ? log.map((e) => `<div class="card"><div class="spread"><b>Room ${esc(e.roomId)}: ${HK_LABEL[e.from] || e.from} → ${HK_LABEL[e.to] || e.to}</b><span class="badge ${e.status === 'written' ? 'clean' : e.status === 'dry_run' ? 'dry' : 'refused'}">${{ dry_run: 'Practice', written: e.revertedBy ? 'Undone' : 'Written', conflict: 'Stopped', error: 'Error', mismatch: 'Check' }[e.status] || e.status}</span></div>
      <small class="muted">${ago(e.at)} · ${esc(staffById(W, e.actor)?.name || e.actor || 'HotelDesk')}${e.revertOf ? ' · undo' : ''}</small>
      ${e.status === 'written' && !e.revertedBy && !e.revertOf && r === 'manager' ? `<div style="margin-top:8px"><button class="btn small ghost" data-revert="${e.id}">${icon('undo')} Undo</button></div>` : ''}</div>`).join('') : '<p class="muted">No PMS updates yet.</p>'}`;
}

function roomSheet(no) {
  const x = roomByNo(W, no);
  const pms = W.pmsRooms[no];
  const r = role();
  const jobs = W.tickets.filter((t) => t.room === no && ACTIVE_STATES.has(t.state));
  const acts = [];
  if (x.hk === 'dirty') acts.push(['clean', 'Mark clean']);
  if (x.hk === 'clean' && (r === 'manager' || r === 'front_desk' || r === 'housekeeper')) acts.push(['inspected', 'Mark inspected']);
  if (x.hk === 'clean' || x.hk === 'inspected') acts.push(['dirty', 'Mark dirty']);
  return `<h2 style="margin-top:0">Room ${esc(no)}</h2>
    <p class="muted">${esc(x.type)} · Floor ${x.floor}</p>
    <dl class="kv"><dt>HotelDesk</dt><dd><span class="badge ${x.hk}">${HK_LABEL[x.hk]}</span>${x.dnd ? ' <span class="badge">DND</span>' : ''}</dd>
    <dt>Demo PMS</dt><dd><span class="badge ${pms.hk}">${HK_LABEL[pms.hk]}</span></dd>
    <dt>Guest</dt><dd>${x.occupied ? 'In the room' : 'None'}</dd></dl>
    ${x.hk === 'out_of_service' ? '<p class="note" style="margin-top:12px">Out of service. Only a manager can return it, in your PMS.</p>' : `<div class="row" style="margin-top:14px">${acts.map(([s, l]) => `<button class="btn small" data-setroom="${no}" data-status="${s}">${l}</button>`).join('')}</div>`}
    <div id="room-result" style="margin-top:12px"></div>
    <h3 style="margin-top:18px">Open jobs</h3>${jobs.length ? jobs.map((t) => ticketCard(t)).join('') : '<p class="muted">None.</p>'}`;
}

function viewOutbox() {
  const r = role();
  const tab = ui.outboxTab;
  const list = W.messages.filter((m) => (tab === 'draft' ? m.state === 'draft' : m.state !== 'draft')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const aud = { staff: 'Staff', guest: 'Guest', front_desk: 'Front desk', manager: 'Manager' };
  return `<h1>Outbox</h1>
    <p class="muted">Everything HotelDesk wants to send waits here until someone approves it.</p>
    <div class="chips" style="margin-bottom:14px"><button class="chip ${tab === 'draft' ? 'on' : ''}" data-otab="draft">To approve (${W.messages.filter((m) => m.state === 'draft').length})</button><button class="chip ${tab !== 'draft' ? 'on' : ''}" data-otab="done">Approved and sent</button></div>
    <p class="note info">${icon('shield')} Nothing is sent by HotelDesk. After you approve a message, tap WhatsApp or SMS on it to send that exact text yourself. Notes for the desk and managers show in the app.</p>
    ${list.length ? list.slice(0, 50).map((m) => {
      const can = canApprove(m, r);
      const editing = ui.editing === m.id;
      return `<div class="card">
        <div class="spread"><div class="row"><span class="badge">${m.channel === 'whatsapp' ? icon('chat') + 'WhatsApp' : icon('bell') + 'In app'}</span><span class="badge">${aud[m.audience]}${m.toName ? ': ' + esc(m.toName) : ''}</span></div><span class="badge ${m.state}">${{ draft: 'Draft', approved: 'Approved', sent: m.stub ? 'Recorded' : 'Shown', rejected: 'Rejected', failed: 'Failed' }[m.state]}</span></div>
        ${editing ? `<textarea rows="4" data-editbody="${m.id}" style="margin-top:10px">${esc(m.body)}</textarea>` : `<p style="margin:10px 0 6px">${esc(m.body)}</p>`}
        <small class="muted">${ago(m.createdAt)} · by ${m.createdBy === 'agent' ? 'HotelDesk' : esc(m.createdBy)}${m.approvedBy ? ' · approved by ' + esc(staffById(W, m.approvedBy)?.name || m.approvedBy) : ''}</small>
        ${m.state !== 'draft' && m.state !== 'rejected' && m.audience === 'staff' && m.to ? `<div class="handsend"><small>Send it yourself with one tap. HotelDesk sends nothing on its own.</small><div class="row" style="margin-top:6px">${handSendLinks({ phone: m.to, body: m.body }).map((l) => `<a class="btn small ghost" href="${esc(l.href)}" target="_blank" rel="noopener">${l.label}</a>`).join('')}</div></div>` : ''}
        ${m.state === 'draft' ? (can ? `<div class="row" style="margin-top:10px">
            ${editing ? `<button class="btn small" data-save="${m.id}">Save</button>` : `<button class="btn small" data-approve="${m.id}">${icon('check')} Approve</button><button class="btn small ghost" data-edit="${m.id}">Edit</button>`}
            <button class="btn small ghost" data-reject="${m.id}">Don't send</button></div>`
          : `<p class="muted" style="font-size:13px;margin:8px 0 0">${m.audience === 'guest' ? 'Guest messages need a manager.' : 'Waiting for front desk or a manager to approve.'}</p>`) : ''}
      </div>`;
    }).join('') : emptyState(tab === 'draft' ? 'Nothing waiting for approval.' : 'Nothing approved yet.')}`;
}

function viewMore() {
  const user = signedInUser();
  return `<h1>More</h1>
    <div class="menu">
      <a href="#alongside">${icon('share')}<div><b>Alongside: read what you already use</b><span>WhatsApp group, paper list, email, call notes</span></div></a>
      <a href="#channels">${icon('shield')}<div><b>Routes in</b><span>Staff web app, share, WhatsApp, and whether each works</span></div></a>
      <a href="#network">${icon('shield')}<div><b>Network: the hotel's Bridge</b><span>Runs on your own computer. See it online, pause it</span></div></a>
      <a href="#phone">${icon('lock')}<div><b>Hotel phone</b><span>A dedicated phone runs the real WhatsApp app for you</span></div></a>
      <a href="#whatsapp">${icon('share')}<div><b>Connect your hotel's WhatsApp</b><span>Link it like WhatsApp Web. Read-only to start.</span></div></a>
      <a href="#handover">${icon('handover')}<div><b>Shift handover</b><span>Written from the jobs of the shift</span></div></a>
      <a href="#faults">${icon('repeat')}<div><b>Repeat faults</b><span>Rooms with the same trouble again</span></div></a>
      <a href="#" id="m-role">${icon('user')}<div><b>Switch role</b><span>See the app as housekeeper, maintenance, front desk or manager</span></div></a>
      <a href="#" id="m-invite">${icon('share')}<div><b>Invite your team</b><span>Share a link to this demo</span></div></a>
      ${user ? `<a href="#" id="m-signout">${icon('logout')}<div><b>Sign out</b><span>${esc(user.email || user.name)}</span></div></a>` : `<a href="signin.html">${googleG}<div><b>Continue with Google</b><span>Set up your own hotel</span></div></a>`}
      <a href="#" id="m-reset">${icon('undo')}<div><b>Start the demo over</b><span>Puts the demo hotel back to the start</span></div></a>
      <a href="privacy.html">${icon('lock')}<div><b>Privacy</b></div></a>
      <a href="terms.html">${icon('tickets')}<div><b>Terms</b></div></a>
    </div>`;
}

const SHIFTS = { morning: ['Morning', 7, 15], evening: ['Evening', 15, 23], night: ['Night', 23, 31] };
function currentShift() {
  const h = new Date().getHours();
  return h >= 7 && h < 15 ? 'morning' : h >= 15 && h < 23 ? 'evening' : 'night';
}
function shiftRange(key) {
  const [, s, e] = SHIFTS[key];
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  if (key === 'night' && new Date().getHours() < 7) base.setDate(base.getDate() - 1);
  const from = new Date(base.getTime() + s * 3600000);
  const to = new Date(base.getTime() + e * 3600000);
  return { from, to };
}
function viewHandover() {
  const key = ui.shift || currentShift();
  const { from, to } = shiftRange(key);
  const h = writeHandover(W.tickets, { from, to, shiftName: SHIFTS[key][0], propertyName: W.hotelName, staff: W.staff, rooms: W.rooms.map((x) => ({ status: x.hk })), allTickets: W.tickets, at: new Date() });
  ui.handover = h;
  const c = h.structured.counts;
  return `<h1>Shift handover</h1>
    <div class="chips" style="margin-bottom:12px">${Object.entries(SHIFTS).map(([k, [l]]) => `<button class="chip ${k === key ? 'on' : ''}" data-shift="${k}">${l}</button>`).join('')}</div>
    <div class="stats" style="margin-bottom:12px">
      <div class="stat"><b>${c.created}</b><span>New</span></div><div class="stat"><b>${c.done}</b><span>Done</span></div>
      <div class="stat ${c.urgentOpen ? 'alert' : ''}"><b>${c.stillOpen}</b><span>Still open</span></div><div class="stat"><b>${c.escalated}</b><span>Escalated</span></div>
    </div>
    <pre class="handover" id="handover-text">${esc(h.text)}</pre>
    <div class="row" style="margin-top:12px">
      <button class="btn small" id="ho-copy">${icon('copy')} Copy</button>
      <button class="btn small ghost" id="ho-save">Save</button>
      <button class="btn small ghost" id="ho-send">Draft to next shift</button>
    </div>
    ${W.handovers.length ? `<h2>Saved</h2>${W.handovers.slice(0, 5).map((x) => `<div class="card"><b>${esc(x.shiftName)}</b> <small class="muted">${ago(x.createdAt)}</small></div>`).join('')}` : ''}`;
}

function viewFaults() {
  const list = repeatFaults(W.tickets);
  return `<h1>Repeat faults</h1>
    <p class="muted">The same kind of fault in the same room: twice in 30 days, or three times in 90.</p>
    ${list.length ? list.map((g) => `<div class="card">
      <div class="spread"><div class="row"><span class="badge" style="font-size:14px">Room ${esc(g.room)}</span><b>${esc(g.label)}</b></div><span class="badge ${g.severity === 'high' ? 'urgent' : 'high'}">${g.severity === 'high' ? 'Act now' : 'Watch'}</span></div>
      <p style="margin:10px 0 6px">${g.in30} in 30 days · ${g.in90} in 90 days · last ${ago(g.last)}</p>
      <p class="note" style="margin:0">${esc(g.advice)}</p></div>`).join('') : emptyState('No repeat faults. Good news.')}`;
}


// ---------------------------------------------------------------- Alongside
const ALO = {
  whatsapp: {
    label: 'WhatsApp group', ph: 'Paste the group chat here (WhatsApp: open the group, tap its name, Export chat, Without media).',
    how: 'The group carries on exactly as it is. Export it or forward messages to HotelDesk and it reads every line in any of six languages, in the order they happened.',
    real: 'Export a chat in WhatsApp, or forward messages to the HotelDesk number. Nothing to install for staff. (Live forwarding needs the WhatsApp number, not set up yet.)',
  },
  paper: {
    label: 'Paper list', ph: 'Type or paste the list, one room per line. Ticks, crosses and crossed-out lines count as done.',
    how: 'The clipboard stays. Photograph today\'s list; HotelDesk reads it, turns each line into a job and ticks off what is already done.',
    real: 'In the preview you paste what the list says. Reading a photo needs an image-reading model and is the next thing to build.',
  },
  email: {
    label: 'Email', ph: 'Paste a forwarded email: From, Subject, then the message.',
    how: 'Guests and suppliers keep writing to the address they know. Forward it, or set up a rule, and the job appears.',
    real: 'In the preview you paste the email. A real inbox address that receives forwards is not built yet.',
  },
  call: {
    label: 'Phone call', ph: 'One line per call: who called and what they said.',
    how: 'The desk keeps answering the phone. A line typed or dictated into HotelDesk after a call becomes a job.',
    real: 'In the preview you type the line. Voice notes and call recordings need speech reading and are not built yet.',
  },
};
function takeShare() {
  let raw = null;
  try { raw = sessionStorage.getItem('hd-share'); sessionStorage.removeItem('hd-share'); } catch { /* blocked */ }
  if (!raw) return;
  const d = JSON.parse(raw);
  let items = parseChatExport(d.text || '');
  if (!items.length) items = readList(d.text || '', { at: new Date(), source: 'share', sender: 'Shared message' });
  items.forEach((i) => { i.source = 'share'; });
  ui.alo = { source: 'whatsapp', text: d.text || '', items, result: null, shared: true, attachments: d.attachments || [] };
}
function viewAlongside() {
  takeShare();
  const a = ui.alo;
  const cur = ALO[a.source];
  const chips = Object.entries(ALO).map(([k, v]) => `<button class="chip ${a.source === k ? 'on' : ''}" data-asrc="${k}">${v.label}</button>`).join('');
  let preview = '';
  if (a.items) {
    const u = understand(a.items);
    const sm = summarize(u);
    const rows = u.filter((x) => x.action !== 'skip').map((x) => `<li class="alo-row ${x.action}"><div class="who">${esc(x.sender)}${x.at ? ` · ${hhmm(x.at)}` : ''}</div><div class="said">"${esc(x.text.split('\n')[0].slice(0, 90))}"</div><div class="did"><span class="dot-${x.action}"></span>${esc(describe(x))}</div></li>`).join('');
    preview = `<div class="card fade-in" style="margin-top:14px">
      <div class="label">What HotelDesk understood</div>
      <p style="margin:0 0 10px"><b>${sm.jobs}</b> job${sm.jobs === 1 ? '' : 's'}, <b>${u.filter((x) => x.action === 'close').length}</b> closed, <b>${sm.rooms}</b> room status${sm.rooms === 1 ? '' : 'es'}, <b>${sm.review}</b> to check, ${sm.skipped} chatter ignored.</p>
      <ul class="alo-list">${rows || '<li class="muted">Nothing found.</li>'}</ul>
      <button class="btn block" id="alo-adopt" style="margin-top:12px" ${sm.total ? '' : 'disabled'}>Put these on the board</button>
      <p class="muted" style="font-size:13px;margin:8px 0 0">Nothing is sent to anyone. Room changes go to the practice PMS only.</p>
    </div>`;
  }
  let done = '';
  if (a.result) {
    const r = a.result;
    done = `<div class="card fade-in" style="margin-top:14px;border-color:var(--teal)">
      <div class="label">Done, the board is up to date</div>
      <p style="margin:0 0 8px"><b>${r.created.length}</b> new job${r.created.length === 1 ? '' : 's'}${r.folded.length ? `, ${r.folded.length} repeat report${r.folded.length === 1 ? '' : 's'} folded into jobs already open` : ''}, <b>${r.closed.length}</b> closed, <b>${r.rooms.length}</b> room status${r.rooms.length === 1 ? '' : 'es'} read, <b>${r.review.length}</b> left for you.</p>
      ${r.created.some((t) => t.state === 'open' || t.state === 'assigned') ? '' : ''}
      <div class="row"><a class="btn small" href="#tickets">See the jobs</a><a class="btn small ghost" href="#faults">Repeat faults</a><a class="btn small ghost" href="#handover">Handover</a></div>
    </div>`;
  }
  return `<h1>Alongside</h1>
    <p class="muted">Your team keeps doing what it does today. HotelDesk reads it and builds the board, the handover and the repeat-fault list from it.</p>
    <div class="card quiet"><b>HotelDesk stays quiet.</b> It never posts in your group and never messages a guest or a staff member by itself. Anything it wants to say is a draft you approve first.</div>
    ${a.shared ? `<div class="card" style="border-color:var(--brass)"><b>Shared from your phone</b><br><small>Check what was understood below, then put it on the board.${a.attachments?.length ? ' Attached but not read yet (photos and voice notes need someone to look): ' + a.attachments.map((x) => esc(x.name)).join(', ') + '.' : ''}</small></div>` : ''}
    <h2>Where does it happen today?</h2>
    <div class="chips" style="margin-bottom:12px">${chips}</div>
    <p style="margin:0 0 10px">${esc(cur.how)}</p>
    <textarea id="alo-text" rows="7" placeholder="${esc(cur.ph)}" aria-label="${esc(cur.label)}">${esc(a.text)}</textarea>
    <div class="row" style="margin-top:10px"><button class="btn" id="alo-read">Read it</button><button class="btn ghost" id="alo-sample">Use an example</button></div>
    <p class="muted" style="font-size:13px">${esc(cur.real)}</p>
    ${a.source === 'whatsapp' ? '<a class="card" href="#whatsapp" style="display:block;text-decoration:none;color:inherit;margin-top:8px"><b>Or link your hotel\'s WhatsApp instead</b><br><small>Read the work chats live, no exporting. Read-only to start.</small></a>' : ''}
    ${preview}${done}
    <h2>How it connects to what you have</h2>
    <div class="card"><ul class="plain">
      <li><b>WhatsApp:</b> export or forward. WhatsApp's own rules do not let a business join your existing group, so there is no workaround that breaks them.</li>
      <li><b>Cloudbeds / Mews:</b> room statuses are read and written back through the PMS's own open API, carefully, logged and with undo. Practice mode first.</li>
      <li><b>Paper, email, phone:</b> photo, forward, or type a line.</li>
      <li><b>Nothing to retrain:</b> staff who never open HotelDesk still get their jobs done and counted.</li>
    </ul></div>`;
}

// ---------------------------------------------------------------- channel health
function channelCard() {
  if (!['manager', 'front_desk'].includes(role())) return '';
  const h = channelHealth(W, new Date());
  const bad = trouble(h);
  if (!bad.length) return `<a class="card" href="#channels" style="display:block;text-decoration:none;color:inherit;margin-top:12px"><div class="spread"><div><b>All routes in are working</b><br><small>${alive(h).map((c) => CHANNEL_LABELS[c] || c).join(', ') || 'No traffic yet'}</small></div><span class="badge clean">OK</span></div></a>`;
  return `<a class="card chan-alert" href="#channels" style="display:block;text-decoration:none;color:inherit;margin-top:12px"><b>${bad.map((x) => esc(x.label)).join(', ')} ${bad[0].status === 'down' ? 'stopped' : 'went quiet'}</b><br><small>No jobs are lost: they still arrive from ${alive(h).map((c) => esc(CHANNEL_LABELS[c] || c)).join(', ') || 'the other routes'}. Tap for what to do.</small></a>`;
}
const STAFF_LINK = () => new URL('report.html', location.href).href;
function viewChannels() {
  const h = channelHealth(W, new Date());
  const down = W.channelFlags?.whatsapp === 'down';
  const bs = { ok: ['clean', 'Working'], quiet: ['high', 'Quiet'], down: ['urgent', 'Stopped'] };
  return `<h1>Routes in</h1>
    <p class="muted">Jobs reach the board from several places, so no single app (WhatsApp included) can switch the hotel off.</p>
    ${h.map((x) => `<div class="card" style="margin-top:8px"><div class="spread"><div><b>${esc(x.label)}</b><br><small>${x.last ? 'Last: ' + ago(x.last) + ' · ' : ''}${x.last24h} in 24h</small>${x.note ? `<p class="note" style="margin:8px 0 0">${esc(x.note)}</p>` : ''}</div><span class="badge ${bs[x.status][0]}">${bs[x.status][1]}</span></div></div>`).join('')}
    <h2>Always works: the staff web app</h2>
    <div class="card"><p style="margin:0 0 10px">No login, no WhatsApp. Staff open one link (or scan a sticker) and press one big button to report in any language, with a photo or a voice note.</p>
      <div class="row"><a class="btn small" href="report.html">Open it</a><a class="btn small ghost" href="sticker.html">Printable sticker</a><button class="btn small ghost" id="copy-staff">Copy link</button></div></div>
    <h2>Also works</h2>
    <div class="card"><ul class="plain"><li><b>Share:</b> on any WhatsApp message, photo or chat tap Share, then HotelDesk. Install HotelDesk to the home screen once to see it in the list.</li><li><b>Paper, call, email:</b> <a href="#alongside">Alongside</a>.</li></ul></div>
    <h2>Try it</h2>
    <div class="card"><p style="margin:0 0 10px">${down ? 'Pretending WhatsApp has been restricted. The board keeps working, and a message to staff is waiting in the Outbox for you to send by hand.' : 'See what happens if WhatsApp stops delivering.'}</p>
      <button class="btn small ${down ? 'ghost' : ''}" id="sim-wa">${down ? 'Back to normal' : 'Pretend WhatsApp stopped'}</button></div>`;
}

// ---------------------------------------------------------------- Connect WhatsApp (linked device)
const WA_GROUPS = [['housekeeping', 'Harbour Inn Housekeeping', 14], ['maintenance', 'Harbour Inn Maintenance', 6], ['staff', 'All staff chat (includes social chat)', 31]];
function viewWhatsapp() {
  const w = ui.wa;
  const warn = `<div class="card warn-card"><h3 style="margin-top:0">Read this first</h3>
    <ul class="plain">
      <li>This links your WhatsApp the same way WhatsApp Web does. It is <b>not WhatsApp's official business connection</b>, and WhatsApp's rules do not formally allow it.</li>
      <li>WhatsApp can limit or ban a number it does not like. <b>Use a dedicated hotel number</b>, not your personal one.</li>
      <li>HotelDesk only <b>reads</b> at first. It sends nothing unless you switch sending on and approve each message yourself.</li>
      <li>You can unlink any time, in HotelDesk or in WhatsApp (Settings, Linked devices). Your session is wiped when you do.</li>
      <li>Prefer not to? The export, photo and official-connection routes still work. Nothing here is required.</li>
    </ul></div>`;
  let body;
  if (w.step === 'intro') {
    body = `${warn}
      <label class="check"><input type="checkbox" id="wa-sure" ${w.sure ? 'checked' : ''}> <span>I am the manager of this hotel and I understand the above.</span></label>
      <button class="btn block" id="wa-start" ${w.sure ? '' : 'disabled'} style="margin-top:12px">Show me the code to scan</button>`;
  } else if (w.step === 'qr') {
    body = `<div class="card" style="text-align:center">
      <div class="qr-ph" aria-label="Example only">Example only<br><small>In your hotel's real setup, your own code appears here.</small></div>
      <ol style="text-align:left;margin:14px 0 0;padding-left:20px">
        <li>On the hotel's phone open WhatsApp.</li><li>Settings, then Linked devices.</li><li>Tap Link a device and scan the code.</li>
      </ol></div>
      <p class="muted" style="font-size:13px">Preview only: no real WhatsApp is connected from this demo page, and nothing leaves your device.</p>
      <button class="btn block ghost" id="wa-fake-scan">Pretend I scanned it</button>`;
  } else {
    body = `<div class="card"><div class="spread"><div><h3 style="margin:0">Connected (example)</h3><small>Read-only. Sending is off.</small></div><span class="badge clean">Linked</span></div></div>
      <h2>Which chats may HotelDesk read?</h2>
      <p class="muted" style="font-size:14px;margin-top:0">Pick only the ones about work. Nothing else is read. Private chats are never read.</p>
      ${WA_GROUPS.map(([k, name, n]) => `<label class="check card" style="display:flex;margin-top:8px"><input type="checkbox" data-wapick="${k}" ${w.picked[k] ? 'checked' : ''}> <span><b>${esc(name)}</b><br><small>${n} members</small></span></label>`).join('')}
      <button class="btn block" id="wa-listen" style="margin-top:12px">Start reading these chats</button>
      ${w.result ? `<div class="card fade-in" style="margin-top:12px;border-color:var(--teal)"><div class="label">Reading started</div><p style="margin:0">Example messages from the chosen chats were read: <b>${w.result.created.length}</b> jobs, <b>${w.result.closed.length}</b> closed, <b>${w.result.rooms.length}</b> room statuses, ${w.result.review.length} to check. <a href="#tickets">See the jobs</a></p></div>` : ''}
      <h2>Sending</h2>
      <div class="card"><div class="spread"><div><b>Off</b><br><small>HotelDesk drafts messages in the Outbox. Even when you turn sending on later, only a message you approve goes out, to people who already write to this number, a few at a time, never at night.</small></div></div></div>
      <button class="btn block ghost" id="wa-unlink" style="margin-top:12px">Unlink WhatsApp</button>`;
  }
  return `<h1>Connect WhatsApp</h1>
    <p class="muted">Keep using the WhatsApp your team already uses. HotelDesk joins it as a linked device and reads the work chats you choose.</p>${body}`;
}

// ---------------------------------------------------------------- Hotel phone (real WhatsApp app on a dedicated Android phone)
function viewPhone() {
  return `<h1>Hotel phone</h1>
    <p class="muted">A cheap Android phone that stays at the hotel and keeps the real WhatsApp app logged in. A small HotelDesk app on it reads the work chats and, only for messages you approved, types and sends them through WhatsApp itself, at human speed.</p>
    <div class="card warn-card"><b>Preview of a feature in progress.</b> The phone app is not built yet. This screen shows how it will work. The server side that receives its reads and hands it approved messages is built and tested.</div>
    <h2>How it works</h2>
    <div class="card"><ol style="margin:0;padding-left:20px">
      <li>Use a dedicated Android phone with its own SIM or Wi-Fi, and its own WhatsApp number. About $120 to $200 once.</li>
      <li>Install the HotelDesk phone app (outside the Play Store, so you allow it once).</li>
      <li>Type the pairing code from this screen into the phone. It pairs to your hotel only.</li>
      <li>Choose which chats it may read. Nothing else is looked at.</li>
    </ol>
      <div class="pairbox"><small>Example pairing code</small><b>7F3A91C2</b><small>Real codes work once and expire in 10 minutes.</small></div></div>
    <h2>What it can and cannot do</h2>
    <div class="card"><ul class="plain">
      <li><b>Reads</b> the full text of chosen chats, and picks up voice notes and photos for a person to hear or see. Turning voice into text is not built yet.</li>
      <li><b>Sends</b> only a message a manager approved, to someone who already writes to this number, a few at a time, never at night.</li>
      <li><b>Is honest:</b> WhatsApp sees its own app being used on a normal phone. It still is automation, and WhatsApp's rules may not like that, so use a dedicated number.</li>
      <li><b>Can break</b> when WhatsApp redesigns a screen. When that happens the phone says so, the Routes screen shows it, and the other routes carry on.</li>
      <li><b>Needs</b> the phone on, charged and online. You see its battery and last-seen time here.</li>
    </ul></div>
    <h2>Example status</h2>
    <div class="card"><div class="spread"><div><b>Front desk phone</b><br><small>Last seen 40 seconds ago · battery 82% · WhatsApp signed in</small></div><span class="badge clean">Example</span></div></div>
    <h2>One of several routes</h2>
    <div class="card"><p style="margin:0">HotelDesk never depends on one origin. If the phone, a linked connection or WhatsApp itself stops, jobs still come from the <a href="#channels">staff web app, shared messages, email, paper and calls</a>.</p></div>`;
}

// ---------------------------------------------------------------- Network (the Bridge on the hotel's own machine)
const NET0 = () => {
  const m = (min) => new Date(Date.now() - min * 60000).toISOString();
  return [
    { id: 'b1', hotel: 'The Harbour Inn (this demo hotel)', name: 'Office PC', version: '0.1.0', seen: m(0.4), wa: 'ok', paused: false, send: false, battery: null },
    { id: 'b2', hotel: 'Lakeview B&B', name: 'Raspberry Pi', version: '0.1.0', seen: m(0.9), wa: 'ok', paused: false, send: true, battery: null },
    { id: 'b3', hotel: 'Pine Court Motel', name: 'Front desk mini PC', version: '0.0.9', seen: m(1.5), wa: 'needs_scan', paused: false, send: false, battery: null },
    { id: 'b4', hotel: 'Cedar Hotel', name: 'Back office PC', version: '0.1.0', seen: m(190), wa: 'ok', paused: false, send: false, battery: null },
  ];
};
function viewNetwork() {
  W.network = W.network || NET0();
  const admin = ui.netAdmin;
  const list = admin ? W.network : W.network.slice(0, 1);
  const state = (b) => { const age = (Date.now() - new Date(b.seen)) / 60000; if (b.paused) return ['high', 'Paused']; if (age > 3) return ['urgent', 'Offline']; if (b.wa !== 'ok') return ['high', 'WhatsApp needs you']; return ['clean', 'Online']; };
  const waText = { ok: 'WhatsApp connected', needs_scan: 'Waiting for the WhatsApp QR scan', logged_out: 'WhatsApp unlinked' };
  return `<h1>Network</h1>
    <p class="muted">A small program called the Bridge runs on a computer at the hotel that stays on. It keeps the WhatsApp connection there, so the WhatsApp login never leaves your building, and it only ever calls out to HotelDesk. No router setup, no open ports.</p>
    <div class="card warn-card"><b>Preview.</b> The Bridge program is built and tested, and the database behind it is live, but there is no one-click installer yet and no real hotel is connected. Everything below is invented demo data.</div>
    <div class="chips" style="margin:12px 0"><button class="chip ${admin ? '' : 'on'}" data-netview="hotel">My hotel</button><button class="chip ${admin ? 'on' : ''}" data-netview="admin">All hotels (network owner)</button></div>
    ${list.map((b) => { const st = state(b); return `<div class="card" style="margin-top:8px">
      <div class="spread"><div>${admin ? `<b>${esc(b.hotel)}</b><br>` : ''}<b${admin ? ' style="font-weight:500"' : ''}>${esc(b.name)}</b><br><small>${ago(b.seen)} · version ${esc(b.version)}${b.version !== '0.1.0' ? ' (update waiting)' : ''}</small><br><small>${esc(waText[b.wa] || b.wa)} · sending ${b.send ? 'on, with approval' : 'off'}</small></div><span class="badge ${st[0]}">${st[1]}</span></div>
      <div class="row" style="margin-top:10px"><button class="btn small ${b.paused ? '' : 'ghost'}" data-netpause="${b.id}">${b.paused ? 'Resume' : 'Pause'}</button>${admin && b.version !== '0.1.0' ? `<button class="btn small ghost" data-netupdate="${b.id}">Send update</button>` : ''}</div></div>`; }).join('')}
    ${admin ? '<p class="note info" style="margin-top:12px">A bridge that stops checking in for 3 minutes is marked Offline and an alert is recorded. Pausing stops it reading and sending immediately.</p>' : `
    <h2>Add this hotel's Bridge</h2>
    <div class="card"><p style="margin:0 0 10px">Signed in as the manager, you get a one-time code that works for 10 minutes. You type it into the Bridge once.</p>
      <div class="pairbox"><small>Example code</small><b>${ui.netCode || '------'}</b></div>
      <div class="row" style="margin-top:10px"><button class="btn small" id="net-code">Show an example code</button><a class="btn small ghost" href="install.html">Install steps</a></div></div>`}
    <h2>What stays where</h2>
    <div class="card"><ul class="plain"><li><b>On your computer only:</b> the WhatsApp login (it is encrypted there and never uploaded) and the QR scan page.</li><li><b>Sent to HotelDesk:</b> the text of the work chats you chose, so it can make jobs.</li><li><b>Never:</b> other chats, your contacts, or anything you did not tick.</li><li><b>Sending:</b> off until you switch it on, and then only messages you approved.</li></ul></div>`;
}

const VIEWS = { network: viewNetwork, phone: viewPhone, channels: viewChannels, whatsapp: viewWhatsapp, alongside: viewAlongside, home: viewHome, tickets: viewTickets, rooms: viewRooms, outbox: viewOutbox, more: viewMore, handover: viewHandover, faults: viewFaults };

function render() {
  const route = (location.hash.slice(1) || 'home').split('?')[0];
  const fn = VIEWS[route] || viewHome;
  drawChrome(route);
  view.innerHTML = fn();
}

// ---------------------------------------------------------------- sheets
function openSheet(html, onClick) {
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  bg.addEventListener('click', (e) => {
    if (e.target === bg) bg.remove();
    else onClick?.(e, bg);
  });
  document.body.appendChild(bg);
  return bg;
}
function roleSheet() {
  const html = `<h2 style="margin-top:0">Switch role</h2><p class="muted">Demo mode: see what each person sees.</p><div class="rolelist">
    ${Object.entries(ROLE_INFO).map(([k, v]) => { const s = staffById(W, ROLE_PERSON[k]); return `<button data-role="${k}" class="${W.role === k ? 'on' : ''}">${avatar(s, 36)}<div><b>${v.label}: ${esc(s.name)}</b><span>${esc(v.blurb)}</span></div></button>`; }).join('')}</div>`;
  openSheet(html, (e, bg) => {
    const b = e.target.closest('[data-role]');
    if (!b) return;
    W.role = b.dataset.role;
    ui.lastResult = null;
    ui.openTicket = null;
    commit();
    bg.remove();
    toast(`You're now ${firstName(me())}, ${ROLE_INFO[W.role].label.toLowerCase()}`);
  });
}

// ---------------------------------------------------------------- events
view.addEventListener('submit', async (e) => {
  if (e.target.id !== 'compose') return;
  e.preventDefault();
  const input = $('#msg');
  const text = input.value.trim();
  if (!text) return;
  ui.lastResult = await handleMessage(W, text, { from: me().id, at: new Date() });
  input.value = '';
  commit();
});

view.addEventListener('change', async (e) => {
  if (e.target.id === 'wa-sure') { ui.wa.sure = e.target.checked; return render(); }
  if (e.target.dataset?.wapick) { ui.wa.picked[e.target.dataset.wapick] = e.target.checked; return; }
  const sel = e.target.closest('[data-assign]');
  if (sel && sel.value) {
    try {
      moveTicket(W, sel.dataset.assign, 'assigned', { by: me().id, role: role(), assignee: sel.value });
      toast('Assigned to ' + staffById(W, sel.value).name);
      commit();
    } catch (err) { toast(err.message); }
  }
  if (e.target.id === 'dryrun') {
    W.settings.dryRun = e.target.checked;
    commit();
    toast(W.settings.dryRun ? 'Practice mode on: nothing is written' : 'Practice mode off: changes go to the demo PMS');
  }
});

view.addEventListener('click', async (e) => {
  const t = e.target;
  const q = (sel) => t.closest(sel);
  let b;
  if ((b = q('[data-netview]'))) { ui.netAdmin = b.dataset.netview === 'admin'; return render(); }
  if ((b = q('[data-netpause]'))) { const x = W.network.find((n) => n.id === b.dataset.netpause); x.paused = !x.paused; toast(x.paused ? 'Paused. It reads and sends nothing.' : 'Resumed.'); commit(); return; }
  if ((b = q('[data-netupdate]'))) { const x = W.network.find((n) => n.id === b.dataset.netupdate); x.version = '0.1.0'; toast('Update sent. The Bridge checks the signature before it installs.'); commit(); return; }
  if (q('#net-code')) { ui.netCode = Array.from(crypto.getRandomValues(new Uint8Array(5))).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase(); return render(); }
  if (q('#sim-wa')) {
    const down = W.channelFlags?.whatsapp === 'down';
    W.channelFlags = { ...(W.channelFlags || {}), whatsapp: down ? 'ok' : 'down' };
    if (!down && !W.messages.some((m) => m.kind === 'channel_notice' && m.state === 'draft')) {
      const m = createDraft({ propertyId: W.propertyId, audience: 'staff', channel: 'whatsapp', kind: 'channel_notice', toName: 'All staff', to: '', body: `Team: WhatsApp is not working for HotelDesk right now. Please report jobs here instead: ${STAFF_LINK()}`, by: 'agent' });
      W.messages.unshift(m);
    }
    commit();
    return;
  }
  if (q('#copy-staff')) { try { await navigator.clipboard.writeText(STAFF_LINK()); toast('Staff link copied'); } catch { toast(STAFF_LINK()); } return; }
  if (q('#wa-start')) { ui.wa.step = 'qr'; return render(); }
  if (q('#wa-fake-scan')) { ui.wa.step = 'connected'; return render(); }
  if (q('#wa-unlink')) { ui.wa = { step: 'intro', sure: false, picked: { housekeeping: true, maintenance: true, staff: false }, result: null }; toast('Unlinked. Session wiped.'); return render(); }
  if (q('#wa-listen')) {
    ui.wa.result = await listenIn(W, parseChatExport(sampleChat(new Date())), { by: me().id });
    commit();
    return;
  }
  if ((b = q('[data-asrc]'))) { ui.alo = { source: b.dataset.asrc, text: '', items: null, result: null }; return render(); }
  if (q('#alo-sample')) {
    const k = ui.alo.source;
    ui.alo.text = { whatsapp: sampleChat(new Date()), paper: SAMPLE_LIST, email: SAMPLE_EMAIL, call: SAMPLE_CALL }[k];
    ui.alo.items = null; ui.alo.result = null;
    return render();
  }
  if (q('#alo-read')) {
    const text = ($('#alo-text') || {}).value || '';
    ui.alo.text = text;
    const k = ui.alo.source;
    const now = new Date();
    ui.alo.items = k === 'whatsapp' ? parseChatExport(text)
      : k === 'email' ? readEmail(text, { at: now })
      : k === 'call' ? readList(text, { at: now, source: 'call', sender: 'Front desk' })
      : readList(text, { at: now, source: 'paper' });
    if (ui.alo.shared) ui.alo.items.forEach((i) => { i.source = 'share'; });
    ui.alo.result = null;
    if (!ui.alo.items.length) toast(k === 'whatsapp' ? 'No messages found. Paste the exported chat text.' : 'Nothing to read yet.');
    return render();
  }
  if (q('#alo-adopt')) {
    ui.alo.result = await listenIn(W, ui.alo.items, { by: me().id });
    ui.alo.items = null;
    commit();
    return;
  }
  if ((b = q('[data-filter]'))) { ui.ticketFilter = b.dataset.filter; return render(); }
  if ((b = q('[data-otab]'))) { ui.outboxTab = b.dataset.otab; return render(); }
  if ((b = q('[data-shift]'))) { ui.shift = b.dataset.shift; return render(); }
  if ((b = q('[data-move]'))) {
    try {
      moveTicket(W, b.dataset.id, b.dataset.move, { by: me().id, role: role() });
      toast({ in_progress: 'Started', done: 'Done. The desk has a note to approve.', verified: 'Checked and closed', cancelled: 'Cancelled' }[b.dataset.move]);
      commit();
    } catch (err) { toast(err.message); }
    return;
  }
  if (q('select, .detail')) return;
  if ((b = q('[data-ticket]'))) { ui.openTicket = ui.openTicket === b.dataset.ticket ? null : b.dataset.ticket; return render(); }
  if ((b = q('[data-room]'))) {
    openSheet(roomSheet(b.dataset.room), async (ev, bg) => {
      const s = ev.target.closest('[data-setroom]');
      if (!s) return;
      const res = await setRoomStatus(W, s.dataset.setroom, s.dataset.status, { by: me().id, at: new Date(), reason: 'marked in app' });
      commit();
      const ex = pmsExplain(res.pms, 'the demo PMS');
      bg.querySelector('.sheet').innerHTML = `<div class="grab"></div>${roomSheet(s.dataset.setroom)}`;
      bg.querySelector('#room-result').innerHTML = `<p class="note ${ex.cls}" style="margin:0"><b>PMS: ${esc(ex.title)}.</b> ${esc(ex.text)}</p>`;
    });
    return;
  }
  if ((b = q('[data-revert]'))) {
    const { sync, commit: c } = pmsFor(W);
    const r = await sync.revert(b.dataset.revert, { actor: me().id, dryRun: false });
    c();
    if (r.status === 'written') {
      const room = roomByNo(W, sync.log.get(b.dataset.revert).roomId);
      room.hk = r.after.hk;
      toast('Undone: room ' + room.number + ' is ' + HK_LABEL[room.hk].toLowerCase() + ' again');
    } else toast('Not undone: ' + r.reason);
    commit();
    return;
  }
  if ((b = q('[data-approve]'))) {
    const i = W.messages.findIndex((m) => m.id === b.dataset.approve);
    try {
      const a = approve(W.messages[i], { by: me().id, role: role() });
      W.messages[i] = await send(a, a.channel === 'whatsapp' ? whatsapp : inApp);
      toast(a.channel === 'whatsapp' ? 'Approved. Tap WhatsApp or SMS on it to send it yourself.' : 'Approved and shown in the app.');
      commit();
    } catch (err) { toast(err.message); }
    return;
  }
  if ((b = q('[data-reject]'))) {
    const i = W.messages.findIndex((m) => m.id === b.dataset.reject);
    W.messages[i] = reject(W.messages[i], { by: me().id });
    ui.editing = null;
    toast('Not sent');
    commit();
    return;
  }
  if ((b = q('[data-edit]'))) { ui.editing = b.dataset.edit; return render(); }
  if ((b = q('[data-save]'))) {
    const i = W.messages.findIndex((m) => m.id === b.dataset.save);
    W.messages[i] = editDraft(W.messages[i], $(`[data-editbody="${b.dataset.save}"]`).value, { by: me().id });
    ui.editing = null;
    commit();
    return;
  }
  if (t.closest('#chase')) {
    const acts = runChase(W, new Date());
    commit();
    toast(acts.length ? `${acts.length} reminder${acts.length > 1 ? 's' : ''} drafted for approval` : 'Nothing stuck right now');
    return;
  }
  if (t.closest('#ho-copy')) {
    try { await navigator.clipboard.writeText(ui.handover.text); toast('Copied'); } catch { toast('Copy not allowed here; select the text instead'); }
    return;
  }
  if (t.closest('#ho-save')) {
    W.handovers.unshift({ id: 'h' + Date.now(), shiftName: ui.handover.structured.shiftName, createdAt: new Date().toISOString(), text: ui.handover.text, structured: ui.handover.structured });
    commit();
    toast('Handover saved');
    return;
  }
  if (t.closest('#ho-send')) {
    const { createDraft } = await import('../core/outbox.js');
    W.messages.unshift(createDraft({ audience: 'staff', channel: 'whatsapp', kind: 'handover', toName: 'Next shift', body: ui.handover.text, by: me().id }));
    commit();
    toast('Drafted in the outbox for approval');
    return;
  }
  if (t.closest('#m-role')) { e.preventDefault(); return roleSheet(); }
  if (t.closest('#m-reset')) { e.preventDefault(); return doReset(); }
  if (t.closest('#m-signout')) { e.preventDefault(); sessionStorage.removeItem('hoteldesk-user'); toast('Signed out'); return render(); }
  if (t.closest('#m-invite')) {
    e.preventDefault();
    const url = new URL('app.html', location.href).href;
    const text = `Have a look at HotelDesk, the demo hotel lets you try every screen: ${url}`;
    if (navigator.share) { try { await navigator.share({ title: 'HotelDesk', text, url }); } catch { /* closed */ } return; }
    try { await navigator.clipboard.writeText(text); toast('Invite link copied'); } catch { toast(url); }
  }
});

async function doReset() {
  W = await store.reset();
  ui.lastResult = null;
  ui.openTicket = null;
  toast('The demo hotel is back to the start');
}

// ---------------------------------------------------------------- boot
$('#logo').insertAdjacentHTML('afterbegin', logoMark);
$('#rolepick').addEventListener('click', roleSheet);
$('#reset').addEventListener('click', doReset);
window.addEventListener('hashchange', () => { ui.openTicket = null; render(); window.scrollTo(0, 0); });
store.subscribe(() => { W = store.get(); render(); });
(async () => {
  W = await store.load();
  const asked = new URLSearchParams(location.search).get('role');
  if (asked && ROLE_INFO[asked]) { W.role = asked; store.save(); }
  render();
})();
