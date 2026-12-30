import { GRID, gridPoints, trips, type DepthTrip, type SnowTrip, type SnowpackTrip } from './config'
import { depthSoFar, gridNormal, pastDepth, pastSnowfall, pastSnowpack } from './history'
import { dailySnow, learnedDepth, mapCell, projectDepth, projectSnowpack, refitFactor, totalSnow, typical, type Cell, type Point, type Range } from './math'
import { SEASON_DAYS, addDays, dayIndex, indexDate, localNow, winterOf } from './season'
import { fetchDepth, fetchForecasts, fetchSnowpack } from './sources'

// Builds everything the page shows. Runs twice a day (see run.ts) and
// the result is saved, so opening the page never calls a weather service.

/** cm of snowfall in the models per mm of water. */
const CM_PER_MM = 0.7

export interface NewSnow {
  /** One entry per forecast day, from today. */
  days: ({ date: string; max: number | null; min: number | null } & Range)[]
  /** Next two weeks. */
  soon: Range | null
  /** The trip's days, once the forecast reaches them all. */
  trip: Range | null
}

export interface Line {
  /** Year this winter began. */
  winter: number
  today: number
  /** What the station measured, one value per day from October 1. */
  measured: (number | null)[]
  typical: number[]
  projection: Point[]
}

export interface AreaView {
  id: string
  reading: number
  readingAt: string
  /** Today's reading, and the projection for the trip, as % of a typical winter. */
  percent: number
  tripPercent: number
  resorts: Record<string, NewSnow>
  line: Line
}

/** What was predicted, against what the station went on to measure. */
export interface Score {
  place: string
  made: string
  for: string
  unit: 'mm' | 'cm'
  /** Change since the day it was made. */
  predicted: Range
  measured: number
}

interface ViewBase {
  id: string
  madeAt: string
  scores: Score[]
}
export interface SnowpackView extends ViewBase {
  kind: 'snowpack'
  areas: AreaView[]
}
export interface DepthView extends ViewBase {
  kind: 'depth'
  reading: number
  readingAt: string
  percent: number
  trip: Range
  tripPercent: number
  snow: NewSnow
  line: Line
  map: Cell[]
  /** When the map was made, if that was an earlier run. */
  mapAt?: string
}
export type TripView = SnowpackView | DepthView

/** The small part of each run that's kept, to score it and learn from it later. */
export interface Saved {
  trip: string
  made: string
  places: Record<string, { base: number; ahead: Range[]; water?: number }>
}

const round = (n: number, digits = 1) => Number(n.toFixed(digits))
const roundRange = (r: Range, digits = 1): Range => ({ lo: round(r.lo, digits), mid: round(r.mid, digits), hi: round(r.hi, digits) })
const roundPoints = (p: Point[]) => p.map((x) => ({ i: x.i, ...roundRange(x) }))

const seasonList = (daily: Record<string, number>, winter: number, today: number) => {
  const out: (number | null)[] = Array(today + 1).fill(null)
  for (const [date, v] of Object.entries(daily)) {
    const i = dayIndex(date)
    if (i >= 0 && i <= today && winterOf(date) === winter) out[i] = v
  }
  return out
}

