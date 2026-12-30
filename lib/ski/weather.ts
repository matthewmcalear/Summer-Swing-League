// Mountain forecasts from Open-Meteo (free, no key), read by the browser so the
// last one stays on the phone for when there's no signal. Only coordinates are sent.

import { snowFactor } from './known'
import { addDays, type Spot } from './model'

export interface DayWeather {
  date: string
  code: number
  /** °C at the spot's height. */
  max: number
  min: number
  /** New snow, cm. */
  snow: number
  /** New snow between the lifts closing the day before and opening, cm: what's untracked in the morning. */
  early?: number
  /** Rain, mm. */
  rain: number
  /** Strongest gust, km/h. */
  gust: number
  /** Height (m) where it's 0 °C at midday. */
  freezing: number | null
}

export interface Forecast {
  days: DayWeather[]
  fetchedAt: number
}

/** What the same dates looked like in earlier winters. */
export interface Typical {
  winters: number
  /** Average new snow over the whole stay, cm. */
  snow: number
  snowLow: number
  snowHigh: number
  max: number
  min: number
}

/** Open-Meteo's longest forecast, today included. */
export const FORECAST_DAYS = 16
/** Days ahead after which a forecast is only a rough guide. */
export const ROUGH_AFTER = 6
/** Earlier days, so fresh snow and refrozen rain can be judged. */
const PAST_DAYS = 3

const FORECAST = 'https://api.open-meteo.com/v1/forecast'
export const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive'

/**
 * In order of trust. The European model comes first because the service's own
 * pick misses nearly all the snow in the Canadian Rockies. The American one
 * fills in what the first leaves out: the freezing level and the last day or two.
 */
const MODELS = ['ecmwf_ifs', 'gfs_global']

export function forecastUrl(spots: Spot[]): string {
  const q = new URLSearchParams({
    latitude: spots.map((s) => s.lat).join(','),
    longitude: spots.map((s) => s.lon).join(','),
    elevation: spots.map((s) => s.elev).join(','),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,rain_sum,showers_sum,wind_gusts_10m_max',
    hourly: 'freezing_level_height,snowfall',
    models: MODELS.join(','),
    timezone: 'auto',
    forecast_days: String(FORECAST_DAYS),
    past_days: String(PAST_DAYS),
  })
  return `${FORECAST}?${q}`
}

type Values = Record<string, (number | null)[]> & { time: string[] }

interface Reply {
  daily: Values
  hourly?: Values
}

/** One value, from the first model that has it. Replies name each column after its model. */
function pick(from: Values, name: string, i: number): number | null {
  for (const m of MODELS) {
    const v = from[`${name}_${m}`]?.[i]
    if (v != null) return v
  }
  return null
}

/** Lifts stop about 4 in the afternoon and start about 9. */
const LAST_CHAIR = 'T16:00'
const FIRST_CHAIR = 'T09:00'

/** Snow from one afternoon to the next morning. Each hour's number is what fell in the hour before it. */
function overnight(hourly: Values | undefined, date: string): number | null {
  if (!hourly || !MODELS.some((m) => hourly[`snowfall_${m}`])) return null
  const from = hourly.time.indexOf(`${addDays(date, -1)}${LAST_CHAIR}`)
  const to = hourly.time.indexOf(`${date}${FIRST_CHAIR}`)
  if (from < 0 || to < 0) return null
  let cm = 0
  for (let i = from + 1; i <= to; i++) cm += pick(hourly, 'snowfall', i) ?? 0
  return cm
}

export function readForecast(reply: Reply, factor = 1): DayWeather[] {
  const { daily, hourly } = reply
  const noon = new Map((hourly?.time ?? []).map((t, i) => [t, i]))
  // Snowfall can be null on the last day; a day without temperatures is no use.
  return daily.time.flatMap((date, i) => {
    const day = (name: string) => pick(daily, name, i)
    const max = day('temperature_2m_max')
    const min = day('temperature_2m_min')
    if (max == null || min == null) return []
    const at = noon.get(`${date}T12:00`)
    const early = overnight(hourly, date)
    return [
      {
        date,
        code: day('weather_code') ?? 3,
        max,
        min,
        snow: (day('snowfall_sum') ?? 0) * factor,
        ...(early != null && { early: early * factor }),
        rain: (day('rain_sum') ?? 0) + (day('showers_sum') ?? 0),
        gust: day('wind_gusts_10m_max') ?? 0,
        freezing: hourly && at !== undefined ? pick(hourly, 'freezing_level_height', at) : null,
      },
    ]
  })
}

