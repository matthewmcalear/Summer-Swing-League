import { after, connection, NextResponse } from 'next/server'
import { lastRuns, startAsked, startRun } from '@/lib/snow/run'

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

// POST refreshes /snow and the weather on /ski, if they're due. With ?now, someone
// pressed Update, and anything not quite new is refreshed. Neither can be used to
// overload the forecast service, so there's no key. The work goes on after the reply,
// because Heroku drops requests that take over 30 seconds.
export async function POST(request: Request) {
  try {
    const asked = new URL(request.url).searchParams.has('now')
    const run = await (asked ? startAsked() : startRun())
    if (run) after(run)
    return json({ status: run ? 'started' : asked ? 'new enough' : 'not due yet' }, run ? 202 : 200)
  } catch (err) {
    console.error('[snow] could not start a run:', err)
    return json({ error: 'Could not start' }, 503)
  }
}
