'use client'

import { useState } from 'react'
import { LAYERS, MAP_ASPECT, borderPaths, mapCells, mapSteps, mapX, mapY, stepOf, type Layer } from '@/lib/snow/chart'
import type { Cell } from '@/lib/snow/math'

/** Expected new snow in quarter-degree squares, with real borders. */
export default function SnowMap({ cells, labels, until }: { cells: Cell[]; labels: { name: string; lat: number; lon: number; main?: boolean }[]; until: string }) {
  const [layer, setLayer] = useState<Layer>('soon')
  const [on, setOn] = useState<number | null>(null)
  const unit = layer === 'normal' ? '%' : ' cm'
  const steps = mapSteps(cells, layer)
  const nearest = (lat: number, lon: number) => mapCells.reduce((best, c, i) => (Math.hypot(c.lat - lat, c.lon - lon) < Math.hypot(mapCells[best].lat - lat, mapCells[best].lon - lon) ? i : best), 0)
  const main = labels.find((l) => l.main)
  const shown = on ?? (main ? nearest(main.lat, main.lon) : 0)
  const town = labels.find((l) => nearest(l.lat, l.lon) === shown)
  const value = cells[shown]?.[layer] ?? null
  return (
    <div className="sn-map-box">
      <div className="sn-layers" role="group" aria-label="Map layer">
        {LAYERS.map((l) => (
          <button key={l.id} type="button" aria-pressed={l.id === layer} onClick={() => setLayer(l.id)}>
            {l.id === 'total' ? `Total to ${until}` : l.label}
          </button>
        ))}
      </div>
      <p className="sn-read" aria-live="polite">
        <b>
          {town ? `Around ${town.name}` : 'This square'}: {value === null ? 'rarely snows' : `${Math.round(value)}${unit}`}
        </b>{' '}
        {value !== null && (layer === 'normal' ? `of usual new snow to ${until}` : 'of new snow')}
      </p>
      <div className={`sn-map sn-${layer}`} style={{ aspectRatio: MAP_ASPECT }} onPointerLeave={() => setOn(null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Map of the Dolomites. ${labels.map((l) => `${l.name} ${Math.round(cells[nearest(l.lat, l.lon)]?.[layer] ?? 0)}${unit}`).join(', ')}.`}>
          {mapCells.map((c, i) => (
            <rect key={i} className={cells[i]?.[layer] == null ? 'sn-none' : `sn-s${stepOf(cells[i][layer]!, steps)}`} x={c.x} y={c.y} width={c.w + 0.05} height={c.h + 0.05} onPointerEnter={() => setOn(i)} onClick={() => setOn(i)} />
          ))}
          {borderPaths.map((d, i) => (
            <path key={i} className="sn-border" d={d} />
          ))}
          {on !== null && <rect className="sn-pick" x={mapCells[on].x} y={mapCells[on].y} width={mapCells[on].w} height={mapCells[on].h} />}
        </svg>
        {labels.map((l) => (
          <span key={l.name} className={l.main ? 'sn-town sn-main' : 'sn-town'} style={{ left: `${mapX(l.lon)}%`, top: `${mapY(l.lat)}%` }}>
            {l.name}
          </span>
        ))}
      </div>
      <ol className={`sn-legend sn-${layer}`} aria-label="Colours">
        {steps.map((s, i) => (
          <li key={s}>
            <i className={`sn-s${i}`} />
            {i === steps.length - 1 ? `${s}+` : s}
            {i === 0 && unit}
          </li>
        ))}
      </ol>
      <p className="sn-sub">Each square is judged at the height of its middle, so valleys show less than the peaks around them.{layer === 'normal' && ' Blank squares rarely get snow.'}</p>
    </div>
  )
}
