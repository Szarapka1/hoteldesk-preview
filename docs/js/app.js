// Turndown manager app. Five pages: Live Board, Create Ticket, Rooms, Handover, Settings.
// For the manager and the people the manager authorises. Staff never use it: they talk in their WhatsApp group.
// In this preview it runs on a clearly labelled DEMO hotel kept in this browser. Nothing is ever sent.
import * as store from './store.js';
import { icon, logoMark } from './icons.js';
import {
  ctx, esc, $, ago, hhmm, dayTime, me, signedInUser, staff, where, actorName, avatar, toast, openSheet, closeSheet, sheetBody,
  badgesFor, photoThumb, emptyState, STATE_LABEL, PRIORITY_LABEL, HK_LABEL, LANG_NAMES, DEPARTMENTS, CATEGORY_LABELS,
} from './shell.js';
import { viewSettings, settingsClick, settingsChange } from './settings.js';
import {
  ingest, classify, signOff, reopen, correct, cancelTicket, managerAssign, resolveAttention, relevantMessages,
  locationHistory, openAttention, ticketById,
} from '../core/conversation.js';
import { monitor, isOverdue, dueAt } from '../core/monitor.js';
import { draftFromManager, confirmDraft, assignmentMessage } from '../core/create.js';
import { prepareHandover } from '../core/handover.js';
import { ACTIVE_STATES } from '../core/tickets.js';
import { handSendLinks } from '../core/channels.js';
import { createDraft, approve } from '../core/outbox.js';
import { parseChatExport, readList, readEmail } from '../core/ingest.js';
import { locationLabel, extractLocation } from '../core/locations.js';
import { sampleChat, SAMPLE_LIST, SAMPLE_EMAIL, SAMPLE_CALL } from './samples.js';

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const view = $('#view');
const ui = ctx.ui;
Object.assign(ui, { q: '', dept: 'all', status: 'active', panel: null, create: { text: '', draft: null, result: null }, createMode: 'type', imp: { source: 'whatsapp', text: '', items: null, result: null }, shift: null, hoText: null, hoShift: null, editing: null });
const isActive = (t) => ACTIVE_STATES.has(t.state);
const S = () => ctx.S;
function commit() { store.save(); }

// ---------------------------------------------------------------- chrome
const PAGES = [
  ['board', 'Live Board', 'Board', 'board'],
  ['create', 'Create Ticket', 'Create', 'plus'],
  ['rooms', 'Rooms', 'Rooms', 'rooms'],
  ['handover', 'Handover', 'Handover', 'handover'],
  ['settings', 'Settings', 'Settings', 'gear'],
];
function route() {
  const h = (location.hash.slice(1) || 'board').split('?')[0];
  const [page, sub] = h.split('/');
  return { page: PAGES.some((p) => p[0] === page) ? page : 'board', sub: sub || null };
}
function drawChrome(page) {
  const n = openAttention(S()).length;
  $('#nav').innerHTML = PAGES.map(([id, full, short, ic]) => `<a href="#${id}" class="${page === id ? 'on' : ''}" ${page === id ? 'aria-current="page"' : ''}>${icon(ic)}<span class="full">${full}</span><span class="short">${short}</span>${id === 'board' && n ? `<span class="dot" aria-label="${n} need attention">${n}</span>` : ''}</a>`).join('');
  const u = signedInUser();
  const name = u?.name || me().name;
  $('#who').innerHTML = `<span class="avatar" style="background:#6d4a6b;width:30px;height:30px" aria-hidden="true">${esc(name.split(' ').map((x) => x[0]).join('').slice(0, 2))}</span><span class="who-t"><b>${esc(name)}</b><small>${u ? 'Signed in · demo hotel' : 'Owner · demo'}</small></span>`;
  $('#hotel').textContent = S().name;
}

// ---------------------------------------------------------------- LIVE BOARD
const ATT_ORDER = ['connection', 'safety_signoff', 'conflict', 'escalation', 'uncertain', 'suggestion', 'unassigned', 'external_message', 'overdue'];
const ATT_LABEL = { connection: 'Chat connection', safety_signoff: 'Safety sign-off', conflict: 'Conflicting updates', escalation: 'Escalated', uncertain: 'Uncertain update', suggestion: 'Suggestion to confirm', unassigned: 'Nobody assigned', external_message: 'Message to approve', overdue: 'Overdue' };
const ATT_CLASS = { connection: 'urgent', safety_signoff: 'urgent', conflict: 'urgent', escalation: 'high', uncertain: 'high', suggestion: '', unassigned: 'high', external_message: '', overdue: 'high' };

function counts() {
  const s = S();
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const active = s.tickets.filter(isActive);
  return {
    open: active.filter((t) => t.state !== 'in_progress').length,
    progress: active.filter((t) => t.state === 'in_progress').length,
    doneToday: s.tickets.filter((t) => ['done', 'verified'].includes(t.state) && t.doneAt && new Date(t.doneAt) >= start).length,
    attention: openAttention(s).length,
  };
}

function nudgeLine(e) {
  const t = e.ticketId ? ticketById(S(), e.ticketId) : null;
  const m = e.messageId ? S().messages[e.messageId] : null;
  const what = t ? t.title : e.detail;
  const from = m ? ` from ${m.fromName.split(' ')[0]}'s message` : '';
  switch (e.action) {
    case 'created': return `Opened a ticket${from}: ${what}`;
    case 'assigned': return `Gave ${what} to ${e.detail.includes('on shift') && t ? actorName(t.assignee) : 'the team'}`;
    case 'reassigned': return `Handed ${what} to a volunteer in the same team`;
    case 'accepted': return `Recorded that ${what} was accepted`;
    case 'in_progress': return `Marked ${what} in progress`;
    case 'completed': return `Marked ${what} completed`;
    case 'signed_off': return `Signed off routine work: ${what}`;
    case 'recorded_in_history': return `Added ${what} to the ${e.detail} history`;
    case 'duplicate_flagged': return `Kept one ticket for ${what} (another report folded in)`;
    case 'recurring_fault': return `Warned: ${e.detail}`;
    case 'photo_attached': return `Attached a photo to ${what}`;
    case 'room_status': return `Updated ${e.detail.replace(/ -> /, ' to ').replace(/^(Room \d+): \w+ to/, '$1 to')}`;
    case 'resolved_connection': return e.detail;
    default:
      if (e.action.startsWith('flagged_')) return `Flagged for you: ${e.detail}`;
      return `${e.action.replace(/_/g, ' ')}: ${what}`;
  }
}

