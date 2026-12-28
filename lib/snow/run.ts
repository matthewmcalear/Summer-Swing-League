import { readConditions } from '@/lib/ski/store'
import { refreshSki } from '@/lib/ski/refresh'
import { trips } from './config'
import { buildTrip } from './job'
import { claim, memory, readNext, readSaved, readView, saveRun, setNext } from './store'

// Keeps /ski and /snow up to date. The server watches the clock itself (keepTime),
// because GitHub starts scheduled jobs hours late. Calls from
// .github/workflows/snow.yml and visits to pages with old numbers cover for it.

const MINUTE = 60_000
const HOUR = 60 * MINUTE

interface Job {
  /** The row in snow_memory that says when it may next start. */
  key: string
  every: number
  work: (now: Date) => Promise<void>
}

const ski: Job = { key: 'next-ski', every: 3 * HOUR, work: refreshSki }
/** Its maps are heavy on the forecast service's daily limit, so only twice a day. */
const snow: Job = { key: 'next-refresh', every: 12 * HOUR, work: refreshSnow }

/** Older than this and the clock must have stopped, so a visit starts the job. */
export const LATE = { ski: 4 * HOUR, snow: 14 * HOUR }

/** Turns are counted from 09:40 UTC, when the night's forecast runs are out: 3:40 am in Calgary, 4:40 am in Montreal. */
const FIRST = 9 * HOUR + 40 * MINUTE

/** The start of the next turn after `now`, for a job done every `every` ms. */
export const nextTurn = (now: number, every: number) => now + every - ((now - FIRST) % every)

async function refreshSnow(now: Date): Promise<void> {
  const failed: string[] = []
  for (const trip of trips) {
    try {
      const built = await buildTrip(trip, now, await readSaved(trip.id), memory)
      if (built) await saveRun(built)
    } catch (err) {
      console.error(`[snow] ${trip.id} failed:`, err)
      failed.push(trip.id)
    }
  }
  if (failed.length) throw new Error(`Not updated: ${failed.join(', ')}`)
}

/** Takes on whatever is due. Resolves to the work still to do, or null when there's none. */
export async function startRun(now = new Date()): Promise<(() => Promise<void>) | null> {
  const due: Job[] = []
  // Held for 20 minutes, so a job cut off by a restart can be tried again.
  for (const job of [ski, snow]) if (await claim(job.key, now.getTime(), now.getTime() + 20 * MINUTE)) due.push(job)
  if (due.length === 0) return null
  return async () => {
    // One at a time: they share the forecast service's per-minute limit.
    for (const { key, every, work } of due) {
      let next = nextTurn(now.getTime(), every)
      try {
        await work(now)
      } catch (err) {
        console.error(`[snow] ${key} failed; the page keeps its last result:`, err)
        next = Date.now() + 45 * MINUTE
      }
      await setNext(key, next)
      console.log(`[snow] ${key} is ${new Date(next).toISOString()}`)
    }
  }
}

/** Starts and finishes whatever is due. */
export async function catchUp(): Promise<void> {
  try {
    await (await startRun())?.()
  } catch (err) {
    console.error('[snow] could not start a run:', err)
  }
}

/** Called once as the server starts (instrumentation.ts). */
export function keepTime(): void {
  setTimeout(catchUp, MINUTE).unref()
  setInterval(catchUp, 5 * MINUTE).unref()
}

/** When each page was last refreshed, and is next due. Only times: where the ski trips go is private. */
export async function lastRuns() {
  const time = (at: number | string | null | undefined) => (at ? new Date(at).toISOString() : null)
  const [saved, nextSki, nextSnow, ...views] = await Promise.all([readConditions(), readNext(ski.key), readNext(snow.key), ...trips.map((t) => readView(t.id))])
  const parts = saved ? [...Object.values(saved.season.soFar), ...Object.values(saved.season.runs)].map((x) => x.at) : []
  return {
    ski: { forecast: time(saved?.weather?.at), charts: time(parts.length ? Math.min(...parts) : null), next: time(nextSki) },
    snow: { ...Object.fromEntries(trips.map((t, i) => [t.id, time(views[i]?.madeAt)])), next: time(nextSnow) },
  }
}
