import { describe, expect, it } from 'vitest'
import type { Daily } from '@/lib/snow/ensemble'
import type { Member } from '@/lib/snow/math'
import { addDays, cleanTrip } from './model'
import { FIRST_DAY, buildSeason, dayNumber, mountains, nextTwoWeeks, percentOfUsual, readWinters, standing, totalOn, usualOn, winterNow, type Runs } from './season'
import type { DayWeather } from './weather'

const WINTER_DAYS = 181 // November 1 to April 30
const TODAY = '2026-11-11' // ten days counted
const daily = (from: string, snow: (number | null)[]) => ({ time: snow.map((_, i) => addDays(from, i)), snowfall_sum: snow }) as unknown as Daily
const forecast = (from: string, snow: number[]) => snow.map((cm, i) => ({ date: addDays(from, i), snow: cm }) as DayWeather)
const steady = (cm: number) => Array.from({ length: WINTER_DAYS }, () => cm)
const past = { 2023: steady(1), 2024: steady(2), 2025: steady(3) }
const runs = (...snow: number[][]): Runs => ({ from: TODAY, members: snow.map((s): Member => ({ weight: 1 / snow.length, before: 0, snow: s })) })
const build = (more: Partial<Parameters<typeof buildSeason>[0]> = {}) => buildSeason({ today: TODAY, soFar: Array(10).fill(1), past, forecast: forecast(TODAY, [5, 0, 5]), ...more })!

describe('reading the archive', () => {
  it('starts each winter on November 1 and leaves out summer', () => {
    const w = readWinters(daily('2023-10-31', [9, 1, 2]), 2)
    expect(w).toEqual({ 2023: [2, 4] })
    expect(readWinters(daily('2024-04-29', [1, 1, 9]))[2023]).toHaveLength(WINTER_DAYS)
  })
  it('counts February 29 with the 28th, and a gap as no snow', () => {
    const w = readWinters(daily('2024-02-27', [1, 2, 4, 8]))[2023]
    expect(w.slice(-3)).toEqual([1, 6, 8])
    expect(readWinters(daily('2023-11-01', [1, null, 2, null]))[2023]).toEqual([1, 0, 2])
  })
  it('knows when there is a winter to count', () => {
    expect(winterNow('2026-10-31')).toBeNull()
    expect(winterNow('2026-11-01')).toBe(2026)
    expect(winterNow('2027-04-30')).toBe(2026)
    expect(winterNow('2028-02-29')).toBe(2027)
    expect(winterNow('2027-07-01')).toBeNull()
  })
})

describe('season', () => {
  it('adds up what fell and compares it with the usual winter', () => {
    const s = build()
    expect(s.total.at(-1)).toEqual([FIRST_DAY + 9, 10])
    expect(usualOn(s, s.last)).toMatchObject({ mid: 20 })
    expect(percentOfUsual(s, s.last)).toBe(50)
    expect(s.winters.map((w) => [w.winter, w.cm])).toEqual([[2023, 10], [2024, 20], [2025, 30], [2026, 10]])
  })
  it('carries on with the forecast, then at the usual pace to the end of the trip', () => {
    const s = build({ until: '2026-11-15' })
    expect(s.ahead.map((p) => p.mid)).toEqual([10, 15, 15, 20, 22, 24])
    expect(s.end).toBe(dayNumber('2026-11-15'))
    expect(s.ahead.at(-1)!.hi).toBeGreaterThan(24)
  })
  it('stops at the end of the forecast for a trip that is over, or in another winter', () => {
    expect(build({ until: '2026-11-05' }).end).toBe(dayNumber('2026-11-13'))
    expect(build({ until: '2028-01-05' }).end).toBe(dayNumber('2026-11-13'))
  })
  it('fills a late archive from the forecast’s own past days', () => {
    const s = build({ soFar: Array(9).fill(1), forecast: forecast(addDays(TODAY, -3), [7, 7, 4, 5]) })
    expect(s.total.at(-1)).toEqual([FIRST_DAY + 9, 13])
    expect(s.days.filter((d) => d.ahead).map((d) => d.cm)).toEqual([5])
  })
  it('gives a likely range that always holds the forecast', () => {
    const s = build({ runs: runs([1, 0, 1], [2, 0, 2]), forecast: forecast(TODAY, [5, 0, 5]) })
    const end = totalOn(s, s.forecastEnd)!
    expect([end.lo, end.mid, end.hi]).toEqual([12, 20, 20])
    expect(s.days.at(-1)!.likely).toMatchObject({ lo: 1, hi: 5 })
    expect(nextTwoWeeks(s)).toEqual({ days: 3, lo: 2, mid: 10, hi: 10 })
  })
  it('scales the runs to the mountain by the run both maps share', () => {
    // The coarse map gives this place twice the snow.
    const s = build({ runs: { ...runs([10, 0, 10], [20, 0, 20]), main: [10, 0, 14] }, forecast: forecast(TODAY, [5, 0, 6]) })
    expect(totalOn(s, s.forecastEnd)).toMatchObject({ lo: 20, hi: 30 })
  })
  it('uses runs from the day before, and does without them', () => {
    const s = build({ runs: { ...runs([9, 1, 1], [9, 3, 3]), from: addDays(TODAY, -1) }, forecast: forecast(TODAY, [2, 2]) })
    expect(totalOn(s, s.forecastEnd)).toMatchObject({ lo: 12, mid: 14, hi: 16 })
    expect(build().ahead.every((p) => p.lo === p.mid)).toBe(true)
  })
  it('says where this winter stands', () => {
    expect(standing(build())).toBe('lowest of 4 winters')
    expect(standing(build({ soFar: Array(10).fill(2.5) }))).toBe('second-highest of 4 winters')
    expect(standing(build({ soFar: [] }))).toBeNull()
  })
  it('has nothing to show in summer', () => {
    expect(buildSeason({ today: '2027-07-01', soFar: [], past })).toBeNull()
  })
})

describe('mountains', () => {
  const spots = ['a', 'b', 'c'].map((id) => ({ id, name: id, lat: 1, lon: 1, elev: 1 }))
  const ids = (more: object) => mountains(cleanTrip({ id: 't', name: 'T', spots, ...more })!).map((s) => s.id)
  it('charts the ones on ski days, in that order', () => {
    const day = (date: string, spot: string, ski: boolean) => ({ date, title: 'x', spot, ski })
    expect(ids({ start: '2027-01-01', end: '2027-01-03', days: [day('2027-01-01', 'a', false), day('2027-01-02', 'c', true), day('2027-01-03', 'b', true)] })).toEqual(['c', 'b'])
  })
  it('falls back to the trip’s main place, or every local hill', () => {
    expect(ids({ start: '2027-01-01', end: '2027-01-03' })).toEqual(['a'])
    expect(ids({})).toEqual(['a', 'b', 'c'])
  })
})
