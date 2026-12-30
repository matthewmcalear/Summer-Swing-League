import type { ResortReport } from '../resort'
import { sky, type DayWeather } from '../weather'
import type { Outlook } from './outlook'
import type { HillData, Level } from './hill'

// What to ski at a mountain, and with whom. Each mountain has its own file (fernie.ts).

/** On your own, better with someone, or not alone. */
export type Group = 'solo' | 'with' | 'not'

export interface Area {
  id: string
  group: Group
  name: string
  /** Its runs, picked out on the map. */
  runs: string[]
  /** Only the parts of those runs at these levels. */
  levels?: Level[]
  /** Runs to measure the steepness by, when some of the others are only paths. */
  measure?: string[]
  /** A few words for the list. */
  brief: string
  /** How to get there. */
  lifts?: string
  why: string
  tip?: string
  watch?: string
  /** The resort's own names for the lifts and slopes that must be open (lib/ski/resort.ts). */
  open: { lifts: string[]; areas: string[] }
  /** Where its number goes on the map, when the middle of its runs isn't a good place. */
  at?: [x: number, y: number]
}

export type DayKind = 'powder' | 'snowing' | 'clear' | 'plain'

export interface Step {
  time: string
  text: string
  area?: string
  /** Only on the first day here. */
  first?: boolean
  /** On every day but the first. */
  later?: boolean
}

export interface Guide {
  data: HillData
  picture: string
  steep: string
  /** Names written large across the picture. */
  bowls: { name: string; at: [x: number, y: number] }[]
  places: { name: string; kind: 'food' | 'patrol' | 'meet'; at: [x: number, y: number] }[]
  /** How steep the resort's own ratings usually get at their steepest, for comparison. */
  typical: { level: Level; steep: number }[]
  areas: Area[]
  days: Record<DayKind, { title: string; steps: Step[] }>
  /** The resort's report files. */
  report: string
  /** The resort's lift names in those files, for the names on the map. */
  liftNames: Record<string, string>
  /** When the lifts run. */
  hours: string
  patrol: string
  safety: { title: string; text: string }[]
  links: { label: string; url: string }[]
}

const POWDER = 5
const SNOWING = 4

/** New snow waiting at the first chair, cm, and who says so. */
export interface FirstChair {
  lo: number
  hi: number
  from: 'measured' | 'resort' | 'model' | 'day'
}

/**
 * The resort's own count once it has one for the morning, then its forecaster's guess,
 * then the weather model's. Forecasts saved before the page split the days only have a
 * whole day's snow.
 */
export function atFirstChair(date: string, d: DayWeather | undefined, outlook: Outlook | null, report: ResortReport | null, dayOf: (at: number) => string): FirstChair | null {
  if (report?.snowAt && report.overnight !== null && dayOf(report.snowAt) === date) return { lo: report.overnight, hi: report.overnight, from: 'measured' }
  const night = outlook?.mornings[date]
  if (night) return { ...night, from: 'resort' }
  if (!d) return null
  return d.early == null ? { lo: d.snow, hi: d.snow, from: 'day' } : { lo: d.early, hi: d.early, from: 'model' }
}

/** Snow while the lifts run: what's left of the day's after the morning's share. */
const later = (d: DayWeather) => (d.early == null ? 0 : Math.max(0, d.snow - d.early))

export function dayKind(d: DayWeather | undefined, first: FirstChair | null): DayKind {
  if (first && Math.round((first.lo + first.hi) / 2) >= POWDER) return 'powder'
  if (!d) return 'plain'
  if (later(d) >= SNOWING) return 'snowing'
  const { icon } = sky(d.code)
  return icon === 'sun' || icon === 'part' ? 'clear' : 'plain'
}
