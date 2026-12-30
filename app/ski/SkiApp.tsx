'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { CalendarDays, Check, Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, ExternalLink, Info, ListChecks, Map as MapIcon, Mountain, MountainSnow, Pencil, RefreshCw, Snowflake, Sun, Trash2, X, type LucideIcon } from 'lucide-react'
import { addDays, daysBetween, parseImport, sortTrips, when, type Action, type Day, type Trip } from '@/lib/ski/model'
import { FORECAST_DAYS, ROUGH_AFTER, freshSnow, nextGoodDay, rainOn, sky, snowNeeded, verdict, type DayWeather } from '@/lib/ski/weather'
import { camFor } from '@/lib/ski/cams'
import { hillDays, hillOn } from '@/lib/ski/hills'
import type { Weather } from '@/lib/ski/conditions'
import { dayStops } from '@/lib/ski/route'
import { amountRange, costSummary } from '@/lib/ski/costs'
import { mountains } from '@/lib/ski/season'
import { SIGN_IN, dayPhoto, tripPhoto, type Photo } from '@/lib/ski/photos'
import { cm, daysAt, deg, fmt, longDay, monthDay, plural, range, weekday } from './format'
import SnowTab, { Cameras } from './SnowTab'
import { keepForLater } from './offline'
import { updateNow, useSeason, useStations, useTrips, useTypical, useWeather, type LoginResult } from './useSki'

// Leaflet needs a browser, and only some tabs show a map.
const TripMap = dynamic(() => import('./TripMap'), { ssr: false, loading: () => <div className="sk-map" /> })
// Its map data is large, and only some trips go to a mountain that has one.
const loadHill = () => import('./HillTab')
const HillTab = dynamic(loadHill, { ssr: false, loading: () => <p className="sk-empty">Loading the map…</p> })

// ── Helpers ──────────────────────────────────────────────────────────────────

const noop = () => () => {}
const localToday = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** "4:40 PM", with the day when that isn't today. */
const timeOf = (at: number) => {
  const day = new Date(at).toDateString() === new Date().toDateString() ? {} : ({ weekday: 'short' } as const)
  return new Date(at).toLocaleString('en-US', { ...day, hour: 'numeric', minute: '2-digit' })
}
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

const ICONS = { sun: Sun, part: CloudSun, cloud: Cloud, fog: CloudFog, rain: CloudRain, snow: CloudSnow, storm: CloudLightning }

function countdown(trip: Trip, today: string) {
  const w = when(trip, today)
  if (w.kind === 'local') return 'Local'
  if (w.kind === 'past') return 'Done'
  if (w.kind === 'during') return `Day ${w.day} of ${w.of}`
  return w.days === 1 ? 'Tomorrow' : `In ${w.days} days`
}

/** Where you'll be on a date: that day's own place, else the trip's main one. */
const spotOn = (trip: Trip, date: string) => trip.spots.find((s) => s.id === trip.days.find((d) => d.date === date)?.spot) ?? trip.spots[0]

const snowSum = (days: DayWeather[] | undefined, from: string, n: number) =>
  (days ?? []).filter((d) => d.date >= from && d.date < addDays(from, n)).reduce((a, d) => a + d.snow, 0)

/** The one line that matters for a trip right now. */
function headline(trip: Trip, weather: Weather | null, today: string): string {
  const main = daysAt(weather, trip.spots[0])
  if (!main) return trip.place
  const w = when(trip, today)
  if (w.kind === 'local') {
    const next = nextGoodDay(main, today)
    if (!next) return 'Not worth it this week'
    return `${next.date === today ? 'Today' : weekday(next.date)}: ${next.verdict.label.toLowerCase()}, ${cm(next.cm)} cm`
  }
  if (w.kind === 'past') return trip.place
  if (w.kind === 'during' || w.days < FORECAST_DAYS) {
    const from = w.kind === 'during' ? today : trip.start!
    let sum = 0
    for (let d = from; d <= trip.end!; d = addDays(d, 1)) sum += daysAt(weather, spotOn(trip, d))?.find((x) => x.date === d)?.snow ?? 0
    return `${cm(sum)} cm forecast ${w.kind === 'during' ? 'from today' : 'during the trip'}`
  }
  return `${cm(snowSum(main, today, 7))} cm in the next 7 days`
}

