// Landing page: the instant, no-sign-in try-out runs the real Turndown engine on a tiny throwaway hotel.
import { icon, logoMark, googleG } from './icons.js?v=15';
import { heroIllustration, scribble } from './art.js?v=15';
import { createHotel, ingest, openAttention } from '../core/conversation.js?v=15';
import { demoStaff, demoRooms, RIVERSIDE_AREAS } from '../core/demo.js?v=15';
import { locationLabel, DEPARTMENTS } from '../core/locations.js?v=15';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LANG = { en: 'English', es: 'Spanish', fr: 'French', pt: 'Portuguese', de: 'German', it: 'Italian' };
const STATE = { open: 'Unassigned', assigned: 'Assigned', accepted: 'Accepted', in_progress: 'In progress', done: 'Completed', verified: 'Signed off', cancelled: 'Cancelled' };
const $ = (id) => document.getElementById(id);

$('logo').insertAdjacentHTML('afterbegin', logoMark);
$('cta-google').innerHTML = googleG + ' Continue with Google';
document.querySelector('.play').innerHTML = icon('play');

// Hero: the AI-made photo (img/hero.jpg or .png, see index.html). The drawing sits behind it and shows only if
// the photo is missing (js/img-fallback.js removes the photo and the "has-photo" class then).
$('hero-illus').innerHTML = heroIllustration;
$('hero-nudge').innerHTML = icon('spark');

$('strip3').innerHTML = [['tickets', 'Assign work'], ['camera', 'Reply with a photo'], ['spark', 'Nudge updates the board']].map(([ic, t]) => `<div class="it"><span class="ic">${icon(ic)}</span>${t}</div>`).join('');
$('scribble').innerHTML = scribble;
$('arrow-1').innerHTML = icon('arrow');
$('arrow-2').innerHTML = icon('arrow');
$('nudge-1').innerHTML = icon('spark');
$('nudge-list').innerHTML = ['Matched to ticket #1042', 'Updated status', 'Logged evidence'].map((x) => `<li>${icon('check')}${x}</li>`).join('');
$('by-1').innerHTML = `${icon('spark')} Updated by Nudge`;
$('also-res').innerHTML = `${icon('arrow')} <span class="nudge-mark" style="width:24px;height:24px">${icon('spark')}</span> Nudge creates ticket #1043 · Leaking tap, Room 9`;

const EXAMPLES = [
  ['es', 'hk1', 'habitación 15 sin agua caliente'],
  ['en', 'fd1', 'guest in 12 says the AC is broken too'],
  ['en', 'mt2', 'I can take room 12, I have the part'],
  ['en', 'mt1', '12 fixed'],
  ['en', 'hk2', 'Room 21 replaced the reading light'],
  ['en', 'fd1', 'Room 25 socket is sparking'],
  ['fr', 'mt2', 'chambre 34 la télé ne marche pas'],
  ['de', 'fd1', 'Zimmer 26 Heizung kaputt'],
  ['en', 'hk1', 'I can fix the TV in 34'],
];


const chips = document.getElementById('try-chips');
chips.innerHTML = EXAMPLES.map(([l, , t], i) => `<button type="button" class="chip" data-i="${i}"><span class="lang">${l}</span>${esc(t)}</button>`).join('');

// A tiny hotel that already has one open job, so "done" and "I can take it" have something to refer to.
function tryHotel() {
  const now = new Date();
  const s = createHotel({ hotelId: 'try', name: 'Try-out hotel', staff: demoStaff(now).map((x) => ({ ...x, shift: { start: '00:00', end: '23:59' } })), rooms: demoRooms(), areas: RIVERSIDE_AREAS });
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
  const second = t ? `<div class="card fade-in"><div class="label">${icon('tickets')} The record</div><h3>${esc(t.title)}</h3><dl class="kv"><dt>Status</dt><dd>${STATE[t.state]}</dd><dt>Responsible</dt><dd>${esc(name(s, t.assignee))}</dd><dt>Team</dt><dd>${t.department ? DEPARTMENTS[t.department].label : 'Not sure yet'}</dd><dt>Where</dt><dd>${esc(locationLabel(t.location, RIVERSIDE_AREAS))}</dd><dt>Priority</dt><dd>${t.priority[0].toUpperCase() + t.priority.slice(1)}${t.safety ? ', safety-critical: a person signs it off' : ''}</dd><dt>Reports</dt><dd>${1 + t.duplicates.length}</dd></dl></div>`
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
