// Turndown manager app: Board, Rooms, Handover, Settings, and New ticket (reached by its button).
// For the manager and the people the manager authorises. Staff never use it: they talk in their WhatsApp chat.
// In this preview it runs on a clearly labelled DEMO hotel kept in this browser. Nothing is ever sent.
import './clock.js?v=15'; // first: the demo hotel's clock (the design's moment, then normal time)
import * as store from './store.js?v=15';
import { icon, logoMark } from './icons.js?v=15';
import {
  ctx, esc, $, ago, hhmm, dayTime, me, signedInUser, where, actorName, avatar, toast, openSheet, closeSheet, sheetBody,
  photoThumb, thumb, photoImg, photoKey, emptyState, STATE_LABEL, PRIORITY_LABEL, HK_LABEL, LANG_NAMES, DEPARTMENTS, CATEGORY_LABELS,
  isWide, first, ticketNo, taskOf, ACTIVE, waitingItems, checkingItems, awaitingSignoff, isWaiting, statusPill, lastUpdate,
} from './shell.js?v=15';
import { roomFloors, floorName, roomSummary } from './rooms.js?v=15';
import { viewSettings, settingsDrawer, settingsClick, settingsChange, SETTINGS_KEYS } from './settings.js?v=15';
import {
  ingest, classify, signOff, reopen, correct, cancelTicket, managerAssign, managerComplete, resolveAttention, relevantMessages,
  locationHistory, openAttention, ticketById,
} from '../core/conversation.js?v=15';
import { monitor, isOverdue, dueAt } from '../core/monitor.js?v=15';
import { draftFromManager, confirmDraft } from '../core/create.js?v=15';
import { prepareHandover } from '../core/handover.js?v=15';
import { handSendLinks } from '../core/channels.js?v=15';
import { createDraft, approve } from '../core/outbox.js?v=15';
import { parseChatExport, readList, readEmail } from '../core/ingest.js?v=15';
import { locationLabel, extractLocation } from '../core/locations.js?v=15';
import { sampleChat, SAMPLE_LIST, SAMPLE_EMAIL, SAMPLE_CALL } from './samples.js?v=15';
import { authStorage } from './session.js?v=15';
import { readSession, myHotel, createHotel, mountFirstRun, mountNotice, unmountNotice, clearSession, errorWords } from './hotel.js?v=15';

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const view = $('#view');
const ui = ctx.ui;
Object.assign(ui, {
  q: '', dept: 'all', tab: 'open', sel: null, reassign: null, editing: null, sheet: null,
  roomFilter: 'all', room: null,
  shift: null, hoDate: null, hoText: null, hoKey: null, hoEdit: false,
  nt: null, imp: { source: 'whatsapp', text: '', items: null, result: null },
});
const S = () => ctx.S;
const commit = () => store.save();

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
function drawChrome(page) {
  $('#nav').innerHTML = TABS.map(([id, label, ic]) => `<a href="#${id}" class="${page === id ? 'on' : ''}" ${page === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('');
  $('#newbtn').classList.toggle('on', page === 'new');
  const u = signedInUser();
  const name = u?.name || me().name;
  if ($('#who')) $('#who').innerHTML = `<span class="avatar" style="background:var(--terra);width:32px;height:32px">${esc(name.split(' ').map((x) => x[0]).join('').slice(0, 2))}</span><span class="who-t"><b>${esc(name)}</b><small>${esc(S().name)} · ${u ? 'signed in, demo' : 'demo'}</small></span>`;
}

// ---------------------------------------------------------------- BOARD
const sinceMidnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
function waitingTickets() { const s = S(); return s.tickets.filter((t) => t.state !== 'verified' && t.state !== 'cancelled' && isWaiting(s, t)); }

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
    default: return e.action.startsWith('flagged_') ? `flagged ${e.detail}` : `${e.action.replace(/_/g, ' ')} ${what || ''}`;
  }
}

// The rows of each Board tab, from the one ticket list. The tab counts are the lengths of these same lists, so a
// tab always shows as many rows as its number says.
//   Open: live jobs (not finished). Waiting: jobs that need your yes (finished and waiting for sign-off, or a
//   suggestion to confirm). Done: jobs finished and signed off today.
function tabTickets(tab) {
  const s = S();
  if (tab === 'waiting') return waitingTickets();
  if (tab === 'done') { const start = sinceMidnight(); return s.tickets.filter((t) => t.state === 'verified' && new Date(t.doneAt || t.updatedAt) >= start); }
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
// Updates processed today: chat messages Nudge used to move an existing job on (accepted, started, completed).
function updatesToday(s) {
  const start = sinceMidnight();
  return new Set(s.audit.filter((e) => e.auto && e.messageId && ['accepted', 'in_progress', 'completed', 'reassigned'].includes(e.action) && new Date(e.at) >= start).map((e) => e.messageId)).size;
}

function jobRow(t) {
  const s = S();
  const lu = lastUpdate(s, t);
  return `<tr data-act="open-ticket" data-id="${t.id}" tabindex="0" class="${ui.sel === t.id && isWide() ? 'sel' : ''}">
    <td class="c-rt"><div class="rt"><b>${esc(where(t))}</b><span>${esc(taskOf(t))}</span></div></td>
    <td class="c-who">${t.assignee ? `<span class="who-cell">${avatar(t.assignee, 26)}${esc(first(actorName(t.assignee)))}</span>` : '<span class="muted">Unassigned</span>'}</td>
    <td class="c-st"><div class="st-cell">${statusPill(s, t)}</div></td>
    <td class="c-last"><div class="lastup">${lu.photo ? thumb(t) : ''}<div><div class="q">${lu.by ? '“' + esc(lu.text) + '”' : esc(lu.text)}</div><small>${lu.by ? esc(first(lu.by)) + ' · ' : ''}${ago(lu.at)}</small></div></div></td>
  </tr>`;
}

function viewBoard() {
  const s = S();
  const open = tabTickets('open');
  const waiting = tabTickets('waiting').length;
  const checking = checkingItems(s);
  const processed = updatesToday(s);
  const autos = s.audit.filter((e) => e.auto && !e.action.startsWith('flagged_') && !e.action.startsWith('resolved_'));
  const latest = autos[autos.length - 1];
  const conn = openAttention(s).filter((a) => a.type === 'connection');
  const list = filteredTickets();
  const counts = { open: filteredTickets('open').length, waiting: filteredTickets('waiting').length, done: filteredTickets('done').length };
  if (isWide() && (!ui.sel || !ticketById(s, ui.sel))) ui.sel = (list.find((t) => t.state === 'in_progress' && t.photos.length) || list[0])?.id || null;
  const sel = ui.sel ? ticketById(s, ui.sel) : null;
  const depts = [['all', 'All departments'], ['housekeeping', 'Housekeeping'], ['maintenance', 'Maintenance'], ['front_desk', 'Front desk'], ['unassigned', 'Unassigned']];
  const tab = (k, l, n) => `<button type="button" class="tab ${ui.tab === k ? 'on' : ''}" data-act="tab" data-tab="${k}" aria-pressed="${ui.tab === k}">${l}${n != null ? ` <span class="n">${n}</span>` : ''}</button>`;
  return `
  <div class="page-h"><div><h1>Live board</h1><p id="board-sub">${open.length} open · ${waiting} waiting for approval</p></div></div>
  ${conn.map((a) => `<div class="note warn" role="alert">${icon('alert')} <b>${esc(a.title)}</b><br><small>${esc(a.detail)}</small> <button class="linkbtn" data-act="set-open" data-k="chat">Check the chat connection</button></div>`).join('')}
  <section class="nudge-strip" aria-label="What Nudge did">
    <span class="who"><span class="nudge-mark">${icon('spark')}</span>Nudge</span>
    <span class="txt">${processed} update${processed === 1 ? '' : 's'} processed today · <button type="button" class="linkbtn strip-link" data-act="needs">${checking.length} issue${checking.length === 1 ? '' : 's'} need${checking.length === 1 ? 's' : ''} checking</button></span>
    ${latest ? `<span class="just">${icon('check')} ${Date.now() - new Date(latest.at) < 120000 ? 'Just now' : ago(latest.at)}: ${esc(nudgeLine(latest))}</span>` : ''}
  </section>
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
      ${list.length ? `<table class="jobs"><thead><tr><th>Room &amp; task</th><th>Assigned to</th><th>Status</th><th>Last chat update</th></tr></thead><tbody>${list.map(jobRow).join('')}</tbody></table>` : emptyState(ui.q.trim() || ui.dept !== 'all' ? 'Nothing matches.' : ui.tab === 'done' ? 'Nothing finished and signed off today yet.' : ui.tab === 'waiting' ? 'Nothing waiting for your approval.' : 'Nothing open.')}
    </div>
    <aside class="side card" id="side" aria-label="Ticket">${sel ? ticketPanel(sel) : emptyState('Choose a ticket to see its chat and timeline.')}</aside>
  </div>`;
}

// ---------------------------------------------------------------- the ticket panel (side panel on desktop, bottom sheet on phones)
function timelineFor(t) {
  const s = S();
  const items = [];
  const who = (by) => (by === 'nudge' ? 'Nudge' : actorName(by));
  // The manager's own assignment is part of "Manager created ticket"; recurring faults show on the Rooms page.
  const mgrAssign = t.source === 'manager' ? t.events.find((e) => e.type === 'state' && e.to === 'assigned' && e.by && String(e.by).startsWith('u')) : null;
  for (const e of t.events) {
    const auto = e.by === 'nudge' || e.auto;
    if (e === mgrAssign || e.type === 'recurring') continue;
    const m = e.messageId ? s.messages[e.messageId] : null;
    let title = '';
    let sub = '';
    if (e.type === 'created') { title = auto || t.source !== 'manager' ? 'Nudge created ticket' : 'Manager created ticket'; sub = auto && m ? `From ${first(m.fromName)}'s message in the staff chat` : t.source === 'manager' ? `${actorName(e.by)}${mgrAssign ? `, assigned to ${first(actorName(mgrAssign.assignee))}` : ' in Turndown'}` : ''; }
    else if (e.type === 'photo') { const fromStaff = m && m.from && s.staff.some((x) => x.id === m.from); title = fromStaff && (t.source === 'manager' || t.messageIds[0] !== m.id) ? 'Worker replied with photo' : fromStaff ? 'Worker reported with photo' : 'Photo logged as evidence'; sub = m ? `${first(m.fromName)}${m.text ? ': “' + m.text + '”' : ''}` : ''; }
    else if (e.type === 'state') {
      const to = { assigned: `Assigned to ${first(actorName(e.assignee))}`, accepted: 'Status set to Accepted', in_progress: 'Status set to In progress, work acknowledged', done: 'Status set to Completed', verified: 'Signed off', open: 'Back to unassigned', cancelled: 'Cancelled' }[e.to] || e.to;
      title = auto ? 'Nudge updated ticket' : `${who(e.by)} updated ticket`;
      sub = to + (m && m.text && !['assigned', 'in_progress'].includes(e.to) ? ` (“${m.text}”)` : '');
      if (!auto && e.to === 'assigned') { title = `${who(e.by)} assigned ${first(actorName(e.assignee))}`; sub = ''; }
    } else if (e.type === 'reassigned') { title = auto ? 'Nudge reassigned ticket' : `${who(e.by)} reassigned ticket`; sub = `To ${actorName(e.assignee)}${e.reassignment === 'confirmed' ? ', a volunteer in the same team' : ''}`; }
    else if (e.type === 'recorded') { title = 'Recorded in room history'; }
    else if (e.type === 'duplicate') { title = 'Same issue reported again'; sub = e.note || ''; }
    else if (e.type === 'conflict') { title = 'Conflicting update'; sub = e.note || ''; }
    else if (e.type === 'suggestion') { title = 'Suggested reassignment'; sub = e.note || ''; }
    else if (e.type === 'recurring') { title = 'Recurring fault flagged'; sub = e.note || ''; }
    else if (e.type === 'corrected') { title = `${who(e.by)} corrected the ticket`; sub = e.note || ''; }
    else if (e.type === 'progress' || e.type === 'note') { title = auto ? 'Nudge logged an update' : `${who(e.by)} added a note`; sub = e.note || ''; }
    else { title = e.type; sub = e.note || ''; }
    items.push({ at: e.at, title, sub, cls: auto ? 'nudge' : e.by && String(e.by).startsWith('u') ? 'mgr' : '', rank: e.type === 'created' ? 0 : e.type === 'photo' ? 2 : 3 });
  }
  for (const d of s.outbox.filter((x) => x.ticketId === t.id)) {
    if (d.by === 'nudge') items.push({ at: d.createdAt, title: 'Nudge drafted a message', sub: `To ${d.toName}: waiting for your approval`, cls: 'nudge', rank: 1 });
    if (d.approvedAt) items.push({ at: d.approvedAt, title: 'Outgoing message approved', sub: s.demo ? `To ${first(d.toName)} on the authorised chat (demo: nothing really sent)` : `To ${d.toName}. Not sent by Turndown in this preview: send it by hand.`, cls: 'mgr', rank: 1 });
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
  const att = openAttention(s).filter((a) => a.ticketId === t.id);
  const editing = ui.editing === t.id;
  const due = ACTIVE(t) ? dueAt(t, s.policy) : null;
  const staffOpts = s.staff.filter((x) => x.department !== 'management').map((x) => `<option value="${x.id}">${esc(x.name)} · ${esc(DEPARTMENTS[x.department].label)}</option>`).join('');
  const locOpts = [...s.rooms.map((r) => ['room:' + r.number, 'Room ' + r.number]), ...s.areas.map((a) => ['area:' + a.id, a.label])];
  const cur = t.location ? `${t.location.kind}:${t.location.id}` : '';
  const sel = (name, opts, val) => `<select data-fix="${name}" aria-label="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  let third;
  if (t.state === 'done') third = `<button class="btn small" data-act="signoff" data-id="${t.id}">${icon('check')} Approve</button>`;
  else if (t.state === 'verified') third = `<button class="btn small ghost" data-act="reopen" data-id="${t.id}">Reopen</button>`;
  else if (ACTIVE(t)) third = `<button class="btn small" data-act="complete" data-id="${t.id}" ${t.assignee ? '' : 'disabled title="Assign it first"'}>${icon('check')} Complete</button>`;
  else third = '<span></span>';
  const fromLine = lastMsg
    ? `From: ${lastMsg.source === 'web' ? 'Staff report link' : lastMsg.source === 'import' ? 'Imported' : 'Authorised chat'} (${sender ? (sender.department === 'management' ? 'Manager' : 'Worker') : 'Sender'}, ${esc(first(lastMsg.fromName))})`
    : `From: Turndown (${esc(t.reporterName || 'Manager')}, manager)`;
  return `<div class="tp">
    <div class="spread"><h2>${esc(where(t))} · ${esc(taskOf(t))}</h2><span class="row tight">${statusPill(s, t)}</span></div>
    <dl class="kv">
      <dt>Assigned to</dt><dd>${t.assignee ? `<span class="who-cell">${avatar(t.assignee, 22)}${esc(actorName(t.assignee))}</span>` : 'Unassigned'}</dd>
      <dt>Department</dt><dd>${t.department ? esc(DEPARTMENTS[t.department].label) : 'Not sure yet'}</dd>
    </dl>
    ${photo ? `<figure class="photo-big">${photoImg(photoKey(t), { cls: 'dphoto', alt: `${photo.purpose === 'completion' ? 'Completion photo' : 'Photo'} from ${first(photo.byName || actorName(photo.by))}, ${dayTime(photo.at)} (AI-made demo picture)` })}</figure>` : ''}
    <div class="from">${icon('chat')} ${fromLine}</div>
    ${lastMsg && (lastMsg.text || lastMsg.photo) ? `<div class="reply">${lastMsg.text ? esc(lastMsg.text) : `${icon('camera')} Photo`}<small>Latest reply · ${esc(lastMsg.fromName)} · ${ago(lastMsg.at)}${lastMsg.extract?.language && lastMsg.extract.language !== 'en' ? ' · ' + LANG_NAMES[lastMsg.extract.language] : ''}</small></div>` : ''}
    ${t.safety ? `<p class="note warn">${icon('shield')} Safety-critical. A person must check and sign it off. A photo is evidence, not proof the repair is safe.</p>` : ''}
    ${att.length ? `<p class="note warn">${icon('alert')} ${esc(att[0].title)}</p>` : ''}
    <div class="tp-acts">
      <button class="btn small ghost" data-act="review" data-id="${t.id}">Review</button>
      <button class="btn small ghost" data-act="reassign-toggle" data-id="${t.id}" ${ACTIVE(t) ? '' : 'disabled'}>${t.assignee ? 'Reassign' : 'Assign'}</button>
      ${third}
    </div>
    ${ui.reassign === t.id && ACTIVE(t) ? `<label class="sr" for="re-${t.id}">Assign to</label><select id="re-${t.id}" data-reassign="${t.id}"><option value="">Choose a person…</option>${staffOpts}</select><small class="muted">Nothing is sent to them: tell them in the chat, or approve a message from New ticket.</small>` : ''}
    ${editing ? `<div class="card flat fix"><h3>Correct what Nudge understood</h3>
      <label>Task<input type="text" data-fix="task" value="${esc(taskOf(t))}"></label>
      <label>Where ${sel('location', locOpts, cur)}</label>
      <label>Department ${sel('department', [['', 'None'], ...Object.entries(DEPARTMENTS).map(([k, v]) => [k, v.label])], t.department || '')}</label>
      <label>Priority ${sel('priority', Object.entries(PRIORITY_LABEL), t.priority)}</label>
      <label class="check"><input type="checkbox" data-fix="safety" ${t.safety ? 'checked' : ''}> <span>Safety-critical (needs a person's sign-off)</span></label>
      <div class="row" style="margin-top:10px"><button class="btn small" data-act="save-fix" data-id="${t.id}">Save correction</button>${t.state === 'done' ? `<button class="btn small ghost" data-act="reopen" data-id="${t.id}">Reopen</button>` : ''}${ACTIVE(t) ? `<button class="btn small ghost" data-act="cancel" data-id="${t.id}">Cancel ticket</button>` : ''}</div><p class="muted small">What it was before is kept in the history.</p></div>` : ''}
    <h3>Ticket timeline</h3><ul class="timeline">${timelineFor(t)}</ul>
    ${drafts.length && !s.demo ? `<h3>Messages about it</h3>${drafts.map((d) => `<div class="card mini"><span class="pill ${d.state === 'approved' ? 'sand' : ''}">${{ draft: 'Waiting for approval', approved: 'Approved, not sent', rejected: 'Not sent' }[d.state] || d.state}</span><p style="margin:8px 0">${esc(d.body)}</p>${d.state === 'approved' && d.to ? `<small class="muted">Turndown sent nothing. Send it yourself:</small><div class="row" style="margin-top:6px">${handSendLinks({ phone: d.to, body: d.body }).map((l) => `<a class="btn small ghost" href="${esc(l.href)}" target="_blank" rel="noopener">${l.label}</a>`).join('')}</div>` : ''}</div>`).join('')}` : ''}
  </div>`;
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
      body += `<label class="sr" for="ed-${a.id}">Message</label><textarea id="ed-${a.id}" rows="3" data-editbody="${a.id}">${esc(draft?.body || a.detail)}</textarea><small class="muted">To ${esc(draft?.toName || '')}. Turndown never sends it: once approved you send it yourself.</small>`;
      acts = btn('approve', `${icon('check')} Approve`) + btn('dismiss', "Don't send", 'small ghost');
      break;
    case 'safety_signoff': acts = btn('signoff', `${icon('shield')} Checked, sign off`) + btn('reopen', 'Not right, reopen', 'small ghost'); break;
    case 'conflict': acts = btn('reopen', 'Reopen the job') + btn('keep', 'Keep it completed', 'small ghost'); break;
    case 'suggestion': acts = btn('confirm', `${icon('check')} Confirm`) + btn('decline', 'Decline', 'small ghost'); break;
    case 'unassigned': acts = `<label class="sr" for="as-${a.id}">Assign to</label><select id="as-${a.id}" data-assignpick="${a.id}">${staffOpts(a.suggest)}</select>` + btn('assign', 'Assign'); break;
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
    <div class="row acts"><button class="btn small" data-act="signoff" data-id="${t.id}">${icon('check')} Approve &amp; close</button><button class="btn small ghost" data-act="reopen" data-id="${t.id}">Reopen</button><button class="btn small ghost" data-act="open-ticket" data-id="${t.id}">Open ticket</button></div></article>`;
}
const ATT_ORDER = ['connection', 'safety_signoff', 'conflict', 'escalation', 'uncertain', 'suggestion', 'unassigned', 'external_message', 'overdue'];
function needsDrawer() {
  const s = S();
  const focus = ui.sheet?.focus || null;
  const byOrder = (a, b) => ATT_ORDER.indexOf(a.type) - ATT_ORDER.indexOf(b.type);
  let wait = waitingItems(s).sort(byOrder);
  let check = checkingItems(s).sort(byOrder);
  let signoffs = awaitingSignoff(s);
  if (focus) { wait = wait.filter((a) => a.ticketId === focus); check = check.filter((a) => a.ticketId === focus); signoffs = signoffs.filter((t) => t.id === focus); }
  const nW = wait.length + signoffs.length;
  return `<h2>Needs checking</h2><p class="muted">What Nudge would not decide by itself. Nothing here is sent to anyone.${focus ? ' <button class="linkbtn" data-act="needs">Show everything</button>' : ''}</p>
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
function viewRooms() {
  const s = S();
  const f = ui.roomFilter;
  const openAt = (kind, id) => s.tickets.filter((t) => (ACTIVE(t) || t.state === 'done') && t.location && t.location.kind === kind && String(t.location.id) === String(id));
  // Every room on the one room list is drawn on its floor; the ground floor also has the common areas.
  const floors = roomFloors(s);
  // On a phone the panel is a sheet that opens on a tap, so no tile looks chosen until then.
  const selKey = isWide() ? ui.room : null;
  if (!ui.room) {
    const firstAttention = s.rooms.find((r) => roomState(s, r) === 'attention' && s.tickets.some((t) => t.room === r.number && t.recurring && ACTIVE(t))) || s.rooms.find((r) => roomState(s, r) === 'attention');
    ui.room = firstAttention ? 'room:' + firstAttention.number : 'room:' + s.rooms[0].number;
  }
  const count = (k) => s.rooms.filter((r) => roomState(s, r) === k).length;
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
  const roomTiles = (fl) => (f === 'areas' ? '' : s.rooms.filter((r) => r.floor === fl).map(tile).join(''));
  const floorsHtml = floors.filter((fl) => fl !== 0).map((fl) => { const tiles = roomTiles(fl); return tiles ? `<section class="floor"><h2>${floorName(fl)}</h2><div class="tiles">${tiles}</div></section>` : ''; }).join('');
  const groundRooms = roomTiles(0);
  const groundAreas = f === 'all' || f === 'areas' ? s.areas.map(areaTile).join('') : '';
  const areasHtml = groundRooms || groundAreas ? `<section class="floor"><h2>${floorName(0)}</h2>${groundRooms ? `<div class="tiles">${groundRooms}</div>` : ''}${groundAreas ? `<div class="tiles areas"${groundRooms ? ' style="margin-top:10px"' : ''}>${groundAreas}</div>` : ''}</section>` : '';
  return `<div class="page-h"><div><h1>Rooms</h1><p>${esc(roomSummary(s))}. Live room status from the staff chat, open tasks and each room's history.</p><p class="muted small phone-only tap-hint">Tap a room to see its tasks and history.</p></div></div>
    <div class="rooms-grid">
      <div><div class="chips" role="group" aria-label="Show">${chip('all', 'All')}${chip('ready', 'Ready')}${chip('attention', 'Attention')}${chip('cleaning', 'Cleaning')}${chip('areas', 'Common Areas')}</div>${floorsHtml}${areasHtml || ''}${!floorsHtml && !areasHtml ? emptyState('No rooms match.') : ''}
        </div>
      <aside class="side card" id="room-side" aria-label="Room">${roomPanel(ui.room)}</aside>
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
  const fixes = s.tickets.filter((t) => t.state === 'verified' && t.location && t.location.kind === kind && String(t.location.id) === String(id)).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  const recText = rec ? (rec.category === 'hvac' || SHORT_CAT[rec.category] ? `${rec.in30 || rec.in90} ${SHORT_CAT[rec.category] || rec.category} reports ${rec.in30 ? 'this month' : 'in 90 days'}, recurring issue, consider a deeper check or service` : rec.advice) : '';
  // The panel names the state in words: a room with a maintenance job open "Needs repair" (design P5).
  const needsRepair = st === 'attention' && open.some((t) => t.department === 'maintenance');
  const stWord = st ? (needsRepair ? 'Needs repair' : ROOM_WORD[st][0]) : '';
  return `<div class="spread"><h2 style="margin:0">${esc(label)}</h2>${st ? `<span class="pill ${st === 'ready' ? 'sage' : st === 'cleaning' ? 'peach' : 'terra'}">${icon(ROOM_WORD[st][1])} ${stWord}</span>` : ''}</div>
    <h3 style="margin-top:16px">Open tasks (${open.length})</h3>
    ${open.length ? `<ul class="tasklist">${open.map((t) => `<li><button type="button" class="linkbtn" data-act="open-ticket" data-id="${t.id}">${esc(taskOf(t))}</button><span class="row tight">${t.assignee ? `${avatar(t.assignee, 22)}<small>${esc(first(actorName(t.assignee)))}</small>` : '<small class="muted">Unassigned</small>'}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing open.</p>'}
    <h3>Latest update from worker</h3>
    ${latest ? `<figure class="photo-big">${photoImg(photoKey(lt), { cls: 'dphoto', alt: 'Latest photo from the worker (AI-made demo picture)' })}<figcaption><b>${esc(latest.fromName)}</b>${latest.text ? `: “${esc(latest.text)}”` : ''}<br><small class="muted">${icon('chat')} ${latest.source === 'web' ? 'Via the report link' : latest.source === 'import' ? 'Imported' : 'Via WhatsApp'} · ${dayTime(latest.at)}</small></figcaption></figure>` : '<p class="muted">No photos yet.</p>'}
    ${rec ? `<div class="insight">${icon('spark')}<span><b>Nudge insight:</b> ${esc(recText)}</span></div>` : ''}
    <h3>Past fixes (${fixes.length})</h3>
    ${fixes.length ? `<ul class="tasklist">${fixes.slice(0, 6).map((t) => `<li><button type="button" class="linkbtn" data-act="open-ticket" data-id="${t.id}">${esc(taskOf(t))}</button><small class="muted">${new Date(t.doneAt || t.updatedAt).toLocaleDateString([], { day: 'numeric', month: 'short' })} · ${esc(first(actorName(t.assignee)))}</small></li>`).join('')}</ul>` : '<p class="muted">Nothing recorded yet.</p>'}
    <a class="btn big block" style="margin-top:12px" href="#new?loc=${encodeURIComponent(locKey)}">${icon('plus')} Ticket for ${room ? 'room ' + esc(id) : esc(label)}</a>`;
}

// ---------------------------------------------------------------- HANDOVER
const SHIFTS = { morning: ['Morning shift', 6, 14, 'evening shift'], evening: ['Evening shift', 14, 22, 'night shift'], night: ['Night shift', 22, 30, 'morning shift'] };
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function currentShift(now = new Date()) {
  const h = now.getHours();
  if (h >= 6 && h < 14) return ['morning', ymd(now)];
  if (h >= 14 && h < 22) return ['evening', ymd(now)];
  const d = new Date(now); if (h < 6) d.setDate(d.getDate() - 1);
  return ['night', ymd(d)];
}
const PRIO_PILL = { urgent: ['Urgent', 'terra'], high: ['High', 'peach'], normal: ['Medium', 'sand'], low: ['Low', ''] };
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateWords = (d) => `${DAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; // "Tue 21 Jan 2025"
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
  const base = new Date(date + 'T00:00:00');
  const from = new Date(base.getTime() + a * 3600e3);
  const to = new Date(base.getTime() + b * 3600e3);
  const now = new Date();
  const h = prepareHandover(s, { from, to, shiftName: name, nextShiftName: next, now: to < now ? to : now });
  ui.handover = h;
  const inShift = (d) => d && new Date(d) >= from && new Date(d) < to;
  const done = s.tickets.filter((t) => ['done', 'verified'].includes(t.state) && inShift(t.doneAt)).sort((x, y) => x.doneAt.localeCompare(y.doneAt));
  // Still to do: open jobs due by the end of this shift (later ones belong to the next shift's list).
  const todo = s.tickets.filter((t) => ACTIVE(t) && dueAt(t, s.policy) < to).sort((x, y) => ({ urgent: 0, high: 1, normal: 2, low: 3 }[x.priority] - { urgent: 0, high: 1, normal: 2, low: 3 }[y.priority]) || x.createdAt.localeCompare(y.createdAt));
  const reports = s.tickets.filter((t) => inShift(t.createdAt) && t.source !== 'manager' && t.reporter && s.staff.some((x) => x.id === t.reporter)).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  // Needs checking: the same items the Board counts (conflicts, unclear updates, nobody assigned, late jobs).
  const checks = checkingItems(s);
  const progress = (t) => (['in_progress', 'accepted'].includes(t.state) ? ['In progress', 'peach'] : ['Not started', '']);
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
        <section class="card"><div class="panel-h"><h2>Handover note</h2><button class="btn small ghost" data-act="ho-edit">${ui.hoEdit ? 'Done editing' : 'Edit'}</button></div>
          <label class="sr" for="ho-text">Handover note</label><textarea id="ho-text" class="note-box" rows="12" ${ui.hoEdit ? '' : 'readonly'}>${esc(ui.hoText)}</textarea>
          <div class="row" style="margin-top:10px"><button class="btn" type="button" data-act="ho-approve">Approve &amp; share</button></div>
</section>
        ${(s.handovers || []).length ? `<section class="card"><h2>Approved handovers</h2><ul class="plain">${s.handovers.slice(0, 5).map((x) => `<li><b>${esc(x.shiftName)}</b> <small class="muted">${dayTime(x.at)} · ${esc(actorName(x.by))}</small></li>`).join('')}</ul></section>` : ''}
      </div>
    </div>`;
}

// ---------------------------------------------------------------- NEW TICKET (and Import, as a small link inside it)
function freshNt(loc = '') { return { what: '', loc, who: '', due: '', prio: 'normal', photo: null, msg: '', edited: false, touched: {}, result: null }; }
// The first visit shows the example from the design (Marco, the AC in room 12, today by 4pm); change any of it.
function exampleNt() {
  const n = freshNt('room:12');
  const due = new Date(); due.setHours(16, 0, 0, 0);
  if (due < new Date()) due.setDate(due.getDate() + 1);
  Object.assign(n, { what: 'Fix the AC', who: 'mt1', due: toLocal(due.toISOString()), example: true });
  return n;
}
const toLocal = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
function dueWords(due) {
  if (!due) return '';
  const d = new Date(due);
  const t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined }).replace(' ', '').toLowerCase();
  const today = new Date().toDateString() === d.toDateString();
  const tomorrow = new Date(Date.now() + 864e5).toDateString() === d.toDateString();
  return today ? `today by ${t}` : tomorrow ? `tomorrow by ${t}` : `by ${d.toLocaleDateString('en-US', { weekday: 'short' })} ${t}`;
}
function ntMessage(n) {
  const s = S();
  const p = s.staff.find((x) => x.id === n.who);
  const [kind, id] = (n.loc || ':').split(':');
  const place = kind === 'room' ? `room ${id}` : kind === 'area' ? `the ${locationLabel({ kind, id }, s.areas)}` : '';
  let what = n.what.trim().replace(/[.!]+$/, '');
  if (!what) return '';
  what = what[0].toLowerCase() + what.slice(1);
  const mentions = place && new RegExp(`\\b${id}\\b|${place}`, 'i').test(what);
  const due = dueWords(n.due);
  const urgent = n.prio === 'urgent' ? 'It is urgent. ' : '';
  return `${p ? `Hi ${first(p.name)}, ` : ''}could you ${what}${place && !mentions ? ` in ${place}` : ''}${due ? ' ' + due : ''}? ${urgent}Please send a photo and a short update when done.`;
}
function ntSmartFill(n) {
  // Nudge reads what the manager typed and fills what is still empty: the place, who, when, how urgent.
  const s = S();
  if (!n.what.trim()) return;
  const d = draftFromManager(s, n.what, new Date());
  if (!d.ok) return;
  if (!n.touched.loc && d.location && !d.location.unknown) n.loc = `${d.location.kind}:${d.location.id}`;
  if (!n.touched.due && d.deadline) n.due = toLocal(d.deadline);
  if (!n.touched.prio && d.priority === 'urgent') n.prio = 'urgent';
  if (!n.touched.who) {
    let dept = d.department;
    if (!dept && n.loc) dept = null;
    const pick = dept ? d.suggested.staffId : null;
    if (pick) n.who = pick;
  }
}
function viewNew(sub) {
  if (sub === 'import') return viewImport();
  const s = S();
  const q = route().q;
  if (!ui.nt) ui.nt = q.get('loc') ? freshNt(q.get('loc')) : exampleNt();
  if (q.get('loc') && !ui.nt.touched.loc && ui.nt.loc !== q.get('loc')) { ui.nt.loc = q.get('loc'); ui.nt.touched.loc = true; }
  const n = ui.nt;
  if (!n.edited) n.msg = ntMessage(n);
  const p = s.staff.find((x) => x.id === n.who);
  const rooms = s.rooms.map((r) => `<option value="room:${r.number}" ${n.loc === 'room:' + r.number ? 'selected' : ''}>Room ${r.number}</option>`).join('');
  const areas = s.areas.map((a) => `<option value="area:${a.id}" ${n.loc === 'area:' + a.id ? 'selected' : ''}>${esc(a.label)}</option>`).join('');
  const people = Object.entries(DEPARTMENTS).filter(([k]) => k !== 'management').map(([k, v]) => { const xs = s.staff.filter((x) => x.department === k && x.active !== false); return xs.length ? `<optgroup label="${v.label}">${xs.map((x) => `<option value="${x.id}" ${n.who === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>` : ''; }).join('');
  let result = '';
  if (n.result) {
    const t = ticketById(s, n.result.id);
    const d = n.result.draftId ? s.outbox.find((x) => x.id === n.result.draftId) : null;
    result = `<div class="card ok-card fade-in" id="nt-result" style="margin-bottom:18px"><div class="label">${icon('check')} Ticket ${ticketNo(t)} created</div>
      <p style="margin:0 0 6px"><b>${esc(where(t))} · ${esc(taskOf(t))}</b>, ${t.assignee ? 'assigned to ' + esc(actorName(t.assignee)) : 'not assigned yet'}.</p>
      ${d ? `<p class="small" style="margin:0 0 8px">Message approved. <b>Nothing has really been sent</b>: the demo hotel and this preview never deliver messages. Send it yourself from your phone:</p><div class="row">${handSendLinks({ phone: d.to, body: d.body }).map((l) => `<a class="btn small ghost" href="${esc(l.href)}" target="_blank" rel="noopener">${l.label}</a>`).join('')}</div>` : '<p class="small" style="margin:0">Saved without a message. Nobody was told.</p>'}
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
          <label>Assign to<select id="nt-who"><option value="">Nobody yet</option>${people}</select></label>
        </div>
        <div class="form-grid field">
          <label>Due<input type="datetime-local" id="nt-due" value="${esc(n.due)}"></label>
          <div><label id="prio-l">Priority</label><div class="prio" role="radiogroup" aria-labelledby="prio-l">
            <label class="${n.prio === 'normal' ? 'on' : ''}"><input type="radio" name="nt-prio" value="normal" ${n.prio === 'normal' ? 'checked' : ''}>Normal</label>
            <label class="urgent ${n.prio === 'urgent' ? 'on' : ''}"><input type="radio" name="nt-prio" value="urgent" ${n.prio === 'urgent' ? 'checked' : ''}>Urgent</label></div></div>
        </div>
        <div class="field"><span class="label" style="margin:0">Photo (optional)</span><label class="upload" for="nt-photo">${icon('camera')} <span id="nt-photo-name">${n.photo ? esc(n.photo) : 'Add a photo'}</span></label><input type="file" id="nt-photo" accept="image/*" hidden></div>
      </form>
      <div class="card assist">
        <h2>${icon('spark')} Nudge message assist</h2>
        <span class="label" style="margin:12px 0 0">Recipient</span>
        <div class="recipient">${p ? `${avatar(p.id, 30)}<span><b>${esc(p.name)}</b><br><small class="muted">${esc(DEPARTMENTS[p.department].label)} · authorised WhatsApp chat</small></span>` : '<span class="muted">Choose who to assign, and Nudge writes to them.</span>'}</div>
        <label for="nt-msg" style="margin-top:14px">Message</label>
        <textarea id="nt-msg" rows="5" placeholder="Nudge writes this once you say what needs doing.">${esc(n.msg)}</textarea>
        <small class="muted">You approve these exact words. Edit them as you like.</small>
        <div class="next-box"><b>What happens next</b><ol>
          <li>Once approved, ${p ? esc(first(p.name)) : 'they'} get${p ? 's' : ''} the message on the authorised WhatsApp chat.</li>
          <li>Nudge reads ${p ? 'the' : 'their'} reply and records the update on the ticket.</li>
          <li>Anything unclear is flagged for your review.</li></ol>
          <p class="muted small" style="margin:8px 0 0">${icon('alert')} Demo hotel: nothing really leaves this device. Approving also gives you a one-tap link to send it yourself.</p></div>
        <div class="nt-acts">
          <button class="btn ghost two-line" type="button" data-act="nt-save">Save ticket<span class="sub">Create the ticket now, no message sent</span></button>
          <button class="btn two-line" type="button" data-act="nt-send">Approve &amp; send<span class="sub">Create the ticket and send this message now</span></button>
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
    <p class="muted small" style="margin:10px 0 0">Reading a photo of a list, or listening to a voice note, is not built yet: paste or type the words.</p></div>
    <div style="max-width:860px">${preview}${res}</div>`;
}

// ---------------------------------------------------------------- render + events
const VIEWS = { board: viewBoard, rooms: viewRooms, handover: viewHandover, settings: viewSettings, new: viewNew };
const TITLES = { board: 'Board', rooms: 'Rooms', handover: 'Handover', settings: 'Settings', new: 'New ticket' };
function refreshSheet() {
  const body = sheetBody();
  if (!body || !ui.sheet) return;
  const s = S();
  if (ui.sheet.kind === 'needs') body.innerHTML = needsDrawer();
  else if (ui.sheet.kind === 'ticket') { const t = ticketById(s, ui.sheet.id); if (t) body.innerHTML = ticketPanel(t); }
  else if (ui.sheet.kind === 'room') body.innerHTML = roomPanel(ui.sheet.loc);
  else if (ui.sheet.kind === 'settings') body.innerHTML = settingsDrawer(ui.sheet.key);
}
function render() {
  const { page, sub } = route();
  drawChrome(page);
  const keepScroll = window.scrollY;
  const focusId = document.activeElement?.id;
  const caret = document.activeElement?.selectionStart;
  view.innerHTML = VIEWS[page](sub);
  document.title = `${TITLES[page]} · Turndown`;
  if (focusId && ['q', 'nt-what', 'nt-msg', 'ho-text', 'imp-text'].includes(focusId)) { const el = document.getElementById(focusId); if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* */ } } }
  window.scrollTo(0, keepScroll);
  refreshSheet();
}
ctx.render = render;
ctx.openSettingsDrawer = (key) => {
  ui.sheet = { kind: 'settings', key };
  openSheet(settingsDrawer(key), { label: 'Settings', panel: true, wide: true, kind: 'settings' });
};

function shareSheet(title, body, extra = '') {
  const t = encodeURIComponent(body);
  ui.sheet = null;
  openSheet(`<h2>${esc(title)}</h2><p class="muted">Turndown sends nothing by itself. Pick how to send it from your own phone or computer.</p>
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

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'dept') { ui.dept = el.value; ui.sel = null; return render(); }
  if (el.dataset.reassign && el.value) {
    managerAssign(S(), el.dataset.reassign, el.value, { by: me().id, at: new Date() });
    ui.reassign = null;
    toast(`Assigned to ${actorName(el.value)}. Nothing was sent.`);
    return commit();
  }
  if (el.id === 'ho-date') { ui.hoDate = el.value || null; ui.hoText = null; return render(); }
  if (el.id === 'ho-shift') { ui.shift = el.value; ui.hoText = null; return render(); }
  if (ui.nt && ['nt-loc', 'nt-who', 'nt-due'].includes(el.id)) {
    const k = { 'nt-loc': 'loc', 'nt-who': 'who', 'nt-due': 'due' }[el.id];
    ui.nt[k] = el.value; ui.nt.touched[k] = true;
    return render();
  }
  if (ui.nt && el.name === 'nt-prio') { ui.nt.prio = el.value; ui.nt.touched.prio = true; return render(); }
  if (ui.nt && el.id === 'nt-photo') { const f = el.files[0]; ui.nt.photo = f ? f.name.slice(0, 60) : null; return render(); }
  settingsChange(e);
});

function createFromNew(withMessage) {
  const s = S();
  const n = ui.nt;
  const what = n.what.trim();
  if (!what) { toast('Say what needs doing first'); $('#nt-what')?.focus(); return; }
  if (!n.loc) { toast('Choose the room or area'); $('#nt-loc')?.focus(); return; }
  if (withMessage && !n.who) { toast('Choose who to assign: the message goes to them'); $('#nt-who')?.focus(); return; }
  if (withMessage && !n.msg.trim()) { toast('Write the message first'); return; }
  const now = new Date();
  const [kind, id] = n.loc.split(':');
  const location = { kind, id };
  const d = draftFromManager(s, `${what} ${locationLabel(location, s.areas)}`, now);
  const person = s.staff.find((x) => x.id === n.who);
  d.location = location;
  d.department = person?.department || d.department || null;
  d.title = `${what}, ${locationLabel(location, s.areas)}`;
  d.task = what;
  const r = confirmDraft(s, d, { by: me().id, at: now, assignee: n.who || null, message: n.msg, priority: n.prio === 'urgent' ? 'urgent' : 'normal', deadline: n.due ? new Date(n.due).toISOString() : null, task: what, withMessage, photo: n.photo });
  ui.nt = freshNt();
  ui.nt.result = { id: r.ticket.id, draftId: r.draft?.id || null };
  commit();
  window.scrollTo(0, 0);
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return settingsClick(e);
  const a = el.dataset.act;
  const s = S();
  const by = me().id;
  const now = new Date();
  try {
    switch (a) {
      case 'open-ticket': e.preventDefault(); if (ui.sheet?.kind !== 'ticket' || isWide()) closeSheet(); ui.reassign = null; return openTicket(el.dataset.id);
      case 'tab': ui.tab = el.dataset.tab; ui.sel = null; return render();
      case 'needs': closeSheet(); return openNeeds(null);
      case 'review': {
        const id = el.dataset.id;
        const has = openAttention(s).some((x) => x.ticketId === id) || ticketById(s, id)?.state === 'done';
        if (has) { closeSheet(); return openNeeds(id); }
        ui.editing = ui.editing === id ? null : id;
        toast('Nothing waiting on this ticket. Correct it below if Nudge got something wrong.');
        render(); return;
      }
      case 'reassign-toggle': ui.reassign = ui.reassign === el.dataset.id ? null : el.dataset.id; render(); return;
      case 'att': {
        const id = el.dataset.att;
        const choice = { action: el.dataset.choice };
        if (choice.action === 'approve') choice.body = $(`[data-editbody="${id}"]`)?.value;
        if (choice.action === 'assign') choice.staffId = $(`[data-assignpick="${id}"]`)?.value;
        if (['attach', 'complete'].includes(choice.action)) choice.ticketId = $(`[data-jobpick="${id}"]`)?.value;
        const item = s.attention.find((x) => x.id === id);
        resolveAttention(s, id, choice, { by, at: now });
        commit();
        if (choice.action === 'approve' && item?.draftId) {
          const m = s.outbox.find((x) => x.id === item.draftId);
          shareSheet('Approved. Send it yourself', m.body, m.to ? `<p class="small">To ${esc(m.toName)}: <a href="${esc(handSendLinks({ phone: m.to, body: m.body })[0].href)}" target="_blank" rel="noopener">open their WhatsApp chat</a></p>` : '');
        } else toast({ signoff: 'Signed off and recorded in the room history', reopen: 'Reopened', keep: 'Kept as completed', confirm: 'Confirmed', decline: 'Declined: nothing changed', assign: 'Assigned. Nothing was sent.', attach: 'Attached', complete: 'Marked completed', create: 'Ticket created', dismiss: 'Done', ack: 'Noted' }[choice.action] || 'Done');
        return;
      }
      case 'signoff': signOff(s, el.dataset.id, { by, at: now }); toast('Approved, closed and recorded in the room history'); return commit();
      case 'complete': managerComplete(s, el.dataset.id, { by, at: now }); toast('Completed and signed off by you'); return commit();
      case 'reopen': reopen(s, el.dataset.id, { by, at: now }); toast('Reopened'); return commit();
      case 'cancel': cancelTicket(s, el.dataset.id, { by, at: now }); toast('Cancelled'); return commit();
      case 'edit': ui.editing = ui.editing === el.dataset.id ? null : el.dataset.id; return render();
      case 'save-fix': {
        const root = el.closest('.tp');
        const v = (k) => root.querySelector(`[data-fix="${k}"]`);
        const [kind, id] = v('location').value.split(':');
        const task = v('task').value.trim();
        correct(s, el.dataset.id, { title: `${task || taskOf(ticketById(s, el.dataset.id))}, ${locationLabel({ kind, id }, s.areas)}`, location: { kind, id }, department: v('department').value || null, priority: v('priority').value, safety: v('safety').checked }, { by, at: now });
        const t = ticketById(s, el.dataset.id);
        if (task) t.task = task;
        ui.editing = null;
        toast('Corrected. The history keeps what it was before.');
        return commit();
      }
      case 'room-filter': ui.roomFilter = el.dataset.f; return render();
      case 'room': {
        ui.room = el.dataset.loc;
        if (isWide()) return render();
        ui.sheet = { kind: 'room', loc: el.dataset.loc };
        render();
        return openSheet(roomPanel(el.dataset.loc), { label: 'Room', panel: true, kind: 'room' });
      }
      case 'set-hk': {
        const r = s.rooms.find((x) => x.number === el.dataset.room);
        const before = r.hk;
        r.hk = el.dataset.hk; r.updatedAt = now.toISOString();
        s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: now.toISOString(), actor: by, auto: false, action: 'room_status', ticketId: null, messageId: null, detail: `Room ${r.number}: ${before} -> ${r.hk}` });
        toast(`Room ${r.number} marked ${r.hk === 'dirty' ? 'needs cleaning' : 'ready'}`);
        return commit();
      }
      case 'ho-edit': ui.hoEdit = !ui.hoEdit; render(); if (ui.hoEdit) $('#ho-text')?.focus(); return;
      case 'ho-rebuild': ui.hoText = null; ui.hoEdited = false; render(); toast('Rebuilt from the tickets'); return;
      case 'ho-review': closeSheet(); return openNeeds(el.dataset.id || null);
      case 'ho-approve': {
        const text = $('#ho-text').value.trim();
        const d = approve(createDraft({ propertyId: s.hotelId, audience: 'staff', channel: 'whatsapp', kind: 'handover', toName: 'Next shift', body: text, by, at: now }), { by, role: 'manager', at: now });
        s.outbox.push(d);
        s.handovers = [{ id: d.id, shiftName: ui.handover.structured.shiftName, at: now.toISOString(), by, text }, ...(s.handovers || [])];
        s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: now.toISOString(), actor: by, auto: false, action: 'handover_approved', ticketId: null, messageId: null, detail: ui.handover.structured.shiftName });
        ui.hoEdit = false;
        commit();
        shareSheet('Handover approved. Share it', text);
        return;
      }
      case 'nt-save': return createFromNew(false);
      case 'nt-send': return createFromNew(true);
      case 'nt-another': ui.nt = freshNt(); return render();
      case 'nt-open': ui.sel = el.dataset.id; ui.tab = 'open'; ui.dept = 'all'; ui.q = ''; location.hash = '#board'; setTimeout(() => openTicket(el.dataset.id), 0); return;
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
        ui.imp.result = ui.imp.items.map((it, i) => {
          const text = it.done && !/done|fixed|clean/i.test(it.text) ? it.text + ' done' : it.text;
          const r = ingest(s, { id: `imp-${stamp}-${i}`, hotelId: s.hotelId, chat, fromName: it.sender, at: it.at, text, source: 'import' });
          return { text, outcome: r.outcome };
        });
        ui.imp.items = null;
        monitor(s, now);
        return commit();
      }
      case 'set-open': closeSheet(); if (route().page !== 'settings') location.hash = '#settings/' + el.dataset.k; else ctx.openSettingsDrawer(el.dataset.k); return;
      default: return settingsClick(e);
    }
  } catch (err) {
    toast(err.message);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('tr[data-act]')) e.target.click();
});
// Closing a drawer: forget it, and leave a settings deep link so a reload does not reopen it.
document.addEventListener('click', (e) => {
  if (e.target.classList?.contains('sheet-bg') || e.target.closest?.('[data-close]')) {
    ui.sheet = null;
    if (/^#settings\//.test(location.hash)) history.replaceState(null, '', '#settings');
  }
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { ui.sheet = null; if (/^#settings\//.test(location.hash)) history.replaceState(null, '', '#settings'); } });

function onRoute() {
  closeSheet();
  ui.sheet = null;
  ui.reassign = null;
  const r = route();
  if (r.page === 'new' && r.q.get('loc')) ui.nt = freshNt(r.q.get('loc'));
  if (r.page === 'new' && ui.nt?.result && !r.q.get('loc')) { /* keep the result card */ }
  render();
  window.scrollTo(0, 0);
  if (r.needs) openNeeds(null);
  if (r.page === 'settings' && r.sub && SETTINGS_KEYS.includes(r.sub)) ctx.openSettingsDrawer(r.sub);
}

// ---------------------------------------------------------------- boot
$('#logo').insertAdjacentHTML('afterbegin', logoMark);
$('#newbtn').innerHTML = `${icon('plus')}<span class="full">New ticket</span><span class="short">New</span>`;
$('#reset').addEventListener('click', () => { ctx.S = store.reset(); ui.sel = null; ui.room = null; ui.nt = null; ui.hoText = null; ui.hoEdited = false; closeSheet(); toast('The demo hotel is back to the start'); });
window.addEventListener('hashchange', onRoute);
// Crossing the desktop width: wide screens show the Board and Rooms panels beside the list; phones show them as a
// sheet that slides up when a job or room is tapped. Close a panel sheet when the screen becomes wide.
matchMedia('(min-width: 1024px)').addEventListener('change', (e) => {
  if (e.matches && (ui.sheet?.kind === 'ticket' || ui.sheet?.kind === 'room') && ['board', 'rooms'].includes(route().page)) { closeSheet(); ui.sheet = null; }
  render();
});
store.subscribe((s) => { ctx.S = s; render(); });
ctx.S = store.load();
monitor(ctx.S, new Date());
store.save({ quiet: true });
// Scheduled code, as the server would run it: deadlines, unassigned jobs, chat connection health.
setInterval(() => { if (monitor(ctx.S, new Date()).length) store.save({ quiet: true }); }, 60000);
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

// ---------------------------------------------------------------- the signed-in manager's own hotel
// Signed out: the demo, exactly as before. Signed in: ask Supabase for this person's hotel (my_hotel()). None yet:
// the first-run card creates it (create_hotel()). Until the staff chat is connected the jobs shown are still the demo
// sample, and the page says so; only the hotel's name and details are the real record.
ctx.hotel = null;
const FOOT_DEMO = $('.app-foot .bar > span')?.innerHTML || '';
const auth = authStorage(); // localStorage first, the preview-14 sessionStorage copy moved over (js/session.js)
const hotelDeps = () => ({ fetch: (...a) => window.fetch(...a), storage: auth });
function applyHotel() {
  const h = ctx.hotel;
  const chip = $('#hotelname');
  if (chip) { chip.hidden = !h; chip.textContent = h ? h.name : ''; }
  const foot = $('.app-foot .bar > span');
  if (foot) foot.innerHTML = h ? `<b>${esc(h.name)}.</b> Your hotel is set up. Until your staff chat is connected, the jobs, rooms and people shown are the demo sample, kept on this device. Nothing is ever sent.` : FOOT_DEMO;
  document.title = h ? `${h.name} · Turndown` : 'Turndown';
  let strip = $('#sample-strip');
  if (h && !strip) {
    strip = document.createElement('div');
    strip.className = 'demo-strip'; strip.id = 'sample-strip'; strip.setAttribute('role', 'note');
    strip.innerHTML = '<div class="bar"><span><b>Sample jobs.</b> Until your staff chat is connected, the board shows the demo sample. Nothing is sent.</span></div>';
    $('.appbar').after(strip);
  } else if (!h && strip) strip.remove();
}
function signOutToDemo(toSignin) {
  clearSession(auth);
  ctx.hotel = null;
  unmountNotice();
  if (toSignin) { location.href = 'signin.html'; return; }
  applyHotel();
  toast('Signed out');
  onRoute();
}
function showDemoForSignedIn() { unmountNotice(); ctx.hotel = null; applyHotel(); onRoute(); }
ctx.signOut = () => signOutToDemo(false);
ctx.startFirstRun = () => {
  closeSheet();
  unmountNotice();
  mountFirstRun({
    user: signedInUser(),
    logo: logoMark,
    create: (input) => createHotel(input, hotelDeps()),
    onDone: (h) => { ctx.hotel = h; applyHotel(); location.hash = '#board'; onRoute(); toast(`${h.name} is set up. You are its manager.`); },
    onDemo: showDemoForSignedIn,
    onSignOut: signOutToDemo,
  });
};
async function openSignedIn() {
  mountNotice({ title: 'Opening your hotel…', text: 'Checking your hotel record.', logo: logoMark });
  try {
    const h = await myHotel(hotelDeps());
    if (h) { ctx.hotel = h; unmountNotice(); applyHotel(); onRoute(); return; }
    ctx.startFirstRun();
  } catch (e) {
    if (e.kind === 'signin') {
      mountNotice({ title: 'Please sign in again', text: errorWords(e), logo: logoMark, actions: [
        { label: 'Sign in again', run: () => signOutToDemo(true) },
        { label: 'Look at the demo hotel', run: () => signOutToDemo(false) }] });
      return;
    }
    mountNotice({ title: 'Your hotel could not be opened', text: e.kind === 'network' ? errorWords(e) : `The server answered: ${e.message}`, logo: logoMark, actions: [
      { label: 'Try again', run: openSignedIn },
      { label: 'Look at the demo hotel meanwhile', run: showDemoForSignedIn }] });
  }
}

if (readSession(auth)) await openSignedIn();
else onRoute();
const open = new URLSearchParams(location.search).get('ticket');
if (open && !document.getElementById('firstrun')) openTicket(open);