// ── App ──────────────────────────────────────────────────────────────────────

export default function SkiApp() {
  const today = useSyncExternalStore(noop, localToday, () => null)
  const { data, phase, offline, refresh, login, change } = useTrips()
  const { weather, failed, busy } = useWeather(data?.trips)
  const [picked, setPicked] = useState<string | null>(null)
  const [pasting, setPasting] = useState(false)
  const [problem, setProblem] = useState('')

  if (phase === 'login') return <Login login={login} />
  if (!data || !today) {
    return (
      <div className="sk-center">
        {phase === 'error' ? (
          <>
            <p>Couldn’t reach the site.</p>
            <button className="sk-primary" onClick={() => void refresh()}>Try again</button>
          </>
        ) : (
          <p>Loading…</p>
        )}
      </div>
    )
  }

  const trips = sortTrips(data.trips, today)
  const trip = trips.find((t) => t.id === picked) ?? trips[0]
  const send = async (action: Action) => {
    setProblem('')
    const ok = await change(action)
    if (!ok) setProblem('That wasn’t saved. Check your connection and try again.')
    return ok
  }

  return (
    <div className="sk-app">
      <header className="sk-top">
        <h1><MountainSnow size={28} aria-hidden /> Ski</h1>
        <button className="sk-update" onClick={updateNow} disabled={busy} title="Update the snow reports and forecasts">
          <RefreshCw size={18} className={busy ? 'sk-turning' : undefined} aria-hidden />
          <span role="status">
            {busy ? 'Updating…' : offline ? 'No connection' : failed ? 'Couldn’t update' : weather ? 'Updated' : 'Loading…'}
            {!busy && weather && <small>{offline || failed ? 'from ' : ''}{timeOf(weather.at)}</small>}
          </span>
        </button>
        <button className="sk-ghost" onClick={() => setPasting(true)}>
          <Pencil size={16} aria-hidden /> Edit trips
        </button>
      </header>

      {problem && <p className="sk-problem" role="alert">{problem}</p>}

      {trip ? (
        <div className="sk-body">
          <nav className="sk-trips" aria-label="Trips">
            {trips.map((t) => (
              <button key={t.id} className="sk-trip" aria-current={t === trip ? 'true' : undefined} onClick={() => setPicked(t.id)}>
                <Picture photo={tripPhoto(t)} sizes="(min-width: 900px) 250px, 50vw" />
                <span className="sk-count">{countdown(t, today)}</span>
                <b>{t.name}</b>
                <span className="sk-dates">{t.start && t.end ? range(t.start, t.end) : 'When it’s good'}</span>
                <span className="sk-line">{headline(t, weather, today)}</span>
                <Spark days={daysAt(weather, t.spots[0])} today={today} />
              </button>
            ))}
          </nav>
          <TripView key={trip.id} trip={trip} weather={weather} today={today} send={send} />
        </div>
      ) : (
        <div className="sk-center">
          <p>No trips yet. Paste a trip plan to start.</p>
          <button className="sk-primary" onClick={() => setPasting(true)}>Paste a plan</button>
        </div>
      )}

      {pasting && (
        <PasteSheet
          onClose={() => setPasting(false)}
          onTrips={async (list) => {
            const ok = await send({ type: 'import', trips: list })
            if (ok) {
              setPicked(list.length === 1 ? list[0].id : null)
              setPasting(false)
            }
            return ok
          }}
        />
      )}
    </div>
  )
}

