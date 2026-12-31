import { connection, NextResponse } from 'next/server'
import { FERNIE_FORECAST } from '@/lib/ski/hills'
import { keepMorning, readOutlook, type Outlook } from '@/lib/ski/hills/outlook'
import { localNow } from '@/lib/snow/season'

// GET /api/ski/outlook → { outlook }: how much snow Fernie's own forecaster expects
// overnight, or null. Their page can't be read from a phone, so the site reads it for
// everyone, at most twice an hour. It's public weather and takes no input.

const HALF_HOUR = 30 * 60_000

let kept: { at: number; outlook: Outlook | null } = { at: 0, outlook: null }

export async function GET() {
  await connection()
  const now = Date.now()
  if (now - kept.at > HALF_HOUR) {
    kept = { ...kept, at: now } // one visitor at a time asks, and a failure isn't tried again at once
    try {
      const res = await fetch(FERNIE_FORECAST, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      kept.outlook = keepMorning(kept.outlook, readOutlook(await res.text(), localNow(new Date(now), 'America/Edmonton').date))
    } catch (err) {
      console.error('[ski] could not read the mountain forecast:', err)
    }
  }
  return NextResponse.json({ outlook: kept.outlook }, { headers: { 'Cache-Control': 'no-store' } })
}
