import { refreshSki } from '@/lib/ski/refresh'
import { trips } from './config'
import { buildTrip } from './job'
import { claimRun, memory, readSaved, saveRun, setNextRun } from './store'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** The schedule asks every 12 hours. This only stops a second run soon after another. */
const APART = 5 * HOUR
/** Older than this and a scheduled run was missed, so a visit starts one. */
export const MISSED = 14 * HOUR

/** Starts a run if one is due. Resolves to the work still going on, or null. */
export async function startRun(now = new Date()): Promise<(() => Promise<void>) | null> {
  // Held for 20 minutes, so a run cut off by a restart can be tried again.
  if (!(await claimRun(now.getTime(), now.getTime() + 20 * MINUTE))) return null
  return async () => {
    let failed = 0
    const step = async (name: string, work: () => Promise<void>) => {
      try {
        await work()
      } catch (err) {
        failed++
        console.error(`[snow] ${name} failed; the page keeps its last result:`, err)
      }
    }
    // One at a time: they share the forecast service's per-minute limit.
    await step('ski', () => refreshSki(now))
    for (const trip of trips) {
      await step(trip.id, async () => {
        const built = await buildTrip(trip, now, await readSaved(trip.id), memory)
        if (built) await saveRun(built)
      })
    }
    await setNextRun(now.getTime() + (failed ? 45 * MINUTE : APART))
    console.log(`[snow] run finished in ${Math.round((Date.now() - now.getTime()) / 1000)} s, ${failed} failed`)
  }
}

/** For a visit that finds old numbers: starts the run a schedule should have. */
export async function catchUp(): Promise<void> {
  try {
    await (await startRun())?.()
  } catch (err) {
    console.error('[snow] could not start a run:', err)
  }
}
