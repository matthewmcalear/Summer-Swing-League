import { describe, expect, it } from 'vitest'
import { addDays } from './model'
import { forecastUrl, freshSnow, nextGoodDay, readForecast, summarizeWinters, verdict, yearsBack, type DayWeather } from './weather'

const D = '2030-01-10'
const week = (...over: Partial<DayWeather>[]): DayWeather[] =>
  over.map((o, i) => ({ date: addDays(D, i), code: 3, max: -5, min: -12, snow: 0, rain: 0, gust: 20, freezing: 500, ...o }))

describe('forecast', () => {
  it('asks for each place at its own height', () => {
    const url = new URL(forecastUrl([{ id: 'a', name: 'A', lat: 1, lon: 2, elev: 300 }, { id: 'b', name: 'B', lat: 3, lon: 4, elev: 500 }]))
    expect(url.searchParams.get('latitude')).toBe('1,3')
    expect(url.searchParams.get('elevation')).toBe('300,500')
  })
  const values = (model: string, v: Record<string, (number | null)[]>) => Object.fromEntries(Object.entries(v).map(([k, list]) => [`${k}_${model}`, list]))
  it('adds showers to rain, takes the midday freezing level and skips days with no temperature', () => {
    const daily = { time: [D, addDays(D, 1)], ...values('ecmwf_ifs', { weather_code: [61, null], temperature_2m_max: [3, null], temperature_2m_min: [1, null], snowfall_sum: [null, null], rain_sum: [2, null], showers_sum: [1.5, null], wind_gusts_10m_max: [30, null] }) }
    const days = readForecast({ daily, hourly: { time: [`${D}T00:00`, `${D}T12:00`], freezing_level_height_ecmwf_ifs: [null, null], freezing_level_height_gfs_global: [100, 1800] } } as never)
    expect(days).toEqual([{ date: D, code: 61, max: 3, min: 1, snow: 0, rain: 3.5, gust: 30, freezing: 1800 }])
  })
  it('adds up the snow between one afternoon and the next morning', () => {
    const time = [15, 16, 17, 23].map((h) => `${D}T${h}:00`).concat(['00', '08', '09', '10'].map((h) => `${addDays(D, 1)}T${h}:00`))
    const hourly = { time, ...values('ecmwf_ifs', { snowfall: [9, 9, 1, 1, 1, null, 1, 9] }), ...values('gfs_global', { snowfall: [0, 0, 0, 0, 0, 0.5, 0, 0] }) }
    const daily = { time: [D, addDays(D, 1)], ...values('ecmwf_ifs', { temperature_2m_max: [-5, -5], temperature_2m_min: [-9, -9], snowfall_sum: [20, 12] }) }
    expect(readForecast({ daily, hourly } as never, 2).map((d) => d.early)).toEqual([undefined, 9])
  })
  it('trusts the European model, and the American one only where that stops', () => {
    const daily = {
      time: [D, addDays(D, 1)],
      ...values('ecmwf_ifs', { temperature_2m_max: [-5, null], temperature_2m_min: [-9, null], snowfall_sum: [4, null] }),
      ...values('gfs_global', { temperature_2m_max: [-1, -2], temperature_2m_min: [-3, -4], snowfall_sum: [0, 1] }),
    }
    expect(readForecast({ daily } as never, 2.5).map((d) => [d.max, d.snow])).toEqual([[-5, 10], [-2, 2.5]])
  })
})

describe('freshSnow', () => {
  it('counts three days', () => {
    expect(freshSnow(week({ snow: 9 }, { snow: 4 }, { snow: 3 }, { snow: 2 }), addDays(D, 3))).toEqual({ cm: 9, rained: false })
  })
  it('counts only what fell after rain', () => {
    expect(freshSnow(week({ snow: 20 }, { rain: 10, snow: 5, max: 3 }, { snow: 3 }), addDays(D, 2))).toEqual({ cm: 3, rained: true })
  })
})

