import { get } from '@/lib/snow/sources'
import { localNow } from '@/lib/snow/season'
import { gather } from './conditions'
import { readConditions, readSki, saveConditions } from './store'

/** Whose day it is. A phone in another zone sorts out the difference itself. */
const HOME = 'America/Toronto'

/** Part of the twice-daily run (lib/snow/run.ts): saves fresh weather and snow for /ski. */
export async function refreshSki(now: Date): Promise<void> {
  const [{ trips }, before] = await Promise.all([readSki(), readConditions()])
  if (trips.length === 0) return
  const { conditions, failed } = await gather(trips, before, localNow(now, HOME).date, now.getTime(), get)
  await saveConditions(conditions)
  if (failed.length) throw new Error(`Not updated: ${failed.join(', ')}`)
}
