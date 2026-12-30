import { beforeEach, describe, expect, it, vi } from 'vitest'

const HOUR = 3_600_000
const rows = new Map<string, number>()
let skiAt = Date.UTC(2026, 11, 28, 18)
const refreshSki = vi.fn(async () => {})
const buildTrip = vi.fn(async (trip: { id: string }, before: unknown) => ({ trip: trip.id, before }))
const views: Record<string, number> = {}
const saveRun = vi.fn(async () => {})

vi.mock('@/lib/ski/refresh', () => ({ refreshSki: () => refreshSki() }))
vi.mock('@/lib/ski/store', () => ({
  readConditions: async () => ({ at: 0, weather: { places: {}, at: skiAt }, season: { past: {}, soFar: { a: { at: Date.UTC(2026, 11, 28, 18) } }, runs: { a: { at: Date.UTC(2026, 11, 28, 12) } } } }),
}))
vi.mock('./job', () => ({ buildTrip: (trip: { id: string }, _now: Date, _saved: unknown, _memory: unknown, before: unknown) => buildTrip(trip, before) }))
vi.mock('./store', () => ({
  memory: {},
  readSaved: async () => [],
  readView: async (trip: string) => (trip in views ? { id: trip, madeAt: new Date(views[trip]).toISOString() } : null),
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

const { lastRuns, nextTurn, startAsked, startRun } = await import('./run')
const { trips } = await import('./config')

const at = (iso: string) => Date.parse(iso)
const run = async (iso: string) => (await startRun(new Date(iso)))?.()

beforeEach(() => {
  rows.clear()
  Object.keys(views).forEach((k) => delete views[k])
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

describe('startAsked', () => {
  const ask = async (iso: string) => {
    const work = await startAsked(new Date(iso))
    await work?.()
    return !!work
  }
  it('refreshes what isn’t new, without the maps', async () => {
    for (const t of trips) views[t.id] = at('2026-12-28T17:00:00Z')
    expect(await ask('2026-12-28T18:20:00Z')).toBe(false) // 20 minutes and 80 minutes old
    expect(await ask('2026-12-28T18:35:00Z')).toBe(true)
    expect(refreshSki).toHaveBeenCalledTimes(1)
    expect(saveRun).not.toHaveBeenCalled()
    expect(await ask('2026-12-28T19:05:00Z')).toBe(true)
    expect(saveRun).toHaveBeenCalledTimes(trips.length)
    for (const [trip, before] of buildTrip.mock.calls) expect(before).toMatchObject({ id: trip.id })
  })
  it('leaves the turns alone and runs once however often it’s pressed', async () => {
    rows.set('next-refresh', at('2026-12-28T21:40:00Z'))
    const both = [await startAsked(new Date('2026-12-28T19:05:00Z')), await startAsked(new Date('2026-12-28T19:06:00Z'))]
    expect(both.map((x) => !!x)).toEqual([true, false])
    expect(rows.get('next-refresh')).toBe(at('2026-12-28T21:40:00Z'))
  })
  it('doesn’t count a trip that’s over', async () => {
    for (const t of trips) views[t.id] = at(`${t.end}T12:00:00Z`)
    skiAt = at('2028-01-01T00:00:00Z')
    expect(await ask('2028-01-01T00:10:00Z')).toBe(false)
    skiAt = Date.UTC(2026, 11, 28, 18)
  })
})

it('says when things were last refreshed, by the oldest part of the charts', async () => {
  rows.set('next-ski', at('2026-12-28T18:40:00Z'))
  const { ski, snow } = await lastRuns()
  expect(ski).toEqual({ forecast: '2026-12-28T18:00:00.000Z', charts: '2026-12-28T12:00:00.000Z', next: '2026-12-28T18:40:00.000Z' })
  expect(snow.next).toBeNull()
})
