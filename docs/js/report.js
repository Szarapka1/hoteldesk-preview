// report.js: the backup staff page. No login, one big button, works with no WhatsApp at all.
// The report goes through the same engine as a group-chat message (source "web").
import * as store from './store.js?v=15';
import { ingest } from '../core/conversation.js?v=15';
import { monitor } from '../core/monitor.js?v=15';
import { logoMark } from './icons.js?v=15';

document.getElementById('logo')?.insertAdjacentHTML('afterbegin', logoMark);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let photo = null;
let voice = null;
const who = $('#who');
try { who.value = localStorage.getItem('turndown-name') || ''; } catch { /* ignore */ }
const showAtt = () => { $('#att').textContent = [photo && 'Photo: ' + photo.name, voice && `Voice note: ${voice.seconds} s`].filter(Boolean).join(' · '); };

$('#photo').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) { photo = { name: f.name.slice(0, 40) }; showAtt(); } });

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

$('#f').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = who.value.trim() || 'Someone (report link)';
  try { localStorage.setItem('turndown-name', who.value.trim()); } catch { /* ignore */ }
  const text = $('#msg').value.trim();
  if (!text && !photo && !voice) { $('#msg').focus(); return; }
  const S = store.load();
  const out = ingest(S, { id: 'web-' + Date.now().toString(36), hotelId: S.hotelId, chat: 'Staff report link', fromName: name, at: new Date(), text, photo, voice: text ? null : voice, source: 'web' });
  monitor(S, new Date());
  store.save();
  $('#f').hidden = true;
  $('#done').innerHTML = `<div class="card fade-in" style="border-color:var(--sage-2)"><div class="label">Sent</div><p style="margin:0 0 10px"><b>${esc(out.outcome || 'Got it.')}</b></p><p class="muted" style="margin:0">The manager's board has it. You can close this page.</p><button class="btn block" id="again" style="margin-top:12px">Report another</button></div>`;
  $('#again').onclick = () => location.reload();
});
