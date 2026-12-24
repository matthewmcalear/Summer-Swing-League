import { trips } from './config'
import { buildTrip } from './job'
import { claimRun, memory, readSaved, saveRun, setNextRun } from './store'

const MINUTE = 60_000
/** Twice a day, with room for the schedule to be early or late. */
const APART = 10 * 60 * MINUTE

/** Starts a run if one is due. Resolves to the work still going on, or null. */
export async function startRun(now = new Date()): Promise<(() => Promise<void>) | null> {
  // Held for 20 minutes, so a run cut off by a restart can be tried again.
  if (!(await claimRun(now.getTime(), now.getTime() + 20 * MINUTE))) return null
  return async () => {
    let failed = 0
    // One trip at a time: they share the forecast service's per-minute limit.
    for (const trip of trips) {
      try {
        const built = await buildTrip(trip, now, await readSaved(trip.id), memory)
        if (built) await saveRun(built)
      } catch (err) {
        failed++
        console.error(`[snow] ${trip.id} failed; the page keeps its last result:`, err)
      }
    }
    await setNextRun(now.getTime() + (failed ? 45 * MINUTE : APART))
    console.log(`[snow] run finished in ${Math.round((Date.now() - now.getTime()) / 1000)} s, ${failed} failed`)
  }
}
