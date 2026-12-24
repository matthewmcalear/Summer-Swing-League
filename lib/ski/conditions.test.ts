import { describe, expect, it } from 'vitest'
import { NO_SEASON, gather, mergeSeason, mergeWeather, type Weather } from './conditions'
import { addDays, cleanTrip, daysBetween, type Trip } from './model'
import { spotKey } from './weather'

const TODAY = '2026-12-24'
const hill = { id: 'hill', name: 'Hill', lat: 10, lon: 20, elev: 2000 }
const city = { id: 'city', name: 'City', lat: 11, lon: 21, elev: 100 }
const trip = cleanTrip({ id: 't', name: 'T', start: TODAY, end: '2026-12-26', spots: [hill, city], days: [{ date: TODAY, title: 'Ski', spot: 'hill', ski: true }] }) as Trip

/** Stands in for the weather services: one cm a day, everywhere. */
function service(down: string[] = []) {
  const asked: string[] = []
  const ask = async (url: string) => {
    const { host, searchParams: q } = new URL(url)
    const name = host.split('.')[0]
    asked.push(`${name} ${q.get('models')} ${q.get('latitude')} ${q.get('start_date') ?? ''}`.trim())
    if (down.includes(name)) throw new Error('HTTP 429')
    const from = q.get('start_date') ?? addDays(TODAY, -Number(q.get('past_days')))
    const to = q.get('end_date') ?? addDays(TODAY, 15)
    const time = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i))
    const ones = time.map(() => 1)
    const daily = name === 'api' ? { time, temperature_2m_max_ecmwf_ifs: ones, temperature_2m_min_ecmwf_ifs: ones, snowfall_sum_ecmwf_ifs: ones } : { time, snowfall_sum: ones }
    const places = q.get('latitude')!.split(',').map(() => ({ daily }))
    return new Response(JSON.stringify(places.length > 1 ? places : places[0]))
  }
  return { ask, asked }
}

describe('gathering weather for every trip', () => {
  it('gets the forecast everywhere and the snow for the mountains', async () => {
    const { ask } = service()
    const { conditions, failed } = await gather([trip], null, TODAY, 1000, ask)
    expect(failed).toEqual([])
    expect(Object.keys(conditions.weather!.places)).toEqual([hill, city].map((s) => spotKey(s)))
    const key = spotKey(hill)
    expect(conditions.season.soFar[key].snow).toHaveLength(53) // November 1 to December 23
    expect(conditions.season.past[key]).toMatchObject({ upTo: 2025 })
    expect(Object.keys(conditions.season.past[key].winters)).toHaveLength(9)
    expect(conditions.season.runs[key]).toMatchObject({ from: TODAY, at: 1000 })
    expect(Object.keys(conditions.season.soFar)).toEqual([key])
  })
  it('asks for earlier winters only once', async () => {
    const first = await gather([trip], null, TODAY, 1000, service().ask)
    const { ask, asked } = service()
    const again = await gather([trip], first.conditions, TODAY, 2000, ask)
    expect(asked.filter((a) => a.includes('2017-11-01'))).toEqual([])
    expect(again.conditions.season.past).toEqual(first.conditions.season.past)
    expect(again.conditions.season.soFar[spotKey(hill)].at).toBe(2000)
  })
  it('keeps the last copy of whatever is down, and says so', async () => {
    const before = (await gather([trip], null, TODAY, 1000, service().ask)).conditions
    const { conditions, failed } = await gather([trip], before, TODAY, 2000, service(['api']).ask)
    expect(failed).toEqual(['forecast (HTTP 429)'])
    expect(conditions.weather!.at).toBe(1000)
    expect(conditions.season.soFar[spotKey(hill)].at).toBe(2000)
    expect((await gather([trip], null, TODAY, 1, service(['api', 'archive-api', 'ensemble-api']).ask)).conditions).toEqual({ at: 1, weather: null, season: NO_SEASON })
  })
  it('forgets mountains that are no longer on a trip, and does nothing without trips', async () => {
    const before = (await gather([trip], null, TODAY, 1000, service().ask)).conditions
    const other = { ...trip, spots: [city], days: [] } as Trip
    const { conditions } = await gather([other], before, TODAY, 2000, service().ask)
    expect(Object.keys(conditions.season.past)).toEqual([spotKey(city)])
    const { ask, asked } = service()
    await gather([], null, TODAY, 1, ask)
    expect(asked).toEqual([])
  })
})

describe('two copies as one', () => {
  it('keeps the newer numbers for each place', () => {
    const at = (n: number) => ({ today: TODAY, at: n, snow: [n] })
    const a = { ...NO_SEASON, soFar: { x: at(1), y: at(5) }, past: { x: { upTo: 2024, winters: {} } } }
    const b = { ...NO_SEASON, soFar: { x: at(3), y: at(4) }, past: { x: { upTo: 2025, winters: {} } } }
    for (const merged of [mergeSeason(a, b), mergeSeason(b, a)]) {
      expect([merged.soFar.x.at, merged.soFar.y.at, merged.past.x.upTo]).toEqual([3, 5, 2025])
    }
  })
  it('does the same for the forecast, and works from one copy alone', () => {
    const w = (at: number, places: Weather['places']) => ({ at, places })
    const day = (snow: number) => [{ snow }] as never
    expect(mergeWeather(w(2, { x: day(2) }), w(1, { x: day(1), y: day(1) }))).toEqual({ at: 2, places: { x: day(2), y: day(1) } })
    expect(mergeWeather(null, w(1, {}))).toEqual({ at: 1, places: {} })
    expect(mergeWeather(null, null)).toBeNull()
  })
})
