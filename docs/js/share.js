// share.js (Turndown): lands here from the phone's Share sheet (via sw.js), or with ?text= for a plain link share.
import { shareToText } from '../core/share.js?v=18';
const view = document.getElementById('view');
(async () => {
  let data = null;
  try {
    const c = await caches.open('turndown-share-v1');
    const r = await c.match('/share-data');
    if (r) { data = await r.json(); await c.delete('/share-data'); }
  } catch { /* no cache access */ }
  if (!data) {
    const q = new URLSearchParams(location.search);
    data = { title: q.get('title') || '', text: q.get('text') || '', url: q.get('url') || '', files: [] };
  }
  const s = shareToText(data);
  if (!s.text && !s.attachments.length) {
    view.innerHTML = '<h1>Nothing to read</h1><p class="muted">Share a WhatsApp message or an exported chat to Turndown from the share list.</p><p><a class="btn" href="app.html">Open Turndown</a></p>';
    return;
  }
  try { sessionStorage.setItem('turndown-share', JSON.stringify({ text: s.text, attachments: s.attachments })); } catch { /* private mode */ }
  location.replace('app.html#new/import');
})();
