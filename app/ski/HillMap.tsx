'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Expand, LocateFixed, Minimize, RotateCcw, TrendingDown } from 'lucide-react'
import type { Area, Group, Guide } from '@/lib/ski/hills/guide'
import { nearestTo, points, spotIn, type Level, type Run } from '@/lib/ski/hills/hill'

// The mountain as a picture you can zoom: runs, lifts and the guide's areas on top,
// and where the phone is. It needs no map service, so it works without signal.

const INK: Record<Level, string> = { green: '#1c8a43', blue: '#1b62d1', black: '#16191c', double: '#16191c' }
export const GROUP_INK: Record<Group, string> = { solo: '#00917c', with: '#c46a00', not: '#c8281f' }
/** An area is drawn like a highlighter pen, this many of the picture's pixels wide. */
const PEN = 34
const PLAIN = 0.5
/** Zooming in this far, in doublings from the whole picture, brings on more names. */
const SOME_NAMES = 0.85
const ALL_NAMES = 1.75

const at = (x: number, y: number): [number, number] => [-y, x]
const latLngs = (line: number[]) => points(line).map(([x, y]) => at(x, y))
/** Runs in their colours, each on a white edge that keeps it clear of the trees. Widths are in ski.css. */
const draw = (runs: Run[]) => [
  ...runs.map((r) => L.polyline(latLngs(r.line), { className: 'sk-under', color: '#fff', interactive: false })),
  ...runs.map((r) => L.polyline(latLngs(r.line), { className: r.name ? 'sk-line' : 'sk-line sk-link', color: INK[r.level], dashArray: r.level === 'double' ? '4 4' : undefined, interactive: false })),
]

