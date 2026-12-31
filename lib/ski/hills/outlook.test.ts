import { describe, expect, it } from 'vitest'
import { keepMorning, readOutlook } from './outlook'

// Made up, in the layout the resort's page uses. January 9, 2030 is a Wednesday.
const page = (body: string, issued = 'Wednesday January 9, 2030 11:15 MDT') =>
  `<style>.a{}</style><p><strong>ISSUED:</strong> ${issued}</p><p><b>SYNOPSIS</b>: Accumulation from 90 to 99 cm TONIGHT: elsewhere.</p><h4>FERNIE ALPINE RESORT FORECAST (1615 metres):</h4>${body}<p><b>CONFIDENCE/DISCUSSION</b>: Accumulation from 70 to 80 cm.</p>`
const line = (name: string, text: string) => `<p><strong>${name}</strong>: ${text}</p>`

describe('readOutlook', () => {
  it('gives each night’s snow to the morning after', () => {
    const html = page(line('TODAY', 'Snow. Accumulation from 3 to 6 cm.') + line('TONIGHT', 'Snow, heavy at times. Accumulation from 8 to 15&nbsp;cm. Low -5.') + line('THURSDAY', 'Cloudy.') + line('THURSDAY NIGHT', 'Accumulation near 4 cm.') + line('OUTLOOK', '') + line('SUNDAY NIGHT', 'Accumulation of 2-5 cm.'))
    expect(readOutlook(html, '2030-01-09')).toEqual({ issued: '2030-01-09', mornings: { '2030-01-10': { lo: 8, hi: 15 }, '2030-01-11': { lo: 4, hi: 4 }, '2030-01-14': { lo: 2, hi: 5 } } })
  })
  it('leaves out nights without a number', () => {
    expect(readOutlook(page(line('TONIGHT', 'Flurries. Minor accumulation possible.')), '2030-01-09')?.mornings).toEqual({})
  })
  it('doesn’t trust an old forecast or a page it can’t read', () => {
    const html = page(line('TONIGHT', 'Accumulation from 8 to 15 cm.'))
    expect(readOutlook(html, '2030-01-10')).not.toBeNull()
    expect(readOutlook(html, '2030-01-11')).toBeNull()
    expect(readOutlook(html, '2029-12-01')).toBeNull()
    expect(readOutlook('<p>Closed for the season</p>', '2030-01-09')).toBeNull()
    expect(readOutlook(page('', 'Wednesday Smarch 9, 2030'), '2030-01-09')).toBeNull()
  })
})

describe('keepMorning', () => {
  const night = (lo: number, hi: number) => ({ lo, hi })
  const evening = { issued: '2030-01-09', mornings: { '2030-01-10': night(8, 15), '2030-01-11': night(5, 9) } }
  it('keeps the night that’s ending when the morning’s forecast comes out', () => {
    expect(keepMorning(evening, { issued: '2030-01-10', mornings: { '2030-01-11': night(1, 2) } })?.mornings).toEqual({ '2030-01-10': night(8, 15), '2030-01-11': night(1, 2) })
  })
  it('lets a newer forecast drop a night that’s still ahead', () => {
    expect(keepMorning(evening, { issued: '2030-01-10', mornings: {} })?.mornings).toEqual({ '2030-01-10': night(8, 15) })
    expect(keepMorning(evening, { issued: '2030-01-09', mornings: {} })?.mornings).toEqual({})
  })
  it('stays as it was when nothing new could be read', () => {
    expect(keepMorning(evening, null)).toBe(evening)
    expect(keepMorning(null, evening)).toBe(evening)
  })
})
