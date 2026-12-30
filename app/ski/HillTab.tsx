'use client'

import dynamic from 'next/dynamic'
import { useMemo, useRef, useState } from 'react'
import { ChevronDown, ExternalLink, Phone, TriangleAlert } from 'lucide-react'
import type { Weather } from '@/lib/ski/conditions'
import { atFirstChair, dayKind, type Area, type FirstChair, type Group, type Guide } from '@/lib/ski/hills/guide'
import { hillDays, type HillPlace } from '@/lib/ski/hills'
import { FERNIE } from '@/lib/ski/hills/fernie'
import { steepness, type Level } from '@/lib/ski/hills/hill'
import { addDays, type Spot, type Trip } from '@/lib/ski/model'
import { allStopped, isOpen } from '@/lib/ski/resort'
import { sky } from '@/lib/ski/weather'
import { cm, daysAt, deg, fmt, longDay, weekday } from './format'
import { useResort } from './useSki'

// One mountain: what to ski each day, a map to find it on, and which parts are for
// skiing alone. The words and the map data are in lib/ski/hills.

const GUIDES: Record<HillPlace['id'], Guide> = { fernie: FERNIE }

const loadMap = () => import('./HillMap')
const HillMap = dynamic(loadMap, { ssr: false, loading: () => <div className="sk-hillmap" /> })

/** Fetches the map's code and names its pictures, so offline.ts can keep them before they're needed. */
export async function readyMap(id: HillPlace['id']): Promise<string[]> {
  await loadMap()
  return [GUIDES[id].picture, GUIDES[id].steep]
}

const GROUPS: { id: Group; label: string; says: string }[] = [
  { id: 'solo', label: 'On your own', says: 'Blue runs with other people around and an easy way out.' },
  { id: 'with', label: 'With someone', says: 'The next step up: easier trees and easier blacks. Keep each other in sight.' },
  { id: 'not', label: 'Not alone', says: 'Steep, hidden or full of trees. Only with someone who knows the way.' },
]
const FROM: Record<FirstChair['from'], string> = { measured: 'fell overnight', resort: 'new by first chair', model: 'new by first chair', day: 'new that day' }
const LEVELS: Record<Level, string> = { green: 'green', blue: 'blue', black: 'black', double: 'double black' }

const localDay = (at: number) => new Date(at).toLocaleDateString('en-CA')
/** Before the usual closing time, so stopped lifts mean something's wrong. */
const isDaytime = (at: number | null) => !!at && new Date(at).getHours() >= 9 && new Date(at).getHours() < 15
const hoursOld = (at: number | null, now: number) => (at ? (now - at) / 3_600_000 : Infinity)
const timeOf = (at: number, today: string) => {
  const d = new Date(at)
  const same = localDay(at) === today
  return d.toLocaleString('en-US', { ...(!same && { weekday: 'short' as const }), hour: 'numeric', minute: '2-digit' })
}

