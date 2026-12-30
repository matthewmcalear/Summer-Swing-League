import type { Metadata } from 'next'
import Link from 'next/link'
import { after, connection } from 'next/server'
import { Suspense } from 'react'
import { trips, type DepthTrip, type Resort, type SnowTrip, type SnowpackTrip } from '@/lib/snow/config'
import { dateSpan, shareText, shortDate } from '@/lib/snow/chart'
import type { DepthView, NewSnow, Score, SnowpackView, TripView } from '@/lib/snow/job'
import type { Range } from '@/lib/snow/math'
import { LATE, catchUp } from '@/lib/snow/run'
import { resortCount } from '@/lib/snow/resort-count'
import { dayIndex, localNow } from '@/lib/snow/season'
import { readView } from '@/lib/snow/store'
import Areas from './Areas'
import Bars from './Bars'
import LineChart from './LineChart'
import Resorts from './Resorts'
import ShareButton from './ShareButton'
import SnowMap from './SnowMap'
import UpdateButton from './UpdateButton'

const HOUR = 3_600_000

export function snowMetadata(trip: SnowTrip | undefined): Metadata {
  if (!trip) return {}
  const title = `${trip.title} snow forecast`
  const description = `Snowpack and new snow for ${dateSpan(trip.start, trip.end)}, updated twice a day.`
  const images = [{ url: `/snow/share/${trip.id}.png`, width: 1080, height: 1350, alt: title }]
  return {
    title,
    description,
    openGraph: { title, description, images, type: 'website', siteName: 'Snow forecast', url: `/snow/${trip.id}` },
    twitter: { card: 'summary_large_image', title, description, images },
  }
}

export default function SnowPage({ trip }: { trip: SnowTrip }) {
  return (
    <div className="sn-app">
      <header className="sn-top">
        <h1>Snow</h1>
        <nav aria-label="Trips">
          {trips.map((t) => (
            <Link key={t.id} href={t === trips[0] ? '/snow' : `/snow/${t.id}`} aria-current={t.id === trip.id ? 'page' : undefined}>
              {t.name}
            </Link>
          ))}
        </nav>
      </header>
      <Suspense fallback={<p className="sn-wait">Loading the forecast…</p>}>
        <Loaded trip={trip} />
      </Suspense>
    </div>
  )
}

/** Home time, except during the trip. */
const clock = (trip: SnowTrip) => {
  const { date } = localNow(new Date(), trip.timezone)
  return date >= trip.start && date <= trip.end ? trip.timezone : 'America/Toronto'
}
const when = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone, timeZoneName: 'short' }).format(new Date(iso))

async function latest(trip: SnowTrip): Promise<{ view: TripView | null; age: number }> {
  try {
    const view = await readView(trip.id)
    return { view, age: view ? Date.now() - Date.parse(view.madeAt) : Infinity }
  } catch (err) {
    console.error('[snow] could not read the saved run:', err)
    return { view: null, age: Infinity }
  }
}

async function Loaded({ trip }: { trip: SnowTrip }) {
  await connection()
  const { view, age } = await latest(trip)
  // The server's clock normally does this; a visit covers for it when it hasn't.
  if (age > LATE.snow) after(catchUp)
  if (!view) return <p className="sn-wait">The first forecast is being made. Try again in about five minutes.</p>
  return (
    <main className="sn-body">
      <div className="sn-head">
        <div>
          <h2>{trip.title}</h2>
          <p>
            {dateSpan(trip.start, trip.end)}
            <UpdateButton key={view.madeAt} trip={trip.id} made={view.madeAt} when={when(view.madeAt, clock(trip))} />
          </p>
        </div>
        <ShareButton title={`${trip.title} snow forecast`} text={shareText(trip, view)} path={trip === trips[0] ? '/snow' : `/snow/${trip.id}`} image={`/snow/share/${trip.id}.png?v=${Date.parse(view.madeAt)}`} />
      </div>
      {age > 30 * HOUR && localNow(new Date(), trip.timezone).date <= trip.end && <p className="sn-old">This forecast is more than a day old. A new one is on its way.</p>}
      {view.kind === 'snowpack' && trip.kind === 'snowpack' && <Rockies trip={trip} view={view} />}
      {view.kind === 'depth' && trip.kind === 'depth' && <Selva trip={trip} view={view} />}
      <Scorecard scores={view.scores} trip={trip} view={view} />
      <Sources trip={trip} />
    </main>
  )
}

