'use client'

import { useCallback, useEffect, useState } from 'react'
import { NO_SEASON, mergeSeason, mergeWeather, uniqueSpots, type Conditions, type SeasonData, type Weather } from '@/lib/ski/conditions'
import { applyAction, type Action, type SkiData, type Spot, type Trip } from '@/lib/ski/model'
import { fetchPast, fetchRuns, fetchSoFar, winterNow } from '@/lib/ski/season'
import { fetchForecasts, fetchTypical, spotKey, type Typical } from '@/lib/ski/weather'
import { keepMorning, type Outlook } from '@/lib/ski/hills/outlook'
import { fetchAvalanche, fetchReport, type ResortReport } from '@/lib/ski/resort'
import type { StationReading } from '@/lib/snow/stations'

// The page's data. The site saves fresh weather and snow every three hours; the phone
// starts from that and tops it up from the weather service while the page is open.
// All of it is also kept on the phone, so the plan still opens on a mountain with
// no signal.

const TRIPS_KEY = 'ski:trips:v1'
const WEATHER_KEY = 'ski:weather:v2'
const TYPICAL_KEY = 'ski:typical:v1'
const SEASON_KEY = 'ski:season:v2'
const STATIONS_KEY = 'ski:stations:v1'
const RESORT_KEY = 'ski:resort:v1'
/** When the newest saved copy this phone has taken in was made. */
const SAVED_KEY = 'ski:saved:v1'
/** From before the snow numbers changed. */
const OLD_KEYS = ['ski:weather:v1', 'ski:season:v1']
const WEATHER_MAX_AGE = 30 * 60_000
const SEASON_MAX_AGE = 3 * 3_600_000
const MINUTE = 60_000

/** What wouldn't fit on the phone, or isn't allowed there: it lasts until the page closes. */
const unsaved = new Map<string, string>()

