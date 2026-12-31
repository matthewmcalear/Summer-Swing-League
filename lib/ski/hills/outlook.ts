import { addDays, isDate } from '../model'

// The resort's own forecaster writes a few lines for the mountain each day. This picks
// out how much snow to expect overnight, which beats a weather model for one hill.

export interface Night {
  /** Centimetres. */
  lo: number
  hi: number
}

export interface Outlook {
  /** The day it was written. */
  issued: string
  /** Snow expected in the night before each morning, by that morning's date. */
  mornings: Record<string, Night>
}

const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Forecasts older than this are left out. */
const STALE_DAYS = 1

const textOf = (html: string) =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ')

function amount(part: string): Night | null {
  const range = /accumulations? (?:from |of |between )?(\d{1,3})(?:\s*(?:to|and|-|–)\s*(\d{1,3}))? ?cm/i.exec(part) ?? /accumulations? (?:near|around|about|up to) (\d{1,3})() ?cm/i.exec(part)
  if (!range) return null
  const lo = Number(range[1])
  const hi = range[2] ? Number(range[2]) : lo
  return lo <= hi && hi <= 150 ? { lo, hi } : null
}

export function readOutlook(html: string, today: string): Outlook | null {
  const text = textOf(html)
  const on = /ISSUED\s*:\s*[A-Za-z]+,? ([A-Z][a-z]+) (\d{1,2}),? (\d{4})/.exec(text)
  if (!on) return null
  const issued = `${on[3]}-${String(MONTHS.indexOf(on[1]) + 1).padStart(2, '0')}-${on[2].padStart(2, '0')}`
  if (!isDate(issued) || issued < addDays(today, -STALE_DAYS) || issued > addDays(today, 1)) return null

  const from = text.search(/FORECAST \(/)
  const to = text.search(/CONFIDENCE/)
  const body = text.slice(Math.max(0, from), to > from ? to : undefined)
  const heads = [...body.matchAll(/\b(TODAY|TONIGHT|OUTLOOK|NEW YEAR['’]?S (?:DAY|EVE)|(?:SUN|MON|TUES|WEDNES|THURS|FRI|SATUR)DAY(?: NIGHT)?)\s*:/g)]
  const weekday = new Date(`${issued}T00:00:00Z`).getUTCDay()
  const mornings: Record<string, Night> = {}
  heads.forEach((head, i) => {
    const name = head[1]
    const night = name === 'TONIGHT' ? 0 : name.endsWith(' NIGHT') ? (DAYS.indexOf(name.slice(0, -6)) - weekday + 7) % 7 : -1
    if (night < 0) return
    const found = amount(body.slice(head.index + head[0].length, heads[i + 1]?.index))
    if (found) mornings[addDays(issued, night + 1)] = found
  })
  return { issued, mornings }
}

/**
 * A new forecast doesn't mention the night that's ending, so the last word on that one
 * is kept: it's what the mountain woke up to. Later nights go by the new forecast alone.
 */
export function keepMorning(before: Outlook | null, next: Outlook | null): Outlook | null {
  if (!next) return before
  const night = before?.mornings[next.issued]
  return night ? { ...next, mornings: { [next.issued]: night, ...next.mornings } } : next
}
