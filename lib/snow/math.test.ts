import { describe, expect, it } from 'vitest'
import { trips } from './config'
import { lineShapes, mapSteps, shareText, stepOf } from './chart'
import { readMembers } from './ensemble'
import { gridNormal, pastDepth, pastSnowpack } from './history'
import { scoreRuns } from './job'
import { learnedDepth, mapCell, projectDepth, projectSnowpack, quantiles, refitFactor, seedFresh, stepDepth, totalSnow, typical, type Member } from './math'
import { dayIndex, indexDate, localNow, winterOf } from './season'
import { readSnowpack } from './sources'

const member = (snow: (number | null)[], weight = 1): Member => ({ weight, snow, before: 0 })

describe('snow history', () => {
  // Readings on Dec 23, 2026, and the share of normal they should come out at.
  it.each([
    ['golden', 289, 69],
    ['fernie', 177, 78],
    ['banff', 237, 75],
  ])('%s matches the known Dec 23 figure', (id, reading, percent) => {
    expect(Math.abs((reading / typical(pastSnowpack(id))[dayIndex('2026-12-23')]) * 100 - percent)).toBeLessThan(2)
  })
  it('Selva matches the known Dec 23 figure', () => {
    expect(Math.abs((64.8 / typical(pastDepth('selva_station'))[dayIndex('2026-12-23')]) * 100 - 131)).toBeLessThan(2)
  })
  it('has a full map', () => {
    expect(gridNormal).toHaveLength(77)
    expect(gridNormal.flat().every(Number.isFinite)).toBe(true)
  })
})

describe('season days', () => {
  it('counts the same day the same in every winter', () => {
    expect(dayIndex('2026-10-01')).toBe(0)
    expect(dayIndex('2028-03-01')).toBe(dayIndex('2027-03-01'))
    expect(dayIndex('2028-02-29')).toBe(-1)
    expect(indexDate(dayIndex('2027-01-30'), 2026)).toBe('2027-01-30')
    expect(winterOf('2027-01-02')).toBe(2026)
  })
  it('uses the date at the mountain', () => {
    // In summer, so it holds with and without Alberta's 2026 end to clock changes.
    expect(localNow(new Date('2026-07-01T03:00:00Z'), 'America/Edmonton')).toEqual({ date: '2026-06-30', gone: 21 / 24 })
  })
})

describe('snow math', () => {
  it('counts each model the same, however many runs it has', () => {
    const many = Array.from({ length: 60 }, (): [number, number] => [10, 1 / 60])
    const few = Array.from({ length: 20 }, (): [number, number] => [0, 1 / 20])
    expect(quantiles([...many, ...few], [0.4, 0.6])).toEqual([0, 10])
  })
  it('adds up only runs that cover every day', () => {
    expect(totalSnow([member([1, 2]), member([3, null])], 0, 1, 2)?.mid).toBe(6)
    expect(totalSnow([member([1, null])], 0, 1, 1)).toBeNull()
  })
  it('projects snowpack from the reading, the forecast, then past gains', () => {
    const past = [Array.from({ length: 212 }, (_, i) => i * 3)]
    const p = projectSnowpack({ today: 80, reading: 200, gone: 0.5, members: [member([10, 10, null])], factor: 2, past, end: 83 })
    // 200, then +10 for the rest of today, +20 tomorrow, then +3 a day.
    expect(p.map((x) => x.mid)).toEqual([200, 230, 233, 236])
  })
  it('settles the snow when nothing falls, and never below zero', () => {
    const next = stepDepth({ depth: 100, fresh: 10 }, 0, 0)
    expect(next.depth).toBeCloseTo(100 - 2.91 - 0.86)
    expect(stepDepth({ depth: 1, fresh: 50 }, 0, 0).depth).toBe(0)
    expect(stepDepth({ depth: 50, fresh: 0 }, 10, 0).depth).toBeCloseTo(50 + 1.93 * 5 - 0.43)
    expect(seedFresh([10, 10, 29.3], 2)).toBeCloseTo(10)
  })
  it('widens the depth range with time', () => {
    const past = [Array(212).fill(0.5)]
    const p = projectDepth({ today: 84, depths: Array(85).fill(60), reading: 60, gone: 0, members: [member([1, 1])], past, end: 121 })
    expect(p).toHaveLength(38)
    expect(p[0]).toEqual({ i: 84, lo: 60, mid: 60, hi: 60 })
    expect(p[37].hi - p[37].lo).toBeGreaterThan(p[5].hi - p[5].lo)
  })
  it('leaves out a percentage where it hardly snows', () => {
    const days = Array(212).fill(0)
    expect(mapCell([member([1, 1])], days, 80, 90, 1.4)).toEqual({ soon: 2.8, total: 2.8, normal: null })
    expect(mapCell([member([2, 2])], Array(212).fill(1), 80, 89, 1.4).normal).toBeCloseTo(120)
  })
  it('learns slowly from earlier runs', () => {
    expect(refitFactor(1.5, [])).toBe(1.5)
    expect(refitFactor(1.5, [{ water: 60, gained: 120 }])).toBeCloseTo(1.75)
    expect(refitFactor(1.5, [{ water: 600, gained: 6000 }])).toBeCloseTo(2.1)
    expect(learnedDepth([])).toBe(0)
    expect(learnedDepth(Array(10).fill(-4))).toBe(-2)
  })
})