function tripDays(trip: SnowTrip) {
  const from = dayIndex(trip.start)
  return Array.from({ length: dayIndex(trip.end) - from + 1 }, (_, k) => from + k)
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

/** The projection (or the measurements, once they exist) over the trip's days. */
function overTrip(trip: SnowTrip, line: Line): Range | null {
  const days = tripDays(trip).flatMap((i): Range[] => {
    const p = line.projection.find((x) => x.i === i)
    const m = line.measured[i]
    return p ? [p] : m != null ? [{ lo: m, mid: m, hi: m }] : []
  })
  return days.length ? { lo: mean(days.map((d) => d.lo)), mid: mean(days.map((d) => d.mid)), hi: mean(days.map((d) => d.hi)) } : null
}

function newSnow(trip: SnowTrip, forecast: Awaited<ReturnType<typeof fetchForecasts>>[number], date: string, factor: number): NewSnow {
  const days: NewSnow['days'] = []
  for (let d = 0; d < 16; d++) {
    const r = dailySnow(forecast.members, d, factor)
    if (!r) break
    const t = (v: number | null | undefined) => (v == null ? null : round(v, 0))
    days.push({ date: addDays(date, d), ...roundRange(r), max: t(forecast.max[d]), min: t(forecast.min[d]) })
  }
  const total = (from: number, to: number) => {
    const r = totalSnow(forecast.members, from, to, factor)
    return r && roundRange(r)
  }
  const today = dayIndex(date)
  const from = Math.max(0, dayIndex(trip.start) - today)
  const to = dayIndex(trip.end) - today
  return { days, soon: total(0, 13), trip: to >= from && to < days.length ? total(from, to) : null }
}

/** Scores earlier runs 3, 7 and 14 days on, newest first. */
export function scoreRuns(saved: Saved[], place: string, name: string, unit: Score['unit'], measured: (number | null)[], today: number): Score[] {
  const out: Score[] = []
  for (const lead of [3, 7, 14]) {
    for (const run of saved) {
      const p = run.places[place]
      const target = dayIndex(run.made) + lead
      const found = measured[target]
      // Only days that are over: today's reading is still moving.
      if (!p?.ahead[lead] || target >= today || found == null) continue
      const a = p.ahead[lead]
      out.push({ place: name, made: run.made, for: addDays(run.made, lead), unit, predicted: { lo: a.lo - p.base, mid: a.mid - p.base, hi: a.hi - p.base }, measured: found - p.base })
    }
  }
  return out.sort((a, b) => b.for.localeCompare(a.for) || b.made.localeCompare(a.made)).slice(0, 12)
}

/** One run per day, oldest first: enough to learn from without counting a day twice. */
const onePerDay = (saved: Saved[]) => [...new Map(saved.map((s) => [s.made, s])).values()].sort((a, b) => a.made.localeCompare(b.made))

async function buildSnowpack(trip: SnowpackTrip, now: Date, saved: Saved[]): Promise<{ view: SnowpackView; save: Saved }> {
  const { date, gone } = localNow(now, trip.timezone)
  const today = dayIndex(date)
  const places = trip.areas.flatMap((a) => [a.station, ...a.resorts])
  const [readings, forecasts] = await Promise.all([fetchSnowpack(trip.areas.map((a) => a.station.code)), fetchForecasts(places, date, trip.timezone, true)])
  const save: Saved = { trip: trip.id, made: date, places: {} }
  const scores: Score[] = []

  const areas = trip.areas.map((area): AreaView => {
    const { daily, latest } = readings[area.station.code]
    const measured = seasonList(daily, winterOf(date), today)
    const past = pastSnowpack(area.station.id)
    const normal = typical(past)
    const { members } = forecasts[places.indexOf(area.station)]

    // Three full days after each saved run: water the models gave against water gained.
    const seen = onePerDay(saved)
      .filter((_, k) => k % 3 === 0)
      .flatMap((s) => {
        const p = s.places[area.id]
        const i = dayIndex(s.made) + 3
        return p?.water != null && i < today && measured[i] != null ? [{ water: p.water, gained: measured[i]! - p.base }] : []
      })
    const factor = refitFactor(area.station.factor, seen)
    const projection = projectSnowpack({ today, reading: latest.value, gone, members, factor: factor / CM_PER_MM, past, end: dayIndex(trip.chartEnd) })
    const line: Line = { winter: winterOf(date), today, measured, typical: normal.map((v) => round(v)), projection: roundPoints(projection) }
    const during = overTrip(trip, line)
    const usual = mean(tripDays(trip).map((i) => normal[i]))

    const water = totalSnow(members, 0, 3, 1 / CM_PER_MM)
    save.places[area.id] = { base: latest.value, ahead: projection.slice(0, 15).map((p) => roundRange(p)), ...(water && { water: round(water.mid) }) }
    scores.push(...scoreRuns(saved, area.id, area.name, 'mm', measured, today))
    return {
      id: area.id,
      reading: latest.value,
      readingAt: latest.at,
      percent: round((latest.value / normal[dayIndex(latest.at.slice(0, 10))]) * 100, 0),
      tripPercent: during ? round((during.mid / usual) * 100, 0) : NaN,
      resorts: Object.fromEntries(area.resorts.map((r) => [r.id, newSnow(trip, forecasts[places.indexOf(r)], date, r.factor / CM_PER_MM)])),
      line,
    }
  })
  scores.sort((a, b) => b.for.localeCompare(a.for) || b.made.localeCompare(a.made))
  return { view: { id: trip.id, kind: 'snowpack', madeAt: now.toISOString(), areas, scores: scores.slice(0, 12) }, save }
}

/** This winter's station readings so far, kept between runs so each only asks for the last few days. */
export interface Memory {
  read(key: string): Promise<Record<string, number> | null>
  write(key: string, value: Record<string, number>): Promise<void>
}

async function buildDepth(trip: DepthTrip, now: Date, saved: Saved[], memory: Memory, before: DepthView | null): Promise<{ view: DepthView; save: Saved }> {
  const { date, gone } = localNow(now, trip.timezone)
  const today = dayIndex(date)
  const winter = winterOf(date)
  const end = dayIndex(trip.chartEnd)

  const key = `depth:${trip.station.id}:${winter}`
  const known = { ...depthSoFar(trip.station.id), ...(await memory.read(key)) }
  const lastKnown = Object.keys(known).filter((d) => winterOf(d) === winter && d <= date).sort().pop() ?? `${winter}-10-01`
  const [fresh, [town, station], grid] = await Promise.all([
    // The last days again too: the newest saved day was only partly over.
    fetchDepth(trip.station.code, addDays(lastKnown, -2), addDays(date, 1)),
    fetchForecasts([trip.town, trip.station], date, trip.timezone, true),
    before ? null : fetchForecasts(gridPoints(), date, trip.timezone, false),
  ])
  const daily = { ...known, ...fresh.daily }
  await memory.write(key, daily)

  const measured = seasonList(daily, winter, today)
  const normal = typical(pastDepth(trip.station.id))
  const misses = onePerDay(saved).flatMap((s) => {
    const p = s.places[trip.station.id]
    const i = dayIndex(s.made) + 5
    return p?.ahead[5] && i < today && measured[i] != null ? [measured[i]! - p.ahead[5].mid] : []
  })
  const projection = projectDepth({
    today,
    depths: [...measured.slice(0, today), fresh.latest.value],
    reading: fresh.latest.value,
    gone,
    members: station.members,
    past: pastSnowfall(trip.station.id),
    end,
    learned: learnedDepth(misses),
  })
  const line: Line = { winter, today, measured, typical: normal.map((v) => round(v)), projection: roundPoints(projection) }
  const during = overTrip(trip, line) ?? projection[projection.length - 1]
  const usual = mean(tripDays(trip).map((i) => normal[i]))

  return {
    view: {
      id: trip.id,
      kind: 'depth',
      madeAt: now.toISOString(),
      reading: round(fresh.latest.value, 0),
      readingAt: fresh.latest.at,
      percent: round((fresh.latest.value / normal[dayIndex(fresh.latest.at.slice(0, 10))]) * 100, 0),
      trip: roundRange(during, 0),
      tripPercent: round((during.mid / usual) * 100, 0),
      snow: newSnow(trip, town, date, trip.factor),
      line,
      ...(before && { mapAt: before.mapAt ?? before.madeAt }),
      map:
        before?.map ??
        grid!.map((g, k) => {
          const c = mapCell(g.members, gridNormal[k], today, dayIndex(trip.end), trip.factor)
          return { soon: round(c.soon), total: round(c.total), normal: c.normal === null ? null : round(c.normal, 0) }
        }),
      scores: scoreRuns(saved, trip.station.id, trip.name, 'cm', measured, today),
    },
    save: { trip: trip.id, made: date, places: { [trip.station.id]: { base: fresh.latest.value, ahead: projection.slice(0, 15).map((p) => roundRange(p)) } } },
  }
}

export type Built = { view: TripView; save: Saved }

/**
 * Builds one trip. Once its chart is over there's nothing left to forecast.
 * With `before`, its map is kept: that's most of what a run asks the forecast service for.
 */
export async function buildTrip(trip: SnowTrip, now: Date, saved: Saved[], memory: Memory, before: TripView | null = null): Promise<Built | null> {
  const { date } = localNow(now, trip.timezone)
  if (date > trip.end || dayIndex(date) < 0 || dayIndex(date) >= SEASON_DAYS) return null
  return trip.kind === 'snowpack' ? buildSnowpack(trip, now, saved) : buildDepth(trip, now, saved, memory, before?.kind === 'depth' ? before : null)
}

export { GRID, indexDate, trips }