/** Fills whatever it's in. Only decoration: the place is named beside it. */
function Picture({ photo, sizes }: { photo?: Photo; sizes: string }) {
  if (!photo) return null
  const url = `/ski/photos/${photo.file}`
  return (
    // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed
    <img key={url} className="sk-photo" src={`${url}.webp`} srcSet={`${url}-small.webp 640w, ${url}.webp ${photo.width}w`} sizes={sizes} style={{ objectPosition: photo.focus }} alt="" />
  )
}

const Credit = ({ photo }: { photo: Photo }) => (
  <small>{photo.place}. <a href={photo.source} target="_blank" rel="noreferrer">Photo: {photo.by}, {photo.license}</a></small>
)

/** Ten days of new snow at a trip's mountain. */
function Spark({ days, today }: { days?: DayWeather[]; today: string }) {
  if (!days) return null
  const snow = Array.from({ length: 10 }, (_, i) => days.find((d) => d.date === addDays(today, i))?.snow ?? 0)
  const top = Math.max(15, ...snow)
  return (
    <span className="sk-spark" title="New snow, next 10 days" aria-hidden>
      {snow.map((s, i) => <i key={i} style={{ height: `${Math.max(7, (s / top) * 100)}%` }} className={s < 0.5 ? 'sk-dry' : undefined} />)}
    </span>
  )
}

function Login({ login }: { login: (password: string) => Promise<LoginResult> }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const result = await login(password)
    if (result === 'ok') return
    setBusy(false)
    setError(result === 'wrong' ? 'That password isn’t right.' : 'Couldn’t reach the site. Try again.')
  }
  return (
    <div className="sk-center sk-gate">
      <form className="sk-login" onSubmit={submit}>
        <h1>Ski</h1>
        <label htmlFor="sk-password">Your site admin password, the same as for Sparx. You only enter it once on each device.</label>
        <input id="sk-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        {error && <p className="sk-error" role="alert">{error}</p>}
        <button className="sk-primary" disabled={busy || !password}>{busy ? 'Checking…' : 'Open'}</button>
      </form>
      <Credit photo={SIGN_IN} />
    </div>
  )
}

// ── One trip ─────────────────────────────────────────────────────────────────

type Tab = 'weather' | 'snow' | 'hill' | 'map' | 'plan' | 'todo' | 'bookings'
/** What each tab adds to the address, so it opens there again. The mountain's tab uses its own name. */
const TABS: Tab[] = ['weather', 'snow', 'map', 'plan', 'todo', 'bookings']
type Send = (action: Action) => Promise<boolean>

