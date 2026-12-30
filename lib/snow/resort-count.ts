import { readCount, type SnowCount } from '@/lib/ski/resort'

// What a resort has measured itself, for beside its forecast. Read when someone opens
// /snow and kept for ten minutes, so it's newer than the twice-daily run.

const MINUTE = 60_000
const kept = new Map<string, { until: number; count: Promise<SnowCount | null> }>()

export function resortCount(url: string): Promise<SnowCount | null> {
  const have = kept.get(url)
  if (have && Date.now() < have.until) return have.count
  const entry = { until: Date.now() + 10 * MINUTE, count: Promise.resolve<SnowCount | null>(null) }
  entry.count = fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6_000) })
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return readCount((await res.json()) as Record<string, unknown>)
    })
    .catch((err) => {
      console.error(`[snow] no count from ${new URL(url).host}:`, err)
      entry.until = Date.now() + MINUTE
      return null
    })
  kept.set(url, entry)
  return entry.count
}
