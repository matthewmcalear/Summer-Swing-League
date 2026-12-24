'use client'

import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Trip } from '@/lib/ski/model'
import { dayStops, legs, places } from '@/lib/ski/route'

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services'
const BASES = {
  map: `${ESRI}/World_Topo_Map/MapServer/tile/{z}/{y}/{x}`,
  photo: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
}
const CREDIT = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>, <a href="https://www.opensnowmap.org" target="_blank" rel="noreferrer">OpenSnowMap</a>, Esri'

/**
 * The trip on a map with ski runs and lifts. With a `date`, that day is picked out
 * and framed; without one, the whole trip is. `note` is the line under a place's name.
 */
export default function TripMap({ trip, date, note, small }: { trip: Trip; date?: string; note?: (place: { name: string; lat: number; lon: number; dates: string[] }) => string; small?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const drawn = useRef<L.LayerGroup | null>(null)
  const base = useRef<L.TileLayer | null>(null)
  const [photo, setPhoto] = useState(false)

  useEffect(() => {
    if (!box.current) return
    // Beside the plan, a finger on the map should still scroll the page: use two to move it.
    const touch = matchMedia('(pointer: coarse)').matches
    const m = L.map(box.current, { scrollWheelZoom: !small, dragging: !(small && touch), maxZoom: 17, zoomSnap: 0.5 }).setView([trip.spots[0].lat, trip.spots[0].lon], 12)
    m.attributionControl.setPrefix(false).addAttribution(CREDIT)
    L.tileLayer('https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png', { minZoom: 9, maxZoom: 18, zIndex: 2 }).addTo(m)
    map.current = m
    drawn.current = L.layerGroup().addTo(m)
    const resized = new ResizeObserver(() => m.invalidateSize())
    resized.observe(box.current)
    return () => {
      resized.disconnect()
      m.remove()
      map.current = null
    }
  }, [trip.spots, small])

  useEffect(() => {
    if (!map.current) return
    base.current?.remove()
    base.current = L.tileLayer(photo ? BASES.photo : BASES.map, { maxZoom: 18, zIndex: 1 }).addTo(map.current)
  }, [photo, trip.spots, small])

  useEffect(() => {
    const m = map.current
    const layer = drawn.current
    if (!m || !layer) return
    layer.clearLayers()
    const css = getComputedStyle(box.current!)
    const route = css.getPropertyValue('--route').trim()
    const frame: [number, number][] = []

    for (const leg of legs(trip)) {
      const on = !date || leg.date === date
      if (!on && small) continue
      L.polyline(leg.points, { color: '#fff', weight: on ? 8 : 0, opacity: 0.85, interactive: false }).addTo(layer)
      L.polyline(leg.points, { color: route, weight: 4, dashArray: leg.road ? undefined : '2 9', lineCap: 'round', interactive: false }).addTo(layer)
      if (on) frame.push(...leg.points)
    }

    const named: L.Marker[] = []
    const pins: L.Marker[] = []
    const pin = (html: string, cls: string, at: { name: string; lat: number; lon: number }, under: string, open: boolean) => {
      const label = document.createElement('span')
      const name = document.createElement('b')
      name.textContent = at.name
      label.append(name)
      if (under) {
        const small = document.createElement('small')
        small.textContent = under
        label.append(small)
      }
      const marker = L.marker([at.lat, at.lon], { icon: L.divIcon({ className: `sk-pin ${cls}`, html, iconSize: [26, 26] }), alt: at.name, title: at.name })
      marker.bindPopup(label, { offset: [0, -6], className: 'sk-pin-popup' })
      marker.addTo(layer)
      ;(open ? named : pins).push(marker)
      frame.push([at.lat, at.lon])
    }

    if (date) {
      const seen = new Set<string>()
      dayStops(trip, date).forEach((s, i) => {
        if (seen.has(s.name)) return // a loop ends where it began
        seen.add(s.name)
        pin(String(i + 1), '', s, '', true)
      })
    } else {
      places(trip).forEach((p, i) => pin(trip.days.length ? String(i + 1) : '', trip.days.length ? '' : 'sk-pin-dot', p, note?.(p) ?? '', false))
      const main = trip.spots[0]
      if (!trip.days.length) frame.splice(0, frame.length, [main.lat, main.lon])
    }
    if (frame.length) m.fitBounds(L.latLngBounds(frame), { paddingTopLeft: [44, 52], paddingBottomRight: [44, 28], maxZoom: 13, animate: false })

    // Names stay on where there's room; crowded ones show on a tap, or after zooming in.
    // On the whole trip, pins on top of each other wait for a closer look.
    const nameThem = () => {
      const shown: L.Point[] = []
      for (const marker of pins) {
        const at = m.latLngToContainerPoint(marker.getLatLng())
        const covered = m.getZoom() < 15 && shown.some((s) => s.distanceTo(at) < 20)
        marker.getElement()!.style.display = covered ? 'none' : ''
        if (!covered) shown.push(at)
      }
      const taken: { x: number; y: number; half: number }[] = []
      for (const marker of named) {
        const name = marker.options.title ?? ''
        const { x, y } = m.latLngToContainerPoint(marker.getLatLng())
        const half = name.length * 4 + 10
        marker.unbindTooltip()
        if (taken.some((t) => Math.abs(t.x - x) < t.half + half && Math.abs(t.y - y) < 32)) continue
        taken.push({ x, y, half })
        const tag = document.createElement('span')
        tag.textContent = name
        marker.bindTooltip(tag, { permanent: true, direction: 'top', offset: [0, -12], className: 'sk-pin-label' })
      }
    }
    nameThem()
    m.on('zoomend', nameThem)
    return () => {
      m.off('zoomend', nameThem)
    }
  }, [trip, date, note, small])

  const dotted = legs(trip).some((l) => !l.road && (!date || l.date === date))
  return (
    <div className={`sk-map${small ? ' sk-map-small' : ''}`}>
      <div ref={box} className="sk-map-box" role="region" aria-label={`Map of ${trip.place || trip.name}`} />
      <button type="button" className="sk-map-view" onClick={() => setPhoto(!photo)}>
        {photo ? 'Map' : 'Satellite'}
      </button>
      {dotted && <span className="sk-map-note">Dotted lines only link the stops</span>}
    </div>
  )
}
