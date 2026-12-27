const cache = 'astroling-shell-v13'
const assets = [
  './', 'index.html', 'style.css', 'app.js', 'core.mjs',
  'manifest.webmanifest', 'icon.png?v=3', 'icon512.png?v=3',
  'apple-touch-icon.png?v=3', 'favicon.png?v=3'
]

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const store = await caches.open(cache)
    await store.addAll(assets.map(url => new Request(url, {cache: 'reload'})))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('astroling-shell-') && key !== cache) await caches.delete(key)
    }
    await clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method === 'GET' && new URL(request.url).origin === location.origin) {
    event.respondWith((async () => {
      const store = await caches.open(cache)
      const cached = await store.match(request)
      if (cached) return cached
      if (request.mode === 'navigate' && new URL(request.url).pathname === new URL(self.registration.scope).pathname) {
        return await store.match('./') || fetch(request)
      }
      return fetch(request)
    })())
  }
})
