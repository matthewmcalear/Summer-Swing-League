import { knownAt } from './known'
import type { Spot, Trip } from './model'
import { km } from './route'

// Pages with live pictures. The page links to them and never loads the pictures
// itself. A mountain it doesn't know can bring its own (`cams` on a Spot).

export interface Cam {
  name: string
  url: string
}

const ROADS: (Cam & { at: [lat: number, lon: number][] })[] = [
  { name: 'Alberta highways', url: 'https://511.alberta.ca/cctv', at: [[51.114, -114.02], [51.178, -115.571], [51.425, -116.177]] },
  { name: 'BC Highway 1', url: 'https://images.drivebc.ca/bchighwaycam/pub/html/www/385.html', at: [[51.298, -116.963], [51.396, -116.487]] },
]

const ROAD_KM = 30

/** The camera page for a mountain, if there is one. */
export const camFor = (spot: Spot): string | undefined => spot.cams ?? knownAt(spot)?.cams

/** Every camera page worth a look for a trip: its mountains in order, then the roads it drives. */
export function camsFor(trip: Trip): { mountains: Cam[]; roads: Cam[] } {
  const order = [...new Set([...trip.days.map((d) => d.spot), ...trip.spots.map((s) => s.id)])]
  const spots = order.flatMap((id) => trip.spots.filter((s) => s.id === id))
  const mountains = spots.flatMap((s): Cam[] => {
    const url = camFor(s)
    return url ? [{ name: s.name, url }] : []
  })
  const stops = [...trip.spots, ...trip.days.flatMap((d) => d.stops ?? [])]
  const roads = ROADS.filter((r) => stops.some((p) => r.at.some(([lat, lon]) => km(p, { lat, lon }) <= ROAD_KM)))
  return { mountains: mountains.filter((c, i) => mountains.findIndex((x) => x.url === c.url) === i), roads: roads.map(({ name, url }) => ({ name, url })) }
}
