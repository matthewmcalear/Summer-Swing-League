import { after, connection, NextResponse } from 'next/server'
import { lastRuns, startRun } from '@/lib/snow/run'

const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

// GET → when /ski and /snow were last refreshed, and when they're next due.
export async function GET() {
  await connection()
  try {
    return json(await lastRuns())
  } catch (err) {
    console.error('[snow] could not read the last runs:', err)
    return json({ error: 'Could not load' }, 500)
  }
}

// POST refreshes /snow and the weather on /ski. It takes no input and does nothing
// unless they're due, so it needs no key. The work goes on after the reply, because
// Heroku drops requests that take over 30 seconds.
export async function POST() {
  try {
    const run = await startRun()
    if (run) after(run)
    return json({ status: run ? 'started' : 'not due yet' }, run ? 202 : 200)
  } catch (err) {
    console.error('[snow] could not start a run:', err)
    return json({ error: 'Could not start' }, 503)
  }
}