function attentionCard(a) {
  const s = S();
  const t = a.ticketId ? ticketById(s, a.ticketId) : null;
  const m = a.messageId ? s.messages[a.messageId] : null;
  const draft = a.draftId ? s.outbox.find((x) => x.id === a.draftId) : null;
  const staffOpts = (sel) => s.staff.filter((x) => x.department !== 'management').map((x) => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)} · ${esc(DEPARTMENTS[x.department]?.label || '')}</option>`).join('');
  const cands = (a.candidates || []).map((id) => ticketById(s, id)).filter(Boolean);
  const activeList = s.tickets.filter(isActive);
  const pickList = cands.length ? cands : activeList;
  const btn = (act, label, cls = 'small') => `<button class="btn ${cls}" type="button" data-act="att" data-att="${a.id}" data-choice="${act}">${label}</button>`;
  let body = '';
  if (m) body += `<blockquote class="orig">${avatar(m.from, 22)}<span><b>${esc(m.fromName)}</b> <small>${dayTime(m.at)} · ${esc(m.chat)}</small><br>${m.text ? esc(m.text) : m.photo ? `${icon('camera')} Photo, no words` : m.voice ? `${icon('mic')} Voice note, ${m.voice.seconds || '?'} s` : ''}</span></blockquote>`;
  if (a.detail && a.type !== 'external_message') body += `<p class="att-detail">${esc(a.detail)}</p>`;
  let acts = '';
  switch (a.type) {
    case 'external_message':
      body += `<label class="sr" for="ed-${a.id}">Message</label><textarea id="ed-${a.id}" rows="3" data-editbody="${a.id}">${esc(draft?.body || a.detail)}</textarea><small class="muted">To ${esc(draft?.toName || '')} on WhatsApp. Turndown never sends it: once approved you tap to send it from your phone.</small>`;
      acts = btn('approve', `${icon('check')} Approve`) + btn('dismiss', "Don't send", 'small ghost');
      break;
    case 'safety_signoff':
      if (t?.photos.length) body += `<div class="photos">${t.photos.filter((p) => p.purpose === 'completion').map(photoThumb).join('')}</div>`;
      acts = btn('signoff', `${icon('shield')} Checked, sign off`) + btn('reopen', 'Not right, reopen', 'small ghost');
      break;
    case 'conflict':
      acts = btn('reopen', 'Reopen the job') + btn('keep', 'Keep it completed', 'small ghost');
      break;
    case 'suggestion':
      acts = btn('confirm', `${icon('check')} Confirm`) + btn('decline', 'Decline', 'small ghost');
      break;
    case 'unassigned':
      acts = `<label class="sr" for="as-${a.id}">Assign to</label><select id="as-${a.id}" data-assignpick="${a.id}">${staffOpts(a.suggest)}</select>` + btn('assign', 'Assign');
      break;
    case 'uncertain':
      if ((a.options || []).some((o) => o === 'attach' || o === 'complete') && pickList.length) {
        acts += `<label class="sr" for="pk-${a.id}">Which job</label><select id="pk-${a.id}" data-jobpick="${a.id}">${pickList.map((x) => `<option value="${x.id}">${esc(x.title)}</option>`).join('')}</select>`;
        if (a.options.includes('attach')) acts += btn('attach', 'Attach to this job');
        if (a.options.includes('complete')) acts += btn('complete', 'Mark this job completed');
      }
      if ((a.options || []).includes('create')) acts += btn('create', 'Make it a ticket', 'small ghost');
      acts += btn('dismiss', 'Nothing to do', 'small ghost');
      break;
    default:
      acts = btn('ack', 'Got it', 'small ghost');
  }
  if (t) acts += `<button class="btn small ghost" type="button" data-act="open-ticket" data-id="${t.id}">Open ticket</button>`;
  return `<article class="att card" data-attcard="${a.id}">
    <div class="spread"><span class="badge ${ATT_CLASS[a.type]}">${esc(ATT_LABEL[a.type] || a.type)}</span><small class="muted">${ago(a.at)}</small></div>
    <h3>${esc(a.title)}</h3>${body}<div class="row acts">${acts}</div></article>`;
}

function jobRows(list) {
  const now = new Date();
  return list.map((t) => {
    const due = isActive(t) ? dueAt(t, S().policy) : null;
    return `<tr data-act="open-ticket" data-id="${t.id}" tabindex="0" class="pr-${t.priority}">
      <td data-label="Where"><span class="loc">${esc(where(t))}</span></td>
      <td data-label="Job"><b>${esc(t.title.replace(/, [^,]+$/, ''))}</b><div class="row tight">${badgesFor(t, { overdue: isOverdue(t, S().policy, now) })}</div></td>
      <td data-label="Who">${t.assignee ? `<span class="row tight">${avatar(t.assignee, 22)}${esc(actorName(t.assignee))}</span>` : '<span class="muted">Nobody yet</span>'}</td>
      <td data-label="Due">${due ? `<span class="${due < now ? 'late' : ''}">${dayTime(due)}</span>` : t.doneAt ? `Done ${dayTime(t.doneAt)}` : ''}</td>
    </tr>`;
  }).join('');
}

function filteredJobs() {
  const s = S();
  const q = ui.q.trim().toLowerCase();
  let list = s.tickets;
  if (ui.status === 'active') list = list.filter(isActive);
  if (ui.status === 'done') list = list.filter((t) => ['done', 'verified'].includes(t.state));
  if (ui.dept === 'unassigned') list = list.filter((t) => !t.assignee && isActive(t));
  else if (ui.dept !== 'all') list = list.filter((t) => t.department === ui.dept);
  if (q) list = list.filter((t) => [t.title, where(t), actorName(t.assignee), t.text, ...t.messageIds.map((id) => s.messages[id]?.text || '')].join(' ').toLowerCase().includes(q));
  const P = { urgent: 0, high: 1, normal: 2, low: 3 };
  return ui.status === 'done'
    ? [...list].sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''))
    : [...list].sort((a, b) => (isActive(b) - isActive(a)) || (P[a.priority] - P[b.priority]) || b.createdAt.localeCompare(a.createdAt));
}

function viewBoard() {
  const s = S();
  const c = counts();
  const att = openAttention(s).sort((a, b) => ATT_ORDER.indexOf(a.type) - ATT_ORDER.indexOf(b.type));
  const conn = att.filter((a) => a.type === 'connection');
  const auto = s.audit.filter((e) => e.auto && !e.action.startsWith('flagged_') && !e.action.startsWith('resolved_')).slice(-6).reverse();
  const chat = Object.values(s.messages).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  const depts = [['all', 'All'], ['housekeeping', 'Housekeeping'], ['maintenance', 'Maintenance'], ['front_desk', 'Front desk'], ['kitchen', 'Kitchen'], ['unassigned', 'Unassigned']];
  const list = filteredJobs();
  return `
    <div class="page-h"><div><h1>Live Board</h1><p class="muted">${esc(s.name)} · from the team's WhatsApp group, updated as they talk</p></div></div>
    ${conn.map((a) => `<div class="banner warn" role="alert">${icon('alert')}<div><b>${esc(a.title)}</b><br><small>${esc(a.detail)}</small></div><a class="btn small ghost" href="#settings/connections">Check</a></div>`).join('')}
    <div class="stats">
      <button class="stat" type="button" data-act="filter" data-status="active"><b>${c.open}</b><span>Open</span></button>
      <button class="stat" type="button" data-act="filter" data-status="active"><b>${c.progress}</b><span>In progress</span></button>
      <button class="stat" type="button" data-act="filter" data-status="done"><b>${c.doneToday}</b><span>Completed today</span></button>
      <a class="stat ${c.attention ? 'alert' : ''}" href="#needs"><b>${c.attention}</b><span>Needs attention</span></a>
    </div>
    <section class="nudge-strip" aria-label="What Nudge did automatically">
      <div class="spread"><h2>${icon('spark')} Nudge is keeping things moving</h2><a href="#settings/activity" class="small-link">All activity</a></div>
      <ul>${auto.map((e) => `<li><span class="t">${hhmm(e.at)}</span><span>${esc(nudgeLine(e))}</span></li>`).join('') || '<li>Nothing automatic yet.</li>'}</ul>
    </section>
    <div class="board-grid">
      <div class="col-main">
        <section aria-labelledby="jobs-h">
          <div class="spread"><h2 id="jobs-h">Jobs</h2><a class="btn small" href="#create">${icon('plus')} New ticket</a></div>
          <div class="filters">
            <label class="search">${icon('search')}<span class="sr">Search jobs</span><input type="search" id="q" placeholder="Search room, job, person, message" value="${esc(ui.q)}"></label>
            <div class="chips" role="group" aria-label="Department">${depts.map(([k, l]) => `<button type="button" class="chip ${ui.dept === k ? 'on' : ''}" data-act="dept" data-dept="${k}" aria-pressed="${ui.dept === k}">${l}</button>`).join('')}</div>
            <div class="chips" role="group" aria-label="Status">${[['active', 'Active'], ['done', 'Completed'], ['all', 'All']].map(([k, l]) => `<button type="button" class="chip ${ui.status === k ? 'on' : ''}" data-act="filter" data-status="${k}" aria-pressed="${ui.status === k}">${l}</button>`).join('')}</div>
          </div>
          ${list.length ? `<table class="jobs"><thead><tr><th>Where</th><th>Job</th><th>Who</th><th>Due</th></tr></thead><tbody>${jobRows(list)}</tbody></table>` : emptyState('No jobs match.')}
        </section>
      </div>
      <div class="col-side">
        <section id="needs" aria-labelledby="needs-h">
          <h2 id="needs-h">Issues needing approval <span class="count">${att.length}</span></h2>
          <p class="muted small">External messages, conflicts, safety sign-offs, uncertain updates, and jobs Nudge is watching.</p>
          ${att.length ? att.map(attentionCard).join('') : emptyState('Nothing needs you right now.')}
        </section>
        <section aria-labelledby="chat-h">
          <h2 id="chat-h">Latest from the group chat</h2>
          <ul class="feed">${chat.map((m) => `<li>${avatar(m.from, 28)}<div><div class="spread"><b>${esc(m.fromName)}</b><small>${hhmm(m.at)}</small></div>
            <p>${m.text ? esc(m.text) : m.photo ? `${icon('camera')} Photo` : m.voice ? `${icon('mic')} Voice note` : ''}${m.extract?.language && m.extract.language !== 'en' && m.text ? ` <span class="badge lang">${LANG_NAMES[m.extract.language]}</span>` : ''}</p>
            <small class="did">${icon('arrow')} ${esc(m.outcome)}</small>${m.ticketIds[0] ? ` <button type="button" class="linkbtn" data-act="open-ticket" data-id="${m.ticketIds[0]}">Open</button>` : ''}</div></li>`).join('')}</ul>
        </section>
      </div>
    </div>`;
}

// ---------------------------------------------------------------- the ticket panel
const EV = {
  created: () => 'Created', reassigned: (e) => `Reassigned to ${actorName(e.assignee)}${e.reassignment === 'confirmed' ? ' (confirmed)' : ''}`, reopened: () => 'Reopened',
  note: () => 'Note', duplicate: () => 'Same issue reported again', photo: () => 'Photo added', recurring: () => 'Recurring fault', suggestion: () => 'Suggested reassignment (not confirmed)',
  conflict: () => 'Conflicting update', corrected: () => 'Corrected', progress: () => 'Progress', recorded: () => 'Recorded in history', chase: () => 'Reminder drafted', escalate: () => 'Escalated',
  state: (e) => ({ open: 'Back to unassigned', assigned: `Assigned to ${actorName(e.assignee)}`, accepted: 'Accepted', in_progress: 'In progress', done: 'Completed', verified: 'Signed off', cancelled: 'Cancelled' }[e.to] || e.to),
};
function ticketPanel(t) {
  const s = S();
  const first = s.messages[t.messageIds[0]];
  const msgs = relevantMessages(s, t.id);
  const drafts = s.outbox.filter((m) => m.ticketId === t.id);
  const editing = ui.editing === t.id;
  const locOpts = [...s.rooms.map((r) => ({ v: 'room:' + r.number, l: 'Room ' + r.number })), ...s.areas.map((a) => ({ v: 'area:' + a.id, l: a.label }))];
  const cur = t.location ? `${t.location.kind}:${t.location.id}` : '';
  const sel = (name, opts, val) => `<select data-fix="${name}" aria-label="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const events = [...t.events].reverse().map((e) => {
    const m = e.messageId && e.type !== 'created' ? s.messages[e.messageId] : null;
    return `<li><span class="when">${dayTime(e.at)}</span><div><b>${esc((EV[e.type] || (() => e.type))(e))}</b> · ${e.by === 'nudge' || e.auto ? '<span class="badge auto">Nudge, automatic</span>' : esc(actorName(e.by))}
      ${e.note ? `<br><small>${esc(e.note)}</small>` : ''}${m ? `<br><small class="from">“${esc(m.text || (m.photo ? 'photo' : 'voice note'))}” · ${esc(m.fromName)}</small>` : ''}</div></li>`;
  }).join('');
  const acts = [];
  if (t.state === 'done') acts.push(`<button class="btn small" data-act="signoff" data-id="${t.id}">${icon('shield')} Sign off</button>`);
  if (['done', 'verified'].includes(t.state)) acts.push(`<button class="btn small ghost" data-act="reopen" data-id="${t.id}">Reopen</button>`);
  if (isActive(t)) acts.push(`<label class="sr" for="re-${t.id}">Assign to</label><select id="re-${t.id}" data-reassign="${t.id}"><option value="">${t.assignee ? 'Reassign to…' : 'Assign to…'}</option>${s.staff.filter((x) => x.department !== 'management').map((x) => `<option value="${x.id}">${esc(x.name)} · ${esc(DEPARTMENTS[x.department].label)}</option>`).join('')}</select>`);
  acts.push(`<button class="btn small ghost" data-act="edit" data-id="${t.id}">${editing ? 'Close' : 'Correct'}</button>`);
  if (isActive(t)) acts.push(`<button class="btn small ghost" data-act="cancel" data-id="${t.id}">Cancel job</button>`);
  return `<div class="tp">
    <p class="eyebrow">${esc(where(t))}${t.department ? ' · ' + esc(DEPARTMENTS[t.department].label) : ' · no department'}</p>
    <h2>${esc(t.title)}</h2>
    <div class="row tight">${badgesFor(t, { overdue: isOverdue(t, s.policy) })}</div>
    <dl class="kv">
      <dt>Responsible</dt><dd>${t.assignee ? esc(actorName(t.assignee)) : 'Nobody yet'}</dd>
      <dt>Priority</dt><dd>${PRIORITY_LABEL[t.priority]}</dd>
      <dt>Due</dt><dd>${isActive(t) ? dayTime(dueAt(t, s.policy)) + (t.deadline ? ' (asked for)' : ' (by your rules)') : t.doneAt ? 'Completed ' + dayTime(t.doneAt) : '-'}</dd>
      <dt>Reported</dt><dd>${dayTime(t.createdAt)} by ${esc(t.reporterName || actorName(t.reporter))}${t.source === 'web' ? ' (report link)' : t.source === 'manager' ? ' (in Turndown)' : t.source === 'import' ? ' (imported)' : ''}</dd>
    </dl>
    ${t.recurring ? `<p class="note warn">${icon('repeat')} ${esc(t.recurring.advice)}</p>` : ''}
    ${t.safety ? `<p class="note warn">${icon('shield')} Safety-critical. A person must check and sign it off. A photo is evidence, not proof the repair is safe.</p>` : ''}
    <div class="row acts">${acts.join('')}</div>
    ${editing ? `<div class="card fix"><h3>Correct what Nudge understood</h3>
      <label>Title<input type="text" data-fix="title" value="${esc(t.title)}"></label>
      <label>Where ${sel('location', locOpts.map((o) => [o.v, o.l]), cur)}</label>
      <label>Department ${sel('department', [['', 'None'], ...Object.entries(DEPARTMENTS).map(([k, v]) => [k, v.label])], t.department || '')}</label>
      <label>Priority ${sel('priority', Object.entries(PRIORITY_LABEL), t.priority)}</label>
      <label class="check"><input type="checkbox" data-fix="safety" ${t.safety ? 'checked' : ''}> <span>Safety-critical (needs a person's sign-off)</span></label>
      <button class="btn small" data-act="save-fix" data-id="${t.id}">Save correction</button><p class="muted small">The change and what it was before are kept in the history.</p></div>` : ''}
    ${first ? `<h3>Original message</h3><blockquote class="orig">${avatar(first.from, 26)}<span><b>${esc(first.fromName)}</b> <small>${dayTime(first.at)} · ${esc(first.chat)}${first.extract?.language && first.extract.language !== 'en' ? ' · ' + LANG_NAMES[first.extract.language] : ''}</small><br>${esc(first.text || (first.photo ? 'Photo' : 'Voice note'))}</span></blockquote>` : t.source === 'manager' ? `<h3>Original request</h3><blockquote class="orig"><span>${esc(t.text)}</span></blockquote>` : ''}
    ${t.photos.length ? `<h3>Photos</h3><div class="photos">${t.photos.map(photoThumb).join('')}</div><p class="muted small">Photos are evidence of what was said, not proof that a repair is safe.</p>` : ''}
    ${msgs.length > 1 ? `<h3>Messages behind this ticket</h3><ul class="msgs">${msgs.map((m) => `<li><b>${esc(m.fromName)}</b> <small>${dayTime(m.at)}</small><br>${esc(m.text || (m.photo ? 'Photo' : 'Voice note'))}</li>`).join('')}</ul>` : ''}
    ${drafts.length ? `<h3>Messages about it</h3>${drafts.map((d) => `<div class="card mini"><span class="badge ${d.state}">${{ draft: 'Waiting for approval', approved: 'Approved, send by hand', rejected: 'Not sent' }[d.state] || d.state}</span><p>${esc(d.body)}</p>${d.state === 'approved' && d.to ? `<div class="row">${handSendLinks({ phone: d.to, body: d.body }).map((l) => `<a class="btn small ghost" href="${esc(l.href)}" target="_blank" rel="noopener">${l.label}</a>`).join('')}</div>` : ''}</div>`).join('')}` : ''}
    <h3>History</h3><ul class="history">${events}</ul>
  </div>`;
}
function openTicket(id) {
  const t = ticketById(S(), id);
  if (!t) return;
  ui.panel = id;
  openSheet(ticketPanel(t), { label: t.title, panel: true });
}
function refreshPanel() {
  if (!ui.panel || !sheetBody()) return;
  const t = ticketById(S(), ui.panel);
  if (t) sheetBody().innerHTML = ticketPanel(t);
}

