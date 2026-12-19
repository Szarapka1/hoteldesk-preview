// report.js: the no-login staff page. One big button. Works with no WhatsApp at all.
import * as store from './store.js';
import { handleMessage } from './agent.js';
import { esc } from './render.js';

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
const $ = (s) => document.querySelector(s);
const attach = [];
const who = $('#who');
try { who.value = localStorage.getItem('hd-name') || ''; } catch { /* ignore */ }
const showAtt = () => { $('#att').textContent = attach.length ? 'Attached: ' + attach.join(', ') : ''; };

$('#photo').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) { attach.push('photo ' + f.name.slice(0, 24)); showAtt(); } });

let rec = null; let chunks = [];
$('#rec').addEventListener('click', async () => {
  const btn = $('#rec');
  if (rec) { rec.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    rec = new MediaRecorder(stream); chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); attach.push('voice note ' + Math.max(1, Math.round(chunks.reduce((n, c) => n + c.size, 0) / 4000)) + 's'); rec = null; btn.textContent = 'Record a voice note'; showAtt(); };
    rec.start(); btn.textContent = 'Stop recording';
  } catch { $('#att').textContent = 'The microphone is not available. Write it instead.'; }
});

$('#f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = who.value.trim();
  try { localStorage.setItem('hd-name', name); } catch { /* ignore */ }
  let text = $('#msg').value.trim();
  if (!text && !attach.length) { $('#msg').focus(); return; }
  if (!text) text = 'Voice or photo report to check';
  const W = await store.load();
  const out = await handleMessage(W, name ? `${text}` : text, { from: null, at: new Date(), source: 'web', attachments: [...attach] });
  if (out.ticket && name) out.ticket.events.push({ at: new Date().toISOString(), type: 'note', by: null, note: 'Reported by ' + name });
  store.save();
  $('#f').hidden = true;
  const r = out.ticket ? `${esc(out.ticket.title)}. ${out.pick?.reason ? '' : ''}` : out.closed ? `Closed: ${esc(out.closed.title)}.` : out.parsed.kind === 'status' ? `Room update noted: ${esc(out.parsed.title)}.` : 'Got it. A manager will look.';
  $('#done').innerHTML = `<div class="card fade-in" style="border-color:var(--teal)"><div class="label">Sent</div><p style="margin:0 0 10px"><b>${r}</b></p><p class="muted" style="margin:0">The board has it. You can close this page.</p><button class="btn block" id="again" style="margin-top:12px">Report another</button></div>`;
  $('#again').onclick = () => location.reload();
});