function TripView({ trip, weather, today, send }: { trip: Trip; weather: Weather | null; today: string; send: Send }) {
  const found = hillOn(trip)
  const [tab, setTab] = useState<Tab>(() => {
    const asked = window.location.hash.slice(1)
    if (found && asked === found.hill.id) return 'hill'
    if (TABS.includes(asked as Tab)) return asked as Tab
    // On a day at a mountain with a guide, that's what the page is for.
    return found && hillDays(trip, found.hill).some((d) => d.date === today) ? 'hill' : 'weather'
  })
  const open = (next: Tab) => {
    setTab(next)
    window.history.replaceState(null, '', `#${next === 'hill' ? found?.hill.id : next}`)
  }
  const hillId = found?.hill.id
  useEffect(() => {
    if (hillId) void keepForLater(async () => (await loadHill()).readyMap(hillId))
  }, [hillId])
  // Loaded with the trip, not with the Snow tab, so the charts are there when the signal isn't.
  const history = useSeason(mountains(trip), today)
  const stations = useStations()
  const left = trip.todos.filter((t) => !t.done).length
  const tabs: [Tab, string, LucideIcon][] = [
    ['weather', 'Weather', CloudSun],
    ['snow', 'Snow', Snowflake],
    ...(found ? [['hill', found.hill.name, Mountain] as [Tab, string, LucideIcon]] : []),
    ...(trip.days.length ? [['plan', 'Plan', CalendarDays] as [Tab, string, LucideIcon]] : []),
    ['map', 'Map', MapIcon],
    ['todo', 'To do', ListChecks],
    ...(trip.bookings.length || trip.tips.length || trip.links.length || trip.costs.length ? [['bookings', 'Details', Info] as [Tab, string, LucideIcon]] : []),
  ]
  const [planned, setPlanned] = useState<Day>()
  // On the Plan tab the picture follows the day you pick.
  const photo = (tab === 'plan' && planned && dayPhoto(trip, planned)) || tripPhoto(trip)
  return (
    <section className="sk-main" aria-label={trip.name}>
      <div className="sk-hero">
        <Picture photo={photo} sizes="(min-width: 900px) 1200px, 100vw" />
        <h2>{trip.place || trip.name}</h2>
        {trip.summary && <p>{trip.summary}</p>}
        {photo && <Credit photo={photo} />}
      </div>
      <div className="sk-tabs" role="tablist">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => open(id)}>
            <Icon size={21} aria-hidden />
            <span>{label}</span>
            {id === 'todo' && left > 0 && <b aria-label={`${left} left`}>{left}</b>}
          </button>
        ))}
      </div>
      <div className="sk-panel" role="tabpanel">
        {tab === 'weather' && <WeatherTab trip={trip} weather={weather} today={today} />}
        {tab === 'snow' && <SnowTab trip={trip} weather={weather} today={today} history={history} stations={stations} />}
        {tab === 'hill' && found && <HillTab trip={trip} hill={found.hill} spot={found.spot} weather={weather} today={today} />}
        {tab === 'map' && <MapTab trip={trip} weather={weather} today={today} />}
        {tab === 'plan' && <PlanTab trip={trip} weather={weather} today={today} picked={planned?.date} onPick={setPlanned} />}
        {tab === 'todo' && <TodoTab trip={trip} today={today} send={send} />}
        {tab === 'bookings' && (
          <>
            <DetailsTab trip={trip} />
            {trip.costs.length > 0 && <Costs trip={trip} />}
          </>
        )}
      </div>
    </section>
  )
}

