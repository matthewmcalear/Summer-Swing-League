import { createCipheriv, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_AGE_S, isConfigured, makeSession, noteWrongGuess, passwordMatches, sessionIsValid, tooManyGuesses, unseal } from './access'

const NOW = 1_900_000_000_000

beforeEach(() => {
  vi.stubEnv('SKI_TRIP_PASSWORD', 'right')
  vi.stubEnv('SKI_TRIP_KEY', 'ab')
})
afterEach(() => vi.unstubAllEnvs())

describe('ski trip access', () => {
  it('stays locked when either secret is missing', () => {
    expect(isConfigured()).toBe(true)
    vi.stubEnv('SKI_TRIP_KEY', '')
    expect(isConfigured()).toBe(false)
    const session = makeSession(NOW)
    vi.stubEnv('SKI_TRIP_PASSWORD', '')
    expect(isConfigured()).toBe(false)
    expect(passwordMatches('')).toBe(false)
    expect(sessionIsValid(session, NOW)).toBe(false)
  })
  it('checks the password', () => {
    expect(passwordMatches('right')).toBe(true)
    expect(passwordMatches('wrong')).toBe(false)
  })
  it('remembers a sign-in for 14 days and no longer', () => {
    const s = makeSession(NOW)
    expect(sessionIsValid(s, NOW + MAX_AGE_S * 1000 - 1)).toBe(true)
    expect(sessionIsValid(s, NOW + MAX_AGE_S * 1000)).toBe(false)
  })
  it('refuses made-up or stretched sign-ins, and old ones after a password change', () => {
    const s = makeSession(NOW)
    const [, signature] = s.split('.')
    for (const bad of [undefined, '', 'x', `${NOW * 2}.${signature}`, `${s}.x`, `${NOW + 1000}.`]) expect(sessionIsValid(bad, NOW)).toBe(false)
    vi.stubEnv('SKI_TRIP_PASSWORD', 'new')
    expect(sessionIsValid(s, NOW)).toBe(false)
  })
  it('opens a sealed page only with its own key, untouched', () => {
    const key = randomBytes(32)
    const nonce = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', key, nonce)
    const text = Buffer.concat([c.update('<p>Été</p>'), c.final()])
    const sealed = Buffer.concat([nonce, c.getAuthTag(), text])
    expect(unseal(sealed, key.toString('hex'))).toBe('<p>Été</p>')
    expect(() => unseal(sealed, randomBytes(32).toString('hex'))).toThrow()
    sealed[sealed.length - 1] ^= 1
    expect(() => unseal(sealed, key.toString('hex'))).toThrow()
  })
  it('stops guessing after 10 wrong tries, for 15 minutes', () => {
    for (let i = 0; i < 9; i++) noteWrongGuess('a', NOW)
    expect(tooManyGuesses('a', NOW)).toBe(false)
    noteWrongGuess('a', NOW)
    expect(tooManyGuesses('a', NOW)).toBe(true)
    expect(tooManyGuesses('b', NOW)).toBe(false)
    expect(tooManyGuesses('a', NOW + 15 * 60_000)).toBe(false)
  })
})
