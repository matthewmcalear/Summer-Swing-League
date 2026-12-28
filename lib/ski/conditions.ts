// Weather and snow for every place on /ski, gathered in one go: every three hours on
// the server (see refresh.ts), so the page opens with fresh numbers on any phone.

import type { Spot, Trip } from './model'
import { fetchPast, fetchRuns, fetchSoFar, mountains, winterNow, type Runs, type Winters } from './season'
import { fetchForecasts, spotKey, type Ask, type DayWeather } from './weather'

export interface Weather {
  places: Record<string, DayWeather[]>
  at: number
}

/** What the snow charts are drawn from, by place (spotKey). */
export interface SeasonData {
  /** Finished winters, and the last one they include. */
  past: Record<string, { upTo: number; winters: Winters }>
  soFar: Record<string, { today: string; at: number; snow: number[] }>
  runs: Record<string, Runs & { at: number }>
}

export const NO_SEASON: SeasonData = { past: {}, soFar: {}, runs: {} }

/** One saved copy of everything. */
export interface Conditions {
  at: number
  weather: Weather | null
  season: SeasonData
}

export const uniqueSpots = (spots: Spot[]) => [...new Map(spots.map((s) => [spotKey(s), s])).values()]

const newest = <T extends { at: number }>(a: Record<string, T>, b: Record<string, T>): Record<string, T> => {
  const out = { ...a }
  for (const [key, value] of Object.entries(b)) if (!out[key] || value.at > out[key].at) out[key] = value
  return out
}

/** Two copies as one, keeping the newer numbers for each place. */
export function mergeSeason(a: SeasonData, b: SeasonData): SeasonData {
  const past = { ...a.past }
  for (const [key, value] of Object.entries(b.past)) if (!past[key] || value.upTo > past[key].upTo) past[key] = value
  return { past, soFar: newest(a.soFar, b.soFar), runs: newest(a.runs, b.runs) }
}

export function mergeWeather(a: Weather | null, b: Weather | null): Weather | null {
  if (!a || !b) return a ?? b
  const [older, newer] = a.at <= b.at ? [a, b] : [b, a]
  return { at: newer.at, places: { ...older.places, ...newer.places } }
}

const only = <T>(all: Record<string, T>, keys: Set<string>) => Object.fromEntries(Object.entries(all).filter(([k]) => keys.has(k)))
const each = <T, U>(all: Record<string, T>, as: (x: T) => U) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, as(v)]))

/**
 * Asks for everything the trips need. Each part stands alone: what can't be had
 * now stays as it was in `before`, and is named in `failed`.
 */
export async function gather(trips: Trip[], before: Conditions | null, today: string, at: number, ask: Ask): Promise<{ conditions: Conditions; failed: string[] }> {
  const spots = uniqueSpots(trips.flatMap((t) => t.spots))
  const hills = uniqueSpots(trips.flatMap(mountains))
  const winter = winterNow(today)
  const failed: string[] = []
  const attempt = async <T>(name: string, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await work()
    } catch (err) {
      failed.push(`${name} (${err instanceof Error ? err.message : err})`)
      return null
    }
  }

  let weather = before?.weather ?? null
  // Only for places still on a trip.
  const wanted = new Set(hills.map(spotKey))
  const kept = before?.season ?? NO_SEASON
  let season: SeasonData = { past: only(kept.past, wanted), soFar: only(kept.soFar, wanted), runs: only(kept.runs, wanted) }

  if (spots.length > 0) {
    const places = await attempt('forecast', async () => Object.fromEntries(await fetchForecasts(spots, ask)))
    if (places) weather = { places, at }
  }
  if (hills.length > 0 && winter !== null) {
    const missing = hills.filter((s) => season.past[spotKey(s)]?.upTo !== winter - 1)
    const past = missing.length > 0 ? await attempt('past winters', () => fetchPast(missing, winter, ask)) : null
    const soFar = await attempt('this winter', () => fetchSoFar(hills, winter, today, ask))
    const runs = await attempt('likely range', () => fetchRuns(hills, today, ask))
    season = {
      past: { ...season.past, ...(past && each(past, (winters) => ({ upTo: winter - 1, winters }))) },
      soFar: { ...season.soFar, ...(soFar && each(soFar, (snow) => ({ today, at, snow }))) },
      runs: { ...season.runs, ...(runs && each(runs, (r) => ({ ...r, at }))) },
    }
  }
  return { conditions: { at, weather, season }, failed }
}