/** How to download: the browser's own way, or the server's, which waits and tries again. */
export type Ask = (url: string) => Promise<Response>

export async function fetchForecasts(spots: Spot[], ask: Ask = fetch): Promise<Map<string, DayWeather[]>> {
  const res = await ask(forecastUrl(spots))
  if (!res.ok) throw new Error(`Forecast: HTTP ${res.status}`)
  const body = (await res.json()) as Reply | Reply[]
  const replies = Array.isArray(body) ? body : [body]
  return new Map(spots.map((s, i) => [spotKey(s), readForecast(replies[i], snowFactor(s))]))
}

/** Two trips can share a place; the same place and height is one forecast. */
export const spotKey = (s: Spot) => `${s.lat},${s.lon},${s.elev},${snowFactor(s)}`

// ── Earlier winters ──────────────────────────────────────────────────────────

const WINTERS = 8

/** The same dates `back` years earlier (Feb 29 falls back to Feb 28). */
export function yearsBack(date: string, back: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const last = new Date(Date.UTC(y - back, m, 0)).getUTCDate()
  return `${y - back}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

export function summarizeWinters(winters: Reply['daily'][], factor = 1): Typical | null {
  const nums = (xs: (number | null)[] | undefined) => (xs ?? []).filter((x): x is number => x != null)
  const good = winters.filter((w) => nums(w.temperature_2m_max).length > 0)
  if (good.length === 0) return null
  const snow = good.map((w) => nums(w.snowfall_sum).reduce((a, b) => a + b, 0) * factor)
  return {
    winters: good.length,
    snow: mean(snow),
    snowLow: Math.min(...snow),
    snowHigh: Math.max(...snow),
    max: mean(good.flatMap((w) => nums(w.temperature_2m_max))),
    min: mean(good.flatMap((w) => nums(w.temperature_2m_min))),
  }
}

export async function fetchTypical(spot: Spot, start: string, end: string): Promise<Typical | null> {
  const winters = await Promise.all(
    Array.from({ length: WINTERS }, async (_, i) => {
      const q = new URLSearchParams({
        latitude: String(spot.lat),
        longitude: String(spot.lon),
        elevation: String(spot.elev),
        start_date: yearsBack(start, i + 1),
        end_date: yearsBack(end, i + 1),
        daily: 'snowfall_sum,temperature_2m_max,temperature_2m_min',
        timezone: 'auto',
      })
      const res = await fetch(`${ARCHIVE}?${q}`)
      if (!res.ok) throw new Error(`Past winters: HTTP ${res.status}`)
      return ((await res.json()) as Reply).daily
    }),
  )
  return summarizeWinters(winters, snowFactor(spot))
}

// ── What a day is like for skiing ────────────────────────────────────────────

export type Tone = 'great' | 'good' | 'fair' | 'poor'

export interface Verdict {
  tone: Tone
  label: string
  /** The earlier day most of the snow fell, when little of it falls on the day itself. */
  from?: string
}

const RAIN_MM = 2
const FRESH_GREAT = 15
const FRESH_GOOD = 5
const WINDY = 80
const BITTER = -22

const FREEZING_RAIN = [56, 57, 66, 67]

/** Rain worth mentioning, mm. Models list a little "rain" on days far below freezing; that falls as snow. */
export const rainOn = (d: DayWeather) => (d.max > 0.5 || FREEZING_RAIN.includes(d.code) ? d.rain : 0)

/**
 * Fresh snow on the ground for `date`: that day's and the two days before,
 * counting only what fell after the last rain. `rained` says there was some.
 */
export function freshSnow(days: DayWeather[], date: string): { cm: number; rained: boolean } {
  let cm = 0
  for (let back = 0; back <= 2; back++) {
    const day = days.find((d) => d.date === addDays(date, -back))
    if (!day) continue
    if (rainOn(day) >= RAIN_MM) return { cm, rained: true }
    cm += day.snow
  }
  return { cm, rained: false }
}

/** Which of the two days before brought the snow, or nothing if the day itself did. */
function snowFrom(days: DayWeather[], date: string, cm: number): { from?: string } {
  const on = (d: string) => days.find((x) => x.date === d)?.snow ?? 0
  if (on(date) >= cm / 2) return {}
  const [one, two] = [addDays(date, -1), addDays(date, -2)]
  return { from: on(two) > on(one) && !(rainOn(days.find((x) => x.date === one)!) >= RAIN_MM) ? two : one }
}

export function verdict(days: DayWeather[], date: string): Verdict | null {
  const day = days.find((d) => d.date === date)
  if (!day) return null
  if (rainOn(day) >= RAIN_MM) return { tone: 'poor', label: 'Rain' }
  const fresh = freshSnow(days, date)
  const cm = Math.round(fresh.cm) // judged as shown
  const { rained } = fresh
  if (rained && cm < FRESH_GOOD) return day.max > 1 ? { tone: 'fair', label: 'Slushy' } : { tone: 'poor', label: 'Icy after rain' }
  if (day.gust >= WINDY) return { tone: 'fair', label: 'Very windy' }
  if (day.max <= BITTER) return { tone: 'fair', label: 'Bitterly cold' }
  if (cm >= FRESH_GREAT) return { tone: 'great', label: 'Powder', ...snowFrom(days, date, fresh.cm) }
  if (cm >= FRESH_GOOD) return { tone: 'good', label: 'Fresh snow', ...snowFrom(days, date, fresh.cm) }
  if (day.max > 4) return { tone: 'fair', label: 'Soft and warm' }
  return day.code <= 2 ? { tone: 'good', label: 'Clear' } : cm > 0 ? { tone: 'fair', label: 'A little snow', ...snowFrom(days, date, fresh.cm) } : { tone: 'fair', label: 'No new snow' }
}

const ORDER: Tone[] = ['great', 'good', 'fair', 'poor']

const SOAKED_MM = 10

/** Fresh snow, cm, that makes a drive worthwhile: far more when recent rain has frozen underneath. */
export function snowNeeded(days: DayWeather[], date: string): number {
  const soaked = days.some((d) => d.date >= addDays(date, -7) && d.date < date && rainOn(d) >= SOAKED_MM)
  return soaked ? FRESH_GREAT : FRESH_GOOD
}

/**
 * The day to go to a local hill: the first with fresh snow from today on, while
 * the forecast is still worth trusting. Null when none qualifies.
 */
export function nextGoodDay(days: DayWeather[], today: string): { date: string; verdict: Verdict; cm: number } | null {
  let best: { date: string; verdict: Verdict; cm: number } | null = null
  for (let i = 0; i <= ROUGH_AFTER; i++) {
    const date = addDays(today, i)
    const v = verdict(days, date)
    const { cm } = freshSnow(days, date)
    if (!v || Math.round(cm) < snowNeeded(days, date) || (v.tone !== 'great' && v.tone !== 'good')) continue
    if (!best || ORDER.indexOf(v.tone) < ORDER.indexOf(best.verdict.tone)) best = { date, verdict: v, cm }
  }
  return best
}

export function sky(code: number): { label: string; icon: 'sun' | 'part' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm' } {
  if (code === 0) return { label: 'Clear', icon: 'sun' }
  if (code <= 2) return { label: 'Some cloud', icon: 'part' }
  if (code === 3) return { label: 'Cloudy', icon: 'cloud' }
  if (code <= 48) return { label: 'Fog', icon: 'fog' }
  if (FREEZING_RAIN.includes(code)) return { label: 'Freezing rain', icon: 'rain' }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Snow', icon: 'snow' }
  if (code >= 95) return { label: 'Thunderstorm', icon: 'storm' }
  return { label: 'Rain', icon: 'rain' }
}
