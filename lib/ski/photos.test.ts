import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanTrip, type Trip } from './model'
import { dayPhoto, tripPhoto } from './photos'

const horse = { name: 'Horse', lat: 51.3, lon: -117.05 }
const louise = { name: 'Louise', lat: 51.44, lon: -116.16 }
const selva = { name: 'Selva', lat: 46.555, lon: 11.76 }
const glacier = { name: 'Glacier', lat: 46.428, lon: 11.912 }
const city = { name: 'City', lat: 51.05, lon: -114.07 }
const spot = (id: string, p: typeof horse) => ({ ...p, id, elev: 1500 })
const trip = (spots: object[], days: object[] = []): Trip => cleanTrip({ id: 'a', name: 'A', start: '2030-01-05', end: '2030-01-09', spots, days })!

describe('photos', () => {
  it('gives a trip its best mountain, and nothing to a place it has no photo of', () => {
    expect(tripPhoto(trip([spot('horse', horse), spot('louise', louise)]))?.file).toBe('lake-louise')
    expect(tripPhoto(trip([spot('horse', horse)]))?.file).toBe('kicking-horse')
    expect(tripPhoto(trip([spot('city', city)]))).toBeUndefined()
  })
  it('gives a day the place it goes to, not the one it leaves from', () => {
    const t = trip([spot('selva', selva), spot('city', city)], [
      { date: '2030-01-05', title: 'Out', text: '', spot: 'selva', stops: [selva, glacier] },
      { date: '2030-01-06', title: 'Home', text: '', spot: 'selva' },
      { date: '2030-01-07', title: 'Town', text: '', spot: 'city' },
    ])
    expect(t.days.map((d) => dayPhoto(t, d)?.file)).toEqual(['marmolada', 'sassolungo', undefined])
  })
  it('has both sizes of every photo it names', () => {
    for (const p of [horse, louise, selva, glacier, { ...horse, lat: 49.46, lon: -115.09 }, { ...horse, lat: 45.57, lon: 6.83 }, { ...horse, lat: 46.21, lon: -74.58 }]) {
      const photo = tripPhoto(trip([spot('x', p)]))!
      for (const end of ['', '-small']) expect(existsSync(join(process.cwd(), `public/ski/photos/${photo.file}${end}.webp`))).toBe(true)
    }
  })
})