const span = (r: Range) => `${Math.round(r.lo)} to ${Math.round(r.hi)}`

function Totals({ snow, trip }: { snow: NewSnow; trip: SnowTrip }) {
  return (
    <dl className="sn-totals">
      <div>
        <dt>Next 2 weeks</dt>
        <dd>
          <b>{snow.soon ? Math.round(snow.soon.mid) : '–'} cm</b> {snow.soon && <small>{span(snow.soon)}</small>}
        </dd>
      </div>
      {snow.trip && (
        <div>
          <dt>{dateSpan(trip.start, trip.end)}</dt>
          <dd>
            <b>{Math.round(snow.trip.mid)} cm</b> <small>{span(snow.trip)}</small>
          </dd>
        </div>
      )}
    </dl>
  )
}

/** Snow the resort has measured so far. */
async function Counted({ resort, timeZone }: { resort: Resort; timeZone: string }) {
  const count = await resortCount(resort.count!)
  if (!count) return null
  const parts = [['Last night', count.overnight], ['24 hours', count.day], ['7 days', count.week], ['Base', count.base]] as const
  if (parts.every(([, cm]) => cm === null)) return null
  return (
    <div className="sn-counted">
      <h4>Measured at the resort</h4>
      <dl>
        {parts.map(([name, cm]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{cm === null ? '–' : `${cm} cm`}</dd>
          </div>
        ))}
      </dl>
      {count.at && <p className="sn-sub">{when(new Date(count.at).toISOString(), timeZone)}</p>}
    </div>
  )
}

function Rockies({ trip, view }: { trip: SnowpackTrip; view: SnowpackView }) {
  const top = Math.max(5, ...view.areas.flatMap((a) => Object.values(a.resorts).flatMap((r) => r.days.slice(0, 14).map((d) => d.hi))))
  const areas = trip.areas.flatMap((area) => {
    const a = view.areas.find((v) => v.id === area.id)
    if (!a) return []
    return [
      {
        id: area.id,
        tile: (
          <>
            <span className="sn-name">{area.name}</span>
            <span className="sn-big">
              {a.percent}
              <i>%</i>
            </span>
            <span className="sn-note">of normal today</span>
            <span className="sn-note">
              <b>{a.tripPercent}%</b> for the trip
            </span>
          </>
        ),
        panel: (
          <>
            <Resorts
              resorts={area.resorts.flatMap((r) => {
                const snow = a.resorts[r.id]
                if (!snow) return []
                return [
                  {
                    id: r.id,
                    name: r.name,
                    report: r.report,
                    body: (
                      <>
                        <Totals snow={snow} trip={trip} />
                        <Bars days={snow.days.slice(0, 14)} top={top} start={trip.start} end={trip.end} name={r.name} />
                        {r.count && (
                          <Suspense fallback={null}>
                            <Counted resort={r} timeZone={clock(trip)} />
                          </Suspense>
                        )}
                      </>
                    ),
                  },
                ]
              })}
            />
            <section className="sn-card">
              <h3>Snowpack near {area.name}</h3>
              <p className="sn-sub">
                {Math.round(a.reading)} mm of water in the snow at {area.station.name}, {area.station.elev.toLocaleString('en-US')}&nbsp;m
              </p>
              <LineChart line={a.line} trip={trip} unit="mm" name={`${area.name} snowpack`} />
            </section>
          </>
        ),
      },
    ]
  })
  return <Areas areas={areas} />
}