export default function HillTab({ trip, hill, spot, weather, today }: { trip: Trip; hill: HillPlace; spot: Spot; weather: Weather | null; today: string }) {
  const guide = GUIDES[hill.id]
  const resort = useResort(hill.id, guide.report, hill.lat, hill.lon)
  const [group, setGroup] = useState<Group>('solo')
  const [picked, setPicked] = useState<string>()
  const [date, setDate] = useState<string>()
  const mapBox = useRef<HTMLDivElement>(null)

  const report = resort?.report ?? null
  // Yesterday evening's list says nothing about this morning.
  const fresh = report && resort && hoursOld(report.areasAt ?? report.liftsAt, resort.at) < 20 ? report : null
  const numbers = useMemo(() => new Map(guide.areas.map((a, i) => [a.id, i + 1])), [guide])
  const areas = useMemo(() => guide.areas.filter((a) => a.group === group), [guide, group])
  const stopped = allStopped(fresh)
  const shutKey = fresh && !stopped ? Object.entries(guide.liftNames).flatMap(([name, key]) => (fresh.lifts[key] === false ? [name] : [])).join('|') : ''
  const shut = useMemo(() => (shutKey ? shutKey.split('|') : []), [shutKey])

  const days = daysAt(weather, spot)
  const here = hillDays(trip, hill).map((d) => d.date)
  const ahead = here.filter((d) => d >= today)
  const dates = ahead.length > 0 ? ahead : [0, 1, 2].map((n) => addDays(today, n))
  const day = date && dates.includes(date) ? date : dates[0]
  const forecast = days?.find((d) => d.date === day)
  const firstChair = (d: string) => atFirstChair(d, days?.find((x) => x.date === d), resort?.outlook ?? null, report, localDay)
  const plan = guide.days[dayKind(forecast, firstChair(day))]
  const isFirst = day === (here[0] ?? dates[0])
  const steps = plan.steps.filter((s) => !(s.first && !isFirst) && !(s.later && isFirst))

  /** Shows an area on the map, from the plan. */
  const show = (id: string) => {
    const area = guide.areas.find((a) => a.id === id)
    if (!area) return
    setGroup(area.group)
    setPicked(id)
    mapBox.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const lifts = fresh && !stopped && Object.values(fresh.lifts)

  return (
    <div className="sk-guide">
      <section className="sk-plan-card">
        <div className="sk-dates-row" role="group" aria-label="Day">
          {dates.map((d) => {
            const f = firstChair(d)
            return (
              <button key={d} aria-pressed={d === day} onClick={() => setDate(d)}>
                <small>{d === today ? 'Today' : weekday(d)} {fmt(d, { day: 'numeric' })}</small>
                <b>{f ? <>{f.hi > f.lo ? `${f.lo}–${f.hi}` : cm(f.lo)}<i> cm</i></> : '–'}</b>
                <span>{f ? FROM[f.from] : 'no forecast yet'}</span>
              </button>
            )
          })}
        </div>
        <h3>{plan.title}</h3>
        <p className="sk-sub">
          {longDay(day)}
          {forecast && <>. {sky(forecast.code).label}, {deg(forecast.min)} to {deg(forecast.max)}, gusts to {Math.round(forecast.gust)} km/h.</>}
        </p>
        <ol className="sk-steps">
          {steps.map((s) => {
            const area = guide.areas.find((a) => a.id === s.area)
            return (
              <li key={s.time + s.text}>
                <time>{s.time}</time>
                <div>
                  {area && <button onClick={() => show(area.id)}><Num n={numbers.get(area.id)!} group={area.group} /> {area.name}</button>}
                  <p>{s.text}</p>
                </div>
              </li>
            )
          })}
        </ol>
      </section>

      <section className="sk-map-side" ref={mapBox}>
        <div className="sk-groups" role="group" aria-label="Areas to show">
          {GROUPS.map((g) => (
            <button key={g.id} className={`sk-group-${g.id}`} aria-pressed={g.id === group} onClick={() => { setGroup(g.id); setPicked(undefined) }}>{g.label}</button>
          ))}
        </div>
        <HillMap guide={guide} areas={areas} numbers={numbers} picked={picked} onPick={setPicked} shut={shut} />
        <p className="sk-legend">
          {(['green', 'blue', 'black', 'double'] as Level[]).map((l) => <span key={l}><i className={`sk-lv sk-lv-${l}`} /> {LEVELS[l]}</span>)}
          <span><i className="sk-lift-key" /> lift</span>
        </p>
        <div className="sk-areas">
          <p className="sk-says">{GROUPS.find((g) => g.id === group)!.says}</p>
          {areas.map((a) => (
            <AreaCard key={a.id} area={a} n={numbers.get(a.id)!} guide={guide} hill={hill.name} open={isOpen(fresh, a.open.lifts, a.open.areas)} picked={a.id === picked} pick={() => setPicked(a.id === picked ? undefined : a.id)} />
          ))}
        </div>
      </section>

      {report && (
        <section className="sk-live">
          <div className="sk-tiles">
            <Tile label="Overnight" value={report.overnight} unit="cm" />
            <Tile label="7 days" value={report.week} unit="cm" />
            <Tile label="Base" value={report.base} unit="cm" />
            {lifts && <Tile label="Lifts" value={lifts.filter(Boolean).length} unit={`of ${lifts.length}`} />}
          </div>
          <p className="sk-foot">
            {report.snowAt && <span>From the resort, {timeOf(report.snowAt, today)}.</span>}
            {report.bestGroomed && <span>Their pick of the groomed runs: {report.bestGroomed}.</span>}
            {shut.length > 0 && <span>Not running: {shut.join(', ')}.</span>}
            {stopped && <span>{isDaytime(fresh!.liftsAt) ? 'No lifts were running then.' : 'The lifts are closed for the night.'} They usually run {guide.hours}.</span>}
          </p>
        </section>
      )}

      <section className="sk-safe">
        <h3><TriangleAlert size={22} aria-hidden /> Skiing alone</h3>
        <ul>
          {guide.safety.map((s) => <li key={s.title}><b>{s.title}.</b> {s.text}</li>)}
          {resort?.avalanche && hoursOld(resort.avalancheAt, resort.at) < 24 && (
            <li><b>Stay inside the resort.</b> Avalanche danger outside it is {resort.avalanche.toLowerCase()} today. <a href="https://avalanche.ca" target="_blank" rel="noreferrer">Avalanche Canada</a></li>
          )}
        </ul>
        <a className="sk-primary" href={`tel:+1${guide.patrol.replace(/\D/g, '')}`}><Phone size={18} aria-hidden /> Ski patrol {guide.patrol}</a>
      </section>

      <p className="sk-links">
        {guide.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.label} <ExternalLink size={14} aria-hidden /></a>)}
      </p>
      <p className="sk-foot">
        <span>
          Not the resort’s own map: go by its signs and ropes. Runs and lifts © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>. Heights: Natural Resources Canada, <a href="https://open.canada.ca/en/open-government-licence-canada" target="_blank" rel="noreferrer">Open Government Licence</a>.
        </span>
      </p>
    </div>
  )
}