function WeatherTab({ trip, weather, today }: { trip: Trip; weather: Weather | null; today: string }) {
  const w = when(trip, today)
  const inReach = w.kind === 'during' || (w.kind === 'before' && w.days < FORECAST_DAYS)
  const typical = useTypical(trip)
  const [spotId, setSpotId] = useState<string | null>(null)
  const spot = trip.spots.find((s) => s.id === spotId)

  if (!weather) return <p className="sk-empty">Loading the forecast…</p>

  // The trip's own days, each at the place you'll be; or one place from today on.
  const follow = !spot && inReach
  const from = follow && trip.start! > today ? trip.start! : today
  const count = follow ? Math.min(daysBetween(from, trip.end!) + 1, FORECAST_DAYS) : 10
  const place = spot ?? trip.spots[0]
  const cells = Array.from({ length: count }, (_, i) => {
    const date = addDays(from, i)
    const at = follow ? spotOn(trip, date) : place
    return { date, at, days: daysAt(weather, at) }
  })
  const top = Math.max(20, ...cells.map((c) => c.days?.find((d) => d.date === c.date)?.snow ?? 0))
  const main = daysAt(weather, trip.spots[0]) ?? []
  const good = w.kind === 'local' ? nextGoodDay(daysAt(weather, trip.spots[0]) ?? [], today) : null
  const todayVerdict = w.kind === 'local' ? verdict(daysAt(weather, trip.spots[0]) ?? [], today) : null

  return (
    <>
      {w.kind === 'local' && (
        <p className="sk-call">
          <b>{good ? (good.date === today ? 'Go today' : `Best bet: ${longDay(good.date)}`) : 'Nothing worth the drive this week'}</b>
          <span>
            {todayVerdict && `Today: ${todayVerdict.label.toLowerCase()}. `}
            {good ? `${cm(good.cm)} cm of fresh snow by then.` : snowNeeded(main, addDays(today, 1)) > 5 ? 'The rain will freeze into an icy base, so it needs about 15 cm of fresh snow on top.' : 'No day in the next week has 5 cm or more of fresh snow.'}
          </span>
        </p>
      )}
      {w.kind === 'before' && !inReach && (
        <p className="sk-call">
          <b>The trip forecast starts {monthDay(addDays(trip.start!, 1 - FORECAST_DAYS))}</b>
          <span>
            Until then, this is the mountain over the next 10 days.
            {typical && ` Over the last ${typical.winters} winters, ${range(trip.start!, trip.end!)} brought about ${cm(typical.snow)} cm of new snow (${cm(typical.snowLow)} to ${cm(typical.snowHigh)}), with days near ${deg(typical.max)} and nights near ${deg(typical.min)}.`}
          </span>
        </p>
      )}

      {(trip.spots.length > 1 || inReach) && (
        <div className="sk-spots" role="group" aria-label="Forecast for">
          {inReach && <button aria-pressed={!spot} onClick={() => setSpotId(null)}>Where I’ll be</button>}
          {trip.spots.map((s) => (
            <button key={s.id} aria-pressed={inReach ? spot === s : place === s} onClick={() => setSpotId(s.id)}>{s.name}</button>
          ))}
        </div>
      )}

      <ol className="sk-days">
        {cells.map(({ date, at, days }) => (
          <DayCell key={date} date={date} today={today} days={days} top={top} place={follow ? at.name : undefined} rough={daysBetween(today, date) > ROUGH_AFTER} />
        ))}
      </ol>
      <Cameras trip={trip} />
      <p className="sk-foot">
        {follow ? 'Each day is for where you’ll be, at skiing height.' : `${place.name} at ${place.elev.toLocaleString('en-US')} m.`} Faded days are more than a week out and will change.
        {trip.links.filter((l) => l.url.startsWith('https://sslgolf.com/snow')).map((l) => (
          <a key={l.url} href={l.url} target="_blank" rel="noreferrer">Longer snow forecast <ExternalLink size={13} aria-hidden /></a>
        ))}
        {trip.spots.filter((s) => s.report && (follow || s === place)).map((s) => (
          <a key={s.id} href={s.report} target="_blank" rel="noreferrer">{s.name} snow report <ExternalLink size={13} aria-hidden /></a>
        ))}
      </p>
    </>
  )
}

function DayCell({ date, today, days, top, place, rough }: { date: string; today: string; days?: DayWeather[]; top: number; place?: string; rough: boolean }) {
  const day = days?.find((d) => d.date === date)
  const name = date === today ? 'Today' : weekday(date)
  if (!day || !days) {
    return (
      <li className="sk-day sk-none">
        <span className="sk-dow">{name}<small>{monthDay(date)}</small></span>
        <span className="sk-place">{place}</span>
        <span className="sk-later">No forecast yet</span>
      </li>
    )
  }
  const v = verdict(days, date)!
  const s = sky(day.code)
  const Icon = ICONS[s.icon]
  const rain = rainOn(day)
  return (
    <li className={`sk-day${rough ? ' sk-rough' : ''}`}>
      <span className="sk-dow">{name}<small>{monthDay(date)}</small></span>
      {place && <span className="sk-place">{place}</span>}
      <span className="sk-sky" title={s.label}><Icon size={26} aria-label={s.label} /></span>
      <span className="sk-temp"><b>{deg(day.max)}</b> {deg(day.min)}</span>
      <span className="sk-bar" aria-hidden><i style={{ '--snowed': `${Math.max(day.snow > 0 ? 4 : 0, (day.snow / top) * 100)}%` } as React.CSSProperties} /></span>
      <span className="sk-snow"><b>{cm(day.snow)}</b> cm{rain >= 0.5 && <em>{Math.round(rain)} mm rain</em>}</span>
      <span className={`sk-tag sk-${v.tone}`}>{v.from ? `${weekday(v.from)}’s ${v.tone === 'great' ? 'powder' : 'snow'}` : v.label}</span>
      <span className="sk-wind">{Math.round(day.gust)} km/h gusts</span>
    </li>
  )
}

