// This winter's new snow at a mountain, what's on the way, and how both compare
// with earlier winters. What has fallen comes from the European model's weather
// archive, and what's coming from the same forecast as the Weather tab. Days are
// numbered from October 1 (lib/snow/season.ts); the count starts on November 1.

import { ENSEMBLE, ENSEMBLE_MODELS, readMembers, type Daily } from '@/lib/snow/ensemble'
import { quantiles, range, type Member, type Point, type Range } from '@/lib/snow/math'
import { SEASON_DAYS, dayIndex, indexDate, winterOf } from '@/lib/snow/season'
import { snowFactor } from './known'
import { addDays, daysBetween, type Spot, type Trip } from './model'
import { ARCHIVE, spotKey, type Ask, type DayWeather } from './weather'

/** November 1. */
export const FIRST_DAY = 31
/** April 30. */
const LAST_DAY = SEASON_DAYS - 1
/** The first winter in the archive at today's level of detail. */
const FIRST_WINTER = 2017
/** Days of new snow shown before today. */
const LOOK_BACK = 21
const TWO_WEEKS = 14

/** February 29 counts as part of the 28th, so every winter has the same days. */
export const dayNumber = (date: string) => dayIndex(date.replace(/-02-29$/, '-02-28'))

/** The winter being counted, by the year it began; null from May to October. */
export const winterNow = (today: string) => (dayNumber(today) >= FIRST_DAY ? winterOf(today) : null)

/** The mountains to chart: the ones on ski days in that order, or a local trip's hills. */
export function mountains(trip: Trip): Spot[] {
  const ids = new Set(trip.days.filter((d) => d.ski).map((d) => d.spot))
  const used = [...ids].flatMap((id) => trip.spots.filter((s) => s.id === id))
  return used.length ? used : trip.start ? trip.spots.slice(0, 1) : trip.spots
}

// ── Fetching ─────────────────────────────────────────────────────────────────

/** New snow, cm, for each day from November 1, by the year each winter began. */
export type Winters = Record<string, number[]>

export function readWinters(daily: Daily, factor = 1): Winters {
  const out: Winters = {}
  ;(daily.time as string[]).forEach((date, i) => {
    const day = dayNumber(date) - FIRST_DAY
    const snow = daily.snowfall_sum[i]
    if (day < 0 || snow == null) return
    const winter = (out[winterOf(date)] ??= [])
    // A missing day in the middle counts as no snow.
    while (winter.length <= day) winter.push(0)
    winter[day] = Number((winter[day] + snow * factor).toFixed(2))
  })
  return out
}

const at = (spots: Spot[]) => ({
  latitude: spots.map((s) => s.lat).join(','),
  longitude: spots.map((s) => s.lon).join(','),
  elevation: spots.map((s) => s.elev).join(','),
  daily: 'snowfall_sum',
  timezone: 'auto',
})

async function askFor(ask: Ask, url: string, spots: Spot[], more: Record<string, string>): Promise<Daily[]> {
  const res = await ask(`${url}?${new URLSearchParams({ ...at(spots), ...more })}`)
  if (!res.ok) throw new Error(`Snow history: HTTP ${res.status}`)
  const body = (await res.json()) as { daily: Daily } | { daily: Daily }[]
  return (Array.isArray(body) ? body : [body]).map((r) => r.daily)
}

async function archive(ask: Ask, spots: Spot[], from: string, to: string): Promise<Record<string, Winters>> {
  const replies = await askFor(ask, ARCHIVE, spots, { models: 'ecmwf_ifs', start_date: from, end_date: to })
  return Object.fromEntries(spots.map((s, i) => [spotKey(s), readWinters(replies[i], snowFactor(s))]))
}

/** Every finished winter before `winter`. These never change. */
export const fetchPast = (spots: Spot[], winter: number, ask: Ask = fetch) => archive(ask, spots, `${FIRST_WINTER}-11-01`, `${winter}-04-30`)

/** This winter up to yesterday. */
export async function fetchSoFar(spots: Spot[], winter: number, today: string, ask: Ask = fetch): Promise<Record<string, number[]>> {
  const found = today > `${winter}-11-01` ? await archive(ask, spots, `${winter}-11-01`, addDays(today, -1)) : {}
  return Object.fromEntries(spots.map((s) => [spotKey(s), found[spotKey(s)]?.[winter] ?? []]))
}

/** Many runs of three forecast models, for how sure the forecast is. */
export interface Runs {
  from: string
  members: Member[]
  /** The European model's main run, which is also the forecast on the page but on a coarser map. */
  main?: (number | null)[]
}

