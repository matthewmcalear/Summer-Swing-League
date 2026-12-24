import { SEASON_DAYS } from './season'

/** Low, middle and high: the 10th, 50th and 90th percentile. */
export interface Range {
  lo: number
  mid: number
  hi: number
}
/** A value for one season day (see season.ts). */
export type Point = { i: number } & Range

/** One run of one model. `snow` is daily snowfall from today on; null where the model stops. */
export interface Member {
  /** Every model counts the same, however many runs it has. */
  weight: number
  snow: (number | null)[]
  /** Yesterday's snowfall. */
  before: number
}

type Winter = (number | null)[]

// ── Statistics ───────────────────────────────────────────────────────────────

export function quantiles(samples: [value: number, weight: number][], at: number[]): number[] {
  const s = samples.filter(([v, w]) => Number.isFinite(v) && w > 0).sort((a, b) => a[0] - b[0])
  const total = s.reduce((a, [, w]) => a + w, 0)
  if (!s.length) return at.map(() => NaN)
  // Each sample sits at the middle of its own share, with straight lines between.
  let cum = 0
  const mid = s.map(([, w]) => (cum += w) - w / 2)
  return at.map((q) => {
    const t = q * total
    const k = mid.findIndex((m) => m >= t)
    if (k === 0) return s[0][0]
    if (k < 0) return s[s.length - 1][0]
    return s[k - 1][0] + ((t - mid[k - 1]) / (mid[k] - mid[k - 1])) * (s[k][0] - s[k - 1][0])
  })
}

export function range(samples: [number, number][]): Range {
  const [lo, mid, hi] = quantiles(samples, [0.1, 0.5, 0.9])
  return { lo, mid, hi }
}

export const median = (values: number[]) => quantiles(values.map((v) => [v, 1]), [0.5])[0]

/** The typical winter: for each day, the median of every past winter within 2 days of it. */
export function typical(winters: Winter[]): number[] {
  return Array.from({ length: SEASON_DAYS }, (_, i) => {
    const near: number[] = []
    for (const w of winters) for (let d = Math.max(0, i - 2); d <= Math.min(SEASON_DAYS - 1, i + 2); d++) if (w[d] != null) near.push(w[d]!)
    return near.length ? median(near) : NaN
  })
}

/** Gives each model the same total weight for a day, whatever number of its runs reach that day. */
const reaching = (members: Member[], day: number) => members.filter((m) => m.snow[day] != null)

// ── New snow ─────────────────────────────────────────────────────────────────

export function dailySnow(members: Member[], day: number, factor: number): Range | null {
  const on = reaching(members, day)
  return on.length ? range(on.map((m) => [m.snow[day]! * factor, m.weight])) : null
}

/** Total over some forecast days, from the runs that cover them all. Null if too few do. */
export function totalSnow(members: Member[], from: number, to: number, factor: number): Range | null {
  const samples: [number, number][] = []
  for (const m of members) {
    const days = m.snow.slice(from, to + 1)
    if (days.length === to - from + 1 && days.every((d) => d != null)) samples.push([days.reduce<number>((a, d) => a + d!, 0) * factor, m.weight])
  }
  return samples.length >= members.length / 4 ? range(samples) : null
}

// ── Snowpack (Rockies) ───────────────────────────────────────────────────────

/**
 * Today's reading, plus each run's corrected forecast, then each past winter's own
 * gain from the day that run stops. `gone` is the share of today already in the reading.
 */
export function projectSnowpack(o: { today: number; reading: number; gone: number; members: Member[]; factor: number; past: Winter[]; end: number }): Point[] {
  const out: Point[] = [{ i: o.today, lo: o.reading, mid: o.reading, hi: o.reading }]
  const runs = o.members.map((m) => {
    const levels = [o.reading]
    for (let d = 0; d < m.snow.length && m.snow[d] != null; d++) levels.push(levels[d] + m.snow[d]! * o.factor * (d === 0 ? 1 - o.gone : 1))
    return { weight: m.weight, levels: levels.slice(1) } // levels[d] is the end of day d
  })
  for (let i = o.today + 1; i <= o.end; i++) {
    const samples: [number, number][] = []
    for (const run of runs) {
      const day = i - o.today
      if (day < run.levels.length) {
        samples.push([run.levels[day], run.weight])
        continue
      }
      const stop = o.today + run.levels.length - 1
      const gains = o.past.flatMap((w) => (w[i] != null && w[stop] != null ? [w[i]! - w[stop]!] : []))
      for (const g of gains) samples.push([Math.max(0, run.levels[run.levels.length - 1] + g), run.weight / gains.length])
    }
    out.push({ i, ...range(samples) })
  }
  return out
}

// ── Snow depth (Selva) ───────────────────────────────────────────────────────

/** Settling of leftover fresh snow, per day. */
const FADE = Math.exp(-1 / 3)
const GROW = 1.93
const SETTLE_FRESH = 0.291
const SETTLE_ALL = 0.0086

export interface Pack {
  depth: number
  /** Leftover fresh snow, in the models' own cm. */
  fresh: number
}

