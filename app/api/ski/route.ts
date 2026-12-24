import { NextResponse } from 'next/server'
import { parseAction } from '@/lib/ski/model'
import { readSki, saveAction } from '@/lib/ski/store'
import { hasSession } from '@/lib/sparx/auth'

// The trips behind /ski. Private, with the same sign-in as /sparx (its cookie
// covers the whole site, and /api/sparx/login sets it).
//
//   GET  /api/ski             → { data }
//   POST /api/ski { action }  → { data } after applying it

const MAX_BODY = 256 * 1024

const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function GET() {
  if (!(await hasSession())) return json({ error: 'Sign in first' }, 401)
  try {
    return json({ data: await readSki() })
  } catch (err) {
    console.error('[ski] read failed', err)
    return json({ error: 'Could not load' }, 500)
  }
}

export async function POST(request: Request) {
  if (!(await hasSession())) return json({ error: 'Sign in first' }, 401)
  const body = await request.text()
  if (body.length > MAX_BODY) return json({ error: 'Too large' }, 413)

  let action
  try {
    action = parseAction((JSON.parse(body) as { action?: unknown } | null)?.action)
  } catch {
    return json({ error: 'Invalid JSON' }, 400)
  }
  if (!action) return json({ error: 'Invalid action' }, 400)

  try {
    return json({ data: await saveAction(action) })
  } catch (err) {
    console.error('[ski] save failed', err)
    return json({ error: 'Could not save' }, 500)
  }
}
