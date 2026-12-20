// share.js (Turndown): lands here from the phone's Share sheet (via sw.js), or with ?text= for a plain link share.
import { shareToText } from '../core/share.js?v=24';
const view = document.getElementById('view');
(async () => {
  let data = null;
  try {
    // pack 23's name first; the older names in case a share arrived through a previous service worker
    for (const name of ['turndown-share-v24', 'turndown-share-v23', 'turndown-share-v22', 'turndown-share-v21', 'turndown-share-v20', 'turndown-share-v19', 'turndown-share-v1']) {
      const c = await caches.open(name);
      const r = await c.match('/share-data');
      if (r) { data = await r.json(); await c.delete('/share-data'); break; }
    }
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
