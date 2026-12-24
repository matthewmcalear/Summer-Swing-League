'use client'

import { useState } from 'react'
import type { NewSnow } from '@/lib/snow/job'
import { shortDate, weekday } from '@/lib/snow/chart'

const snow = (v: number) => (v >= 0.5 ? String(Math.round(v)) : v >= 0.1 ? '<1' : '0')

/** New snow per day: a bar to the middle estimate, a thin line over the likely range. */
export default function Bars({ days, top, start, end, name }: { days: NewSnow['days']; top: number; start: string; end: string; name: string }) {
  const [on, setOn] = useState<number | null>(null)
  const day = on === null ? null : days[on]
  const onTrip = (d: string) => d >= start && d <= end
  return (
    <div className="sn-bars" onPointerLeave={() => setOn(null)}>
      <p className="sn-read" aria-live="polite">
        {day ? (
          <>
            <b>
              {weekday(day.date)}, {shortDate(day.date)}: {snow(day.mid)} cm
            </b>{' '}
            likely {snow(day.lo)} to {snow(day.hi)}
            {day.max !== null && day.min !== null && `, ${day.min}° to ${day.max}°`}
          </>
        ) : (
          <>
            <i className="sn-key-trip" /> Trip days <i className="sn-key-range" /> Likely range
          </>
        )}
      </p>
      <ol>
        {days.map((d, i) => (
          <li key={d.date} className={onTrip(d.date) ? 'sn-on-trip' : undefined}>
            <button
              type="button"
              aria-label={`${name}, ${weekday(d.date)} ${shortDate(d.date)}: ${snow(d.mid)} cm, likely ${snow(d.lo)} to ${snow(d.hi)}`}
              aria-pressed={on === i}
              onPointerEnter={() => setOn(i)}
              onFocus={() => setOn(i)}
              onClick={() => setOn(i)}
            >
              <span className="sn-plot">
                <i className="sn-bar" style={{ height: `${(d.mid / top) * 100}%` }} />
                <i className="sn-range" style={{ bottom: `${(d.lo / top) * 100}%`, height: `${((d.hi - d.lo) / top) * 100}%` }} />
              </span>
              <b>{snow(d.mid)}</b>
              <small>{weekday(d.date).slice(0, 1)}</small>
              <small>{Number(d.date.slice(8))}</small>
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
