// Keeps the page itself on the phone, so it opens on a mountain with no signal.
// public/ski-sw.js answers from what's kept here; the plan and forecast are kept
// separately (useSki.ts).

const KEEP = 'ski-page-1'

const here = (url: string) => {
  const { origin, pathname } = new URL(url, window.location.href)
  return origin === window.location.origin && (pathname.startsWith('/_next/static/') || pathname.startsWith('/ski/'))
}

/**
 * Keeps everything the page has loaded this visit, plus a part that isn't showing yet:
 * `more` loads it and names any pictures it needs.
 */
export async function keepForLater(more: () => Promise<string[]>): Promise<void> {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return
  try {
    await navigator.serviceWorker.register('/ski-sw.js', { scope: '/ski' })
    const pictures = await more()
    const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter(here)
    const cache = await caches.open(KEEP)
    const full = (url: string) => new URL(url, window.location.href).href
    await cache.add('/ski')
    await Promise.allSettled([...new Set([...loaded, ...pictures].map(full))].map(async (url) => (await cache.match(url)) || cache.add(url)))
  } catch {
    // without it the page still works wherever there's signal
  }
}