describe('sources', () => {
  it('reads the 16:00 snowpack and the newest reading', () => {
    const csv = 'DATE(UTC),2A31P Caribou Creek,2C09Q Morrissey\n2026-12-22 16:00,280,1\n2026-12-22 20:00,284,1\n2026-12-23 09:00,286,1\n'
    const r = readSnowpack(csv, ['2A31P'])['2A31P']
    expect(r.daily).toEqual({ '2026-12-22': 280, '2026-12-23': 286 })
    expect(r.latest).toEqual({ value: 284, at: '2026-12-23T09:00:00Z' })
    expect(() => readSnowpack(csv, ['9X'])).toThrow('No readings')
  })
  it('lines forecasts up with today', () => {
    const daily = { time: ['2026-12-23', '2026-12-24', '2026-12-25'], snowfall_sum: [3, 1, 2], snowfall_sum_member01: [4, 5, null] } as never
    expect(readMembers(daily, '2026-12-24', 1)).toEqual([
      { weight: 0.5, before: 3, snow: [1, 2] },
      { weight: 0.5, before: 4, snow: [5, null] },
    ])
    expect(() => readMembers(daily, '2026-12-30', 1)).toThrow()
  })
})

describe('scorecard and charts', () => {
  it('scores a run only once the day is over', () => {
    const made = '2026-12-24'
    const i = dayIndex(made)
    const run = { trip: 'x', made, places: { p: { base: 100, ahead: Array.from({ length: 15 }, (_, d) => ({ lo: 100, mid: 100 + d, hi: 110 })) } } }
    const measured = Array(i + 4).fill(105)
    expect(scoreRuns([run], 'p', 'P', 'mm', measured, i + 3)).toEqual([])
    expect(scoreRuns([run], 'p', 'P', 'mm', measured, i + 4)).toEqual([{ place: 'P', made, for: '2026-12-27', unit: 'mm', predicted: { lo: 0, mid: 3, hi: 10 }, measured: 5 }])
  })
  it('draws a line chart and map steps', () => {
    const line = { winter: 2026, today: 84, measured: Array(85).fill(50), typical: Array(212).fill(60), projection: [{ i: 84, lo: 50, mid: 50, hi: 50 }, { i: 85, lo: 40, mid: 55, hi: 90 }] }
    const s = lineShapes(line, trips[0])
    expect(s.xTicks.map((t) => t.label)).toEqual(['Nov', 'Dec', 'Jan'])
    expect(s.yTicks.at(-1)?.label).toBe('100')
    expect(`${s.measured}${s.band}`).not.toMatch(/NaN|undefined/)
    expect(mapSteps([{ soon: 127, total: 1, normal: 1 }], 'soon')).toEqual([0, 25, 50, 75, 100, 125])
    expect(stepOf(127, [0, 25, 50, 75, 100, 125])).toBe(5)
  })
  it('writes a short message', () => {
    const view = { kind: 'depth', reading: 61, percent: 126, trip: { lo: 67, mid: 90, hi: 133 }, snow: { soon: { lo: 1, mid: 50, hi: 80 } } } as never
    expect(shareText(trips[1], view)).toBe('Selva snow check. 61 cm on the ground now, 126% of normal. Looks like about 90 cm for the trip, and 50 cm of new snow in the next 2 weeks.')
  })
})
