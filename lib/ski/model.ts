// The ski page's data (/ski): trips, their plans and to-dos. Plans are private,
// so none live in this repo: they're pasted into the page (see parseImport) and
// kept in the database. Everything from outside goes through the clean* functions.

/** A place the forecast is for. `elev` is the height (m) the temperatures are for. */
export interface Spot {
  id: string
  name: string
  lat: number
  lon: number
  elev: number
  /** What to multiply the model's snowfall by here, when it's known to run low. lib/ski/known.ts comes first. */
  snowFactor?: number
  /** The resort's own snow report. */
  report?: string
  /** A page with live cameras, when it's not one lib/ski/cams.ts knows. */
  cams?: string
}

/** A place on the map. */
export interface Point {
  name: string
  lat: number
  lon: number
}

export interface Link {
  label: string
  url: string
}

export interface Day {
  date: string
  title: string
  text: string
  sleep?: string
  /** Where the forecast for this day should be: a Spot id. */
  spot?: string
  ski?: boolean
  /** Where the day goes, in order, for the map. */
  stops?: Point[]
  /** The road driven, as latitude and longitude pairs. */
  path?: [number, number][]
  links: Link[]
}

export interface Booking {
  label: string
  detail: string
  booked: boolean
}

export interface Todo {
  id: string
  text: string
  due?: string
  done: boolean
  /** Added on the page rather than pasted in; survives a new paste. */
  mine?: boolean
}

export interface Cost {
  label: string
  amount: string
  paid: boolean
}

export interface Trip {
  id: string
  name: string
  place: string
  /** Missing for a local hill, which is about picking a good day instead. */
  start?: string
  end?: string
  summary: string
  spots: Spot[]
  days: Day[]
  bookings: Booking[]
  todos: Todo[]
  costs: Cost[]
  total?: string
  /** Heading for the costs; CA$ unless given. */
  currency?: string
  tips: { label: string; detail: string }[]
  links: Link[]
}

export interface SkiData {
  trips: Trip[]
}

export type Action =
  | { type: 'import'; trips: Trip[] }
  | { type: 'addTodo'; tripId: string; id: string; text: string }
  | { type: 'setTodo'; tripId: string; id: string; done: boolean }
  | { type: 'removeTodo'; tripId: string; id: string }
  | { type: 'removeTrip'; tripId: string }

export const EMPTY: SkiData = { trips: [] }

// ── Cleaning ─────────────────────────────────────────────────────────────────

type Raw = Record<string, unknown>

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown, max = 1000) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const list = <T>(v: unknown, max: number, clean: (raw: Raw) => T | null): T[] =>
  (Array.isArray(v) ? v : []).slice(0, max).flatMap((x) => {
    const item = isObject(x) ? clean(x) : null
    return item === null ? [] : [item]
  })

export function isDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

const slug = (v: unknown) => {
  const s = text(v, 60)
  return /^[a-z0-9][a-z0-9-]*$/i.test(s) ? s : ''
}

function webUrl(v: unknown): string {
  try {
    const url = new URL(text(v, 1000))
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : ''
  } catch {
    return ''
  }
}

const inRange = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

const cleanLink = (r: Raw): Link | null => {
  const url = webUrl(r.url)
  return url && text(r.label) ? { label: text(r.label, 80), url } : null
}

const cleanSpot = (r: Raw): Spot | null => {
  if (!slug(r.id) || !text(r.name) || !inRange(r.lat, -90, 90) || !inRange(r.lon, -180, 180) || !inRange(r.elev, 0, 6000)) return null
  const report = webUrl(r.report)
  const cams = webUrl(r.cams)
  return { id: slug(r.id), name: text(r.name, 60), lat: r.lat, lon: r.lon, elev: r.elev, ...(inRange(r.snowFactor, 0.2, 5) && { snowFactor: r.snowFactor }), ...(report && { report }), ...(cams && { cams }) }
}

const cleanPoint = (r: Raw): Point | null => (text(r.name) && inRange(r.lat, -90, 90) && inRange(r.lon, -180, 180) ? { name: text(r.name, 60), lat: r.lat, lon: r.lon } : null)

/** The whole road or nothing: a gap would draw a line across the map. */
function cleanPath(v: unknown): [number, number][] {
  if (!Array.isArray(v) || v.length < 2 || v.length > 500) return []
  const ok = v.every((p) => Array.isArray(p) && p.length === 2 && inRange(p[0], -90, 90) && inRange(p[1], -180, 180))
  return ok ? (v as [number, number][]) : []
}

const cleanTodo = (r: Raw): Todo | null => {
  if (!slug(r.id) || !text(r.text)) return null
  return { id: slug(r.id), text: text(r.text, 300), done: r.done === true, ...(isDate(r.due) && { due: r.due }), ...(r.mine === true && { mine: true }) }
}

