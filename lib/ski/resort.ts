// What the resort itself says is open, from the small files behind its own report
// page. The phone reads them straight from the resort, so nothing goes through us.

/** Snow the resort has measured, in centimetres. */
export interface SnowCount {
  overnight: number | null
  day: number | null
  week: number | null
  base: number | null
  /** When the resort last changed it. */
  at: number | null
}

export interface ResortReport {
  /** Centimetres. */
  overnight: number | null
  week: number | null
  base: number | null
  runsOpen: number | null
  runsGroomed: number | null
  bestGroomed: string
  /** Open or not, by the resort's own names. */
  lifts: Record<string, boolean>
  areas: Record<string, boolean>
  /** When the resort last changed each part. */
  snowAt: number | null
  liftsAt: number | null
  areasAt: number | null
}

type Raw = Record<string, unknown>

const plain = (v: unknown) => {
  try {
    return decodeURIComponent(String(v ?? '')).trim()
  } catch {
    return ''
  }
}
const num = (v: unknown) => {
  const s = plain(v)
  return s !== '' && Number.isFinite(Number(s)) ? Number(s) : null
}
const when = (v: unknown) => {
  const t = Date.parse(plain(v).replace(/\s*\(.*\)$/, ''))
  return Number.isNaN(t) ? null : t
}
const opened = (raw: Raw, prefix: string) => Object.fromEntries(Object.entries(raw).flatMap(([k, v]) => (k.startsWith(prefix) ? [[k.slice(prefix.length), plain(v).toLowerCase() === 'open']] : [])))

export const readCount = (snow: Raw): SnowCount => ({ overnight: num(snow.newSnowOvernight), day: num(snow.newSnow24), week: num(snow.newSnow7days), base: num(snow.snowPack), at: when(snow.saveDate) })

export function readReport(snow: Raw, lifts: Raw, areas: Raw): ResortReport {
  const { overnight, week, base, at } = readCount(snow)
  return {
    overnight,
    week,
    base,
    runsOpen: num(snow.runsOpen),
    runsGroomed: num(snow.runsGroomed),
    bestGroomed: plain(snow.runOfTheDay).slice(0, 40),
    lifts: opened(lifts, 'liftStatus'),
    areas: opened(areas, 'bowlStatus'),
    snowAt: at,
    liftsAt: when(lifts.saveDate),
    areasAt: when(areas.saveDate),
  }
}

export async function fetchReport(folder: string): Promise<ResortReport> {
  const [snow, lifts, areas] = await Promise.all(
    ['snowReport', 'liftReport', 'bowlReport'].map(async (name) => {
      const res = await fetch(`${folder}/${name}.json`, { signal: AbortSignal.timeout(12_000) })
      if (!res.ok) throw new Error(`Resort report: HTTP ${res.status}`)
      return (await res.json()) as Raw
    }),
  )
  return readReport(snow, lifts, areas)
}

/** Every lift is stopped: for the night, or for a storm. Then each slope is "closed" too, which says nothing about it. */
export const allStopped = (report: ResortReport | null) => !!report && Object.keys(report.lifts).length > 0 && Object.values(report.lifts).every((on) => !on)

/** Whether somewhere can be skied: its lifts turning and any of its slopes open. Null when the resort doesn't say. */
export function isOpen(report: ResortReport | null, lifts: string[], areas: string[]): boolean | null {
  if (!report || allStopped(report)) return null
  const known = [...lifts.map((l) => report.lifts[l]), ...areas.map((a) => report.areas[a])]
  if (known.length === 0 || known.some((x) => x === undefined)) return null
  return lifts.every((l) => report.lifts[l]) && (areas.length === 0 || areas.some((a) => report.areas[a]))
}

// ── Outside the ropes ────────────────────────────────────────────────────────

/** Avalanche Canada's rating for today, highest up the mountain. */
export async function fetchAvalanche(lat: number, lon: number): Promise<string | null> {
  const res = await fetch(`https://api.avalanche.ca/forecasts/en/products/point?lat=${lat}&long=${lon}`, { signal: AbortSignal.timeout(12_000) })
  if (!res.ok) throw new Error(`Avalanche forecast: HTTP ${res.status}`)
  return readAvalanche(await res.json())
}

export function readAvalanche(body: unknown): string | null {
  const report = (body as { report?: { dangerRatings?: { ratings?: Record<string, { rating?: { display?: unknown } }> }[] } } | null)?.report
  const shown = report?.dangerRatings?.[0]?.ratings?.alp?.rating?.display
  const m = typeof shown === 'string' ? /^\d - ([A-Z][a-z]+)$/.exec(shown.trim()) : null
  return m ? m[1] : null
}
