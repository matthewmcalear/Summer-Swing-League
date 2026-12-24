import type { Weather } from '@/lib/ski/conditions'
import type { Spot } from '@/lib/ski/model'
import { spotKey } from '@/lib/ski/weather'

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
export const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => utc(iso).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' })
export const weekday = (iso: string) => fmt(iso, { weekday: 'short' })
export const monthDay = (iso: string) => fmt(iso, { month: 'short', day: 'numeric' })
export const longDay = (iso: string) => fmt(iso, { weekday: 'long', month: 'short', day: 'numeric' })
export const range = (a: string, b: string) => `${monthDay(a)} to ${a.slice(0, 7) === b.slice(0, 7) ? fmt(b, { day: 'numeric' }) : monthDay(b)}`
export const deg = (n: number) => `${Math.round(n) || 0}°`.replace('-', '−')
export const cm = (n: number) => (n > 0 && n < 1 ? '<1' : String(Math.round(n)))
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

export const daysAt = (weather: Weather | null, spot: Spot | undefined) => (weather && spot ? weather.places[spotKey(spot)] : undefined)
