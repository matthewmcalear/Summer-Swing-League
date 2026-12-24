import type { Point, Trip } from './model'

type Coords = Pick<Point, 'lat' | 'lon'>

/** Straight-line distance, close enough at the scale of one trip. */
export function km(a: Coords, b: Coords): number {
  const across = (a.lon - b.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)
  return 111.2 * Math.hypot(a.lat - b.lat, across)
}

/** Where a day goes, in order: its own stops, or just the place its forecast is for. */
export function dayStops(trip: Trip, date: string): Point[] {
  const day = trip.days.find((d) => d.date === date)
  if (!day) return []
  if (day.stops?.length) return day.stops
  const spot = trip.spots.find((s) => s.id === day.spot)
  return spot ? [{ name: spot.name, lat: spot.lat, lon: spot.lon }] : []
}

export interface Leg {
  date: string
  points: [number, number][]
  /** A real road; otherwise straight lines that only join the stops. */
  road: boolean
}

/** The line for each day. A day without its own stops is joined to where the day before ended. */
export function legs(trip: Trip): Leg[] {
  let last: Point | undefined
  return trip.days.flatMap((d): Leg[] => {
    const stops = dayStops(trip, d.date)
    if (d.path?.length) {
      last = stops.at(-1) ?? last
      return [{ date: d.date, points: d.path, road: true }]
    }
    const joined = !d.stops && last && stops[0] && !near(last, stops[0], 0.06) ? [last, ...stops] : stops
    last = stops.at(-1) ?? last
    return joined.length > 1 ? [{ date: d.date, points: joined.map((p): [number, number] => [p.lat, p.lon]), road: false }] : []
  })
}

const near = (a: Point, b: Point, by = 0.02) => Math.abs(a.lat - b.lat) < by && Math.abs(a.lon - b.lon) < by * 1.5

/** Every place on the trip once, with the days that go there. */
export function places(trip: Trip): (Point & { dates: string[] })[] {
  const out: (Point & { dates: string[] })[] = []
  const add = (p: Point, date?: string) => {
    let at = out.find((o) => o.name === p.name || near(o, p))
    if (!at) out.push((at = { name: p.name, lat: p.lat, lon: p.lon, dates: [] }))
    if (date && !at.dates.includes(date)) at.dates.push(date)
  }
  for (const d of trip.days) for (const p of dayStops(trip, d.date)) add(p, d.date)
  if (!trip.days.length) for (const s of trip.spots) add(s)
  return out
}
