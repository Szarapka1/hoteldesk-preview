// report.js: the backup staff page. No login, one big button, works with no WhatsApp at all.
//   report.html?h=<token>: a real hotel's link (Settings > Chat connection, the hotel QR). The report goes to the
//     hotel's inbox through its anonymous door report_issue(token, name, text, photo_path); the inbox processor reads
//     it like a chat message. "Sent to the manager" is said only after the server accepted it. A photo goes with it
//     only when the server gives it a place (report_photo_slot) and the upload works; otherwise the page says the
//     photo was not attached.
//   report.html (no token): the demo hotel's page. The report goes into the demo record in THIS browser (labelled).
import * as store from './store.js?v=22';
import { ingest } from '../core/conversation.js?v=22';
import { monitor } from '../core/monitor.js?v=22';
import { logoMark } from './icons.js?v=22';
import { readPhoto, photoBlob } from './photo.js?v=22';
import { loadConfig, anonRpc, uploadPhoto } from './hotel.js?v=22';

document.getElementById('logo')?.insertAdjacentHTML('afterbegin', logoMark);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const token = new URLSearchParams(location.search).get('h');
const real = !!token;
let photo = null;
let voice = null;
const who = $('#who');
try { who.value = localStorage.getItem('turndown-name') || ''; } catch { /* ignore */ }
const showAtt = () => { $('#att').textContent = [photo && 'Photo: ' + photo.name, voice && `Voice note: ${voice.seconds} s`].filter(Boolean).join(' · '); };
const showErr = (t) => { const e = $('#err'); e.hidden = !t; e.textContent = t || ''; };

if (real) {
  $('#mode-note').className = 'muted small';
  $('#mode-note').textContent = 'Your report goes straight to your manager\'s board. Do not write anything private about guests.';
  $('#go').textContent = 'Send to the manager';
  $('#rec').hidden = true; // a voice note cannot be sent through the link: write it instead
  $('#foot').textContent = 'Photos are attached as evidence for a person to look at. Voice notes cannot be sent through this link: write it in words.';
}

$('#photo').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try { photo = await readPhoto(f); showAtt(); } catch (err) { photo = null; $('#att').textContent = err.message; }
});

let rec = null; let chunks = []; let started = 0;
$('#rec').addEventListener('click', async () => {
  const btn = $('#rec');
  if (rec) { rec.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    rec = new MediaRecorder(stream); chunks = []; started = Date.now();
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); voice = { seconds: Math.max(1, Math.round((Date.now() - started) / 1000)) }; rec = null; btn.textContent = 'Record a voice note'; showAtt(); };
    rec.start(); btn.textContent = 'Stop recording';
  } catch { $('#att').textContent = 'The microphone is not available. Write it instead.'; }
});

function finished(html) {
  $('#f').hidden = true;
  $('#done').innerHTML = html;
  $('#again').onclick = () => location.reload();
}

// The demo: the report lands in the demo record of this browser.
function saveDemo(name, text) {
  const S = store.load();
  const out = ingest(S, { id: 'web-' + Date.now().toString(36), hotelId: S.hotelId, chat: 'Staff report link', fromName: name, at: new Date(), text, photo, voice: text ? null : voice, source: 'web' });
  monitor(S, new Date());
  store.save();
  finished(`<div class="card fade-in" style="border-color:var(--sage-2)"><div class="label">Saved (demo)</div><p style="margin:0 0 10px"><b>${esc(out.outcome || 'Got it.')}</b></p><p class="muted" style="margin:0">Demo: it is on the demo hotel's board in this browser only. It reaches nobody.</p><button class="btn block" id="again" style="margin-top:12px">Report another</button></div>`);
}

const WORDS = { 'unknown report link': 'This report link is not valid any more. Ask your manager for the new one.', 'too many reports, wait a few minutes': 'Many reports were sent from this link just now. Wait a few minutes and try again.', 'write what is wrong or add a photo': 'Write what is wrong (and which room).' };
async function sendReal(name, text) {
  const go = $('#go');
  go.disabled = true; go.setAttribute('aria-busy', 'true'); go.textContent = 'Sending…';
  let photoNote = '';
  try {
    const deps = { fetch: (...a) => window.fetch(...a), config: await loadConfig() };
    let path = null;
    if (photo) {
      try {
        const slot = await anonRpc('report_photo_slot', { token }, deps);
        await uploadPhoto(slot, photoBlob(photo), deps, { anon: true });
        path = slot;
      } catch (e) {
        if (!text) throw new Error('The photo could not be sent through this link. Write what is wrong (and which room) and send again.');
        photoNote = 'The photo could not be attached (the link does not take photos right now), so only your words were sent. Show the photo to your manager or post it in the staff chat.';
      }
    }
    await anonRpc('report_issue', { token, sender_name: name, body: text, photo_path: path }, deps);
    finished(`<div class="card fade-in" style="border-color:var(--sage-2)"><div class="label">Sent to the manager</div><p style="margin:0 0 10px">Your report is in your hotel's inbox${path ? ', with the photo' : ''}. It shows on the manager's board as soon as it is read.</p>${photoNote ? `<p class="note warn" style="margin:0 0 10px">${esc(photoNote)}</p>` : ''}<button class="btn block" id="again" style="margin-top:12px">Report another</button></div>`);
  } catch (e) {
    showErr(e.kind === 'network' ? 'Not sent: no connection. Check the phone\'s internet and press Send again.' : `Not sent: ${WORDS[e.message] || e.message}`);
    go.disabled = false; go.removeAttribute('aria-busy'); go.textContent = 'Send to the manager';
  }
}

$('#f').addEventListener('submit', (e) => {
  e.preventDefault();
  showErr('');
  const name = who.value.trim() || 'Someone (report link)';
  try { localStorage.setItem('turndown-name', who.value.trim()); } catch { /* ignore */ }
  const text = $('#msg').value.trim();
  if (!text && !photo && !(voice && !real)) { $('#att').textContent = 'Write what is wrong (and which room), or add a photo.'; $('#msg').focus(); return; }
  if (real) sendReal(name, text); else saveDemo(name, text);
});