export async function fetchRuns(spots: Spot[], today: string, ask: Ask = fetch): Promise<Record<string, Runs>> {
  // Yesterday too: a mountain can already be a day ahead of the phone.
  const replies = await Promise.allSettled(ENSEMBLE_MODELS.map((models) => askFor(ask, ENSEMBLE, spots, { models, forecast_days: '16', past_days: '1' })))
  const models = replies.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  if (!models.length) throw new Error('No forecast runs')
  const [european] = replies
  return Object.fromEntries(
    spots.map((s, i) => {
      const main = european.status === 'fulfilled' ? european.value[i] : undefined
      return [
        spotKey(s),
        {
          from: today,
          members: models.flatMap((m) => readMembers(m[i], today, 1 / models.length)),
          ...(main && { main: main.snowfall_sum.slice((main.time as string[]).indexOf(today)) }),
        },
      ]
    }),
  )
}

// ── Adding it up ─────────────────────────────────────────────────────────────

export interface NewSnow {
  day: number
  cm: number
  /** Still to come, with the likely range when there is one. */
  ahead: boolean
  likely?: Range
}

export interface Season {
  winter: number
  /** The last day counted (yesterday), the last one with a forecast, and where the season chart stops. */
  last: number
  forecastEnd: number
  end: number
  /** Total since November 1 at the end of each day, cm. */
  total: [day: number, cm: number][]
  /** The total from the last counted day on: the forecast, then snow at the usual pace. */
  ahead: Point[]
  /** Earlier winters: the middle one, and the range half of them fall in. */
  usual: Point[]
  /** The past three weeks and the forecast, day by day. */
  days: NewSnow[]
  /** Each winter's total by the last counted day, this one last. */
  winters: { winter: number; cm: number }[]
}

const runningTotal = (snow: number[]) => {
  let sum = 0
  return snow.map((cm) => (sum += cm))
}

/** A likely range, unless most runs stop before that day. */
function likely(samples: [cm: number, weight: number][]): Range | undefined {
  return samples.reduce((sum, [, weight]) => sum + weight, 0) >= 0.25 ? range(samples) : undefined
}

/**
 * The runs see a coarser map than the forecast, so one mountain can always look
 * snowier or drier to them. The same run on both maps says by how much. The two
 * extra centimetres keep a dry fortnight from saying much.
 */
function fit(main: (number | null)[], forecast: (ahead: number) => number | undefined, factor: number): number {
  let [coarse, fine] = [2, 2]
  main.slice(0, TWO_WEEKS).forEach((snow, ahead) => {
    const cm = forecast(ahead)
    if (snow == null || cm === undefined) return
    coarse += snow * factor
    fine += cm
  })
  return Math.min(3, Math.max(1 / 3, fine / coarse))
}