/** One day of the depth formula. `part` is how much of the day is left. */
export function stepDepth(p: Pack, snow: number, before: number, part = 1): Pack {
  const s = (snow + before) / 2
  return {
    depth: Math.max(0, p.depth + part * (GROW * s - SETTLE_FRESH * p.fresh - SETTLE_ALL * p.depth)),
    fresh: p.fresh * FADE ** part + s * part,
  }
}

/** Leftover fresh snow today, judged from how much the station rose on each recent day. */
export function seedFresh(depths: Winter, today: number): number {
  let fresh = 0
  for (let d = Math.max(1, today - 10); d <= today; d++) {
    const rise = depths[d] != null && depths[d - 1] != null ? Math.max(0, depths[d]! - depths[d - 1]!) : 0
    fresh = fresh * FADE + rise / GROW
  }
  return fresh
}

/** How far off the formula was on 10 past winters, growing from today to late January. */
const TEST_LEAD = 38
const TEST_MISS = 12
const TEST_LOW = 4
const HALF_80 = 1.28 / 1.25 // a typical miss (mean) as half of an 80% range

export function projectDepth(o: {
  today: number
  depths: Winter
  reading: number
  gone: number
  members: Member[]
  /** Past winters' snowfall, for the days after the forecast stops. */
  past: Winter[]
  end: number
  /** Extra cm learned from this page's own earlier runs. */
  learned?: number
}): Point[] {
  const start: Pack = { depth: o.reading, fresh: seedFresh(o.depths, o.today) }
  const byDay: [number, number][][] = Array.from({ length: o.end - o.today + 1 }, () => [])
  for (const m of o.members) {
    let pack = start
    let before = m.before
    let day = 0
    for (; day < m.snow.length && m.snow[day] != null && o.today + day <= o.end; day++) {
      pack = stepDepth(pack, m.snow[day]!, before, day === 0 ? 1 - o.gone : 1)
      before = m.snow[day]!
      byDay[day].push([pack.depth, m.weight])
    }
    for (const w of o.past) {
      let p = pack
      let b = before
      for (let d = day; o.today + d <= o.end; d++) {
        const snow = w[o.today + d] ?? 0
        p = stepDepth(p, snow, b)
        b = snow
        byDay[d].push([p.depth, m.weight / o.past.length])
      }
    }
  }
  return byDay.map((samples, day) => {
    if (day === 0) return { i: o.today, lo: o.reading, mid: o.reading, hi: o.reading }
    const r = range(samples)
    const lead = Math.min(1, day / TEST_LEAD)
    const mid = r.mid + TEST_LOW * lead + (o.learned ?? 0) * Math.min(1, day / 5)
    const miss = TEST_MISS * Math.sqrt(lead) * HALF_80
    return { i: o.today + day, mid: Math.max(0, mid), lo: Math.max(0, mid - Math.hypot(r.mid - r.lo, miss)), hi: mid + Math.hypot(r.hi - r.mid, miss) }
  })
}

// ── Map ──────────────────────────────────────────────────────────────────────

export interface Cell {
  /** New snow over the next two weeks, cm. */
  soon: number
  /** New snow from today to the end of the trip, cm. */
  total: number
  /** That total as % of the average for the same days. Null where it hardly ever snows. */
  normal: number | null
}

/** Less usual snow than this, cm, and a percentage says nothing. */
const RARE = 10

/** Forecast days, then the average of past winters to `end`. */
export function mapCell(members: Member[], average: number[], today: number, end: number, factor: number): Cell {
  const soon: [number, number][] = []
  const total: [number, number][] = []
  for (const m of members) {
    let sum = 0
    let day = 0
    for (; day < m.snow.length && m.snow[day] != null && today + day <= end; day++) {
      sum += m.snow[day]!
      if (day === 13) soon.push([sum, m.weight])
    }
    if (day < 14) soon.push([sum, m.weight])
    for (let i = today + day; i <= end; i++) sum += average[i]
    total.push([sum, m.weight])
  }
  const usual = average.slice(today, end + 1).reduce((a, b) => a + b, 0)
  const [t] = quantiles(total, [0.5])
  return { soon: quantiles(soon, [0.5])[0] * factor, total: t * factor, normal: usual * factor >= RARE ? (t / usual) * 100 : null }
}

// ── Learning from saved runs ─────────────────────────────────────────────────

/** How much past evidence the starting corrections are worth, in mm of model water. */
const TRUST = 60

/** A station's correction, moved from its starting value toward what earlier runs show. */
export function refitFactor(start: number, seen: { water: number; gained: number }[]): number {
  const water = seen.reduce((a, s) => a + s.water, 0)
  const gained = seen.reduce((a, s) => a + Math.max(0, s.gained), 0)
  const fitted = (start * TRUST + gained) / (TRUST + water)
  return Math.min(start * 1.4, Math.max(start * 0.6, fitted))
}

/** Extra cm for Selva: the average miss 5 days ahead, believed more as runs build up. */
export function learnedDepth(misses: number[]): number {
  const extra = misses.reduce((a, b) => a + b, 0) / (misses.length + 10)
  return Math.min(10, Math.max(-10, extra))
}
