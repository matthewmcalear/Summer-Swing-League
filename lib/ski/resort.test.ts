import { describe, expect, it } from 'vitest'
import { allStopped, isOpen, readAvalanche, readCount, readReport } from './resort'

const snow = { newSnowOvernight: '4', newSnow7days: '55', snowPack: '139', runsOpen: '123', runsGroomed: '56', runOfTheDay: 'Cedar%20Centre', saveDate: 'Wed%20Jan%2009%202030%2011%3A22%3A18%20GMT-0600%20%28Mountain%20Daylight%20Time%29' }
const lifts = { liftStatusGreatBear: 'Open', liftStatusPolarPeak: 'Closed', openTimeGreatBear: 'Opens%20at%209%3A30am', saveDate: '' }
const areas = { bowlStatusCedarHigh: 'Closed', bowlStatusCedarLow: 'Open', bowlStatusSnakeRidge: 'Stand%20By' }

describe('readReport', () => {
  const report = readReport(snow, lifts, areas)
  it('reads numbers, names and times from the resort’s encoded text', () => {
    expect(report).toMatchObject({ overnight: 4, week: 55, base: 139, runsOpen: 123, bestGroomed: 'Cedar Centre', snowAt: Date.UTC(2030, 0, 9, 17, 22, 18), liftsAt: null })
    expect(report.lifts).toEqual({ GreatBear: true, PolarPeak: false })
    expect(report.areas).toEqual({ CedarHigh: false, CedarLow: true, SnakeRidge: false })
  })
  it('leaves blanks blank', () => {
    expect(readReport({ newSnowOvernight: '', newSnow7days: '%', snowPack: 'n/a' }, {}, {})).toMatchObject({ overnight: null, week: null, base: null, bestGroomed: '', lifts: {}, areas: {} })
  })
  it('needs every lift and at least one slope', () => {
    expect(isOpen(report, ['GreatBear'], ['CedarHigh', 'CedarLow'])).toBe(true)
    expect(isOpen(report, ['GreatBear'], ['CedarHigh'])).toBe(false)
    expect(isOpen(report, ['GreatBear', 'PolarPeak'], ['CedarLow'])).toBe(false)
  })
  it('says nothing about the slopes once every lift has stopped', () => {
    const night = readReport(snow, { liftStatusGreatBear: 'Closed', liftStatusPolarPeak: 'Closed' }, { bowlStatusCedarLow: 'Closed' })
    expect(allStopped(night)).toBe(true)
    expect(isOpen(night, ['GreatBear'], ['CedarLow'])).toBeNull()
    expect([allStopped(report), allStopped(null), allStopped(readReport(snow, {}, {}))]).toEqual([false, false, false])
  })
  it('counts snow the way the resort gives it', () => {
    expect(readCount({ ...snow, newSnow24: '6' })).toEqual({ overnight: 4, day: 6, week: 55, base: 139, at: Date.UTC(2030, 0, 9, 17, 22, 18) })
  })
  it('says nothing when the resort doesn’t', () => {
    expect(isOpen(report, ['GreatBear'], ['Renamed'])).toBeNull()
    expect(isOpen(report, [], [])).toBeNull()
    expect(isOpen(null, ['GreatBear'], [])).toBeNull()
  })
})

describe('readAvalanche', () => {
  const body = (display: unknown) => ({ report: { dangerRatings: [{ ratings: { alp: { rating: { display } } } }] } })
  it('takes today’s rating at the top', () => {
    expect(readAvalanche(body('3 - Considerable'))).toBe('Considerable')
  })
  it('ignores anything that isn’t one', () => {
    for (const x of [body('No Rating'), body(3), {}, null]) expect(readAvalanche(x)).toBeNull()
  })
})
