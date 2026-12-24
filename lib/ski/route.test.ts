import { describe, expect, it } from 'vitest'
import { amountRange, costSummary } from './costs'
import { cleanTrip } from './model'
import { dayStops, legs, places } from './route'

const trip = cleanTrip({
  id: 't',
  name: 'T',
  spots: [{ id: 'hill', name: 'Hill', lat: 50, lon: 10, elev: 2000 }, { id: 'city', name: 'City', lat: 48, lon: 11, elev: 400 }],
  days: [
    { date: '2030-01-01', title: 'Drive', spot: 'hill', stops: [{ name: 'City', lat: 48, lon: 11 }, { name: 'Hill', lat: 50, lon: 10 }], path: [[48, 11], [49, 10.5], [50, 10]] },
    { date: '2030-01-02', title: 'Ski', spot: 'hill', ski: true },
    { date: '2030-01-03', title: 'Back', spot: 'city' },
  ],
})!

describe('trip map', () => {
  it('uses stops, or the forecast place', () => {
    expect(dayStops(trip, '2030-01-01').map((s) => s.name)).toEqual(['City', 'Hill'])
    expect(dayStops(trip, '2030-01-02').map((s) => s.name)).toEqual(['Hill'])
    expect(dayStops(trip, '2031-01-02')).toEqual([])
  })
  it('draws roads where known and joins the rest', () => {
    expect(legs(trip)).toEqual([
      { date: '2030-01-01', points: [[48, 11], [49, 10.5], [50, 10]], road: true },
      { date: '2030-01-03', points: [[50, 10], [48, 11]], road: false },
    ])
  })
  it('starts a day with its own stops there, not at the day before', () => {
    const stops = [{ name: 'A', lat: 46, lon: 11 }, { name: 'B', lat: 46.5, lon: 11 }]
    const t = { ...trip, days: [trip.days[0], { ...trip.days[1], stops }] }
    expect(legs(t)[1].points).toEqual([[46, 11], [46.5, 11]])
  })
  it('lists each place once with its days', () => {
    expect(places(trip).map((p) => [p.name, p.dates.length])).toEqual([['City', 2], ['Hill', 2]])
    expect(places({ ...trip, days: [] }).map((p) => p.name)).toEqual(['Hill', 'City'])
  })
  it('drops map points that make no sense', () => {
    const t = cleanTrip({ id: 't', name: 'T', spots: [{ id: 'a', name: 'A', lat: 1, lon: 1, elev: 1 }], days: [{ date: '2030-01-01', title: 'X', stops: [{ name: 'B', lat: 999, lon: 1 }], path: [[1, 2], [999, 1], 'x', [1]] }] })!
    expect(t.days[0]).toEqual({ date: '2030-01-01', title: 'X', text: '', links: [] })
  })
})

describe('costs', () => {
  it('reads amounts', () => {
    expect(amountRange('about 1,100')).toEqual([1100, 1100])
    expect(amountRange('590–690')).toEqual([590, 690])
    expect(amountRange('500–1,300')).toEqual([500, 1300])
    expect(amountRange('630.05')).toEqual([630.05, 630.05])
    expect(amountRange('free')).toBeNull()
  })
  it('splits paid from still to pay', () => {
    expect(costSummary([{ label: 'a', amount: '100', paid: true }, { label: 'b', amount: '20–30', paid: false }, { label: 'c', amount: '?', paid: false }])).toEqual({ paid: 100, low: 20, high: 30 })
  })
})
