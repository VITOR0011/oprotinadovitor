// Mantém o Rotinas disponível offline e recebe cliques nas notificações.
// Os dados em si ficam no IndexedDB (veja js/db.js); a API nunca passa por aqui.
const CACHE = 'rotinas-v7';
const SHELL = ['/', '/index.html', '/styles.css', '/manifest.webmanifest', '/icon.svg', '/fonts/bricolage.woff2'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Navegações sempre tentam a rede primeiro: evita servir uma página inicial antiga
  // que possa ter sido armazenada com cabeçalhos incorretos. O cache é fallback offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        try {
          const res = await fetch(req, { cache: 'no-store' });
          const type = res.headers.get('content-type') || '';
          const disposition = res.headers.get('content-disposition') || '';
          if (res.ok && type.includes('text/html') && !disposition.toLowerCase().includes('attachment')) {
            await cache.put('/index.html', res.clone());
          }
          return res;
        } catch {
          return (await cache.match('/index.html')) || Response.error();
        }
      }),
    );
    return;
  }

  // Arquivos do site: rede primeiro (sempre a versão mais nova); o cache só vale offline.
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      try {
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      } catch {
        const cached = await cache.match(req, { ignoreSearch: true });
        return cached || Response.error();
      }
    }),
  );
});


self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || '' }; }
  event.waitUntil(self.registration.showNotification(payload.title || 'Rotinas', {
    body: payload.body || 'Você tem um lembrete.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: payload.tag || undefined,
    renotify: !!payload.alarm,
    requireInteraction: !!payload.alarm,
    vibrate: payload.alarm ? [400, 150, 400, 150, 800] : [120, 60, 120],
    data: { url: payload.url || '/#/inicio' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/#/inicio';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(url);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(new URL(url, self.location.origin).href);
  })());
});
