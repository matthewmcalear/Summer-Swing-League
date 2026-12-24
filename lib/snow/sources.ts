import https from 'node:https'
import { rootCertificates } from 'node:tls'
import { BC_ROOT } from './bc-root'
import type { Place } from './config'
import type { Member } from './math'
import { addDays } from './season'

// The live data, all free and without keys. Only the twice-daily job calls these.

const ENSEMBLE = 'https://ensemble-api.open-meteo.com/v1/ensemble'
const MODELS = ['ecmwf_ifs025_ensemble', 'ecmwf_aifs025_ensemble', 'google_weathernext2_ensemble']
const BC_SNOW = 'https://www.env.gov.bc.ca/wsd/data_searches/snow/asws/data/SW.csv'
const ALTO_ADIGE = 'https://mobility.api.opendatahub.com/v2/flat/MeteoStation/snow-level'

/** A plain download that also knows the B.C. site's root certificate. */
const download = (url: string) =>
  new Promise<Response>((resolve, reject) => {
    const req = https.get(url, { ca: [...rootCertificates, BC_ROOT], signal: AbortSignal.timeout(60_000) }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('error', reject)
      res.on('end', () => resolve(new Response(Buffer.concat(chunks).toString('utf8'), { status: res.statusCode ?? 502 })))
    })
    req.on('error', reject)
  })

async function get(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    let problem: string
    try {
      const res = await (url === BC_SNOW ? download(url) : fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(60_000) }))
      if (res.ok) return res
      problem = `HTTP ${res.status}`
      // Only the per-minute limit is worth waiting for; an hourly or daily one isn't.
      if (res.status === 429 && /hourly|daily/i.test(await res.text())) attempt = 9
      if (res.status < 500 && res.status !== 429) attempt = 9
    } catch (err) {
      problem = String(err)
    }
    if (attempt >= 6) throw new Error(`${problem} from ${new URL(url).host}`)
    await new Promise((r) => setTimeout(r, problem === 'HTTP 429' ? 61_000 : attempt * 4000))
  }
}

/**
 * Forecast requests go one at a time. The free service allows about two map
 * downloads a minute, so the rest wait for the next minute inside get().
 */
let queue: Promise<unknown> = Promise.resolve()
const inTurn = (url: string) => {
  const turn = queue.then(() => get(url).then((res) => res.json()))
  queue = turn.catch(() => {})
  return turn
}

export interface Forecast {
  members: Member[]
  /** Middle estimates, °C, from today on. Empty when not asked for. */
  max: (number | null)[]
  min: (number | null)[]
}

type Daily = Record<string, (number | null)[]> & { time: string[] }

/** Turns one model's reply for one place into runs starting at `today`. */
export function readMembers(daily: Daily, today: string, weight: number): Member[] {
  const start = (daily.time as string[]).indexOf(today)
  if (start < 0) throw new Error(`The forecast doesn't include ${today}`)
  const keys = Object.keys(daily).filter((k) => k.startsWith('snowfall_sum'))
  return keys.map((k) => ({ weight: weight / keys.length, before: daily[k][start - 1] ?? 0, snow: daily[k].slice(start) }))
}

const middle = (rows: (number | null)[][]) =>
  Array.from({ length: rows[0]?.length ?? 0 }, (_, d) => {
    const v = rows.flatMap((r) => (r[d] == null ? [] : [r[d]!])).sort((a, b) => a - b)
    return v.length ? v[v.length >> 1] : null
  })