// ---------------------------------------------------------------- CREATE TICKET (and Import)
const EXAMPLES = ['Room 12 AC is broken again, guest is angry, fix before 3pm', 'Pool chairs need wiping down before 10am', 'Kitchen extractor fan is very noisy, no rush', 'Smell of gas near the laundry, check now'];
function viewCreate(sub) {
  const mode = sub === 'import' ? 'import' : 'type';
  const tabs = `<div class="seg" role="tablist"><a role="tab" href="#create" class="${mode === 'type' ? 'on' : ''}" aria-selected="${mode === 'type'}">Type a job</a><a role="tab" href="#create/import" class="${mode === 'import' ? 'on' : ''}" aria-selected="${mode === 'import'}">Import a chat or list</a></div>`;
  return `<div class="page-h"><div><h1>Create Ticket</h1><p class="muted">Say it the way you would to the team. You approve the person and the exact message. Turndown sends nothing.</p></div></div>${tabs}${mode === 'type' ? viewType() : viewImport()}`;
}
function viewType() {
  const c = ui.create;
  const s = S();
  let draft = '';
  if (c.draft?.ok) {
    const d = c.draft;
    const locOpts = [...s.areas.map((a) => [`area:${a.id}`, a.label]), ...s.rooms.map((r) => [`room:${r.number}`, 'Room ' + r.number])];
    const cur = d.location ? `${d.location.kind}:${d.location.id}` : '';
    const dl = d.deadline ? new Date(new Date(d.deadline).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    draft = `<div class="card fade-in draft">
      <div class="label">${icon('spark')} What Nudge understood</div>
      ${d.missing.length ? `<p class="note warn">Not sure about ${esc(d.missing.join(' and '))}. Choose below.</p>` : ''}
      ${(d.already || []).map((id) => ticketById(s, id)).filter(Boolean).map((t) => `<p class="note warn">Already open: <button type="button" class="linkbtn" data-act="open-ticket" data-id="${t.id}">${esc(t.title)}</button> (${esc(STATE_LABEL[t.state].toLowerCase())}, ${esc(actorName(t.assignee))}). Approving makes a second ticket; you may only need to follow up the first.</p>`).join('')}
      ${d.safety ? `<p class="note warn">${icon('shield')} Safety-critical: when it is done, a person must check it before it is signed off.</p>` : ''}
      <div class="form-grid">
        <label>Ticket<input type="text" id="c-title" value="${esc(d.title)}"></label>
        <label>Where<select id="c-loc"><option value="">Choose…</option>${locOpts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label>Department<select id="c-dept"><option value="">Choose…</option>${Object.entries(DEPARTMENTS).filter(([k]) => k !== 'management').map(([k, v]) => `<option value="${k}" ${k === d.department ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
        <label>Priority<select id="c-prio">${Object.entries(PRIORITY_LABEL).map(([k, v]) => `<option value="${k}" ${k === d.priority ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Deadline<input type="datetime-local" id="c-due" value="${dl}"></label>
        <label>Assign to<select id="c-who"><option value="">Nobody yet</option>${s.staff.filter((x) => x.department !== 'management').map((x) => `<option value="${x.id}" ${x.id === d.suggested.staffId ? 'selected' : ''}>${esc(x.name)} · ${esc(DEPARTMENTS[x.department].label)}${x.id === d.suggested.staffId ? ' (suggested)' : ''}</option>`).join('')}</select></label>
      </div>
      <p class="muted small">${d.suggested.staffId ? `Suggested because: ${esc(d.suggested.reason)}.` : esc(d.suggested.reason)}</p>
      <label for="c-msg"><b>The exact message</b> <small class="muted">(you send it yourself after approving)</small></label>
      <textarea id="c-msg" rows="4">${esc(d.message)}</textarea>
      <button class="btn block" type="button" data-act="create-approve">${icon('check')} Approve ticket and message</button>
      <p class="muted small">Approving creates the ticket and clears the message to send. Turndown does not deliver it: you get one-tap WhatsApp and SMS links.</p>
    </div>`;
  } else if (c.draft && !c.draft.ok) draft = `<p class="note warn">${esc(c.draft.reason)}</p>`;
  let done = '';
  if (c.result) {
    const { ticket, draft: m } = c.result;
    done = `<div class="card fade-in ok-card"><div class="label">${icon('check')} Ticket created</div><p><b>${esc(ticket.title)}</b>, ${ticket.assignee ? 'assigned to ' + esc(actorName(ticket.assignee)) : 'not assigned yet'}.</p>
      ${m ? `<p class="small">Message approved. <b>Nothing has been sent.</b> Tap to send it from your own phone:</p><div class="row">${handSendLinks({ phone: m.to, body: m.body }).map((l) => `<a class="btn small ghost" href="${esc(l.href)}" target="_blank" rel="noopener">${l.label}</a>`).join('')}</div>` : ''}
      <div class="row" style="margin-top:10px"><button class="btn small" data-act="open-ticket" data-id="${ticket.id}">Open ticket</button><a class="btn small ghost" href="#board">Live Board</a></div></div>`;
  }
  return `<form id="create-form" class="card compose" autocomplete="off">
      <label for="c-text"><b>What needs doing?</b></label>
      <textarea id="c-text" rows="3" placeholder="e.g. Room 12 AC broken again, fix before 3pm">${esc(c.text)}</textarea>
      <div class="chips ex">${EXAMPLES.map((x, i) => `<button type="button" class="chip" data-act="example" data-i="${i}">${esc(x)}</button>`).join('')}</div>
      <button class="btn" type="submit">Read it</button>
    </form>${draft}${done}`;
}

const IMP = {
  whatsapp: { label: 'WhatsApp export', ph: 'In WhatsApp: open the group, tap its name, Export chat, Without media. Paste the text here.', sample: () => sampleChat(new Date()) },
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
      return `<li class="imp-row ${c.intent}"><small>${esc(it.sender)}${it.at ? ' · ' + dayTime(it.at) : ''}</small><div>“${esc(it.text.split('\n')[0].slice(0, 90))}”</div><b>${esc(INTENT_WORDS[c.intent] || c.intent)}${loc ? ' · ' + esc(locationLabel(loc, S().areas)) : ''}</b></li>`;
    }).join('');
    preview = `<div class="card fade-in"><div class="label">What Nudge will read (${m.items.length} lines)</div><ul class="imp-list">${rows || '<li>Nothing found.</li>'}</ul>
      <button class="btn block" type="button" data-act="imp-add" ${m.items.length ? '' : 'disabled'}>Add to the record</button>
      <p class="muted small">The same rules as the live chat: duplicates are folded in, unclear lines come to you, nothing is sent.</p></div>`;
  }
  const res = m.result ? `<div class="card fade-in ok-card"><div class="label">${icon('check')} Added</div><ul class="imp-list">${m.result.map((r) => `<li><div>“${esc(r.text.slice(0, 80))}”</div><b>${esc(r.outcome || '')}</b></li>`).join('')}</ul><a class="btn small" href="#board">See the Live Board</a></div>` : '';
  return `<div class="card"><p style="margin-top:0">For what happened outside the connected chat: an exported WhatsApp chat, a paper list, a guest email or call notes.</p>
    <div class="chips" role="group" aria-label="Source">${Object.entries(IMP).map(([k, v]) => `<button type="button" class="chip ${m.source === k ? 'on' : ''}" data-act="imp-src" data-src="${k}" aria-pressed="${m.source === k}">${v.label}</button>`).join('')}</div>
    <label class="sr" for="imp-text">${esc(cur.label)}</label><textarea id="imp-text" rows="7" placeholder="${esc(cur.ph)}">${esc(m.text)}</textarea>
    <div class="row" style="margin-top:10px"><button class="btn" type="button" data-act="imp-read">Read it</button><button class="btn ghost" type="button" data-act="imp-sample">Use an example</button></div>
    <p class="muted small">Reading a photo of a list, or listening to a voice note, is not built yet: paste or type the words.</p></div>${preview}${res}`;
}

// ---------------------------------------------------------------- ROOMS
function viewRooms() {
  const s = S();
  const recurring = s.tickets.filter((t) => t.recurring && (isActive(t) || Date.now() - new Date(t.createdAt) < 30 * 864e5)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const openAt = (loc) => s.tickets.filter((t) => isActive(t) && t.location && t.location.kind === loc.kind && String(t.location.id) === String(loc.id));
  const floors = [...new Set(s.rooms.map((r) => r.floor))];
  const count = (k) => s.rooms.filter((r) => r.hk === k).length;
  const seen = new Set();
  return `<div class="page-h"><div><h1>Rooms</h1><p class="muted">Room status from the chat, open jobs and each room's history.</p></div></div>
    ${recurring.filter((t) => { const k = where(t) + t.category; if (seen.has(k)) return false; seen.add(k); return true; }).map((t) => `<button type="button" class="banner plum" data-act="open-ticket" data-id="${t.id}">${icon('repeat')}<div><b>${esc(where(t))}: keeps coming back</b><br><small>${esc(t.recurring.advice.replace(where(t) + ': ', ''))}</small></div></button>`).join('')}
    <div class="legend"><span><i class="lg dirty"></i>Dirty ${count('dirty')}</span><span><i class="lg clean"></i>Clean ${count('clean')}</span><span><i class="lg inspected"></i>Inspected ${count('inspected')}</span><span><i class="lg out_of_service"></i>Out of service ${count('out_of_service')}</span><span><i class="lg dotl"></i>Open job</span><span>${icon('repeat')} Recurring</span></div>
    <h2>Common areas</h2>
    <div class="areas">${s.areas.map((a) => { const o = openAt({ kind: 'area', id: a.id }); return `<button type="button" class="area ${o.length ? 'has' : ''}" data-act="room" data-loc="area:${a.id}"><b>${esc(a.label)}</b><small>${o.length ? `${o.length} open job${o.length > 1 ? 's' : ''}` : 'Nothing open'}</small></button>`; }).join('')}</div>
    ${floors.map((f) => `<h2>Floor ${f}</h2><div class="roomgrid">${s.rooms.filter((r) => r.floor === f).map((r) => { const o = openAt({ kind: 'room', id: r.number }); const rec = s.tickets.some((t) => t.recurring && t.room === r.number); return `<button type="button" class="rm ${r.hk}" data-act="room" data-loc="room:${r.number}" aria-label="Room ${r.number}, ${HK_LABEL[r.hk]}${o.length ? ', ' + o.length + ' open jobs' : ''}${rec ? ', recurring fault' : ''}">${o.length ? '<span class="fault"></span>' : ''}${rec ? `<span class="rec">${icon('repeat')}</span>` : ''}${r.number}<small>${r.dnd ? 'DND' : HK_LABEL[r.hk].split(' ')[0]}</small></button>`; }).join('')}</div>`).join('')}`;
}
function roomSheet(locKey) {
  const s = S();
  const [kind, id] = locKey.split(':');
  const loc = { kind, id };
  const h = locationHistory(s, loc);
  const room = kind === 'room' ? s.rooms.find((r) => r.number === id) : null;
  const rec = h.recurring[0];
  const row = (t) => `<li><button type="button" class="linkbtn" data-act="open-ticket" data-id="${t.id}">${esc(t.title.replace(/, [^,]+$/, ''))}</button> <span class="badge st-${t.state}">${STATE_LABEL[t.state]}</span><br><small>${dayTime(t.createdAt)}${t.assignee ? ' · ' + esc(actorName(t.assignee)) : ''}</small></li>`;
  return `<p class="eyebrow">${kind === 'room' ? `${esc(room?.type || '')} · Floor ${room?.floor}` : 'Common area'}</p>
    <h2>${esc(locationLabel(loc, s.areas))}</h2>
    ${room ? `<div class="row"><span class="badge ${room.hk}">${HK_LABEL[room.hk]}</span>${room.dnd ? '<span class="badge">DND</span>' : ''}<span class="badge">${room.occupied ? 'Guest in' : 'Empty'}</span></div>
      <div class="row acts">${['clean', 'dirty', 'inspected'].filter((x) => x !== room.hk).map((x) => `<button class="btn small ghost" data-act="set-hk" data-room="${id}" data-hk="${x}">Mark ${x}</button>`).join('')}</div>` : ''}
    ${rec ? `<p class="note warn">${icon('repeat')} ${esc(rec.advice)}</p>` : ''}
    <div class="row acts"><a class="btn small" href="#create" data-act="create-here" data-loc="${esc(locKey)}">${icon('plus')} Create ticket here</a></div>
    <h3>Open tickets</h3>${h.open.length ? `<ul class="plain-list">${h.open.map(row).join('')}</ul>` : '<p class="muted">None.</p>'}
    <h3>Completed work</h3>${h.completed.length ? `<ul class="plain-list">${h.completed.slice(0, 12).map(row).join('')}</ul>` : '<p class="muted">Nothing recorded yet.</p>'}
    <h3>Photo history</h3>${h.photos.length ? `<div class="photos">${h.photos.slice(0, 8).map(photoThumb).join('')}</div>` : '<p class="muted">No photos yet.</p>'}
    <h3>Staff who worked here</h3>${h.staff.length ? `<div class="row">${h.staff.map((x) => `<span class="row tight">${avatar(x, 22)}${esc(actorName(x))}</span>`).join('')}</div>` : '<p class="muted">Nobody yet.</p>'}`;
}

// ---------------------------------------------------------------- HANDOVER
const SHIFTS = { morning: ['Morning', 7, 15, 'evening shift'], evening: ['Evening', 15, 23, 'night shift'], night: ['Night', 23, 31, 'morning shift'] };
const currentShift = () => { const h = new Date().getHours(); return h >= 7 && h < 15 ? 'morning' : h >= 15 && h < 23 ? 'evening' : 'night'; };
function shiftRange(key) {
  const [, a, b] = SHIFTS[key];
  const base = new Date(); base.setHours(0, 0, 0, 0);
  if (key === 'night' && new Date().getHours() < 7) base.setDate(base.getDate() - 1);
  return { from: new Date(base.getTime() + a * 3600e3), to: new Date(base.getTime() + b * 3600e3) };
}
function viewHandover() {
  const key = ui.shift || currentShift();
  const { from, to } = shiftRange(key);
  const [name, , , next] = SHIFTS[key];
  const h = prepareHandover(S(), { from, to, shiftName: name, nextShiftName: next, now: new Date() });
  ui.handover = h;
  if (ui.hoShift !== key || ui.hoText == null) { ui.hoText = h.text; ui.hoShift = key; }
  const item = (r) => `<li><button type="button" class="linkbtn" data-act="open-ticket" data-id="${r.id}">${esc(r.title)}</button><br><small>${esc(STATE_LABEL[r.state])} · ${esc(r.who)}${r.overdue ? ' · <b class="late">overdue</b>' : ''}${r.recurring ? ' · recurring' : ''}${r.safety ? ' · safety' : ''}</small></li>`;
  const st = h.structured;
  const saved = (S().handovers || []).slice(0, 5);
  return `<div class="page-h"><div><h1>Handover</h1><p class="muted">Prepared by Nudge from the tickets, ready before the change at ${String(SHIFTS[key][2] % 24).padStart(2, '0')}:00. Review it, edit it, then approve sharing.</p></div></div>
    <div class="chips" role="group" aria-label="Shift">${Object.entries(SHIFTS).map(([k, [l]]) => `<button type="button" class="chip ${k === key ? 'on' : ''}" data-act="shift" data-shift="${k}" aria-pressed="${k === key}">${l}</button>`).join('')}</div>
    <div class="ho-grid">
      <section class="card"><h2>${icon('check')} Completed <span class="count">${st.completed.length}</span></h2>${st.completed.length ? `<ul class="plain-list">${st.completed.map(item).join('')}</ul>` : '<p class="muted">Nothing completed this shift.</p>'}</section>
      <section class="card"><h2>${icon('clock')} Outstanding <span class="count">${st.outstanding.length}</span></h2>${st.outstanding.length ? `<ul class="plain-list">${st.outstanding.map(item).join('')}</ul>` : '<p class="muted">Nothing open.</p>'}</section>
      <section class="card"><h2>${icon('alert')} Needs management attention <span class="count">${st.attention.length}</span></h2>${st.attention.length ? `<ul class="plain-list">${st.attention.map((a) => `<li>${a.ticketId ? `<button type="button" class="linkbtn" data-act="open-ticket" data-id="${a.ticketId}">${esc(a.title)}</button>` : esc(a.title)}<br><small>${esc(a.label)}</small></li>`).join('')}</ul>` : '<p class="muted">Nothing.</p>'}</section>
    </div>
    <h2>The handover note</h2>
    <label class="sr" for="ho-text">Handover note</label><textarea id="ho-text" rows="12" class="mono">${esc(ui.hoText)}</textarea>
    <div class="row" style="margin-top:10px"><button class="btn" type="button" data-act="ho-approve">${icon('check')} Approve and share</button><button class="btn ghost" type="button" data-act="ho-rebuild">Rebuild from tickets</button></div>
    <p class="muted small">Approving saves it and gives you share links. Turndown does not post it in the group: you do, with one tap.</p>
    ${saved.length ? `<h2>Approved handovers</h2>${saved.map((x) => `<div class="card mini"><div class="spread"><b>${esc(x.shiftName)}</b><small>${dayTime(x.at)} · ${esc(actorName(x.by))}</small></div></div>`).join('')}` : ''}`;
}

// ---------------------------------------------------------------- render + events
const VIEWS = { board: viewBoard, create: viewCreate, rooms: viewRooms, handover: viewHandover, settings: viewSettings };
function render() {
  const { page, sub } = route();
  drawChrome(page);
  const keepScroll = window.scrollY;
  const focusId = document.activeElement?.id;
  view.innerHTML = VIEWS[page](sub);
  document.title = `${PAGES.find((p) => p[0] === page)[1]} · Turndown`;
  if (focusId === 'q') { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  window.scrollTo(0, keepScroll);
  refreshPanel();
}
ctx.render = render;

function shareSheet(title, body, extra = '') {
  const t = encodeURIComponent(body);
  openSheet(`<h2>${esc(title)}</h2><p class="muted">Turndown sends nothing by itself. Pick how to send it from your own phone or computer.</p>
    <div class="row"><a class="btn small" href="https://wa.me/?text=${t}" target="_blank" rel="noopener">WhatsApp</a><a class="btn small ghost" href="sms:?body=${t}">SMS</a><a class="btn small ghost" href="mailto:?body=${t}">Email</a><button class="btn small ghost" type="button" data-copy>Copy</button></div>${extra}`, {
    label: title,
    onClick: async (e) => { if (e.target.closest('[data-copy]')) { try { await navigator.clipboard.writeText(body); toast('Copied'); } catch { toast('Copy is not allowed here; select the text instead'); } } },
  });
}

document.addEventListener('submit', (e) => {
  if (e.target.id !== 'create-form') return;
  e.preventDefault();
  const text = $('#c-text').value;
  ui.create = { text, draft: draftFromManager(S(), text, new Date()), result: null };
  render();
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { ui.q = e.target.value; render(); }
  if (e.target.id === 'ho-text') ui.hoText = e.target.value;
  if (e.target.id === 'imp-text') ui.imp.text = e.target.value;
  if (e.target.id === 'c-text') ui.create.text = e.target.value;
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.reassign && el.value) {
    managerAssign(S(), el.dataset.reassign, el.value, { by: me().id, at: new Date() });
    toast('Assigned to ' + actorName(el.value) + '. Nothing was sent: tell them in the group.');
    commit();
    return;
  }
  if (['c-who', 'c-title'].includes(el.id) && ui.create.draft?.ok) {
    const d = ui.create.draft;
    d.title = $('#c-title').value;
    const who = S().staff.find((x) => x.id === $('#c-who').value);
    $('#c-msg').value = assignmentMessage({ ...d, deadline: d.deadline }, who, S());
  }
  settingsChange(e);
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return settingsClick(e);
  const a = el.dataset.act;
  const s = S();
  const by = me().id;
  const now = new Date();
  try {
    switch (a) {
      case 'open-ticket': e.preventDefault(); closeSheet(); openTicket(el.dataset.id); return;
      case 'filter': ui.status = el.dataset.status; if (el.classList.contains('stat')) document.getElementById('jobs-h')?.scrollIntoView(); return render();
      case 'dept': ui.dept = el.dataset.dept; return render();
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
      case 'signoff': signOff(s, el.dataset.id, { by, at: now }); toast('Signed off and recorded in the history'); commit(); return;
      case 'reopen': reopen(s, el.dataset.id, { by, at: now }); toast('Reopened'); commit(); return;
      case 'cancel': cancelTicket(s, el.dataset.id, { by, at: now }); toast('Cancelled'); commit(); return;
      case 'edit': ui.editing = ui.editing === el.dataset.id ? null : el.dataset.id; refreshPanel(); return;
      case 'save-fix': {
        const root = sheetBody();
        const v = (k) => root.querySelector(`[data-fix="${k}"]`);
        const [kind, id] = v('location').value.split(':');
        correct(s, el.dataset.id, { title: v('title').value.trim(), location: { kind, id }, department: v('department').value || null, priority: v('priority').value, safety: v('safety').checked }, { by, at: now });
        ui.editing = null;
        toast('Corrected. The history keeps what it was before.');
        commit();
        return;
      }
      case 'example': ui.create = { text: EXAMPLES[+el.dataset.i], draft: draftFromManager(s, EXAMPLES[+el.dataset.i], now), result: null }; return render();
      case 'create-approve': {
        const d = { ...ui.create.draft };
        const lv = $('#c-loc').value;
        if (lv) { const [kind, id] = lv.split(':'); d.location = { kind, id }; }
        d.department = $('#c-dept').value || null;
        d.title = $('#c-title').value.trim() || d.title;
        const due = $('#c-due').value;
        if (!d.location) { toast('Choose where it is first'); return; }
        const r = confirmDraft(s, d, { by, at: now, assignee: $('#c-who').value || null, message: $('#c-msg').value, priority: $('#c-prio').value, deadline: due ? new Date(due).toISOString() : null });
        ui.create = { text: '', draft: null, result: r };
        commit();
        return;
      }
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
        commit();
        return;
      }
      case 'room': return openSheet(roomSheet(el.dataset.loc), { label: 'Room', panel: true });
      case 'set-hk': {
        const r = s.rooms.find((x) => x.number === el.dataset.room);
        const before = r.hk;
        r.hk = el.dataset.hk; r.updatedAt = now.toISOString();
        s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: now.toISOString(), actor: by, auto: false, action: 'room_status', ticketId: null, messageId: null, detail: `Room ${r.number}: ${before} -> ${r.hk}` });
        commit();
        sheetBody().innerHTML = roomSheet('room:' + r.number);
        toast(`Room ${r.number} marked ${r.hk}`);
        return;
      }
      case 'create-here': {
        const [kind, id] = el.dataset.loc.split(':');
        ui.create = { text: kind === 'room' ? `Room ${id}: ` : `${locationLabel({ kind, id }, s.areas)}: `, draft: null, result: null };
        closeSheet();
        return; // the link itself goes to #create
      }
      case 'shift': ui.shift = el.dataset.shift; ui.hoText = null; return render();
      case 'ho-rebuild': ui.hoText = null; render(); toast('Rebuilt from the tickets'); return;
      case 'ho-approve': {
        const text = $('#ho-text').value.trim();
        const d = approve(createDraft({ propertyId: s.hotelId, audience: 'staff', channel: 'whatsapp', kind: 'handover', toName: 'Next shift', body: text, by, at: now }), { by, role: 'manager', at: now });
        s.outbox.push(d);
        s.handovers = [{ id: d.id, shiftName: ui.handover.structured.shiftName, at: now.toISOString(), by, text }, ...(s.handovers || [])];
        s.audit.push({ id: 'a' + (++s.seq).toString(36), hotelId: s.hotelId, at: now.toISOString(), actor: by, auto: false, action: 'handover_approved', ticketId: null, messageId: null, detail: ui.handover.structured.shiftName });
        commit();
        shareSheet('Handover approved. Share it', text);
        return;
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

// ---------------------------------------------------------------- boot
$('#logo').insertAdjacentHTML('afterbegin', logoMark);
$('#reset').addEventListener('click', () => { ctx.S = store.reset(); ui.panel = null; closeSheet(); toast('The demo hotel is back to the start'); });
window.addEventListener('hashchange', () => { ui.panel = null; closeSheet(); render(); window.scrollTo(0, 0); });
store.subscribe((s) => { ctx.S = s; render(); });
ctx.S = store.load();
monitor(ctx.S, new Date());
store.save();
// Scheduled code, as the server would run it: deadlines, unassigned jobs, chat connection health.
setInterval(() => { if (monitor(ctx.S, new Date()).length) store.save(); }, 60000);
// Something shared from the phone's Share sheet (share.html) lands in Import, ready to read.
try {
  const raw = sessionStorage.getItem('turndown-share');
  if (raw) {
    sessionStorage.removeItem('turndown-share');
    const d = JSON.parse(raw);
    const chat = parseChatExport(d.text || '');
    ui.imp = { source: chat.length ? 'whatsapp' : 'paper', text: d.text || '', items: chat.length ? chat : importItems('paper', d.text || ''), result: null };
    render();
  }
} catch { /* private mode */ }
const open = new URLSearchParams(location.search).get('ticket');
if (open) openTicket(open);
