import { createDecipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto'

// /ski-trip.html is a private page in a public repo, so two secrets guard it,
// both set on Heroku and never in the code:
//   SKI_TRIP_PASSWORD  what visitors type
//   SKI_TRIP_KEY       unscrambles the page, which is committed encrypted
//                      (private/ski-trip.enc, written by scripts/seal-ski-trip.mjs)
// If either is missing, the page stays locked.

export const COOKIE = 'ski_trip'
export const PATH = '/ski-trip.html'
export const MAX_AGE_S = 60 * 60 * 24 * 14

const password = () => process.env.SKI_TRIP_PASSWORD || null

export const isConfigured = () => password() !== null && !!process.env.SKI_TRIP_KEY

const digest = (s: string) => createHash('sha256').update(s).digest()
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b))

export function passwordMatches(input: string): boolean {
  const pw = password()
  return !!pw && same(input, pw)
}

const sign = (pw: string, expires: string) => createHmac('sha256', pw).update(`ski-trip-v1:${expires}`).digest('hex')

/** A sign-in that ends 14 days from `now`. Changing the password ends every sign-in. */
export function makeSession(now: number): string {
  const pw = password()
  if (!pw) throw new Error('SKI_TRIP_PASSWORD is not set')
  const expires = String(now + MAX_AGE_S * 1000)
  return `${expires}.${sign(pw, expires)}`
}

export function sessionIsValid(value: string | undefined, now: number): boolean {
  const pw = password()
  const [expires, signature, ...rest] = (value ?? '').split('.')
  if (!pw || !signature || rest.length || !/^\d+$/.test(expires)) return false
  return Number(expires) > now && same(signature, sign(pw, expires))
}

/** Opens a sealed page: 12-byte nonce, 16-byte tag, then AES-256-GCM text. */
export function unseal(sealed: Buffer, hexKey: string): string {
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(hexKey, 'hex'), sealed.subarray(0, 12))
  decipher.setAuthTag(sealed.subarray(12, 28))
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8')
}

// ── Guessing ─────────────────────────────────────────────────────────────────

const WINDOW_MS = 15 * 60_000
const MAX_WRONG = 10
const wrong = new Map<string, number[]>()

const recent = (who: string, now: number) => (wrong.get(who) ?? []).filter((t) => now - t < WINDOW_MS)

export const tooManyGuesses = (who: string, now: number) => recent(who, now).length >= MAX_WRONG

export function noteWrongGuess(who: string, now: number): void {
  if (wrong.size > 5000) wrong.clear()
  wrong.set(who, [...recent(who, now), now])
}
