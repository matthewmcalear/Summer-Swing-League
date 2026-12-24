import { after, NextResponse } from 'next/server'
import { startRun } from '@/lib/snow/run'

// Refreshes /snow and the weather on /ski. Called twice a day by
// .github/workflows/snow.yml. It takes no input and does
// nothing unless a run is due, so it needs no key. The work goes on after the
// reply, because Heroku drops requests that take over 30 seconds.
export async function POST() {
  try {
    const run = await startRun()
    if (run) after(run)
    return NextResponse.json({ status: run ? 'started' : 'not due yet' }, { status: run ? 202 : 200 })
  } catch (err) {
    console.error('[snow] could not start a run:', err)
    return NextResponse.json({ error: 'Could not start' }, { status: 503 })
  }
}
