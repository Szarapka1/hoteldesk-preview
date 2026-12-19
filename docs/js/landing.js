// Landing page: the instant, no-sign-in try-out runs the real Turndown engine on a tiny throwaway hotel.
import { icon, logoMark, googleG } from './icons.js';
import { heroArt } from './art.js';
import { createHotel, ingest, openAttention } from '../core/conversation.js';
import { demoStaff, demoRooms } from '../core/demo.js';
import { locationLabel, DEPARTMENTS } from '../core/locations.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LANG = { en: 'English', es: 'Spanish', fr: 'French', pt: 'Portuguese', de: 'German', it: 'Italian' };
const STATE = { open: 'Unassigned', assigned: 'Assigned', accepted: 'Accepted', in_progress: 'In progress', done: 'Completed', verified: 'Signed off', cancelled: 'Cancelled' };

document.getElementById('logo').insertAdjacentHTML('afterbegin', logoMark);
document.getElementById('hero-art').innerHTML = heroArt;
document.getElementById('cta-google').innerHTML = googleG + ' Continue with Google';

const EXAMPLES = [
  ['es', 'hk1', 'habitación 5 sin agua caliente'],
  ['en', 'fd1', 'guest in 12 says the AC is broken too'],
  ['en', 'mt2', 'I can take room 12, I have the part'],
  ['en', 'mt1', '12 fixed'],
  ['en', 'hk2', 'Room 21 replaced the reading light'],
  ['en', 'fd1', 'Room 35 socket is sparking'],
  ['fr', 'mt2', 'chambre 8 la télé ne marche pas'],
  ['de', 'fd1', 'Zimmer 17 Heizung kaputt'],
  ['en', 'hk1', 'I can fix the TV in 8'],
];

const BENEFITS = [
  ['chat', 'Every problem becomes a ticket', 'From the group chat, with the original message, photo and sender kept behind it.', 'tickets'],
  ['globe', 'Your team writes in their language', 'English, Spanish, French, Portuguese, German and Italian. You read it in plain English.', 'languages'],
  ['user', 'Always someone responsible', 'The right person on shift, and "I can take it" hands the job over inside the same team.', 'assign'],
  ['repeat', 'One ticket, not five', 'Several people mentioning the same leak stay on one ticket. A room that keeps breaking is flagged.', 'faults'],
  ['camera', 'Photo updates', 'Photos land on the right job when it is clear. A photo is evidence, never proof a repair is safe.', 'photos'],
  ['clock', 'Nothing slips', 'Late and unassigned jobs are flagged, follow-ups drafted for you to approve.', 'chase'],
  ['handover', 'The handover writes itself', 'Completed, outstanding and needs-you, ready before each shift change.', 'handover'],
  ['shield', 'Only you decide what goes out', 'No message leaves Turndown without your approval, and you send it yourself.', 'outbox'],
];
document.getElementById('benefits').innerHTML = BENEFITS.map(([ic, h, p, f]) => `
  <a class="benefit" href="signin.html?f=${f}"><span class="ic">${icon(ic)}</span><span><h3>${esc(h)}</h3><p>${esc(p)}</p></span></a>`).join('');

const chips = document.getElementById('try-chips');
chips.innerHTML = EXAMPLES.map(([l, , t], i) => `<button type="button" class="chip" data-i="${i}"><span class="lang">${l}</span>${esc(t)}</button>`).join('');

// A tiny hotel that already has one open job, so "done" and "I can take it" have something to refer to.
function tryHotel() {
  const now = new Date();
  const s = createHotel({ hotelId: 'try', name: 'Try-out hotel', staff: demoStaff(now), rooms: demoRooms() });
  ingest(s, { id: 'seed', hotelId: 'try', chat: 'Team', from: 'hk1', at: new Date(now.getTime() - 20 * 60000), text: 'AC broken room 12' });
  const t = s.tickets[0];
  if (t.assignee !== 'mt1') ingest(s, { id: 'seed2', hotelId: 'try', chat: 'Team', from: 'mt1', at: new Date(now.getTime() - 15 * 60000), text: 'I can take room 12' });
  return s;
}

const out = document.getElementById('try-result');
const input = document.getElementById('try-input');
const from = document.getElementById('try-from');
const name = (s, id) => s.staff.find((x) => x.id === id)?.name || 'Nobody yet';

function run(text) {
  if (!text.trim()) return;
  const s = tryHotel();
  const before = s.tickets.length;
  const r = ingest(s, { id: 'try1', hotelId: 'try', chat: 'Team', from: from.value, at: new Date(), text });
  const m = s.messages.try1;
  const t = r.ticket;
  const att = openAttention(s).filter((a) => a.messageId === 'try1' || (t && a.ticketId === t.id));
  const lang = m.extract?.language ? `<span class="badge">${icon('globe')}${LANG[m.extract.language]}</span>` : '';
  const first = `<div class="card fade-in"><div class="label">${icon('chat')} Nudge understood</div><h3>${esc(r.outcome)}</h3><div class="row">${lang}<span class="badge">${s.tickets.length > before ? 'New ticket' : t ? 'Existing ticket updated' : 'No ticket'}</span></div></div>`;
  const second = t ? `<div class="card fade-in"><div class="label">${icon('tickets')} The record</div><h3>${esc(t.title)}</h3><dl class="kv"><dt>Status</dt><dd>${STATE[t.state]}</dd><dt>Responsible</dt><dd>${esc(name(s, t.assignee))}</dd><dt>Team</dt><dd>${t.department ? DEPARTMENTS[t.department].label : 'Not sure yet'}</dd><dt>Where</dt><dd>${esc(locationLabel(t.location))}</dd><dt>Priority</dt><dd>${t.priority[0].toUpperCase() + t.priority.slice(1)}${t.safety ? ', safety-critical: a person signs it off' : ''}</dd><dt>Reports</dt><dd>${1 + t.duplicates.length}</dd></dl></div>`
    : `<div class="card fade-in"><div class="label">${icon('tickets')} The record</div><p class="muted" style="margin:0">Nothing changed. Try a room number and what's wrong, like "toilet blocked room 7".</p></div>`;
  const third = `<div class="card fade-in"><div class="label">${icon('bell')} What the manager sees</div>${att.length ? `<ul class="plain">${att.map((a) => `<li><b>${esc(a.title)}</b>${a.detail ? `<br><small>${esc(a.detail)}</small>` : ''}</li>`).join('')}</ul>` : '<p style="margin:0">Nothing to approve: Nudge handled it, and it is in the history.</p>'}<p class="muted small" style="margin:8px 0 0">Nothing is sent to anyone.</p></div>`;
  out.innerHTML = first + second + third;
}

document.getElementById('try-form').addEventListener('submit', (e) => { e.preventDefault(); run(input.value); });
chips.addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
  const [, who, text] = EXAMPLES[b.dataset.i];
  from.value = who;
  input.value = text;
  run(text);
});
// Show one straight away so the value is visible before anyone types.
from.value = EXAMPLES[0][1];
input.value = EXAMPLES[0][2];
chips.children[0].classList.add('on');
run(input.value);