function MapTab({ trip, weather, today }: { trip: Trip; weather: Weather | null; today: string }) {
  const [date, setDate] = useState<string | undefined>()
  const note = useCallback(
    (p: { lat: number; lon: number; dates: string[] }) => {
      const spot = trip.spots.find((s) => Math.abs(s.lat - p.lat) < 0.03 && Math.abs(s.lon - p.lon) < 0.06)
      const ahead = spot && daysAt(weather, spot)
      return [p.dates.map(monthDay).join(', '), ahead ? `${cm(snowSum(ahead, today, 7))} cm of new snow in the next 7 days` : ''].filter(Boolean).join('. ')
    },
    [trip, weather, today],
  )
  return (
    <div className="sk-map-tab">
      {trip.days.length > 0 && (
        <div className="sk-map-days" role="group" aria-label="Show on the map">
          <button aria-pressed={!date} onClick={() => setDate(undefined)}>Whole trip</button>
          {trip.days.map((d) => (
            <button key={d.date} aria-pressed={date === d.date} title={d.title} onClick={() => setDate(d.date)}>{weekday(d.date)} {fmt(d.date, { day: 'numeric' })}</button>
          ))}
        </div>
      )}
      <TripMap trip={trip} date={date} note={note} />
      <p className="sk-foot">
        {date ? [trip.days.find((d) => d.date === date)?.title, dayStops(trip, date).map((s) => s.name).join(', ')].filter(Boolean).join(': ') : trip.days.length ? 'Tap a number for its dates and snow. Zoom in for more stops.' : 'Coloured lines are ski runs; dark lines are lifts.'}
      </p>
    </div>
  )
}

function PlanTab({ trip, weather, today, picked, onPick }: { trip: Trip; weather: Weather | null; today: string; picked?: string; onPick: (day: Day) => void }) {
  const first = trip.days.find((d) => d.date === today) ?? trip.days[0]
  const day = trip.days.find((d) => d.date === picked) ?? first
  return (
    <div className="sk-plan">
      <div className="sk-dates-row" role="group" aria-label="Day">
        {trip.days.map((d) => (
          <button key={d.date} aria-pressed={d === day} className={d.ski ? 'sk-is-ski' : ''} onClick={() => onPick(d)}>
            <small>{d.date === today ? 'Today' : weekday(d.date)}</small>
            <b>{fmt(d.date, { day: 'numeric' })}</b>
            <span>{d.title}</span>
          </button>
        ))}
      </div>
      <div className="sk-day-and-map">
        <PlanDay trip={trip} day={day} weather={weather} />
        <TripMap trip={trip} date={day.date} small />
      </div>
    </div>
  )
}

function PlanDay({ trip, day, weather }: { trip: Trip; day: Day; weather: Weather | null }) {
  const at = spotOn(trip, day.date)
  const days = daysAt(weather, at)
  const w = days?.find((d) => d.date === day.date)
  const fresh = days ? freshSnow(days, day.date) : null
  const cam = day.spot && camFor(at)
  return (
    <article className="sk-planday">
      <h3>{day.title}</h3>
      <p className="sk-sub">{longDay(day.date)}{day.ski ? ', ski day' : ''}</p>
      {w && fresh && (
        <p className="sk-mini">
          <b>{at.name}:</b> {sky(w.code).label.toLowerCase()}, {deg(w.min)} to {deg(w.max)}, {cm(w.snow)} cm of new snow{w.freezing != null && day.ski ? `, freezing level ${(Math.round(w.freezing / 50) * 50).toLocaleString('en-US')} m` : ''}
        </p>
      )}
      <p className="sk-text">{day.text}</p>
      {day.sleep && <p className="sk-text"><b>Sleep:</b> {day.sleep}</p>}
      <Links links={cam ? [...day.links, { label: `${at.name} live cameras`, url: cam }] : day.links} />
    </article>
  )
}