/** A trip with only usable fields, or null when it has no id, name or forecast place. */
export function cleanTrip(r: unknown): Trip | null {
  if (!isObject(r)) return null
  const id = slug(r.id)
  const name = text(r.name, 60)
  const spots = list(r.spots, 12, cleanSpot)
  if (!id || !name || spots.length === 0) return null
  const dated = isDate(r.start) && isDate(r.end) && r.start <= r.end
  const total = text(r.total, 60)
  const currency = text(r.currency, 8)
  return {
    id,
    name,
    place: text(r.place, 80),
    ...(dated && { start: r.start as string, end: r.end as string }),
    summary: text(r.summary),
    spots,
    days: list(r.days, 40, (d): Day | null => {
      if (!isDate(d.date) || !text(d.title)) return null
      const spot = spots.find((s) => s.id === d.spot)?.id
      const sleep = text(d.sleep, 120)
      const stops = list(d.stops, 15, cleanPoint)
      const path = cleanPath(d.path)
      return {
        date: d.date,
        title: text(d.title, 100),
        text: text(d.text),
        ...(sleep && { sleep }),
        ...(spot && { spot }),
        ...(d.ski === true && { ski: true }),
        ...(stops.length > 0 && { stops }),
        ...(path.length > 0 && { path }),
        links: list(d.links, 6, cleanLink),
      }
    }).sort((a, b) => a.date.localeCompare(b.date)),
    bookings: list(r.bookings, 30, (b) => (text(b.label) ? { label: text(b.label, 100), detail: text(b.detail), booked: b.booked === true } : null)),
    todos: list(r.todos, 60, cleanTodo),
    costs: list(r.costs, 40, (c) => (text(c.label) ? { label: text(c.label, 100), amount: text(c.amount, 40), paid: c.paid === true } : null)),
    ...(total && { total }),
    ...(currency && { currency }),
    tips: list(r.tips, 30, (t) => (text(t.label) ? { label: text(t.label, 100), detail: text(t.detail) } : null)),
    links: list(r.links, 30, cleanLink),
  }
}

export type ImportResult = { ok: true; trips: Trip[] } | { ok: false; error: string }

/** Reads what was pasted: trips as JSON, with or without chat text or a code fence around it. */
export function parseImport(pasted: string): ImportResult {
  const from = pasted.indexOf('{')
  const to = pasted.lastIndexOf('}')
  let raw: unknown
  try {
    raw = JSON.parse(pasted.slice(from, to + 1))
  } catch {
    return { ok: false, error: 'That isn’t a trip plan this page can read. Copy the whole block and try again.' }
  }
  const items = isObject(raw) && Array.isArray(raw.trips) ? raw.trips : [raw]
  const trips = items.map(cleanTrip)
  const bad = trips.findIndex((t) => t === null)
  if (items.length === 0) return { ok: false, error: 'There are no trips in that.' }
  if (bad >= 0) return { ok: false, error: `Trip ${bad + 1} is missing its id, name or a place for the forecast. Nothing was changed.` }
  return { ok: true, trips: trips as Trip[] }
}

export function parseAction(raw: unknown): Action | null {
  if (!isObject(raw)) return null
  if (raw.type === 'import') {
    if (!Array.isArray(raw.trips) || raw.trips.length === 0 || raw.trips.length > 20) return null
    const trips = raw.trips.map(cleanTrip)
    return trips.some((t) => t === null) ? null : { type: 'import', trips: trips as Trip[] }
  }
  const tripId = slug(raw.tripId)
  if (!tripId) return null
  if (raw.type === 'removeTrip') return { type: 'removeTrip', tripId }
  const id = slug(raw.id)
  if (!id) return null
  if (raw.type === 'addTodo') return text(raw.text) ? { type: 'addTodo', tripId, id, text: text(raw.text, 300) } : null
  if (raw.type === 'setTodo') return typeof raw.done === 'boolean' ? { type: 'setTodo', tripId, id, done: raw.done } : null
  if (raw.type === 'removeTodo') return { type: 'removeTodo', tripId, id }
  return null
}

// ── Changes ──────────────────────────────────────────────────────────────────

/** A newer plan for a trip replaces the old one but keeps ticks and to-dos added on the page. */
function mergeTrip(old: Trip | undefined, next: Trip): Trip {
  if (!old) return next
  const ids = new Set(next.todos.map((t) => t.id))
  return {
    ...next,
    todos: [
      ...next.todos.map((t) => ({ ...t, done: t.done || !!old.todos.find((o) => o.id === t.id)?.done })),
      ...old.todos.filter((t) => t.mine && !ids.has(t.id)),
    ],
  }
}

export function applyAction(data: SkiData, action: Action): SkiData {
  if (action.type === 'import') {
    const trips = [...data.trips]
    for (const next of action.trips) {
      const i = trips.findIndex((t) => t.id === next.id)
      if (i >= 0) trips[i] = mergeTrip(trips[i], next)
      else trips.push(next)
    }
    return { trips }
  }
  if (action.type === 'removeTrip') return { trips: data.trips.filter((t) => t.id !== action.tripId) }
  const todos = (list: Todo[]): Todo[] => {
    if (action.type === 'setTodo') return list.map((t) => (t.id === action.id ? { ...t, done: action.done } : t))
    if (action.type === 'removeTodo') return list.filter((t) => t.id !== action.id)
    if (list.some((t) => t.id === action.id)) return list
    return [...list, { id: action.id, text: action.text, done: false, mine: true }]
  }
  return { trips: data.trips.map((t) => (t.id === action.tripId ? { ...t, todos: todos(t.todos) } : t)) }
}

// ── Dates and order ──────────────────────────────────────────────────────────

/** Whole days from one calendar date to another. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

export type When = { kind: 'local' } | { kind: 'before'; days: number } | { kind: 'during'; day: number; of: number } | { kind: 'past' }

export function when(trip: Trip, today: string): When {
  if (!trip.start || !trip.end) return { kind: 'local' }
  if (today < trip.start) return { kind: 'before', days: daysBetween(today, trip.start) }
  if (today > trip.end) return { kind: 'past' }
  return { kind: 'during', day: daysBetween(trip.start, today) + 1, of: daysBetween(trip.start, trip.end) + 1 }
}

/** Current and coming trips by date, then local hills, then finished trips. */
export function sortTrips(trips: Trip[], today: string): Trip[] {
  const rank = (t: Trip) => ({ during: 0, before: 0, local: 1, past: 2 })[when(t, today).kind]
  return [...trips].sort((a, b) => rank(a) - rank(b) || (a.start ?? '').localeCompare(b.start ?? ''))
}
