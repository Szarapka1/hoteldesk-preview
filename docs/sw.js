// Service worker: receives what the phone's Share sheet sends to Turndown, and nothing else.
// It makes no network calls, caches no pages and sends nothing anywhere.
const SHARE = 'turndown-share-v19'; // pack 19 (the app's files are loaded with ?v=19)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return;
  event.respondWith((async () => {
    const f = await event.request.formData();
    const files = [];
    for (const file of f.getAll('files')) {
      const isText = file.type.startsWith('text/') || /\.txt$/i.test(file.name);
      files.push({ name: file.name, type: file.type, size: file.size, text: isText ? await file.text() : undefined });
    }
    const data = { title: f.get('title') || '', text: f.get('text') || '', url: f.get('url') || '', files };
    const c = await caches.open(SHARE);
    await c.put('/share-data', new Response(JSON.stringify(data)));
    return Response.redirect(new URL('share.html', url).href, 303);
  })());
});
