import { icon, logoMark, googleG } from './icons.js';
import { heroArt } from './art.js';
import { handleMessage, staffById } from './agent.js';
import { STAFF } from './demo-data.js';
import { esc, LANG_NAMES, ROLE_LABEL, STATE_LABEL, pmsExplain, ticketBadges } from './render.js';

document.getElementById('logo').insertAdjacentHTML('afterbegin', logoMark);
document.getElementById('hero-art').innerHTML = heroArt;
document.getElementById('cta-google').innerHTML = googleG + ' Continue with Google';

const EXAMPLES = [
  ['en', 'AC broken room 12'],
  ['es', 'habitación 305 sin agua caliente'],
  ['fr', 'chambre 8 prête'],
  ['en', 'room 14 clean done'],
  ['pt', 'quarto 21 sem água quente'],
  ['de', 'Zimmer 17 Heizung kaputt'],
  ['it', 'camera 9 non funziona la luce'],
  ['en', 'guest in 22 wants extra towels'],
];

const BENEFITS = [
  ['chat', 'Every message becomes a job', 'No more "I told someone". Room, problem and urgency, tracked from the first text.', 'tickets'],
  ['globe', 'Your team writes in their language', 'English, Spanish, French, Portuguese, German and Italian. The desk reads it in plain English.', 'languages'],
  ['clock', 'Nothing slips through', 'Reminders to whoever has the job, then the manager hears about anything that stalls.', 'chase'],
  ['bell', 'The front desk always knows', 'A ready-to-read note for every fault, so they can answer the guest who calls.', 'frontdesk'],
  ['rooms', 'Rooms ready sooner', '"Room 14 clean" updates the board at once, and your PMS after a safety check.', 'rooms'],
  ['repeat', 'Spot the room that keeps breaking', 'Same fault in the same room again? You see it before a guest review does.', 'faults'],
  ['handover', 'The handover writes itself', "What's open, what's done and what to watch, ready at shift change.", 'handover'],
  ['shield', 'You approve what goes out', 'Every message to staff or guests waits for your OK. Nothing sends on its own.', 'outbox'],
];

document.getElementById('benefits').innerHTML = BENEFITS.map(([ic, h, p, f]) => `
  <a class="benefit" href="signin.html?f=${f}">
    <span class="ic">${icon(ic)}</span>
    <span><h3>${esc(h)}</h3><p>${esc(p)}</p></span>
  </a>`).join('');

const chips = document.getElementById('try-chips');
chips.innerHTML = EXAMPLES.map(([l, t], i) => `<button type="button" class="chip" data-i="${i}"><span class="lang">${l}</span>${esc(t)}</button>`).join('');

// A throwaway hotel for the instant demo: rooms appear when mentioned.
function landingWorld() {
  return {
    propertyId: 'try', staff: STAFF, rooms: [], pmsRooms: {}, tickets: [], messages: [], syncLog: [],
    settings: { dryRun: true },
  };
}
const FIXED = { 12: [true, 'clean'], 305: [true, 'dirty'], 8: [false, 'dirty'], 14: [false, 'dirty'], 22: [true, 'dirty'] };
function ensureRoom(world, no) {
  if (!no || world.rooms.some((r) => r.number === no)) return;
  const h = [...no].reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
  const [occupied, hk] = FIXED[no] || [h % 3 !== 0, h % 2 ? 'dirty' : 'clean'];
  world.rooms.push({ number: no, floor: 1, type: 'Queen', hk, occupied, dnd: false });
  world.pmsRooms[no] = { hk, occupied };
}

const out = document.getElementById('try-result');
const input = document.getElementById('try-input');

async function run(text) {
  if (!text.trim()) return;
  const world = landingWorld();
  const { parseMessage } = await import('../core/parse.js');
  ensureRoom(world, parseMessage(text).room);
  const r = await handleMessage(world, text, { from: 'hk1', at: new Date() });
  out.innerHTML = renderResult(world, r);
}

function renderResult(world, r) {
  const p = r.parsed;
  const lang = `<span class="badge">${icon('globe')}${LANG_NAMES[p.language]}</span>`;
  let first;
  if (r.ticket) {
    const t = r.ticket;
    const who = staffById(world, t.assignee);
    const staffMsg = r.drafts.find((d) => d.audience === 'staff');
    first = `<div class="card fade-in">
      <div class="label">${icon('tickets')} The job</div>
      <div class="row" style="margin-bottom:8px">${t.room ? `<span class="badge" style="font-size:14px">Room ${esc(t.room)}</span>` : ''}${ticketBadges(t)}</div>
      <h3>${esc(t.title)}</h3>
      <dl class="kv">
        <dt>Language</dt><dd>${lang}</dd>
        <dt>Goes to</dt><dd>${who ? `${esc(who.name)} (${ROLE_LABEL[who.role]})` : ROLE_LABEL[t.role]}</dd>
        <dt>Why</dt><dd>${esc(r.pick?.reason || '')}</dd>
        <dt>Status</dt><dd>${STATE_LABEL[t.state]}</dd>
      </dl>
      ${staffMsg ? `<p class="note" style="margin:10px 0 0">Draft to ${esc(staffMsg.toName)}: "${esc(staffMsg.body)}" <br><small>Waits for approval before anything is sent.</small></p>` : ''}
    </div>`;
  } else if (p.kind === 'status') {
    first = `<div class="card fade-in">
      <div class="label">${icon('rooms')} Room update</div>
      <div class="row" style="margin-bottom:8px">${p.room ? `<span class="badge" style="font-size:14px">Room ${esc(p.room)}</span>` : ''}<span class="badge clean">${esc(p.status === 'fixed' ? 'Fixed' : p.status)}</span>${lang}</div>
      <h3>${esc(p.title)}</h3>
      <p class="muted" style="margin:0">${p.status === 'fixed' ? 'Closes the open fault for this room.' : 'No job needed: the room board updates straight away.'}${r.note ? ' ' + esc(r.note) : ''}</p>
    </div>`;
  } else {
    first = `<div class="card fade-in"><div class="label">${icon('tickets')} The job</div><h3>Not sure yet</h3><p class="muted">Try a room number and what's wrong, like "toilet blocked room 7".</p></div>`;
  }
  const fd = r.drafts.find((d) => d.audience === 'front_desk');
  const second = `<div class="card fade-in">
    <div class="label">${icon('bell')} The front desk sees</div>
    <p style="margin:0">${fd ? esc(fd.body) : 'Nothing yet.'}</p>
  </div>`;
  const ex = pmsExplain(r.pms, 'your PMS');
  const third = `<div class="card fade-in">
    <div class="label">${icon('sync')} Your PMS</div>
    <div class="row" style="margin-bottom:6px"><h3 style="margin:0">${esc(ex.title)}</h3>${ex.badge ? `<span class="badge ${r.pms?.status === 'refused' ? 'refused' : 'dry'}">${ex.badge}</span>` : ''}</div>
    <p class="note ${ex.cls}" style="margin:0">${esc(ex.text)}</p>
  </div>`;
  return first + second + third;
}

document.getElementById('try-form').addEventListener('submit', (e) => {
  e.preventDefault();
  run(input.value);
});
chips.addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
  input.value = EXAMPLES[b.dataset.i][1];
  run(input.value);
});
// Show one straight away so the value is visible before anyone types.
input.value = EXAMPLES[1][1];
chips.children[1].classList.add('on');
run(input.value);