describe('verdict', () => {
  const last = (...over: Partial<DayWeather>[]) => verdict(week(...over), addDays(D, over.length - 1))?.label
  it('names what matters most', () => {
    expect(last({ rain: 12, snow: 20, max: 2 })).toBe('Rain')
    expect(last({ rain: 12, max: 2 }, { max: -4 })).toBe('Icy after rain')
    expect(last({ rain: 12, max: 2 }, { max: 3 })).toBe('Slushy')
    expect(last({ rain: 12, max: 2 }, { snow: 18 })).toBe('Powder')
    expect(last({ snow: 18, gust: 95 })).toBe('Very windy')
    expect(last({ max: -25 })).toBe('Bitterly cold')
    expect(last({ snow: 6 }, {})).toBe('Fresh snow')
    expect(last({ code: 1 })).toBe('Clear')
    expect(last({})).toBe('No new snow')
    expect(last({ snow: 2 })).toBe('A little snow')
    expect(last({ snow: 4.7 })).toBe('Fresh snow')
  })
  it('says which day the snow came from when it fell earlier', () => {
    const on = (i: number, ...over: Partial<DayWeather>[]) => verdict(week(...over), addDays(D, i))?.from
    expect(on(0, { snow: 14 })).toBeUndefined()
    expect(on(1, { snow: 14 }, { snow: 3 })).toBe(D)
    expect(on(2, { snow: 14 }, { snow: 3 }, {})).toBe(D)
    expect(on(2, { snow: 4 }, { snow: 9 }, {})).toBe(addDays(D, 1))
    expect(on(2, {}, {}, {})).toBeUndefined()
    expect(on(1, { snow: 30, rain: 9, max: 3 }, { snow: 6 })).toBeUndefined()
  })
  it('ignores "rain" far below freezing, but not freezing rain', () => {
    expect(last({ rain: 4, snow: 12, max: -4 })).toBe('Fresh snow')
    expect(last({ rain: 4, code: 66, max: -2 })).toBe('Rain')
  })
  it('says nothing about days outside the forecast', () => {
    expect(verdict(week({}), addDays(D, 5))).toBeNull()
  })
})

describe('nextGoodDay', () => {
  it('prefers the first powder day over an earlier dusting', () => {
    expect(nextGoodDay(week({}, { snow: 6 }, { snow: 14 }, { snow: 1 }), D)).toMatchObject({ date: addDays(D, 2), cm: 20 })
  })
  it('wants much more snow on top of a frozen soaking', () => {
    expect(nextGoodDay(week({ rain: 45, max: 10 }, {}, { snow: 3 }, { snow: 3 }), D)).toBeNull()
    expect(nextGoodDay(week({ rain: 45, max: 10 }, {}, { snow: 9 }, { snow: 9 }), D)).toMatchObject({ date: addDays(D, 3), cm: 18 })
  })
  it('ignores rain, sunshine without snow, and days too far out to trust', () => {
    expect(nextGoodDay(week({ rain: 20, max: 3 }, { code: 0 }), D)).toBeNull()
    expect(nextGoodDay(week({}, {}, {}, {}, {}, {}, {}, { snow: 40 }), D)).toBeNull()
  })
})

describe('earlier winters', () => {
  it('handles Feb 29', () => {
    expect(yearsBack('2028-02-29', 1)).toBe('2027-02-28')
    expect(yearsBack('2030-03-05', 8)).toBe('2022-03-05')
  })
  it('averages the totals and leaves out winters with no data', () => {
    const w = (snow: (number | null)[], t: (number | null)[]) => ({ time: ['', ''], snowfall_sum: snow, temperature_2m_max: t, temperature_2m_min: t })
    expect(summarizeWinters([w([10, 20], [-2, -4]), w([0, 10], [0, 2]), w([null, null], [null, null])] as never)).toEqual({ winters: 2, snow: 20, snowLow: 10, snowHigh: 30, max: -1, min: -1 })
    expect(summarizeWinters([])).toBeNull()
    expect(summarizeWinters([w([10, 20], [-2, -4])] as never, 1.4)?.snow).toBeCloseTo(42)
  })
})