function Selva({ trip, view }: { trip: DepthTrip; view: DepthView }) {
  return (
    <>
      <div className="sn-tiles">
        <div className="sn-tile">
          <span className="sn-name">Now</span>
          <span className="sn-big">
            {view.reading}
            <i>cm</i>
          </span>
          <span className="sn-note">{view.percent}% of normal</span>
        </div>
        <div className="sn-tile">
          <span className="sn-name">For the trip</span>
          <span className="sn-big">
            {view.trip.mid}
            <i>cm</i>
          </span>
          <span className="sn-note">
            likely {span(view.trip)}, <b>{view.tripPercent}%</b> of normal
          </span>
        </div>
        <div className="sn-tile">
          <span className="sn-name">New snow</span>
          <span className="sn-big">
            {Math.round(view.snow.soon?.mid ?? 0)}
            <i>cm</i>
          </span>
          <span className="sn-note">next 2 weeks{view.snow.soon && `, likely ${span(view.snow.soon)}`}</span>
        </div>
      </div>
      <div className="sn-pair">
        <section className="sn-card">
          <h3>Snow depth</h3>
          <p className="sn-sub">
            {trip.station.name} station, {trip.station.elev.toLocaleString('en-US')}&nbsp;m, 11 km east of Selva, in cm
          </p>
          <LineChart line={view.line} trip={trip} unit="cm" name="Selva snow depth" />
          <a className="sn-out" href={trip.report.url} target="_blank" rel="noopener noreferrer">
            {trip.report.label} snow report
          </a>
        </section>
        <section className="sn-card">
          <h3>New snow around the Dolomites</h3>
          <SnowMap cells={view.map} labels={trip.labels} until={shortDate(trip.end)} />
          {view.mapAt && <p className="sn-sub">Map from {when(view.mapAt, clock(trip))}.</p>}
        </section>
      </div>
    </>
  )
}

function Scorecard({ scores, trip, view }: { scores: Score[]; trip: SnowTrip; view: TripView }) {
  const inRange = scores.filter((s) => s.measured >= s.predicted.lo - 0.5 && s.measured <= s.predicted.hi + 0.5).length
  const signed = (n: number) => `${Math.round(n) > 0 ? '+' : Math.round(n) < 0 ? '−' : ''}${Math.abs(Math.round(n))}`
  const what = trip.kind === 'snowpack' ? 'snowpack' : 'snow depth'
  const first = new Date(Date.parse(`${localNow(new Date(view.madeAt), trip.timezone).date}T00:00:00Z`) + 4 * 24 * HOUR).toISOString().slice(0, 10)
  return (
    <section className="sn-card">
      <h3>How earlier forecasts did</h3>
      {scores.length === 0 ? (
        <p className="sn-sub">{dayIndex(first) >= 0 && first <= trip.chartEnd ? `Nothing to score yet. The first result comes on ${shortDate(first)}, once three full days can be compared.` : 'Nothing to score.'}</p>
      ) : (
        <>
          <p className="sn-sub">
            Change in {what} since each forecast was made. {inRange} of {scores.length} landed in the likely range.
          </p>
          <div className="sn-scroll">
            <table>
              <thead>
                <tr>
                  <th>Forecast</th>
                  <th>Predicted</th>
                  <th>Measured</th>
                  <th>In range</th>
                </tr>
              </thead>
              <tbody>
                {scores.map((s) => (
                  <tr key={`${s.place}${s.made}${s.for}`}>
                    <td>
                      {s.place}, {shortDate(s.made)} to {shortDate(s.for)}
                    </td>
                    <td>
                      {signed(s.predicted.mid)} {s.unit} <small>({signed(s.predicted.lo)} to {signed(s.predicted.hi)})</small>
                    </td>
                    <td>
                      {signed(s.measured)} {s.unit}
                    </td>
                    <td>{s.measured >= s.predicted.lo - 0.5 && s.measured <= s.predicted.hi + 0.5 ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

const Out = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
)

function Sources({ trip }: { trip: SnowTrip }) {
  return (
    <footer className="sn-foot">
      <p>
        <b>This page isn’t safety advice.</b> Before leaving the groomed runs, check <Out href={trip.avalanche.url}>{trip.avalanche.label}</Out>.
      </p>
      <p>
        Middle estimates, with a likely range that should hold about 8 times in 10. Forecasts are from ECMWF (IFS and AIFS) and Google WeatherNext 2, through <Out href="https://open-meteo.com">Open-Meteo</Out>.{' '}
        {trip.kind === 'snowpack' ? (
          <>
            Snowpack is from the <Out href="https://www2.gov.bc.ca/gov/content/environment/air-land-water/water/water-science-data/water-data-tools/snow-survey-data">B.C. snow survey</Out>. Normal is the median of past winters on the same dates.
          </>
        ) : (
          <>
            Snow depth is from South Tyrol’s weather service, through <Out href="https://opendatahub.com">Open Data Hub</Out>; past weather is ERA5. Normal is the median of 10 past winters at the station, and the average of 11 on the map. Borders are from Natural Earth.
          </>
        )}
      </p>
    </footer>
  )
}