const Num = ({ n, group }: { n: number; group: Group }) => <i className={`sk-n sk-group-${group}`}>{n}</i>

function Tile({ label, value, unit }: { label: string; value: number | null; unit: string }) {
  return (
    <div className="sk-tile">
      <span>{label}</span>
      <b>{value ?? '–'}<small> {unit}</small></b>
    </div>
  )
}

/** One line per area, on the map's own numbers. It opens in place, and the map goes there. */
function AreaCard({ area, n, guide, hill, open, picked, pick }: { area: Area; n: number; guide: Guide; hill: string; open: boolean | null; picked: boolean; pick: () => void }) {
  const slope = steepness(guide.data, area.measure ?? area.runs, area.levels)
  const runs = [...new Map(guide.data.runs.filter((r) => r.name && area.runs.includes(r.name) && (!area.levels || area.levels.includes(r.level))).map((r) => [`${r.name}${r.level}`, r])).values()].sort((a, b) => area.runs.indexOf(a.name!) - area.runs.indexOf(b.name!))
  return (
    <article className={`sk-area-card${picked ? ' sk-picked' : ''}`}>
      <button onClick={pick} aria-expanded={picked}>
        <Num n={n} group={area.group} />
        <span>
          <b>{area.name}{area.runs.length === 1 && <i className={`sk-lv sk-lv-${runs[0].level}`} title={LEVELS[runs[0].level]} />}</b>
          <small>{area.brief}</small>
        </span>
        {open !== null ? <span className={`sk-tag ${open ? 'sk-good' : 'sk-poor'}`}>{open ? 'Open' : 'Closed'}</span> : <span />}
        <ChevronDown size={20} aria-hidden />
      </button>
      {picked && (
        <div>
          <p>{area.why}</p>
          {area.lifts && <p><b>Get there:</b> {area.lifts}.{area.tip && ` ${area.tip}`}</p>}
          {area.watch && <p className="sk-watch"><TriangleAlert size={16} aria-hidden /> <span>{area.watch}</span></p>}
          {slope && <Slope {...slope} guide={guide} hill={hill} />}
          {area.group !== 'not' && <p className="sk-runs">{runs.map((r) => <span key={r.name! + r.level}><i className={`sk-lv sk-lv-${r.level}`} title={LEVELS[r.level]} />{r.name}</span>)}</p>}
        </div>
      )}
    </article>
  )
}

const FLAT = 5
const STEEPEST = 50
const along = (angle: number) => `${((Math.min(STEEPEST, Math.max(FLAT, angle)) - FLAT) / (STEEPEST - FLAT)) * 100}%`

/** From the usual angle to the steepest, against how steep the resort's blues and blacks get. */
function Slope({ avg, steep, guide, hill }: { avg: number; steep: number; guide: Guide; hill: string }) {
  return (
    <div className="sk-slope">
      <p>{avg}° on average, <b>{steep}° at its steepest</b></p>
      <div aria-hidden>
        <i style={{ left: along(avg), right: `calc(100% - ${along(steep)})` }} />
        {guide.typical.map((t) => <span key={t.level} style={{ left: along(t.steep) }}><i className={`sk-lv sk-lv-${t.level}`} /></span>)}
      </div>
      <small>Marks: how steep a typical blue, black and double black gets at {hill}.</small>
    </div>
  )
}