interface Name {
  html: string
  cls: string
  x: number
  y: number
  /** Width on the screen, roughly. */
  wide: number
  from: number
  to: number
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const mark = (level?: Level) => (level ? `<i class="sk-lv sk-lv-${level}"></i>` : '')

function middle(line: number[]): [number, number] {
  const p = points(line)
  const steps = p.slice(1).map(([x, y], i) => Math.hypot(x - p[i][0], y - p[i][1]))
  let left = steps.reduce((a, b) => a + b, 0) / 2
  for (let i = 0; i < steps.length; i++) {
    if (left <= steps[i]) {
      const t = steps[i] ? left / steps[i] : 0
      return [p[i][0] + t * (p[i + 1][0] - p[i][0]), p[i][1] + t * (p[i + 1][1] - p[i][1])]
    }
    left -= steps[i]
  }
  return p[0]
}

const xy = ({ x, y }: L.Point) => ({ x, y })

const partOf = (area: Area) => (r: Run) => !!r.name && area.runs.includes(r.name) && (!area.levels || area.levels.includes(r.level))

type Here = { state: 'off' | 'looking' | 'blocked' | 'lost' | 'away' } | { state: 'on'; words: string }
const HERE = {
  looking: 'Finding you…',
  lost: 'Can’t find you yet. It works best outside.',
  away: 'You’re not on the mountain yet.',
  blocked: 'Location is off. Allow it for this site in your phone’s settings.',
}

export default function HillMap({ guide, areas, numbers, picked, onPick, shut }: { guide: Guide; areas: Area[]; numbers: Map<string, number>; picked?: string; onPick: (id: string) => void; shut: string[] }) {
  const { data } = guide
  const [w, h] = data.size
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const pens = useRef<{ id: string; line: L.Polyline; spot: number[] }[]>([])
  const pick = useRef(onPick)
  const [close, setClose] = useState(false)
  const [full, setFull] = useState(false)
  const [steep, setSteep] = useState(false)
  const [here, setHere] = useState<Here>({ state: 'off' })
  const [find, setFind] = useState(0)
  const whole = useMemo(() => L.latLngBounds(at(0, h), at(w, 0)), [w, h])

  useEffect(() => {
    pick.current = onPick
  })

  // The picture, the runs and the lifts.
  useEffect(() => {
    if (!box.current) return
    const m = L.map(box.current, { crs: L.CRS.Simple, zoomSnap: 0, zoomDelta: 0.7, wheelPxPerZoomLevel: 110, zoomControl: false, attributionControl: false, maxBounds: whole, maxBoundsViscosity: 1, minZoom: -6, maxZoom: 0.6, bounceAtZoomLimits: false })
    map.current = m
    m.createPane('steep').style.zIndex = '210'
    m.createPane('pens').style.zIndex = '390'
    L.imageOverlay(guide.picture, whole, { pane: 'tilePane' }).addTo(m)
    draw(data.runs).forEach((line) => line.addTo(m))

    let widest = false
    const fit = (keep: boolean) => {
      m.invalidateSize({ animate: false, pan: false })
      const least = m.getBoundsZoom(whole)
      m.setMinZoom(least)
      if (!keep || widest) m.fitBounds(whole, { animate: false })
    }
    const moved = () => {
      widest = m.getZoom() < m.getMinZoom() + 0.04
      // With the whole mountain in view, a finger scrolls the page; zoomed in, it moves the map.
      if (widest) m.dragging.disable()
      else m.dragging.enable()
      setClose(!widest)
      // Lines are thin on the whole mountain, so it isn't lost under them.
      box.current?.style.setProperty('--k', String(Math.min(1, 0.46 + 0.45 * (m.getZoom() - m.getMinZoom()))))
    }
    m.on('zoomend', moved)
    fit(false)
    moved()
    const resized = new ResizeObserver(() => fit(true))
    resized.observe(box.current)
    return () => {
      resized.disconnect()
      m.remove()
      map.current = null
    }
  }, [guide.picture, data, whole])

  useEffect(() => {
    if (!steep || !map.current) return
    const layer = L.imageOverlay(guide.steep, whole, { pane: 'steep' }).addTo(map.current)
    return () => {
      layer.remove()
    }
  }, [steep, guide.steep, whole])

  // Lifts, dashed when the resort says they're shut.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const group = L.layerGroup().addTo(m)
    for (const l of data.lifts) {
      const off = shut.includes(l.name)
      L.polyline(latLngs(l.line), { className: 'sk-under', color: '#fff', interactive: false }).addTo(group)
      L.polyline(latLngs(l.line), { className: 'sk-line', color: off ? '#8b949b' : '#d3211b', dashArray: off ? '3 6' : undefined, interactive: false }).addTo(group)
      const [, , x, y] = l.line
      L.circleMarker(at(x, y), { radius: 3.2, color: '#fff', weight: 1.2, fillColor: off ? '#8b949b' : '#d3211b', fillOpacity: 1, interactive: false }).addTo(group)
    }
    return () => {
      group.remove()
    }
  }, [data, shut])

  // The areas, with their numbers.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const group = L.layerGroup().addTo(m)
    pens.current = areas.map((area) => {
      const runs = data.runs.filter(partOf(area))
      const ink = GROUP_INK[area.group]
      const line = L.polyline(runs.map((r) => latLngs(r.line)), { pane: 'pens', color: ink, opacity: PLAIN, lineCap: 'round', lineJoin: 'round', bubblingMouseEvents: false }).addTo(group)
      line.on('click', () => pick.current(area.id))
      const spot = area.at ?? (() => {
        const mid = line.getBounds().getCenter()
        const all = runs.flatMap((r) => points(r.line))
        const near = all.sort((a, b) => Math.hypot(a[0] - mid.lng, a[1] + mid.lat) - Math.hypot(b[0] - mid.lng, b[1] + mid.lat))[0]
        return near ?? [mid.lng, -mid.lat]
      })()
      L.marker(at(spot[0], spot[1]), { icon: L.divIcon({ className: 'sk-num', html: `<b style="background:${ink}">${numbers.get(area.id)}</b>`, iconSize: [40, 40] }), title: area.name, alt: `${numbers.get(area.id)}: ${area.name}`, zIndexOffset: 1000 })
        .on('click', () => pick.current(area.id))
        .addTo(group)
      return { id: area.id, line, spot }
    })
    const thicken = () => pens.current.forEach(({ line }) => line.setStyle({ weight: Math.max(8, PEN * 2 ** m.getZoom()) }))
    thicken()
    m.on('zoomend', thicken)
    return () => {
      m.off('zoomend', thicken)
      group.remove()
      pens.current = []
    }
  }, [areas, data, numbers])

  // Names, as many as fit.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const mine = areas.map(partOf)
    const longest = new Map<string, Run>()
    for (const r of data.runs) {
      const key = `${r.name}|${r.level}`
      if (r.name && r.len > (longest.get(key)?.len ?? 0)) longest.set(key, r)
    }
    const runNames = [...longest.values()].map((r) => ({ r, picked: mine.some((is) => is(r)) })).sort((a, b) => Number(b.picked) - Number(a.picked) || b.r.len - a.r.len)
    const names: Name[] = [
      ...guide.bowls.map((b): Name => ({ html: escape(b.name), cls: 'sk-bowl', x: b.at[0], y: b.at[1], wide: b.name.length * 9 + 6, from: 0, to: 1.7 })),
      ...guide.places.map((p): Name => ({ html: escape(p.name), cls: `sk-spot-name sk-is-${p.kind}`, x: p.at[0], y: p.at[1], wide: p.name.length * 6.4 + 26, from: p.name === 'Village' ? 0 : SOME_NAMES, to: 9 })),
      ...data.lifts.map((l): Name => ({ html: escape(l.name), cls: `sk-lift${shut.includes(l.name) ? ' sk-shut' : ''}`, x: (l.line[0] + l.line[2]) / 2, y: (l.line[1] + l.line[3]) / 2, wide: l.name.length * 6.4 + 14, from: SOME_NAMES, to: 9 })),
      ...runNames.map(({ r, picked: on }): Name => {
        const [x, y] = middle(r.line)
        return { html: mark(r.level) + escape(r.name!), cls: 'sk-run', x, y, wide: r.name!.length * 6.4 + 26, from: on ? SOME_NAMES : ALL_NAMES, to: 9 }
      }),
    ]
    const group = L.layerGroup().addTo(m)
    const shown = names.map((n) => ({ n, marker: L.marker(at(n.x, n.y), { icon: L.divIcon({ className: 'sk-name', html: `<span class="${n.cls}">${n.html}</span>`, iconSize: [0, 0] }), interactive: false, keyboard: false }) }))
    const place = () => {
      const deep = m.getZoom() - m.getMinZoom()
      // The areas' numbers keep their place.
      const taken = pens.current.map(({ spot }) => ({ ...xy(m.latLngToLayerPoint(at(spot[0], spot[1]))), half: 14 }))
      for (const { n, marker } of shown) {
        const p = m.latLngToLayerPoint(at(n.x, n.y))
        const half = n.wide / 2
        const fits = deep >= n.from && deep < n.to && !taken.some((t) => Math.abs(t.x - p.x) < t.half + half + 3 && Math.abs(t.y - p.y) < 21)
        if (fits) {
          taken.push({ x: p.x, y: p.y, half })
          marker.addTo(group)
        } else marker.remove()
      }
    }
    place()
    m.on('zoomend', place)
    return () => {
      m.off('zoomend', place)
      group.remove()
    }
  }, [areas, data, guide, shut])

  // The area picked on the map or in the list.
  useEffect(() => {
    const m = map.current
    if (!m) return
    for (const { id, line } of pens.current) line.setStyle({ opacity: !picked ? PLAIN : id === picked ? 0.62 : 0.2 })
    const line = pens.current.find((p) => p.id === picked)?.line
    if (line) m.flyToBounds(line.getBounds(), { padding: [34, 34], maxZoom: -0.35, duration: 0.7 })
  }, [picked, areas])

  // Where the phone is.
  useEffect(() => {
    if (!find) return
    const m = map.current
    if (!m || !navigator.geolocation) return
    const group = L.layerGroup().addTo(m)
    let first = true
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const spot = spotIn(data, coords.latitude, coords.longitude)
        group.clearLayers()
        if (!spot) return setHere({ state: 'away' })
        const p = at(spot.x, spot.y)
        L.circle(p, { radius: Math.min(coords.accuracy, 400) / data.view.metres, color: '#0a84ff', weight: 1, opacity: 0.6, fillOpacity: 0.14, interactive: false }).addTo(group)
        L.marker(p, { icon: L.divIcon({ className: 'sk-me', iconSize: [20, 20] }), interactive: false, zIndexOffset: 2000 }).addTo(group)
        const on = nearestTo(data, spot.x, spot.y)
        const high = `${(Math.round(spot.elev / 10) * 10).toLocaleString('en-US')} m`
        setHere({ state: 'on', words: on ? `You’re by ${on.name}, at ${high}.` : `You’re at ${high}.` })
        if (first) m.flyTo(p, Math.max(m.getZoom(), m.getMinZoom() + 1.9), { duration: 0.7 })
        first = false
      },
      (e) => setHere({ state: e.code === e.PERMISSION_DENIED ? 'blocked' : 'lost' }),
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
    )
    return () => {
      navigator.geolocation.clearWatch(watch)
      group.remove()
    }
  }, [find, data])

  // Full screen is a layer over the page: phones don't let a page have the real thing.
  useEffect(() => {
    if (!full) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false)
    document.addEventListener('keydown', key)
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', key)
      document.documentElement.style.overflow = ''
    }
  }, [full])

  const fill = () => {
    setFull(true)
    // Held upright, the whole mountain would only be a strip across the middle.
    const m = map.current
    if (m && window.innerHeight > window.innerWidth) setTimeout(() => m.setZoom(Math.max(m.getZoom(), m.getMinZoom() + 1), { animate: false }), 60)
  }
  const locate = () => {
    setHere({ state: 'geolocation' in navigator ? 'looking' : 'blocked' })
    setFind((n) => n + 1)
  }

  return (
    <div className={`sk-hillmap${full ? ' sk-full' : ''}`}>
      <div ref={box} className="sk-hillmap-box" role="region" aria-label="Map of the mountain" />
      <div className="sk-map-tools">
        <button type="button" onClick={() => (full ? setFull(false) : fill())} aria-label={full ? 'Close full screen' : 'Full screen'}>{full ? <Minimize size={20} aria-hidden /> : <Expand size={20} aria-hidden />}</button>
        <button type="button" onClick={locate} aria-label="Where am I" aria-pressed={here.state === 'on'}><LocateFixed size={20} aria-hidden /></button>
        <button type="button" onClick={() => setSteep(!steep)} aria-label="Show how steep it is" aria-pressed={steep}><TrendingDown size={20} aria-hidden /></button>
        {close && <button type="button" onClick={() => map.current?.flyToBounds(whole, { duration: 0.6 })} aria-label="Whole mountain"><RotateCcw size={19} aria-hidden /></button>}
      </div>
      {steep && (
        <p className="sk-steep-key">
          <span>Steeper than</span>
          <i style={{ background: '#ffc400' }} /> 25°
          <i style={{ background: '#f26e14' }} /> 30°
          <i style={{ background: '#c41428' }} /> 35°
        </p>
      )}
      {here.state !== 'off' && (
        <p className="sk-here" role="status">
          {here.state === 'on' ? here.words : HERE[here.state]}
        </p>
      )}
    </div>
  )
}
