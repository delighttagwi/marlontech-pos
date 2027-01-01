const CACHE = 'marlontech-pos-shell-v3'
const APP_SHELL = ['/', '/icon.svg', '/manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(APP_SHELL)
    // The page names its script, and the script names the parts it loads later. Keep them all, so one visit is enough.
    const named = async (url) => (await (await fetch(url)).text()).match(/assets\/[\w.-]+\.(?:js|css)/g) ?? []
    const first = await named('/')
    const later = await Promise.all(first.filter((f) => f.endsWith('.js')).map((f) => named(`/${f}`)))
    await Promise.all([...new Set([...first, ...later.flat()])].map((f) => cache.add(`/${f}`).catch(() => {})))
  })())
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  // Only the app's own files. Shop data is stored by the app itself (src/lib/offline.ts).
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('.apk')) return
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone()
          void caches.open(CACHE).then((cache) => cache.put(event.request, copy))
        }
        return response
      })
      .catch(async () => {
        const cached = await caches.match(event.request)
        return cached || (event.request.mode === 'navigate' ? caches.match('/') : undefined)
      }),
  )
})
