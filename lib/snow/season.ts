// Days are counted from October 1, leaving out February 29, so the same number is
// the same calendar day in every winter.

export const SEASON_DAYS = 212 // Oct 1 to Apr 30
const DAY = 86_400_000
const REFERENCE = Date.UTC(2026, 9, 1) // a winter without a Feb 29

/** The year a date's winter began: 2026 for both Dec 2026 and Jan 2027. */
export const winterOf = (date: string) => (date.slice(5) >= '10-01' ? Number(date.slice(0, 4)) : Number(date.slice(0, 4)) - 1)

/** Day number, or -1 outside October to April and on February 29. */
export function dayIndex(date: string): number {
  const md = date.slice(5)
  if (md === '02-29' || (md > '04-30' && md < '10-01')) return -1
  return Math.round((Date.parse(`${md >= '10-01' ? 2026 : 2027}-${md}T00:00:00Z`) - REFERENCE) / DAY)
}

export function indexDate(index: number, winter: number): string {
  const md = new Date(REFERENCE + index * DAY).toISOString().slice(5, 10)
  return `${md >= '10-01' ? winter : winter + 1}-${md}`
}

/** Calendar date and share of the day already gone, somewhere in the world. */
export function localNow(now: Date, timeZone: string): { date: string; gone: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, gone: (Number(parts.hour) + Number(parts.minute) / 60) / 24 }
}

export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
