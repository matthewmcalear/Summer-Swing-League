import { describe, expect, it } from 'vitest'
import { trips, type SnowpackTrip } from './config'
import type { Line, SnowpackView } from './job'
import { dayIndex } from './season'
import { stationReadings } from './stations'

describe('station readings', () => {
  it('names the station, the mountains it speaks for, and stops where the chart does', () => {
    const trip = trips.find((t): t is SnowpackTrip => t.kind === 'snowpack')
    if (!trip) return
    const line: Line = { winter: 2026, today: 80, measured: [1, null], typical: Array(212).fill(1.26), projection: [] }
    const area = trip.areas[0]
    const view = { id: trip.id, kind: 'snowpack', madeAt: '', scores: [], areas: [{ id: area.id, reading: 1, readingAt: 'now', percent: 70, tripPercent: 71, resorts: {}, line }, { id: 'gone', line }] } as unknown as SnowpackView
    const [first, ...rest] = stationReadings(trip, view, '/snow')
    expect(rest).toEqual([])
    expect(first).toMatchObject({ name: area.station.name, unit: 'mm', percent: 70, page: '/snow', near: area.resorts.map(({ lat, lon }) => ({ lat, lon })) })
    expect(first.line.typical).toHaveLength(dayIndex(trip.chartEnd) + 1)
    expect(first.line.typical[0]).toBe(1.3)
  })
})
