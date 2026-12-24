import type { Member } from './math'

// Many runs of the forecast models, for how sure a snow forecast is. Used by the
// twice-daily job behind /snow and, in the browser, by /ski.

export const ENSEMBLE = 'https://ensemble-api.open-meteo.com/v1/ensemble'
export const ENSEMBLE_MODELS = ['ecmwf_ifs025_ensemble', 'ecmwf_aifs025_ensemble', 'google_weathernext2_ensemble']

export type Daily = Record<string, (number | null)[]> & { time: string[] }

/** Turns one model's reply for one place into runs starting at `today`. */
export function readMembers(daily: Daily, today: string, weight: number): Member[] {
  const start = (daily.time as string[]).indexOf(today)
  if (start < 0) throw new Error(`The forecast doesn't include ${today}`)
  const keys = Object.keys(daily).filter((k) => k.startsWith('snowfall_sum'))
  return keys.map((k) => ({ weight: weight / keys.length, before: daily[k][start - 1] ?? 0, snow: daily[k].slice(start) }))
}
