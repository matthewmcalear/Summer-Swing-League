// Lets /ski open without signal. The page comes from the site whenever it answers,
// and from the last copy when it doesn't. Scripts and pictures never change under
// the same name, so the phone's copy is used first. Nothing private is kept here.

const KEEP = 'ski-page-1'
const MOST = 160

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

async function put(key, response) {
  const cache = await caches.open(KEEP)
  await cache.put(key, response)
  const keys = await cache.keys()
  // The oldest go first: they belong to earlier versions of the page.
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MOST)).map((k) => cache.delete(k)))
}

async function page() {
  const url = new URL('/ski', self.location).href
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(6000) })
    if (response.ok) {
      await put(url, response.clone())
      return response
    }
    throw new Error(String(response.status))
  } catch (error) {
    const kept = await caches.match(url, { cacheName: KEEP })
    if (kept) return kept
    throw error
  }
}

async function file(request) {
  const kept = await caches.match(request, { cacheName: KEEP })
  if (kept) return kept
  const response = await fetch(request)
  if (response.ok && response.type === 'basic') await put(request, response.clone())
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.mode === 'navigate') {
    if (url.pathname === '/ski') event.respondWith(page())
  } else if (url.pathname.startsWith('/_next/static/') || /^\/ski\/.+\.(webp|png)$/.test(url.pathname)) {
    event.respondWith(file(request))
  }
})
