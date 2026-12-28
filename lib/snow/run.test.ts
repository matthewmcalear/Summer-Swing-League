import { beforeEach, describe, expect, it, vi } from 'vitest'

const HOUR = 3_600_000
const rows = new Map<string, number>()
const refreshSki = vi.fn(async () => {})
const buildTrip = vi.fn(async (trip: { id: string }) => ({ trip: trip.id }))
const saveRun = vi.fn(async () => {})

vi.mock('@/lib/ski/refresh', () => ({ refreshSki: () => refreshSki() }))
vi.mock('@/lib/ski/store', () => ({
  readConditions: async () => ({ at: 0, weather: { places: {}, at: Date.UTC(2026, 11, 28, 18) }, season: { past: {}, soFar: { a: { at: Date.UTC(2026, 11, 28, 18) } }, runs: { a: { at: Date.UTC(2026, 11, 28, 12) } } } }),
}))
vi.mock('./job', () => ({ buildTrip: (trip: { id: string }) => buildTrip(trip) }))
vi.mock('./store', () => ({
  memory: {},
  readSaved: async () => [],
  readView: async () => null,
  saveRun: () => saveRun(),
  readNext: async (job: string) => rows.get(job) ?? null,
  setNext: async (job: string, at: number) => void rows.set(job, at),
  // As in the database: one caller gets the job, and only once it's due.
  claim: async (job: string, now: number, until: number) => {
    if ((rows.get(job) ?? 0) > now) return false
    rows.set(job, until)
    return true
  },
}))

const { lastRuns, nextTurn, startRun } = await import('./run')
const { trips } = await import('./config')

const at = (iso: string) => Date.parse(iso)
const run = async (iso: string) => (await startRun(new Date(iso)))?.()

beforeEach(() => {
  rows.clear()
  vi.clearAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('turns', () => {
  it('come round at the same times every day', () => {
    expect(nextTurn(at('2026-12-28T17:15:00Z'), 12 * HOUR)).toBe(at('2026-12-28T21:40:00Z'))
    expect(nextTurn(at('2026-12-28T21:40:00Z'), 12 * HOUR)).toBe(at('2026-12-29T09:40:00Z'))
    expect(nextTurn(at('2026-12-28T17:15:00Z'), 3 * HOUR)).toBe(at('2026-12-28T18:40:00Z'))
    expect(nextTurn(at('2026-12-28T23:59:00Z'), 3 * HOUR)).toBe(at('2026-12-29T00:40:00Z'))
  })
})

describe('startRun', () => {
  it('refreshes both, then only /ski until the next half day', async () => {
    await run('2026-12-28T09:41:00Z')
    expect(refreshSki).toHaveBeenCalledTimes(1)
    expect(saveRun).toHaveBeenCalledTimes(trips.length)

    expect(await startRun(new Date('2026-12-28T12:39:00Z'))).toBeNull()
    await run('2026-12-28T12:41:00Z')
    expect(refreshSki).toHaveBeenCalledTimes(2)
    expect(saveRun).toHaveBeenCalledTimes(trips.length)

    await run('2026-12-28T21:41:00Z')
    expect(saveRun).toHaveBeenCalledTimes(2 * trips.length)
  })

  it('gives a job to one caller at a time', async () => {
    const [first, second] = [await startRun(new Date('2026-12-28T09:41:00Z')), await startRun(new Date('2026-12-28T09:42:00Z'))]
    expect(first).not.toBeNull()
    expect(second).toBeNull()
  })

  it('tries again soon after a failure, and still does the rest', async () => {
    refreshSki.mockRejectedValueOnce(new Error('no answer'))
    buildTrip.mockRejectedValueOnce(new Error('no answer'))
    const before = Date.now()
    await run('2026-12-28T09:41:00Z')
    expect(saveRun).toHaveBeenCalledTimes(trips.length - 1)
    for (const key of ['next-ski', 'next-refresh']) {
      expect(rows.get(key)! - before).toBeGreaterThanOrEqual(45 * 60_000)
      expect(rows.get(key)! - before).toBeLessThan(46 * 60_000)
    }
  })
})

it('says when things were last refreshed, by the oldest part of the charts', async () => {
  rows.set('next-ski', at('2026-12-28T18:40:00Z'))
  const { ski, snow } = await lastRuns()
  expect(ski).toEqual({ forecast: '2026-12-28T18:00:00.000Z', charts: '2026-12-28T12:00:00.000Z', next: '2026-12-28T18:40:00.000Z' })
  expect(snow.next).toBeNull()
})