export function buildSeason(o: {
  today: string
  soFar: number[]
  past: Winters
  /** The forecast, in cm at this mountain. */
  forecast?: DayWeather[]
  /** In the models' own cm. */
  runs?: Runs
  factor?: number
  /** Where to stop, normally the end of the trip. Without it, the end of the forecast. */
  until?: string
}): Season | null {
  const winter = winterNow(o.today)
  if (winter === null) return null
  const factor = o.factor ?? 1
  const forecast = new Map((o.forecast ?? []).map((d) => [d.date, d.snow]))
  const dateOf = (day: number) => indexDate(day, winter)

  const last = dayNumber(o.today) - 1
  // The archive can be a day behind; the forecast's own past days cover that.
  const fell = Array.from({ length: last - FIRST_DAY + 1 }, (_, k) => o.soFar[k] ?? forecast.get(dateOf(FIRST_DAY + k)) ?? 0)
  const totals = runningTotal(fell)
  const now = totals.at(-1) ?? 0

  const past = Object.entries(o.past).flatMap(([year, snow]) => (snow.length > LAST_DAY - FIRST_DAY ? [{ winter: Number(year), total: runningTotal(snow) }] : []))
  const pastTotal = (total: number[], day: number) => (day < FIRST_DAY ? 0 : total[day - FIRST_DAY])

  let forecastEnd = last
  while (forecastEnd < LAST_DAY && forecast.has(dateOf(forecastEnd + 1))) forecastEnd++
  const until = o.until && winterOf(o.until) === winter ? dayNumber(o.until) : -1
  // Past the forecast there's only the usual pace to go by.
  const reach = past.length ? Math.max(forecastEnd, until) : forecastEnd
  const end = until > last ? Math.min(until, reach) : forecastEnd

  // Each run's snow from today on. One day's index is its place in the list.
  const skip = o.runs ? daysBetween(o.runs.from, o.today) : 0
  const scale = factor * fit(o.runs?.main?.slice(Math.max(0, skip)) ?? [], (ahead) => forecast.get(dateOf(last + 1 + ahead)), factor)
  const runs = skip < 0 ? [] : (o.runs?.members ?? []).map((m) => {
    const snow = m.snow.slice(skip)
    const stop = snow.findIndex((s) => s == null)
    const cm = (stop < 0 ? snow : snow.slice(0, stop)).map((s) => s! * scale)
    return { weight: m.weight, cm, total: runningTotal(cm) }
  })
  const across = (ahead: number, of: 'cm' | 'total') => likely(runs.flatMap((r): [number, number][] => (ahead < r[of].length ? [[r[of][ahead], r.weight]] : [])))

  const days: NewSnow[] = []
  for (let day = Math.max(FIRST_DAY, last - LOOK_BACK + 1); day <= last; day++) days.push({ day, cm: fell[day - FIRST_DAY], ahead: false })

  // The line is the forecast shown everywhere else on the page, so the range is stretched to hold it.
  const ahead: Point[] = [{ i: last, lo: now, mid: now, hi: now }]
  for (let day = last + 1; day <= forecastEnd; day++) {
    const before = ahead[ahead.length - 1]
    const cm = forecast.get(dateOf(day))!
    const mid = before.mid + cm
    const total = across(day - last - 1, 'total')
    const one = across(day - last - 1, 'cm')
    ahead.push({ i: day, mid, lo: total ? Math.min(mid, now + total.lo) : before.lo + cm, hi: total ? Math.max(mid, now + total.hi) : before.hi + cm })
    days.push({ day, cm, ahead: true, ...(one && { likely: { lo: Math.min(cm, one.lo), mid: one.mid, hi: Math.max(cm, one.hi) } }) })
  }
  const stop = ahead[ahead.length - 1]
  for (let day = forecastEnd + 1; day <= reach; day++) {
    const gain = range(past.map((w): [number, number] => [pastTotal(w.total, day) - pastTotal(w.total, forecastEnd), 1]))
    const mid = stop.mid + gain.mid
    ahead.push({ i: day, mid, lo: Math.max(stop.lo, mid - Math.hypot(stop.mid - stop.lo, gain.mid - gain.lo)), hi: mid + Math.hypot(stop.hi - stop.mid, gain.hi - gain.mid) })
  }

  const usual = past.length
    ? Array.from({ length: reach - FIRST_DAY + 2 }, (_, k): Point => {
        const day = FIRST_DAY - 1 + k
        const [lo, mid, hi] = quantiles(past.map((w) => [pastTotal(w.total, day), 1]), [0.25, 0.5, 0.75])
        return { i: day, lo, mid, hi }
      })
    : []

  return {
    winter,
    last,
    forecastEnd,
    end,
    total: [[FIRST_DAY - 1, 0], ...totals.map((cm, k): [number, number] => [FIRST_DAY + k, cm])],
    ahead,
    usual,
    days,
    winters: [...past.map((w) => ({ winter: w.winter, cm: pastTotal(w.total, last) })), { winter, cm: now }],
  }
}

// ── Reading it off ───────────────────────────────────────────────────────────

/** Less usual snow than this, cm, and a percentage says nothing. */
const TOO_LITTLE = 10

export const usualOn = (s: Season, day: number) => s.usual.find((p) => p.i === day)
export const totalOn = (s: Season, day: number) => s.ahead.find((p) => p.i === day)

/** A total as a share of the usual one that day. */
export function percentOfUsual(s: Season, day: number): number | null {
  const usual = usualOn(s, day)?.mid ?? 0
  const total = totalOn(s, day)
  return total && usual >= TOO_LITTLE ? Math.round((total.mid / usual) * 100) : null
}

/** New snow in the next two weeks, or as far as the forecast goes. */
export function nextTwoWeeks(s: Season): (Range & { days: number }) | null {
  const days = Math.min(TWO_WEEKS, s.forecastEnd - s.last)
  const [from, to] = [s.ahead[0], totalOn(s, s.last + days)]
  return days > 0 && to ? { days, lo: to.lo - from.mid, mid: to.mid - from.mid, hi: to.hi - from.mid } : null
}

const PLACES = ['', 'second-', 'third-', 'fourth-', 'fifth-', 'sixth-', 'seventh-']

/** Where this winter stands so far, such as "third-lowest of 10 winters". */
export function standing({ winters }: Season): string | null {
  const now = winters[winters.length - 1]
  const earlier = winters.slice(0, -1)
  if (earlier.length < 3 || now.cm < 1) return null
  const less = earlier.filter((w) => w.cm < now.cm).length
  const more = earlier.length - less
  const place = PLACES[Math.min(less, more)]
  return place === undefined ? null : `${place}${less < more ? 'lowest' : 'highest'} of ${winters.length} winters`
}