/** Every model's runs for each place, pooled so each model counts the same. */
export async function fetchForecasts(places: Pick<Place, 'lat' | 'lon'>[] | Place[], today: string, timezone: string, temperatures: boolean): Promise<Forecast[]> {
  const replies = await Promise.allSettled(
    MODELS.map(async (model) => {
      const q = new URLSearchParams({
        latitude: places.map((p) => p.lat).join(),
        longitude: places.map((p) => p.lon).join(),
        daily: temperatures ? 'snowfall_sum,temperature_2m_max,temperature_2m_min' : 'snowfall_sum',
        forecast_days: '16',
        // Yesterday matters for snow depth, not for the map; every day counts toward the limit.
        past_days: temperatures ? '1' : '0',
        models: model,
        // One zone for every place, so all the days line up.
        timezone,
      })
      if ('elev' in places[0]) q.set('elevation', (places as Place[]).map((p) => p.elev).join())
      const body = (await inTurn(`${ENSEMBLE}?${q}`)) as { daily: Daily } | { daily: Daily }[]
      return (Array.isArray(body) ? body : [body]).map((r) => r.daily)
    }),
  )
  const models = replies.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  for (const r of replies) if (r.status === 'rejected') console.error('[snow] a model is missing from this run:', r.reason)
  if (models.length < 2) throw new Error('Fewer than two forecast models answered')
  return places.map((_, i) => {
    const temps = (name: string) => {
      const rows = models.flatMap((m) => {
        const start = (m[i].time as string[]).indexOf(today)
        return Object.keys(m[i]).filter((k) => k.startsWith(name)).map((k) => m[i][k].slice(start))
      })
      return middle(rows)
    }
    return {
      members: models.flatMap((m) => readMembers(m[i], today, 1 / models.length)),
      max: temperatures ? temps('temperature_2m_max') : [],
      min: temperatures ? temps('temperature_2m_min') : [],
    }
  })
}

// ── Stations ─────────────────────────────────────────────────────────────────

export interface Readings {
  /** One value for each date, `YYYY-MM-DD`. */
  daily: Record<string, number>
  latest: { value: number; at: string }
}

const middleOf = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]

/** This winter's snowpack at some B.C. stations, mm of water: each day at 16:00 UTC like the archive. */
export function readSnowpack(csv: string, codes: string[]): Record<string, Readings> {
  const [head, ...lines] = csv.split(/\r?\n/)
  const header = head.split(',')
  const rows = lines.filter(Boolean).map((l) => l.split(','))
  return Object.fromEntries(
    codes.map((code) => {
      const col = header.findIndex((h) => h.startsWith(code))
      const read = col < 0 ? [] : rows.filter((r) => r[col]?.trim() && Number.isFinite(Number(r[col]))).map((r) => [r[0], Number(r[col])] as const)
      if (!read.length) throw new Error(`No readings for station ${code}`)
      const daily: Record<string, number> = {}
      for (const [at, v] of read) {
        const hour = Number(at.slice(11, 13))
        if (hour <= 16 || daily[at.slice(0, 10)] === undefined) daily[at.slice(0, 10)] = v
      }
      return [code, { daily, latest: { value: middleOf(read.slice(-3).map(([, v]) => v)), at: `${read[read.length - 1][0].replace(' ', 'T')}:00Z` } }]
    }),
  )
}

export const fetchSnowpack = async (codes: string[]) => readSnowpack(await (await get(BC_SNOW)).text(), codes)

/** Snow depth in cm since `from`: each day's median, and the last hour's. */
export async function fetchDepth(code: string, from: string, today: string): Promise<Readings> {
  const byDay: Record<string, number[]> = {}
  let last: { at: string; value: number }[] = []
  // The service gives 5 days at most per request.
  for (let a = from; a <= today; a = addDays(a, 5)) {
    const url = `${ALTO_ADIGE}/${a}/${addDays(a, 5)}?where=scode.eq.%22${code}%22,mperiod.eq.600&select=mvalidtime,mvalue&limit=-1`
    const { data } = (await (await get(url)).json()) as { data: { mvalidtime: string; mvalue: number | null }[] }
    const seen = data.flatMap((r) => (r.mvalue == null ? [] : [{ at: r.mvalidtime, value: Math.max(0, r.mvalue) }])).sort((x, y) => x.at.localeCompare(y.at))
    for (const r of seen) if (r.at.slice(0, 10) < addDays(a, 5)) (byDay[r.at.slice(0, 10)] ??= []).push(r.value)
    if (seen.length) last = seen.slice(-6)
  }
  if (!last.length) throw new Error(`No readings for station ${code}`)
  return {
    daily: Object.fromEntries(Object.entries(byDay).map(([d, v]) => [d, middleOf(v)])),
    latest: { value: middleOf(last.map((r) => r.value)), at: `${last[last.length - 1].at.slice(0, 19).replace(' ', 'T')}Z` },
  }
}
