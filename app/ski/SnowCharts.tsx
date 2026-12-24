'use client'

import { useState, type CSSProperties, type ReactNode } from 'react'
import type { Point } from '@/lib/snow/math'
import { dayIndex, indexDate } from '@/lib/snow/season'
import { FIRST_DAY, type NewSnow } from '@/lib/ski/season'
import { cm, fmt, longDay, monthDay, weekday } from './format'

// The charts on the Snow tab. Lines are SVG stretched to fit, in percent of the
// drawing; everything with text or rounded corners is ordinary HTML on top.

const vars = (v: Record<string, string | number>) => v as CSSProperties
const whole = (n: number) => String(Math.round(n) || 0)
const between = (r: { lo: number; hi: number }) => `${whole(r.lo)} to ${whole(r.hi)}`

/** Room for the tallest value, and round steps up to it. */
function scale(most: number) {
  const top = most * 1.06
  const step = [2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((s) => top / s <= 5) ?? 1000
  return { top, ticks: Array.from({ length: Math.floor(top / step) + 1 }, (_, k) => k * step) }
}

/** A trip's days as day numbers, when it's in this winter. */
export interface TripDays {
  from: number
  to: number
}
export function tripDays(start: string | undefined, end: string | undefined, first: string, last: string): TripDays | null {
  return start && end && end >= first && start <= last ? { from: dayIndex(start), to: dayIndex(end) } : null
}

/** Follows a finger, the mouse or the arrow keys along a chart. */
function useReader(count: number) {
  const [on, setOn] = useState<number | null>(null)
  const clamp = (k: number) => Math.max(0, Math.min(count - 1, k))
  const point = (e: React.PointerEvent, step: number) => {
    const box = e.currentTarget.getBoundingClientRect()
    const at = ((e.clientX - box.left) / box.width) * (count - 1 + step)
    setOn(clamp(step ? Math.floor(at) : Math.round(at)))
  }
  const handlers = (start: number, step: 0 | 1) => ({
    tabIndex: 0,
    onPointerDown: (e: React.PointerEvent) => point(e, step),
    onPointerMove: (e: React.PointerEvent) => point(e, step),
    onPointerLeave: () => setOn(null),
    onFocus: (e: React.FocusEvent) => e.currentTarget.matches(':focus-visible') && setOn(start),
    onBlur: () => setOn(null),
    onKeyDown: (e: React.KeyboardEvent) => {
      const to = { ArrowLeft: (on ?? start) - 1, ArrowRight: (on ?? start) + 1, Home: 0, End: count - 1 }[e.key]
      if (to === undefined) return
      e.preventDefault()
      setOn(clamp(to))
    },
  })
  return { on, handlers }
}

const Key = ({ as, children }: { as: string; children: ReactNode }) => (
  <span className="sk-key"><i className={as} aria-hidden /> {children}</span>
)

const line = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join('')

/** A total through the winter: so far, then what's expected, against a usual winter. */
export function SeasonChart({ name, unit, winter, end, total, ahead, usual, trip, now = 'This winter' }: {
  name: string
  unit: string
  winter: number
  end: number
  total: [day: number, value: number][]
  ahead: Point[]
  usual: Point[]
  trip: TripDays | null
  now?: string
}) {
  const first = FIRST_DAY - 1
  const { on: k, handlers } = useReader(end - first + 1)
  const on = k === null ? null : first + k

  const shown = total.filter(([d]) => d >= first && d <= end)
  const next = ahead.filter((p) => p.i <= end)
  const normal = usual.filter((p) => p.i >= first && p.i <= end && Number.isFinite(p.mid))
  const { top, ticks } = scale(Math.max(10, ...shown.map(([, v]) => v), ...next.map((p) => p.hi), ...normal.map((p) => p.hi)))
  const x = (d: number) => ((d - first) / (end - first)) * 100
  const y = (v: number) => 100 - (v / top) * 100
  const area = (pts: Point[]) => `${line(pts.map((p) => [x(p.i), y(p.hi)]))}${line([...pts].reverse().map((p) => [x(p.i), y(p.lo)])).replace('M', 'L')}Z`
  const spread = normal.some((p) => p.hi > p.lo)

  const joint = next[0]
  const last = next.at(-1)
  const lastUsual = normal.at(-1)
  const today = joint?.i ?? shown.at(-1)?.[0] ?? first

  // Where each line ends up, beside it. Two labels need about a fifth of the height between them.
  const ends = [...(last ? [{ v: last.mid, y: y(last.mid), as: unit }] : []), ...(lastUsual ? [{ v: lastUsual.mid, y: y(lastUsual.mid), as: 'usual' }] : [])].sort((a, b) => a.y - b.y)
  if (ends.length === 2 && ends[1].y - ends[0].y < 20) {
    const middle = Math.max(16, Math.min(88, (ends[0].y + ends[1].y) / 2))
    ends[0].y = middle - 10
    ends[1].y = middle + 10
  }
  const months = Array.from({ length: end - first + 1 }, (_, i) => first + i).filter((d) => indexDate(d, winter).endsWith('-01'))

  const coming = on !== null && on > today ? next.find((p) => p.i === on) : undefined
  const value = on === null ? null : (coming?.mid ?? shown.find(([d]) => d === on)?.[1] ?? null)
  const normalOn = on === null ? undefined : normal.find((p) => p.i === on)

  return (
    <div className="sk-chart">
      <p className="sk-read" aria-live="polite">
        {on === null ? (
          <>
            <Key as="sk-k-now">{now}</Key>
            <Key as="sk-k-next">{next.some((p) => p.hi > p.lo) ? 'Forecast range' : 'Forecast'}</Key>
            {normal.length > 0 && <Key as={spread ? 'sk-k-usual sk-k-spread' : 'sk-k-usual'}>Usual</Key>}
          </>
        ) : (
          <>
            <b>{monthDay(indexDate(on, winter))}: {value === null ? 'no reading' : `${whole(value)} ${unit}`}</b>
            {coming && coming.hi > coming.lo && <span>likely {between(coming)}</span>}
            {normalOn && <span>usual {whole(normalOn.mid)}</span>}
          </>
        )}
      </p>
      <div className="sk-plot sk-has-ends">
        {ticks.map((t) => <span key={t} className="sk-y" style={vars({ '--y': y(t) / 100 })}>{t}</span>)}
        <div
          className="sk-area"
          role="slider"
          aria-label={`${name} by day`}
          aria-valuemin={first}
          aria-valuemax={end}
          aria-valuenow={on ?? today}
          aria-valuetext={`${monthDay(indexDate(on ?? today, winter))}: ${whole(value ?? joint?.mid ?? 0)} ${unit}${normalOn ? `, usual ${whole(normalOn.mid)}` : ''}`}
          {...handlers(today - first, 0)}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            {trip && <rect className="sk-trip-days" x={Math.max(0, x(trip.from - 1))} width={Math.min(100, x(trip.to)) - Math.max(0, x(trip.from - 1))} y="0" height="100" />}
            {ticks.map((t) => <path key={t} className="sk-grid" d={`M0 ${y(t)}H100`} />)}
            {spread && <path className="sk-usual-band" d={area(normal)} />}
            {next.length > 1 && <path className="sk-likely-band" d={area(next)} />}
            {normal.length > 1 && <path className="sk-usual-line" d={line(normal.map((p) => [x(p.i), y(p.mid)]))} />}
            {next.length > 1 && <path className="sk-next-line" d={line(next.map((p) => [x(p.i), y(p.mid)]))} />}
            {shown.length > 1 && <path className="sk-now-line" d={line(shown.map(([d, v]) => [x(d), y(v)]))} />}
            {on !== null && <path className="sk-cross" d={`M${x(on)} 0V100`} />}
          </svg>
          {trip && <span className="sk-note sk-note-trip" style={{ left: `${(Math.max(0, x(trip.from - 1)) + Math.min(100, x(trip.to))) / 2}%` }}>Trip</span>}
          {next.length > 1 && <span className="sk-note sk-note-today" style={{ right: `${100 - x(today)}%` }}>Today</span>}
          {ends.map((l) => <span key={l.as} className="sk-end" style={{ top: `${l.y}%` }}><b>{whole(l.v)}</b>{l.as}</span>)}
          {joint && <i className="sk-dot" style={{ left: `${x(joint.i)}%`, top: `${y(joint.mid)}%` }} />}
          {on !== null && value !== null && <i className="sk-dot" style={{ left: `${x(on)}%`, top: `${y(value)}%` }} />}
        </div>
        {months.map((d) => <span key={d} className={`sk-x${x(d) > 90 ? ' sk-x-end' : ''}`} style={vars({ '--x': x(d) / 100 })}>{fmt(indexDate(d, winter), { month: 'short' })}</span>)}
      </div>
    </div>
  )
}

/** New snow on each day: what fell, then the forecast. */
export function DailyChart({ name, days, winter, trip }: { name: string; days: NewSnow[]; winter: number; trip: TripDays | null }) {
  const now = Math.max(0, days.findIndex((d) => d.ahead))
  const { on, handlers } = useReader(days.length)
  const { top, ticks } = scale(Math.max(8, 1.08 * Math.max(...days.map((d) => Math.max(d.cm, d.likely?.hi ?? 0)))))
  const day = on === null ? null : days[on]
  const tripAt = trip ? days.filter((d) => d.day >= trip.from && d.day <= trip.to).map((d) => days.indexOf(d)) : []
  const slot = (k: number) => `${(k / days.length) * 100}%`
  const high = (d: NewSnow) => Math.max(d.cm, d.likely?.hi ?? 0)
  /** Only the biggest day on each side of today gets its number. */
  const biggest = (list: NewSnow[]) => list.reduce<NewSnow | undefined>((a, d) => (d.cm >= 1 && d.cm > (a?.cm ?? 0) ? d : a), undefined)
  const named = [biggest(days.filter((d) => !d.ahead)), biggest(days.filter((d) => d.ahead))]
  const date = (d: NewSnow) => indexDate(d.day, winter)
  const pct = (v: number) => `${(v / top) * 100}%`
  const at = day ?? days[now]
  return (
    <div className="sk-chart">
      <p className="sk-read" aria-live="polite">
        {day ? (
          <>
            <b>{weekday(date(day))}, {monthDay(date(day))}: {cm(day.cm)} cm</b>
            {day.ahead ? <span>{day.likely ? `forecast, likely ${between(day.likely)}` : 'forecast'}</span> : <span>new snow</span>}
          </>
        ) : (
          <>
            <Key as="sk-k-bar">Fell</Key>
            <Key as="sk-k-bar sk-k-ahead">Forecast</Key>
            {days.some((d) => d.likely) && <Key as="sk-k-range">Likely range</Key>}
          </>
        )}
      </p>
      <div className="sk-plot">
        {ticks.map((t) => <span key={t} className="sk-y" style={vars({ '--y': 1 - t / top })}>{t}</span>)}
        <div
          className="sk-area sk-bars"
          role="slider"
          aria-label={`${name}, new snow by day`}
          aria-valuemin={0}
          aria-valuemax={days.length - 1}
          aria-valuenow={on ?? now}
          aria-valuetext={at && `${longDay(date(at))}: ${cm(at.cm)} cm${at.ahead ? ' forecast' : ''}`}
          {...handlers(now, 1)}
        >
          {tripAt.length > 0 && <span className="sk-on-trip" style={{ left: slot(tripAt[0]), width: slot(tripAt.length) }}><span className="sk-note">Trip</span></span>}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{ticks.map((t) => <path key={t} className="sk-grid" d={`M0 ${100 - (t / top) * 100}H100`} />)}</svg>
          {days.map((d, k) => (
            <span key={d.day} className={['sk-col', d.ahead && 'sk-ahead', on === k && 'sk-on'].filter(Boolean).join(' ')}>
              <i style={{ height: d.cm > 0 ? `max(2px, ${pct(d.cm)})` : 0 }} />
              {d.likely && d.likely.hi >= 0.5 && <u style={{ bottom: pct(d.likely.lo), height: pct(d.likely.hi - d.likely.lo) }} />}
              {on === null && named.includes(d) && <b style={{ bottom: pct(high(d)) }}>{cm(d.cm)}</b>}
            </span>
          ))}
        </div>
        {days.map((d, k) => (k - now) % 7 === 0 && (
          <span key={d.day} className="sk-x sk-x-mid" style={vars({ '--x': (k + 0.5) / days.length })}>{k === now && d.ahead ? 'Today' : monthDay(date(d))}</span>
        ))}
      </div>
    </div>
  )
}

/** Every winter's snow by the same date, this one in colour. */
export function WintersChart({ winters }: { winters: { winter: number; cm: number }[] }) {
  const most = Math.max(1, ...winters.map((w) => w.cm))
  const short = (y: number) => String(y % 100).padStart(2, '0')
  return (
    <ol className="sk-winters">
      {winters.map((w, i) => (
        <li key={w.winter} className={i === winters.length - 1 ? 'sk-this' : undefined} style={vars({ '--h': w.cm / most })}>
          <b>{whole(w.cm)}</b>
          <i />
          <small aria-label={`Winter of ${w.winter} to ${w.winter + 1}`}>{short(w.winter)}/{short(w.winter + 1)}</small>
        </li>
      ))}
    </ol>
  )
}

export interface HillRow {
  id: string
  name: string
  now: number
  total: number
  usual: number | null
  percent: number | null
}

/** The trip's mountains side by side. Picking one shows it in the other charts. */
export function HillsChart({ hills, open, pick, end }: { hills: HillRow[]; open: string; pick: (id: string) => void; end: string }) {
  const most = Math.max(1, ...hills.map((h) => Math.max(h.total, h.usual ?? 0)))
  const pct = (v: number) => `${(v / most) * 100}%`
  return (
    <>
      <p className="sk-read">
        <Key as="sk-k-bar">So far</Key>
        <Key as="sk-k-bar sk-k-ahead">Expected by {end}</Key>
        {hills.some((h) => h.usual) && <Key as="sk-k-mark">Usual by then</Key>}
      </p>
      <div className="sk-hills">
        {hills.map((h) => (
          <button key={h.id} aria-pressed={h.id === open} onClick={() => pick(h.id)}>
            <span><b>{h.name}</b> <span>{whole(h.total)} cm{h.percent !== null && `, ${h.percent}% of usual`}</span></span>
            <span className="sk-track" aria-hidden>
              <i style={{ width: pct(h.now) }} />
              <i className="sk-more" style={{ width: pct(Math.max(0, h.total - h.now)) }} />
              {h.usual !== null && <u style={{ left: pct(h.usual) }} />}
            </span>
          </button>
        ))}
      </div>
    </>
  )
}
