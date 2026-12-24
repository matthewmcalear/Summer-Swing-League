import type { Spot, Trip } from './model'
import { km } from './route'

// Pages with live pictures. The page links to them and never loads the pictures
// itself. A mountain that isn't here can bring its own (`cams` on a Spot).

export interface Cam {
  name: string
  url: string
}

type Known = Cam & { at: [lat: number, lon: number][] }

const MOUNTAINS: Known[] = [
  { name: 'Kicking Horse', url: 'https://kickinghorseresort.com/conditions/mountain-cam/', at: [[51.298, -117.048]] },
  { name: 'Lake Louise', url: 'https://www.skilouise.com/mountain-cam', at: [[51.442, -116.162]] },
  { name: 'Fernie', url: 'https://skifernie.com/conditions/mountain-cam/', at: [[49.462, -115.087]] },
  { name: 'Tremblant', url: 'https://www.tremblant.ca/mountain-village/webcams', at: [[46.21, -74.585]] },
  { name: 'Val Gardena', url: 'https://www.valgardena.it/en/webcams/', at: [[46.556, 11.758], [46.574, 11.672]] },
  { name: 'Les Arcs', url: 'https://www.lesarcs.com/en/livecams', at: [[45.572, 6.829]] },
]

const ROADS: Known[] = [
  { name: 'Alberta highways', url: 'https://511.alberta.ca/cctv', at: [[51.114, -114.02], [51.178, -115.571], [51.425, -116.177]] },
  { name: 'BC Highway 1', url: 'https://images.drivebc.ca/bchighwaycam/pub/html/www/385.html', at: [[51.298, -116.963], [51.396, -116.487]] },
]

const MOUNTAIN_KM = 15
const ROAD_KM = 30

/** The camera page for a mountain, if there is one. */
export function camFor(spot: Spot): string | undefined {
  if (spot.cams) return spot.cams
  const by = (k: Known) => Math.min(...k.at.map(([lat, lon]) => km(spot, { lat, lon })))
  const [best] = [...MOUNTAINS].sort((a, b) => by(a) - by(b))
  return by(best) <= MOUNTAIN_KM ? best.url : undefined
}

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
