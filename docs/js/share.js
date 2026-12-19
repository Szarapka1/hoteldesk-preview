// share.js: lands here from the phone's Share sheet (via sw.js), or with ?text= for a plain link share.
import { shareToText } from '../core/share.js';
const view = document.getElementById('view');
(async () => {
  let data = null;
  try {
    const c = await caches.open('hd-share-v1');
    const r = await c.match('/share-data');
    if (r) { data = await r.json(); await c.delete('/share-data'); }
  } catch { /* no cache access */ }
  if (!data) {
    const q = new URLSearchParams(location.search);
    data = { title: q.get('title') || '', text: q.get('text') || '', url: q.get('url') || '', files: [] };
  }
  const s = shareToText(data);
  if (!s.text && !s.attachments.length) {
    view.innerHTML = '<h1>Nothing to read</h1><p class="muted">Share a WhatsApp message, a chat or a photo to HotelDesk from the share list.</p><p><a class="btn" href="app.html">Open HotelDesk</a></p>';
    return;
  }
  try { sessionStorage.setItem('hd-share', JSON.stringify({ text: s.text, attachments: s.attachments })); } catch { /* private mode */ }
  location.replace('app.html?role=manager#alongside');
})();
