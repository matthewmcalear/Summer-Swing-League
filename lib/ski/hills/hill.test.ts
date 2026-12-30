import { describe, expect, it } from 'vitest'
import type { Trip } from '../model'
import type { ResortReport } from '../resort'
import type { DayWeather } from '../weather'
import { FERNIE } from './fernie'
import { atFirstChair, dayKind } from './guide'
import { nearestTo, points, spotIn, steepness } from './hill'
import { hillDays, hillOn } from './index'

const hill = FERNIE.data

describe('spotIn', () => {
  // Lift ends from OpenStreetMap, whose places in the picture are in the data too.
  const ends: [string, 'top' | 'bottom', number, number][] = [
    ['Great Bear Express', 'top', 49.4620421, -115.1188133],
    ['Timber Bowl Express', 'bottom', 49.4615416, -115.0871119],
    ['White Pass Quad', 'top', 49.4446353, -115.1125739],
    ['Haul Back T-bar', 'bottom', 49.4736035, -115.1148947],
  ]
  it.each(ends)('puts the %s’s %s station where it is on the map', (name, end, lat, lon) => {
    const lift = hill.lifts.find((l) => l.name === name)!
    const [x, y] = end === 'bottom' ? lift.line : lift.line.slice(2)
    const spot = spotIn(hill, lat, lon)!
    // Within about 20 m on the ground.
    expect(Math.hypot(spot.x - x, spot.y - y)).toBeLessThan(10)
    expect(Math.abs(spot.elev - lift[end])).toBeLessThan(15)
  })
  it('says when a place is off the map', () => {
    expect(spotIn(hill, 49.504, -115.063)).toBeNull()
    expect(spotIn(hill, NaN, NaN)).toBeNull()
  })
})

describe('nearestTo', () => {
  it('names the run or lift underneath, and nothing far from both', () => {
    const cruiser = points(hill.runs.find((r) => r.name === 'Cruiser')!.line)
    expect(nearestTo(hill, ...cruiser[Math.floor(cruiser.length / 2)])).toEqual({ name: 'Cruiser', level: 'blue' })
    expect(nearestTo(hill, 2500, 1800)).toBeNull()
  })
})

describe('the Fernie guide', () => {
  it('only names runs, lifts and areas that exist', () => {
    const names = new Set(hill.runs.map((r) => r.name))
    for (const area of FERNIE.areas) {
      for (const run of [...area.runs, ...(area.measure ?? [])]) expect(names, `${area.name}: ${run}`).toContain(run)
      expect(steepness(hill, area.measure ?? area.runs, area.levels), area.name).not.toBeNull()
    }
    const ids = FERNIE.areas.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const day of Object.values(FERNIE.days)) for (const step of day.steps) if (step.area) expect(ids).toContain(step.area)
    for (const lift of hill.lifts) expect(FERNIE.liftNames, lift.name).toHaveProperty([lift.name])
  })
  it('keeps blacks out of the runs for skiing alone', () => {
    for (const area of FERNIE.areas.filter((a) => a.group === 'solo')) {
      const runs = hill.runs.filter((r) => r.name && area.runs.includes(r.name) && (!area.levels || area.levels.includes(r.level)))
      expect(runs.map((r) => r.level).every((l) => l === 'blue' || l === 'green'), area.name).toBe(true)
    }
  })
  it('keeps every run inside the picture', () => {
    const [w, h] = hill.size
    for (const r of hill.runs) for (const [x, y] of points(r.line)) expect(x >= 0 && x <= w && y >= 0 && y <= h, r.name).toBe(true)
  })
})

describe('dayKind', () => {
  const day = (over: Partial<DayWeather>): DayWeather => ({ date: '2030-01-10', code: 3, max: -5, min: -12, snow: 0, rain: 0, gust: 20, freezing: 500, ...over })
  const model = (d: DayWeather) => dayKind(d, atFirstChair(d.date, d, null, null, String))
  it('goes by what’s on the ground at the first chair', () => {
    expect(model(day({ snow: 9, early: 8 }))).toBe('powder')
    expect(model(day({ snow: 2, early: 9 }))).toBe('powder') // most of it fell the evening before
    expect(model(day({ snow: 9, early: 1 }))).toBe('snowing')
    expect(model(day({ code: 1, early: 1, snow: 1 }))).toBe('clear')
    expect(model(day({}))).toBe('plain')
    expect(model(day({ snow: 7 }))).toBe('powder') // saved before the page split the days
    expect(dayKind(undefined, null)).toBe('plain')
  })
  it('trusts the resort’s count over its forecaster, and both over the model', () => {
    const d = day({ snow: 2, early: 2 })
    const outlook = { issued: '2030-01-09', mornings: { '2030-01-10': { lo: 8, hi: 15 } } }
    const report = { overnight: 3, snowAt: 1 } as ResortReport
    expect(atFirstChair(d.date, d, outlook, null, () => '')).toEqual({ lo: 8, hi: 15, from: 'resort' })
    expect(dayKind(d, { lo: 8, hi: 15, from: 'resort' })).toBe('powder')
    expect(atFirstChair(d.date, d, outlook, report, () => '2030-01-09')?.from).toBe('resort') // yesterday's count
    expect(atFirstChair(d.date, d, outlook, report, () => '2030-01-10')).toEqual({ lo: 3, hi: 3, from: 'measured' })
    expect(atFirstChair(d.date, undefined, null, null, () => '')).toBeNull()
  })
})

describe('hillOn', () => {
  const spot = (id: string, lat: number, lon: number) => ({ id, name: id, lat, lon, elev: 1500 })
  const trip = (spots: Trip['spots'], days: Partial<Trip['days'][number]>[]) => ({ id: 't', name: 'T', place: '', summary: '', spots, days: days.map((d) => ({ title: 'x', text: '', links: [], ...d })), bookings: [], todos: [], costs: [], tips: [], links: [] }) as unknown as Trip
  const fernie = spot('fernie', 49.462, -115.087)
  const other = spot('other', 51.3, -117.05)
  it('finds a mountain with a guide, wherever it is in the trip', () => {
    expect(hillOn(trip([other, fernie], []))).toMatchObject({ hill: { id: 'fernie' }, spot: { id: 'fernie' } })
    expect(hillOn(trip([other], []))).toBeNull()
  })
  it('counts the days that start there, not the day you arrive', () => {
    const town = { name: 'Fernie', lat: 49.504, lon: -115.063 }
    const away = { name: 'Away', lat: 51.05, lon: -114.07 }
    const t = trip([other, fernie], [
      { date: '2030-01-01', spot: 'other' },
      { date: '2030-01-02', spot: 'fernie', stops: [away, town] },
      { date: '2030-01-03', spot: 'fernie' },
      { date: '2030-01-04', spot: 'other', stops: [town, away] },
    ])
    expect(hillDays(t, hillOn(t)!.hill).map((d) => d.date)).toEqual(['2030-01-03', '2030-01-04'])
  })
})
