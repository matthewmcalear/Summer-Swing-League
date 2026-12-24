// Encrypts the private ski trip page so it can live in this public repo.
//   node scripts/seal-ski-trip.mjs path/to/ski-trip.html
// The key stays on this computer in ~/.sslgolf-ski-trip-key (made on first use)
// and on Heroku as SKI_TRIP_KEY. Never commit the key or the plain page.
import { createCipheriv, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = process.argv[2]
if (!source) throw new Error('Which page? node scripts/seal-ski-trip.mjs path/to/ski-trip.html')
const keyFile = join(homedir(), '.sslgolf-ski-trip-key')
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600 })
const key = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'hex')

const nonce = randomBytes(12)
const cipher = createCipheriv('aes-256-gcm', key, nonce)
const text = Buffer.concat([cipher.update(readFileSync(source)), cipher.final()])
const out = fileURLToPath(new URL('../private/ski-trip.enc', import.meta.url))
mkdirSync(fileURLToPath(new URL('../private', import.meta.url)), { recursive: true })
writeFileSync(out, Buffer.concat([nonce, cipher.getAuthTag(), text]))
console.log(`Sealed ${source} into private/ski-trip.enc`)
