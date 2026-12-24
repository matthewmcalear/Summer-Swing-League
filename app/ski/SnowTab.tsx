'use client'

import { useState } from 'react'
import { Cctv, ExternalLink, Webcam } from 'lucide-react'
import { camFor, camsFor } from '@/lib/ski/cams'
import type { Weather } from '@/lib/ski/conditions'
import { snowFactor } from '@/lib/ski/known'
import type { Trip } from '@/lib/ski/model'
import { km } from '@/lib/ski/route'
import { buildSeason, mountains, nextTwoWeeks, percentOfUsual, standing, totalOn, usualOn, winterNow, type Season } from '@/lib/ski/season'
import { spotKey } from '@/lib/ski/weather'
import { indexDate } from '@/lib/snow/season'
import type { StationReading } from '@/lib/snow/stations'
import { DailyChart, HillsChart, SeasonChart, WintersChart, tripDays, type TripDays } from './SnowCharts'
import { cm, daysAt, longDay, monthDay } from './format'
import type { useSeason } from './useSki'

const whole = (n: number) => Math.round(n) || 0
const sum = (list: { cm: number }[]) => list.reduce((a, d) => a + d.cm, 0)
const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

/** Pages with live pictures, for every mountain and road on the trip. */
export function Cameras({ trip }: { trip: Trip }) {
  const { mountains, roads } = camsFor(trip)
  const all = [...mountains.map((c) => ({ ...c, Icon: Webcam })), ...roads.map((c) => ({ ...c, Icon: Cctv }))]
  if (all.length === 0) return null
  return (
    <div className="sk-cams" role="group" aria-label="Live cameras">
      <span>Live cameras</span>
      {all.map(({ name, url, Icon }) => (
        <a key={url} href={url} target="_blank" rel="noreferrer"><Icon size={18} aria-hidden /> {name}</a>
      ))}
    </div>
  )
}

export default function SnowTab({ trip, weather, today, history, stations }: { trip: Trip; weather: Weather | null; today: string; history: ReturnType<typeof useSeason>; stations: StationReading[] }) {
  const hills = mountains(trip)
  const nextUp = trip.days.find((d) => d.ski && d.date >= today)?.spot
  const [picked, setPicked] = useState<string | undefined>()
  const hill = hills.find((h) => h.id === (picked ?? nextUp)) ?? hills[0]

  if (winterNow(today) === null) {
    return (
      <>
        <p className="sk-empty">The snow charts start again on November 1.</p>
        <Cameras trip={trip} />
      </>
    )
  }

  const { data, failed, retry } = history
  const seasons = hills.flatMap((h) => {
    const key = spotKey(h)
    const past = data.past[key]
    const soFar = data.soFar[key]
    const season = past && soFar && buildSeason({ today, soFar: soFar.snow, past: past.winters, forecast: daysAt(weather, h), runs: data.runs[key], factor: snowFactor(h), until: trip.end })
    return season ? [{ hill: h, season }] : []
  })
  const s = seasons.find((x) => x.hill === hill)?.season
  const cam = camFor(hill)
  const cams = camsFor(trip)

  return (
    <>
      <div className="sk-pick">
        {hills.length > 1 && (
          <div className="sk-spots" role="group" aria-label="Mountain">
            {hills.map((h) => <button key={h.id} aria-pressed={h === hill} onClick={() => setPicked(h.id)}>{h.name}</button>)}
          </div>
        )}
        <div className="sk-hill">
          <h3>{hill.name} <small>{hill.elev.toLocaleString('en-US')} m</small></h3>
          {cam && <a className="sk-cam" href={cam} target="_blank" rel="noreferrer"><Webcam size={18} aria-hidden /> Live cameras</a>}
        </div>
      </div>
      {s ? (
        <Charts trip={trip} name={hill.name} s={s} seasons={seasons} open={hill.id} pick={setPicked} station={nearest(stations, hill)} />
      ) : failed ? (
        <p className="sk-empty">Couldn’t load this winter’s snow. <button className="sk-again" onClick={retry}>Try again</button></p>
      ) : (
        <p className="sk-empty">Adding up this winter’s snow…</p>
      )}
      {cams.mountains.length + cams.roads.length > 1 && <Cameras trip={trip} />}
      <p className="sk-foot">
        <span>Snowfall is worked out from the European weather model and adjusted for each mountain, so a resort’s own count will differ. Usual is the middle of the winters since 2017, and its shaded band holds half of them.</span>
        {hill.report && <a href={hill.report} target="_blank" rel="noreferrer">{hill.name} snow report <ExternalLink size={13} aria-hidden /></a>}
      </p>
    </>
  )
}

const NEAR_KM = 15
const nearest = (stations: StationReading[], at: { lat: number; lon: number }) => stations.find((x) => x.near.some((p) => km(p, at) <= NEAR_KM))

function Tile({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="sk-tile">
      <span>{label}</span>
      <b>{whole(value)}<small> cm</small></b>
      <span>{note}</span>
    </div>
  )
}

