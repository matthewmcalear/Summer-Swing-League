'use client'

import { useCallback, useEffect, useState } from 'react'
import { applyAction, type Action, type SkiData, type Trip } from '@/lib/ski/model'
import { fetchForecasts, fetchTypical, spotKey, type DayWeather, type Typical } from '@/lib/ski/weather'

// The page's data. Trips and the last forecast are also kept on the phone, so
// the plan still opens on a mountain with no signal.

const TRIPS_KEY = 'ski:trips:v1'
const WEATHER_KEY = 'ski:weather:v1'
const TYPICAL_KEY = 'ski:typical:v1'
const WEATHER_MAX_AGE = 30 * 60_000

function load<T>(key: string): T | null {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

function save(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage full or blocked: still works, just not without signal
  }
}

function forget() {
  try {
    ;[TRIPS_KEY, WEATHER_KEY, TYPICAL_KEY].forEach((k) => window.localStorage.removeItem(k))
  } catch {
    // nothing kept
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

export interface Weather {
  places: Record<string, DayWeather[]>
  at: number
}

/** Forecasts for every place in every trip, refreshed every half hour while the page is open. */
export function useWeather(trips: Trip[] | undefined) {
  const [weather, setWeather] = useState<Weather | null>(null)
  const [failed, setFailed] = useState(false)
  const spots = [...new Map((trips ?? []).flatMap((t) => t.spots).map((s) => [spotKey(s), s])).values()]
  const wanted = JSON.stringify(spots)

  useEffect(() => {
    const list = JSON.parse(wanted) as typeof spots
    if (list.length === 0) return
    let live = true
    const update = async () => {
      const kept = load<Weather>(WEATHER_KEY)
      const complete = !!kept && list.every((s) => kept.places[spotKey(s)])
      if (kept) setWeather(kept)
      if (complete && Date.now() - kept.at < WEATHER_MAX_AGE) return
      try {
        const next = { places: Object.fromEntries(await fetchForecasts(list)), at: Date.now() }
        save(WEATHER_KEY, next)
        if (!live) return
        setWeather(next)
        setFailed(false)
      } catch {
        if (live) setFailed(true)
      }
    }
    void update()
    const timer = setInterval(() => document.visibilityState === 'visible' && void update(), 60_000)
    const wake = () => document.visibilityState === 'visible' && void update()
    document.addEventListener('visibilitychange', wake)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [wanted])

  return { weather, failed }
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
