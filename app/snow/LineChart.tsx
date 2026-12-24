'use client'

import { useState } from 'react'
import type { SnowTrip } from '@/lib/snow/config'
import type { Line } from '@/lib/snow/job'
import { lineShapes, shortDate } from '@/lib/snow/chart'
import { indexDate } from '@/lib/snow/season'

/** This winter, the projection with its likely range, and a typical winter. */
export default function LineChart({ line, trip, unit, name }: { line: Line; trip: SnowTrip; unit: string; name: string }) {
  const [on, setOn] = useState<number | null>(null)
  const s = lineShapes(line, trip)
  const move = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect()
    setOn(Math.max(s.first, Math.min(s.end, Math.round(s.first + ((e.clientX - box.left) / box.width) * (s.end - s.first)))))
  }
  const ahead = on === null ? undefined : line.projection.find((p) => p.i === on && on > line.today)
  const value = on === null ? null : (ahead?.mid ?? line.measured[on] ?? null)
  const last = line.projection.find((p) => p.i === s.end) ?? line.projection.at(-1)
  return (
    <figure className="sn-line">
      <p className="sn-read" aria-live="polite">
        {on !== null ? (
          <>
            <b>
              {shortDate(indexDate(on, line.winter))}: {value === null ? 'no reading' : `${Math.round(value)} ${unit}`}
            </b>{' '}
            {ahead && `likely ${Math.round(ahead.lo)} to ${Math.round(ahead.hi)}, `}typical {Math.round(line.typical[on])}
          </>
        ) : (
          <>
            <i className="sn-key-now" /> This winter <i className="sn-key-next" /> Projection <i className="sn-key-usual" /> Typical
          </>
        )}
      </p>
      <div
        className="sn-chart"
        role="img"
        aria-label={`${name}: ${Math.round(line.projection[0]?.mid ?? 0)} ${unit} now, typical ${Math.round(line.typical[line.today])}.${last ? ` Projected ${Math.round(last.mid)} ${unit} by ${shortDate(indexDate(last.i, line.winter))}, likely ${Math.round(last.lo)} to ${Math.round(last.hi)}, typical ${Math.round(line.typical[last.i])}.` : ''}`}
      >
        {s.yTicks.map((t) => (
          <span key={t.label} className="sn-y" style={{ '--y': t.y / 100 } as React.CSSProperties}>
            {t.label}
          </span>
        ))}
        <div className="sn-area" onPointerDown={move} onPointerMove={move} onPointerLeave={() => setOn(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <rect className="sn-trip" x={s.trip.x} width={s.trip.end - s.trip.x} y="0" height="100" />
            {s.yTicks.map((t) => (
              <path key={t.label} className="sn-grid" d={`M0 ${t.y}H100`} />
            ))}
            {s.band && <path className="sn-band" d={s.band} />}
            <path className="sn-usual" d={s.typical} />
            <path className="sn-next" d={s.projection} />
            <path className="sn-now" d={s.measured} />
            {on !== null && <path className="sn-cross" d={`M${s.x(on)} 0V100`} />}
          </svg>
          {s.now && <i className="sn-dot" style={{ left: `${s.now.x}%`, top: `${s.now.y}%` }} />}
          {on !== null && value !== null && <i className="sn-dot" style={{ left: `${s.x(on)}%`, top: `${s.y(value)}%` }} />}
          <span className="sn-trip-label" style={{ right: `${100 - s.trip.end}%` }}>
            Trip
          </span>
        </div>
        {s.xTicks.map((t) => (
          <span key={t.label} className="sn-x" style={{ '--x': t.x / 100 } as React.CSSProperties}>
            {t.label}
          </span>
        ))}
      </div>
    </figure>
  )
}
