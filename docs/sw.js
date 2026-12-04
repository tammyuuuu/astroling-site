const cache = 'astroling-shell-v1';
self.oninstall = e => e.waitUntil(caches.open(cache).then(c => c.addAll(['./', 'index.html', 'style.css', 'app.js', 'core.mjs', 'manifest.webmanifest', 'icon.png', 'icon512.png'])));
self.onactivate = e => e.waitUntil((async () => {
  for (const key of await caches.keys())
    if (key.startsWith('astroling-shell-') && key !== cache) await caches.delete(key);
  await clients.claim()
})());
self.onfetch = e => {
  if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(caches.open(cache).then(async c => (await c.match(e.request)) || fetch(e.request)))
}
