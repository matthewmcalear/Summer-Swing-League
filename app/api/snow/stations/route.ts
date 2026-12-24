import { connection, NextResponse } from 'next/server'
import { trips } from '@/lib/snow/config'
import { stationReadings } from '@/lib/snow/stations'
import { readView } from '@/lib/snow/store'

// GET /api/snow/stations → { stations }: the measured snow behind /snow, for the
// charts on /ski. Public, like that page. It only reads what the last run saved.
export async function GET() {
  await connection()
  try {
    const views = await Promise.all(trips.map(async (trip) => ({ trip, view: await readView(trip.id) })))
    const stations = views.flatMap(({ trip, view }) => (view ? stationReadings(trip, view, trip === trips[0] ? '/snow' : `/snow/${trip.id}`) : []))
    return NextResponse.json({ stations }, { headers: { 'Cache-Control': 'public, max-age=600' } })
  } catch (err) {
    console.error('[snow] could not read the stations:', err)
    return NextResponse.json({ error: 'Could not load' }, { status: 500 })
  }
}
