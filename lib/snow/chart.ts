import borders from '@/data/snow/borders.json'
import { GRID, gridPoints, type SnowTrip } from './config'
import type { Cell } from './math'
import type { Line, TripView } from './job'
import { dayIndex, indexDate } from './season'

// Shapes shared by the page and the share picture. Everything is in percent of the
// drawing (0 to 100 each way), so text can sit on top as ordinary HTML.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const shortDate = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}`
export const weekday = (date: string) => new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
/** "Dec 27 to Jan 3", or "Jan 23 to 30" inside one month. */
export const dateSpan = (a: string, b: string) => `${shortDate(a)} to ${a.slice(0, 7) === b.slice(0, 7) ? Number(b.slice(8)) : shortDate(b)}`

const f = (n: number) => n.toFixed(2)
const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('')

const FIRST = 31 // November 1: there's little to see before it

export function niceMax(v: number) {
  const step = [5, 10, 20, 25, 50, 100, 150, 200, 250, 500].find((s) => v / s <= 4) ?? 1000
  return { max: Math.ceil(v / step) * step, step }
}

export function lineShapes(line: Line, trip: SnowTrip) {
  const end = dayIndex(trip.chartEnd)
  const x = (i: number) => ((i - FIRST) / (end - FIRST)) * 100
  const days = Array.from({ length: end - FIRST + 1 }, (_, k) => FIRST + k)
  const measured = days.flatMap((i): [number, number][] => (i <= line.today && line.measured[i] != null ? [[i, line.measured[i]!]] : []))
  const { max, step } = niceMax(Math.max(...measured.map(([, v]) => v), ...days.map((i) => line.typical[i]), ...line.projection.map((p) => p.hi)))
  const y = (v: number) => 100 - (v / max) * 100
  const at = (pts: [number, number][]) => path(pts.map(([i, v]) => [x(i), y(v)]))
  // The measured line ends where the projection starts.
  const now = line.projection[0]
  const joined = now ? [...measured.filter(([i]) => i < now.i), [now.i, now.mid] as [number, number]] : measured
  return {
    first: FIRST,
    end,
    x,
    y,
    measured: at(joined),
    typical: at(days.map((i) => [i, line.typical[i]])),
    projection: at(line.projection.map((p) => [p.i, p.mid])),
    band: line.projection.length > 1 ? `${at(line.projection.map((p) => [p.i, p.hi]))}${at([...line.projection].reverse().map((p) => [p.i, p.lo])).replace('M', 'L')}Z` : '',
    now: now ? { x: x(now.i), y: y(now.mid) } : null,
    trip: { x: Math.max(0, x(dayIndex(trip.start) - 0.5)), end: Math.min(100, x(dayIndex(trip.end) + 0.5)) },
    yTicks: Array.from({ length: Math.round(max / step) + 1 }, (_, k) => ({ label: String(k * step), y: y(k * step) })),
    xTicks: days.filter((i) => indexDate(i, line.winter).endsWith('-01')).map((i) => ({ label: MONTHS[Number(indexDate(i, line.winter).slice(5, 7)) - 1], x: x(i) })),
  }
}

// ── Map ──────────────────────────────────────────────────────────────────────

export type Layer = 'soon' | 'total' | 'normal'
export const LAYERS: { id: Layer; label: string; unit: string }[] = [
  { id: 'soon', label: 'Next 2 weeks', unit: 'cm' },
  { id: 'total', label: 'Total by trip end', unit: 'cm' },
  { id: 'normal', label: '% of normal', unit: '%' },
]

/** Lower edge of each colour step. Snow goes light to dark; % of normal has gray in the middle. */
export function mapSteps(cells: Cell[], layer: Layer): number[] {
  if (layer === 'normal') return [0, 60, 85, 115, 140, 170]
  const top = Math.max(...cells.map((c) => c[layer] ?? 0))
  const step = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100].find((s) => top / s <= 6) ?? 150
  return [0, 1, 2, 3, 4, 5].map((k) => k * step)
}
export const stepOf = (value: number, steps: number[]) => steps.findLastIndex((s) => value >= s)

const half = GRID.step / 2
const west = GRID.west - half
const east = GRID.east + half
const south = GRID.south - half
const north = GRID.north + half
export const mapX = (lon: number) => ((lon - west) / (east - west)) * 100
export const mapY = (lat: number) => ((north - lat) / (north - south)) * 100
/** Width over height, with the map true to shape at its middle. */
export const MAP_ASPECT = ((east - west) * Math.cos((((north + south) / 2) * Math.PI) / 180)) / (north - south)
export const mapCells = gridPoints().map((p) => ({ ...p, x: mapX(p.lon - half), y: mapY(p.lat + half), w: (GRID.step / (east - west)) * 100, h: (GRID.step / (north - south)) * 100 }))
export const borderPaths = (borders as [number, number][][]).map((l) => path(l.map(([lon, lat]) => [mapX(lon), mapY(lat)])))

// ── Words ────────────────────────────────────────────────────────────────────

const cm = (v: number) => (v < 1 ? 'hardly any' : `${Math.round(v)} cm of`)

/** A short, casual message to send with the picture. */
export function shareText(trip: SnowTrip, view: TripView): string {
  if (view.kind === 'snowpack' && trip.kind === 'snowpack') {
    const packs = view.areas.map((a) => `${trip.areas.find((x) => x.id === a.id)?.name} ${a.tripPercent}%`)
    const totals = trip.areas.flatMap((a) => a.resorts.map((r) => ({ name: r.name, soon: view.areas.find((v) => v.id === a.id)?.resorts[r.id]?.soon?.mid ?? 0 })))
    const best = totals.sort((a, b) => b.soon - a.soon)[0]
    return `Rockies snow check. Snowpack for the trip vs normal: ${packs.join(', ')}. Most new snow in the next 2 weeks: ${best.name}, ${best.soon < 1 ? 'hardly any' : `about ${Math.round(best.soon)} cm`}.`
  }
  if (view.kind === 'depth') {
    return `${trip.name} snow check. ${view.reading} cm on the ground now, ${view.percent}% of normal. Looks like about ${view.trip.mid} cm for the trip, and ${cm(view.snow.soon?.mid ?? 0)} new snow in the next 2 weeks.`
  }
  return trip.title
}
