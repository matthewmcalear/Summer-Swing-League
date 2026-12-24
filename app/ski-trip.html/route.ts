import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cookies } from 'next/headers'
import { COOKIE, MAX_AGE_S, PATH, isConfigured, makeSession, noteWrongGuess, passwordMatches, sessionIsValid, tooManyGuesses, unseal } from '@/lib/ski-trip/access'

// A stand-alone page behind one shared password (see lib/ski-trip/access.ts).
// Nothing about the trip is sent, not even that there is one, without it.

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'same-origin',
}

const page = (html: string, status = 200) => new Response(html, { status, headers: HEADERS })

const lockScreen = (message = '', disabled = false) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Private page</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;font:17px/1.45 system-ui,sans-serif;background:light-dark(#eef3f7,#0b1620);color:light-dark(#13212b,#e6edf3)}
form{display:grid;gap:12px;width:min(320px,calc(100vw - 40px))}
h1{margin:0;font-size:26px}p{margin:0;color:light-dark(#b3261e,#ff9d90)}
input,button{font:inherit;min-height:48px;padding:0 14px;border-radius:10px;box-sizing:border-box;width:100%}
input{border:1px solid light-dark(#b9c6d0,#34495a);background:light-dark(#fff,#132431);color:inherit}
button{border:0;background:light-dark(#12344d,#8fc5f4);color:light-dark(#fff,#0b1f30);font-weight:600;cursor:pointer}
</style>
</head>
<body>
<form method="post" action="${PATH}">
<h1>Private page</h1>
${message ? `<p role="alert">${message}</p>` : ''}
${disabled ? '' : `<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
<button>Open</button>`}
</form>
</body>
</html>`

const notReady = () => page(lockScreen('This page isn’t set up yet.', true), 503)

export async function GET() {
  const session = (await cookies()).get(COOKIE)?.value
  if (!isConfigured()) return notReady()
  if (!sessionIsValid(session, Date.now())) return page(lockScreen(), 401)
  try {
    return page(unseal(await readFile(join(process.cwd(), 'private', 'ski-trip.enc')), process.env.SKI_TRIP_KEY!))
  } catch (err) {
    console.error('[ski-trip] could not open the page', err)
    return page(lockScreen('Something went wrong opening the page.', true), 500)
  }
}

export async function POST(request: Request) {
  if (!isConfigured()) return notReady()
  const now = Date.now()
  // Heroku's router adds the visitor's real address last.
  const who = request.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || 'unknown'
  if (tooManyGuesses(who, now)) return page(lockScreen('Too many tries. Wait 15 minutes.', true), 429)

  let password: unknown
  try {
    password = (await request.formData()).get('password')
  } catch {
    return page(lockScreen('Try again.'), 400)
  }
  if (typeof password !== 'string' || !passwordMatches(password)) {
    noteWrongGuess(who, now)
    return page(lockScreen('That password isn’t right.'), 401)
  }
  ;(await cookies()).set(COOKIE, makeSession(now), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_S,
    path: PATH,
  })
  // Relative Location: behind Heroku's router request.url carries an internal host.
  return new Response(null, { status: 303, headers: { Location: PATH, 'Cache-Control': 'no-store' } })
}