function load<T>(key: string): T | null {
  try {
    return JSON.parse(unsaved.get(key) ?? window.localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

function save(key: string, value: unknown) {
  const text = JSON.stringify(value)
  try {
    window.localStorage.setItem(key, text)
    unsaved.delete(key)
  } catch {
    unsaved.set(key, text)
  }
}

function drop(keys: string[]) {
  keys.forEach((k) => unsaved.delete(k))
  try {
    keys.forEach((k) => window.localStorage.removeItem(k))
  } catch {
    // nothing kept
  }
}

const forget = () => drop([TRIPS_KEY, WEATHER_KEY, TYPICAL_KEY, SEASON_KEY, STATIONS_KEY, RESORT_KEY, SAVED_KEY, ...OLD_KEYS])

let asked = 0
let answer: Promise<void> = Promise.resolve()

/** Takes in what the site last saved, where that's newer than what's on the phone. */
function takeSaved(): Promise<void> {
  if (Date.now() - asked < 5 * MINUTE) return answer
  asked = Date.now()
  answer = (async () => {
    try {
      const res = await fetch(`/api/ski/weather?since=${load<number>(SAVED_KEY) ?? 0}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
      if (!res.ok) return
      const { saved } = (await res.json()) as { saved: Conditions | null }
      if (!saved) return
      save(WEATHER_KEY, mergeWeather(load<Weather>(WEATHER_KEY), saved.weather))
      save(SEASON_KEY, mergeSeason({ ...NO_SEASON, ...load<SeasonData>(SEASON_KEY) }, saved.season))
      save(SAVED_KEY, saved.at)
    } catch {
      // the phone can still ask the weather service itself
    }
  })()
  return answer
}

const ASKED = 'ski:update'

/** Someone pressed Update: everything is asked for again, however new it is. The site's own copy and /snow follow. */
export function updateNow(): void {
  window.dispatchEvent(new Event(ASKED))
  fetch('/api/snow/run?now', { method: 'POST' }).catch(() => {})
}

/** Runs now, every so often while the page is showing, whenever it's opened again, and when it's asked for. */
function whileOpen(update: (now?: boolean) => Promise<void>, every: number): () => void {
  const wake = () => {
    if (document.visibilityState === 'visible') void update()
  }
  const ask = () => void update(true)
  void update()
  const timer = setInterval(wake, every)
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('online', wake)
  window.addEventListener(ASKED, ask)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', wake)
    window.removeEventListener('online', wake)
    window.removeEventListener(ASKED, ask)
  }
}

export type Phase = 'loading' | 'login' | 'ready' | 'error'
export type LoginResult = 'ok' | 'wrong' | 'error'

export function useTrips() {
  const [data, setData] = useState<SkiData | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [offline, setOffline] = useState(false)

  const accept = useCallback((next: SkiData) => {
    setData(next)
    setPhase('ready')
    setOffline(false)
    save(TRIPS_KEY, next)
  }, [])

  const signedOut = useCallback(() => {
    forget()
    setData(null)
    setPhase('login')
  }, [])

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/ski', { cache: 'no-store' })
      if (res.status === 401) return signedOut()
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      accept((await res.json()).data)
    } catch {
      const kept = load<SkiData>(TRIPS_KEY)
      setOffline(true)
      setData((d) => d ?? kept)
      setPhase(kept ? 'ready' : 'error')
    }
  }, [accept, signedOut])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load; state is set after the request
    void refresh()
    const wake = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
    }
  }, [refresh])

  const login = async (password: string): Promise<LoginResult> => {
    try {
      const res = await fetch('/api/sparx/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
      if (res.status === 401) return 'wrong'
      if (!res.ok) return 'error'
      await refresh()
      return 'ok'
    } catch {
      return 'error'
    }
  }

  /** Shows the change at once, then saves it. False means it wasn't saved and has been undone. */
  const change = async (action: Action): Promise<boolean> => {
    setData((d) => (d ? applyAction(d, action) : d))
    try {
      const res = await fetch('/api/ski', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
      if (res.status === 401) {
        signedOut()
        return false
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      accept((await res.json()).data)
      return true
    } catch {
      setData(load<SkiData>(TRIPS_KEY))
      return false
    }
  }

  return { data, phase, offline, refresh, login, change }
}

/** Forecasts for every place in every trip, refreshed every half hour while the page is open. */
export function useWeather(trips: Trip[] | undefined) {
  const [weather, setWeather] = useState<Weather | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const wanted = JSON.stringify(uniqueSpots((trips ?? []).flatMap((t) => t.spots)))

  useEffect(() => {
    const list = JSON.parse(wanted) as Spot[]
    if (list.length === 0) return
    let live = true
    const show = () => {
      const kept = load<Weather>(WEATHER_KEY)
      if (kept && live) setWeather(kept)
      return kept
    }
    const update = async (now = false) => {
      show()
      if (now) setBusy(true)
      await takeSaved()
      const kept = show()
      const complete = !!kept && list.every((s) => kept.places[spotKey(s)])
      if (!now && complete && Date.now() - kept.at < WEATHER_MAX_AGE) return
      try {
        const next = { places: Object.fromEntries(await fetchForecasts(list)), at: Date.now() }
        save(WEATHER_KEY, next)
        drop(OLD_KEYS)
        if (!live) return
        setWeather(next)
        setFailed(false)
      } catch {
        if (live) setFailed(true)
      } finally {
        if (live && now) setBusy(false)
      }
    }
    const stop = whileOpen(update, MINUTE)
    return () => {
      live = false
      stop()
    }
  }, [wanted])

  return { weather, failed, busy }
}

/** Earlier winters never change, so each stay is only looked up once per phone. */
export function useTypical(trip: Trip): Typical | null {
  const spot = trip.spots[0]
  const key = trip.start && trip.end ? `${spotKey(spot)},${trip.start},${trip.end}` : null
  const [found, setFound] = useState<{ key: string; value: Typical | null } | null>(null)

  useEffect(() => {
    if (!key || !trip.start || !trip.end) return
    let live = true
    const look = async () => {
      const kept = load<Record<string, Typical>>(TYPICAL_KEY) ?? {}
      try {
        const value = kept[key] ?? (await fetchTypical(spot, trip.start!, trip.end!))
        if (value && !kept[key]) save(TYPICAL_KEY, { ...load<Record<string, Typical>>(TYPICAL_KEY), [key]: value })
        if (live) setFound({ key, value })
      } catch {
        // extra information only; the page simply leaves it out
      }
    }
    void look()
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key covers the place and dates
  }, [key])

  return found?.key === key ? found.value : null
}

/**
 * Snowfall at some mountains: earlier winters, this one so far, and many runs of
 * the forecast. Refreshed every few hours while the page is open.
 */
export function useSeason(spots: Spot[], today: string) {
  const [data, setData] = useState<SeasonData>(NO_SEASON)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const wanted = JSON.stringify(spots)

  useEffect(() => {
    const list = JSON.parse(wanted) as Spot[]
    const winter = winterNow(today)
    if (list.length === 0 || winter === null) return
    let live = true
    const show = (): SeasonData => {
      const have = { ...NO_SEASON, ...load<SeasonData>(SEASON_KEY) }
      if (live) setData(have)
      return have
    }
    const keep = (more: Partial<SeasonData>) => {
      const next = mergeSeason({ ...NO_SEASON, ...load<SeasonData>(SEASON_KEY) }, { ...NO_SEASON, ...more })
      save(SEASON_KEY, next)
      if (live) setData(next)
    }
    const fresh = (x: { at: number } | undefined) => !!x && Date.now() - x.at < SEASON_MAX_AGE
    const named = <T, U>(found: Record<string, T>, as: (x: T) => U) => Object.fromEntries(Object.entries(found).map(([k, v]) => [k, as(v)]))

    const update = async (now = false) => {
      show()
      await takeSaved()
      const have = show()
      const without = (ok: (key: string) => boolean) => list.filter((s) => !ok(spotKey(s)))
      const past = without((k) => have.past[k]?.upTo === winter - 1)
      const soFar = without((k) => !now && have.soFar[k]?.today === today && fresh(have.soFar[k]))
      const runs = without((k) => !now && have.runs[k]?.from === today && fresh(have.runs[k]))
      const results = await Promise.allSettled([
        past.length > 0 && fetchPast(past, winter).then((r) => keep({ past: named(r, (winters) => ({ upTo: winter - 1, winters })) })),
        soFar.length > 0 && fetchSoFar(soFar, winter, today).then((r) => keep({ soFar: named(r, (snow) => ({ today, at: Date.now(), snow })) })),
        runs.length > 0 && fetchRuns(runs, today).then((r) => keep({ runs: named(r, (x) => ({ ...x, at: Date.now() })) })),
      ])
      // Without the runs there's still a forecast, just no likely range.
      if (live) setFailed(results.slice(0, 2).some((r) => r.status === 'rejected'))
    }
    const stop = whileOpen(update, 10 * MINUTE)
    return () => {
      live = false
      stop()
    }
  }, [wanted, today, attempt])

  return { data, failed, retry: () => setAttempt((n) => n + 1) }
}

/** The weather stations behind /snow. Extra information: without them the page leaves their chart out. */
export function useStations(): StationReading[] {
  const [stations, setStations] = useState<StationReading[]>([])
  useEffect(() => {
    let live = true
    const update = async (now = false) => {
      const kept = load<{ at: number; stations: StationReading[] }>(STATIONS_KEY)
      if (kept && live) setStations(kept.stations)
      if (!now && kept && Date.now() - kept.at < WEATHER_MAX_AGE) return
      try {
        const res = await fetch('/api/snow/stations', { cache: now ? 'reload' : 'default' })
        if (!res.ok) return
        const { stations: next } = (await res.json()) as { stations: StationReading[] }
        save(STATIONS_KEY, { at: Date.now(), stations: next })
        if (live) setStations(next)
      } catch {
        // no signal: the last readings stay
      }
    }
    const stop = whileOpen(update, 10 * MINUTE)
    return () => {
      live = false
      stop()
    }
  }, [])
  return stations
}

export interface Resort {
  id: string
  at: number
  report: ResortReport | null
  /** Avalanche Canada's rating outside the resort, and when it was read. */
  avalanche: string | null
  avalancheAt: number
  /** Snow the resort's own forecaster expects overnight. */
  outlook: Outlook | null
}

async function fetchOutlook(): Promise<Outlook | null> {
  const res = await fetch('/api/ski/outlook', { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`Mountain forecast: HTTP ${res.status}`)
  return ((await res.json()) as { outlook: Outlook | null }).outlook
}

/** What a resort says is open right now, asked for every few minutes while the page is showing. */
export function useResort(id: string, folder: string, lat: number, lon: number): Resort | null {
  const [resort, setResort] = useState<Resort | null>(null)
  useEffect(() => {
    let live = true
    const kept = () => {
      const have = load<Resort>(RESORT_KEY)
      return have?.id === id ? have : null
    }
    const update = async (now = false) => {
      const have = kept()
      if (have && live) setResort(have)
      if (!now && have && Date.now() - have.at < 5 * MINUTE) return
      const [report, avalanche, outlook] = await Promise.allSettled([fetchReport(folder), fetchAvalanche(lat, lon), fetchOutlook()])
      if ([report, avalanche, outlook].every((r) => r.status === 'rejected')) return // no signal: the last report stays
      const rated = avalanche.status === 'fulfilled'
      const next: Resort = {
        id,
        at: Date.now(),
        report: report.status === 'fulfilled' ? report.value : (have?.report ?? null),
        avalanche: rated ? avalanche.value : (have?.avalanche ?? null),
        avalancheAt: rated ? Date.now() : (have?.avalancheAt ?? 0),
        outlook: keepMorning(have?.outlook ?? null, outlook.status === 'fulfilled' ? outlook.value : null),
      }
      save(RESORT_KEY, next)
      if (live) setResort(next)
    }
    const stop = whileOpen(update, 5 * MINUTE)
    return () => {
      live = false
      stop()
    }
  }, [id, folder, lat, lon])
  return resort
}
