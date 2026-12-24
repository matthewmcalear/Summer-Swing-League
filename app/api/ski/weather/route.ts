import { after, NextResponse } from 'next/server'
import { readConditions } from '@/lib/ski/store'
import { MISSED, catchUp } from '@/lib/snow/run'
import { hasSession } from '@/lib/sparx/auth'

// GET /api/ski/weather?since=<ms> → { saved }: the weather and snow from the last
// twice-daily run, or null when it's no newer than `since`. Private like the trips,
// because it lists where they go.

const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function GET(request: Request) {
  if (!(await hasSession())) return json({ error: 'Sign in first' }, 401)
  try {
    const saved = await readConditions()
    // The schedule normally does this; a visit covers for it when it hasn't.
    if (Date.now() - (saved?.weather?.at ?? 0) > MISSED) after(catchUp)
    const since = Number(new URL(request.url).searchParams.get('since')) || 0
    return json({ saved: saved && saved.at > since ? saved : null })
  } catch (err) {
    console.error('[ski] could not read the saved weather:', err)
    return json({ error: 'Could not load' }, 500)
  }
}