function TodoTab({ trip, today, send }: { trip: Trip; today: string; send: Send }) {
  const [value, setValue] = useState('')
  const todos = [...trip.todos].sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? '9').localeCompare(b.due ?? '9'))
  const add = async (e: FormEvent) => {
    e.preventDefault()
    const t = value.trim()
    if (!t) return
    setValue('')
    if (!(await send({ type: 'addTodo', tripId: trip.id, id: newId(), text: t }))) setValue(t)
  }
  return (
    <>
      <form className="sk-add" onSubmit={add}>
        <input aria-label="New to-do" placeholder="Add a to-do" maxLength={300} value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="sk-primary" disabled={!value.trim()}>Add</button>
      </form>
      {todos.length === 0 && <p className="sk-empty">Nothing to do yet.</p>}
      <ul className="sk-todos">
        {todos.map((t) => (
          <li key={t.id} className={t.done ? 'sk-done' : ''}>
            <button className="sk-check" role="checkbox" aria-checked={t.done} onClick={() => void send({ type: 'setTodo', tripId: trip.id, id: t.id, done: !t.done })}>
              <i aria-hidden>{t.done && <Check size={16} strokeWidth={3} />}</i>
              <span>
                {t.text}
                {t.due && !t.done && <small className={t.due < today ? 'sk-late' : ''}>{t.due < today ? 'Was due' : 'By'} {monthDay(t.due)}</small>}
              </span>
            </button>
            {t.mine && (
              <button className="sk-icon" aria-label={`Delete: ${t.text}`} onClick={() => void send({ type: 'removeTodo', tripId: trip.id, id: t.id })}>
                <Trash2 size={17} aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}

function DetailsTab({ trip }: { trip: Trip }) {
  return (
    <div className="sk-details">
      {trip.bookings.map((b) => (
        <div key={b.label}>
          <h3>{b.label} <span className={`sk-tag ${b.booked ? 'sk-good' : 'sk-fair'}`}>{b.booked ? 'Booked' : 'Not booked'}</span></h3>
          <p>{b.detail}</p>
        </div>
      ))}
      {trip.tips.map((t) => (
        <div key={t.label}>
          <h3>{t.label}</h3>
          <p>{t.detail}</p>
        </div>
      ))}
      <Links links={trip.links} />
    </div>
  )
}

function Costs({ trip }: { trip: Trip }) {
  const { paid, low, high } = costSummary(trip.costs)
  const all = paid + high
  const top = Math.max(1, ...trip.costs.map((c) => amountRange(c.amount)?.[1] ?? 0))
  const money = (n: number) => Math.round(n).toLocaleString('en-US')
  return (
    <section className="sk-costs-part">
    <h3>Costs</h3>
    {all > 0 && (
      <div className="sk-paid">
        <p>
          <span><b>{money(paid)}</b> paid</span>
          <span><b>{Math.round(low) === Math.round(high) ? money(low) : `${money(low)} to ${money(high)}`}</b> still to pay</span>
        </p>
        <div aria-hidden>
          <i style={{ width: `${(paid / all) * 100}%` }} />
          <i style={{ width: `${(low / all) * 100}%` }} />
          <i style={{ width: `${((high - low) / all) * 100}%` }} />
        </div>
      </div>
    )}
    <table className="sk-costs">
      <thead><tr><th>Item</th><th>{trip.currency ?? 'CA$'}</th><th>Status</th></tr></thead>
      <tbody>
        {trip.costs.map((c) => (
          <tr key={c.label}><td><span className="sk-cost-row"><span>{c.label}</span><span aria-hidden><i className={c.paid ? 'sk-cost sk-cost-paid' : 'sk-cost'} style={{ width: `${((amountRange(c.amount)?.[1] ?? 0) / top) * 100}%` }} /></span></span></td><td>{c.amount}</td><td>{c.paid ? 'Paid' : 'To pay'}</td></tr>
        ))}
      </tbody>
      {trip.total && <tfoot><tr><td>Total</td><td>{trip.total}</td><td /></tr></tfoot>}
    </table>
    </section>
  )
}

function Links({ links }: { links: { label: string; url: string }[] }) {
  if (links.length === 0) return null
  return (
    <p className="sk-links">
      {links.map((l) => (
        <a key={l.url + l.label} href={l.url} target="_blank" rel="noreferrer">{l.label} <ExternalLink size={14} aria-hidden /></a>
      ))}
    </p>
  )
}

// ── Pasting a plan ───────────────────────────────────────────────────────────

const ASK = `Turn this trip into JSON for my ski page. Reply with one JSON block only, using this shape. Leave out anything you don't know, and don't invent details.
{"trips":[{"id":"short-id","name":"Short name","place":"Resort, region","start":"YYYY-MM-DD","end":"YYYY-MM-DD","summary":"One or two sentences",
"spots":[{"id":"hill","name":"Resort","lat":0.0,"lon":0.0,"elev":2000,"report":"https://snow-report","cams":"https://live-camera-page"}],
"days":[{"date":"YYYY-MM-DD","title":"Short title","text":"The plan","sleep":"Hotel","spot":"hill","ski":true,"stops":[{"name":"Town","lat":0.0,"lon":0.0}],"links":[{"label":"Map","url":"https://"}]}],
"bookings":[{"label":"Flights","detail":"Details","booked":true}],
"todos":[{"id":"short-id","text":"What to do","due":"YYYY-MM-DD"}],
"costs":[{"label":"Hotel","amount":"500","paid":false}],"total":"2,000","currency":"CA$",
"tips":[{"label":"Lift pass","detail":"Good to know"}],"links":[{"label":"Resort site","url":"https://"}]}]}
"elev" is the mid-mountain height in metres. "spots" needs at least one place. "stops" are the places that day goes, in order, for the map.`

function PasteSheet({ onClose, onTrips }: { onClose: () => void; onTrips: (trips: Trip[]) => Promise<boolean> }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<ReactNode>(null)
  const result = value.trim() ? parseImport(value) : null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!result) return
    if (!result.ok) return setError(result.error)
    setBusy(true)
    setError('')
    if (!(await onTrips(result.trips))) {
      setBusy(false)
      setError('That wasn’t saved. Check your connection and try again.')
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ASK)
      setCopied('Copied. Paste it into the chat about your trip, then paste the answer here.')
    } catch {
      setCopied('Your browser blocked copying.')
    }
  }

  return (
    <div className="sk-shade" onClick={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="sk-sheet" role="dialog" aria-modal="true" aria-labelledby="sk-paste-title" onSubmit={submit}>
        <div className="sk-sheet-head">
          <h2 id="sk-paste-title">Add or update a trip</h2>
          <button type="button" className="sk-icon" aria-label="Close" onClick={onClose}><X size={20} aria-hidden /></button>
        </div>
        <p>Planned it in another Claude chat? Copy this request, send it there, and paste the answer below.</p>
        <button type="button" className="sk-ghost" onClick={() => void copy()}>Copy the request</button>
        {copied && <p role="status">{copied}</p>}
        <textarea aria-label="Trip plan" placeholder="Paste the trip plan here" value={value} onChange={(e) => { setValue(e.target.value); setError('') }} autoFocus />
        {result?.ok && <p>Found: {result.trips.map((t) => t.name).join(', ')}. A trip you already have is updated, and your ticked to-dos stay.</p>}
        {error && <p className="sk-error" role="alert">{error}</p>}
        <button className="sk-primary" disabled={!result || busy}>{busy ? 'Saving…' : result?.ok ? `Save ${plural(result.trips.length, 'trip')}` : 'Save'}</button>
      </form>
    </div>
  )
}
