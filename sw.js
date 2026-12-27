// Offline shell + push. VERSION and FILES are stamped by scripts/build-web.mjs.
const VERSION = '63cfe9bc4ead';
const FILES = ["./","fonts/cinzel.woff2","fonts/inter.woff2","fonts/michroma.woff2","fonts/syne.woff2","icons/apple-touch-icon.png","icons/favicon-32.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","js/app.js","js/bind.js","js/core.js","js/push.js","js/watch-template.js","js/watch.js","manifest.webmanifest","styles.css"];
const CACHE = `daily-flow-${VERSION}`;

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('daily-flow-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

// Page: network first, so updates arrive, but give up quickly on a bad signal. Everything else: cache first.
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  if (request.mode === 'navigate') {
    e.respondWith((async () => {
      const cached = await caches.match('./', { cacheName: CACHE });
      if (!cached) return fetch(request);
      const wait = new Promise((r) => { setTimeout(() => r(cached), 2500); });
      return Promise.race([fetch(request).then((r) => (r.ok ? r : cached)).catch(() => cached), wait]);
    })());
    return;
  }
  e.respondWith(caches.match(request, { cacheName: CACHE, ignoreSearch: true }).then((hit) => hit || fetch(request)));
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* still show something: Safari withdraws permission for silent pushes */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Daily Flow', {
    body: d.body || 'Open Daily Flow to see your day.', tag: d.id || 'daily-flow', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { task: d.task || null },
    actions: d.task ? [{ action: 'done', title: 'Complete' }, { action: 'snooze', title: 'Snooze 30m' }] : [], // iOS ignores these
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { task } = e.notification.data || {}, act = e.action || '';
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) { await open.focus().catch(() => {}); open.postMessage({ type: 'open', task, act }); return; }
    await self.clients.openWindow(task ? `./?task=${encodeURIComponent(task)}&do=${act}` : './');
  })());
});
