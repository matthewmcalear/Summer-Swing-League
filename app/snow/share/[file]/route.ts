import { findTrip } from '@/lib/snow/config'
import { shareImage } from '@/lib/snow/share-image'
import { readView } from '@/lib/snow/store'

// The picture for the Share button and the link preview: /snow/share/rockies.png.
// The page adds ?v=, which changes with each run, so a copy can be kept for good.

const made = new Map<string, { at: string; png: Promise<ArrayBuffer> }>()

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  const trip = findTrip(file.replace(/\.png$/, ''))
  const view = trip && file.endsWith('.png') ? await readView(trip.id) : null
  if (!trip || !view) return new Response('Not found', { status: 404 })
  let kept = made.get(trip.id)
  if (kept?.at !== view.madeAt) {
    const png = shareImage(trip, view)
    png.catch(() => made.delete(trip.id))
    made.set(trip.id, (kept = { at: view.madeAt, png }))
  }
  return new Response(await kept.png, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400', 'x-robots-tag': 'noindex' } })
}
