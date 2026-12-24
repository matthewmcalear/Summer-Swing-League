import type { SnowTrip } from './config'
import type { Line, TripView } from './job'
import { dayIndex } from './season'

/** What a weather station has measured this winter, and where that's heading. The same numbers as /snow. */
export interface StationReading {
  name: string
  elev: number
  /** Water in the snow, mm, or depth, cm. */
  unit: 'mm' | 'cm'
  readingAt: string
  /** Of a typical winter, today. */
  percent: number
  line: Line
  /** The mountains it speaks for. */
  near: { lat: number; lon: number }[]
  page: string
}

export function stationReadings(trip: SnowTrip, view: TripView, page: string): StationReading[] {
  const days = dayIndex(trip.chartEnd) + 1
  const trim = (line: Line): Line => ({ ...line, typical: line.typical.slice(0, days).map((v) => Number(v.toFixed(1))) })
  const place = ({ lat, lon }: { lat: number; lon: number }) => ({ lat, lon })
  if (trip.kind === 'depth' && view.kind === 'depth') {
    const { name, elev } = trip.station
    return [{ name, elev, unit: 'cm', readingAt: view.readingAt, percent: view.percent, line: trim(view.line), near: [place(trip.town)], page }]
  }
  if (trip.kind === 'snowpack' && view.kind === 'snowpack') {
    return view.areas.flatMap((a): StationReading[] => {
      const area = trip.areas.find((x) => x.id === a.id)
      if (!area) return []
      const { name, elev } = area.station
      return [{ name, elev, unit: 'mm', readingAt: a.readingAt, percent: a.percent, line: trim(a.line), near: area.resorts.map(place), page }]
    })
  }
  return []
}