function Charts({ trip, name, s, seasons, open, pick, station }: { trip: Trip; name: string; s: Season; seasons: { hill: { id: string; name: string }; season: Season }[]; open: string; pick: (id: string) => void; station?: StationReading }) {
  const dateOf = (day: number) => indexDate(day, s.winter)
  const days = tripDays(trip.start, trip.end, `${s.winter}-11-01`, `${s.winter + 1}-04-30`)
  const now = s.ahead[0].mid
  const share = percentOfUsual(s, s.last)
  const shareThen = percentOfUsual(s, s.end)
  const soon = nextTwoWeeks(s)
  const then = totalOn(s, s.end)
  const rank = standing(s)
  const [fell, coming] = [s.days.filter((d) => !d.ahead), s.days.filter((d) => d.ahead)]
  const usual = (percent: number | null) => (percent === null ? 'since November 1' : `${percent}% of usual`)
  return (
    <>
      <div className="sk-tiles">
        <Tile label="Since Nov 1" value={now} note={usual(share)} />
        {soon && <Tile label={soon.days === 14 ? 'Next 2 weeks' : `Next ${soon.days} days`} value={soon.mid} note={soon.hi - soon.lo >= 1 ? `likely ${whole(soon.lo)} to ${whole(soon.hi)}` : 'forecast'} />}
        {then && s.end > s.last && <Tile label={`By ${monthDay(dateOf(s.end))}`} value={then.mid} note={usual(shareThen)} />}
      </div>
      <div className="sk-cards">
        <section className="sk-card sk-wide">
          <h4>Season total</h4>
          <p>New snow since November 1, cm.{rank && ` ${capital(rank)} so far.`}</p>
          <SeasonChart name={`${name} season total`} unit="cm" winter={s.winter} end={s.end} total={s.total} ahead={s.ahead} usual={s.usual} trip={days} />
        </section>
        <section className="sk-card">
          <h4>New snow each day</h4>
          <p>{cm(sum(fell))} cm in the last {fell.length} days{coming.length > 0 && `, ${cm(sum(coming))} cm in the next ${coming.length}`}.</p>
          <DailyChart name={name} days={s.days} winter={s.winter} trip={days} />
        </section>
        {seasons.length > 1 && (
          <section className="sk-card">
            <h4>Mountains compared</h4>
            <p>New snow since November 1.</p>
            <HillsChart
              open={open}
              pick={pick}
              end={monthDay(dateOf(s.end))}
              hills={seasons.map(({ hill, season }) => ({ id: hill.id, name: hill.name, now: season.ahead[0].mid, total: totalOn(season, season.end)?.mid ?? season.ahead[0].mid, usual: usualOn(season, season.end)?.mid ?? null, percent: percentOfUsual(season, season.end) }))}
            />
          </section>
        )}
        {s.winters.length > 1 && (
          <section className="sk-card">
            <h4>Winter by winter</h4>
            <p>New snow from November 1 to {monthDay(dateOf(s.last))}, cm.</p>
            <WintersChart winters={s.winters} />
          </section>
        )}
        {station && station.line.winter === s.winter && <Measured station={station} name={name} end={s.end} trip={days} />}
      </div>
      <Numbers name={name} s={s} />
    </>
  )
}

function Measured({ station, name, end, trip }: { station: StationReading; name: string; end: number; trip: TripDays | null }) {
  const { line, unit } = station
  const reading = line.projection[0]?.mid ?? 0
  const total = line.measured.flatMap((v, i): [number, number][] => (v == null || i > line.today ? [] : [[i, v]]))
  // The forecast there starts from the newest reading.
  const joined = line.projection[0] ? [...total.filter(([i]) => i < line.projection[0].i), [line.projection[0].i, reading] as [number, number]] : total
  return (
    <section className="sk-card">
      <h4>Snow on the ground nearby</h4>
      <p>
        {station.name}, {station.elev.toLocaleString('en-US')} m: {unit === 'cm' ? `${whole(reading)} cm deep` : `${whole(reading)} mm of water in the snow`}, {station.percent}% of usual. <a href={station.page} target="_blank" rel="noreferrer">More</a>
      </p>
      <SeasonChart name={`Snow on the ground near ${name}`} unit={unit} winter={line.winter} end={end} total={joined} ahead={line.projection} usual={line.typical.map((mid, i) => ({ i, lo: mid, mid, hi: mid }))} trip={trip} now="Measured" />
    </section>
  )
}

function Numbers({ name, s }: { name: string; s: Season }) {
  const total = new Map([...s.total, ...s.ahead.map((p): [number, number] => [p.i, p.mid])])
  return (
    <details className="sk-numbers">
      <summary>{name} in numbers</summary>
      <table>
        <thead><tr><th>Day</th><th>New snow</th><th>Season total</th><th>Usual total</th></tr></thead>
        <tbody>
          {s.days.map((d) => (
            <tr key={d.day}>
              <td>{longDay(indexDate(d.day, s.winter))}{d.ahead && <small> forecast</small>}</td>
              <td>{cm(d.cm)} cm{d.likely && <small> ({whole(d.likely.lo)} to {whole(d.likely.hi)})</small>}</td>
              <td>{whole(total.get(d.day) ?? 0)} cm</td>
              <td>{whole(usualOn(s, d.day)?.mid ?? 0)} cm</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}
