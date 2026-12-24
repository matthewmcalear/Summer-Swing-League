import { describe, expect, it } from 'vitest'
import { camFor, camsFor } from './cams'
import { snowFactor } from './known'
import { cleanTrip, type Spot } from './model'

const at = (id: string, lat: number, lon: number, more: Partial<Spot> = {}): Spot => ({ id, name: id, lat, lon, elev: 1500, ...more })
const horse = at('horse', 51.3, -117.05)
const city = at('city', 51.05, -114.07)
const nowhere = at('nowhere', 40, 0)

describe('snow at a known mountain', () => {
  it('goes by the resort’s own counts, then what came with the trip', () => {
    expect(snowFactor({ ...horse, snowFactor: 9 })).toBeCloseTo(3.2)
    expect(snowFactor({ ...nowhere, snowFactor: 1.4 })).toBe(1.4)
    expect(snowFactor(nowhere)).toBe(1)
  })
})

describe('live cameras', () => {
  it('finds a mountain by where it is', () => {
    expect(camFor(horse)).toContain('kickinghorseresort.com')
    expect(camFor(nowhere)).toBeUndefined()
  })
  it('uses the page that came with the trip first', () => {
    expect(camFor({ ...horse, cams: 'https://example.com/cams' })).toBe('https://example.com/cams')
  })
  it('lists mountains in the order of the trip, then only the roads it drives', () => {
    const trip = cleanTrip({ id: 't', name: 'T', spots: [horse, city, at('louise', 51.44, -116.16)], days: [{ date: '2030-01-01', title: 'A', spot: 'louise' }, { date: '2030-01-02', title: 'B', spot: 'horse' }] })!
    const { mountains, roads } = camsFor(trip)
    expect(mountains.map((c) => c.name)).toEqual(['louise', 'horse'])
    expect(roads.map((c) => c.name)).toEqual(['Alberta highways', 'BC Highway 1'])
    expect(camsFor(cleanTrip({ id: 't', name: 'T', spots: [nowhere] })!)).toEqual({ mountains: [], roads: [] })
  })
})
