// Passwords, recovery codes and session tokens. Only Node's own crypto, no packages.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

// scrypt settings: N=2^14, r=8, p=1 is OWASP's floor and quick enough for an old phone (about 50 ms).
const N = 16384
const R = 8
const P = 1
const LENGTH = 64

const derive = (secret, salt, n = N, r = R, p = P) =>
  new Promise((resolve, reject) =>
    scrypt(secret.normalize('NFKC'), salt, LENGTH, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  )

/** A password or recovery code, salted and hashed, as `scrypt$N$r$p$salt$hash`. The secret itself is never kept. */
export async function hashSecret(secret) {
  const salt = randomBytes(16)
  const key = await derive(secret, salt)
  return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$')
}

/** Whether `secret` matches a stored hash. Compares in constant time. */
export async function checkSecret(secret, stored) {
  const [kind, n, r, p, salt, hash] = String(stored).split('$')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64url')
  const key = await derive(secret, Buffer.from(salt, 'base64url'), Number(n), Number(r), Number(p))
  return key.length === expected.length && timingSafeEqual(key, expected)
}

/** A hash that costs the same as a real check, for unknown usernames, so timing does not tell which names exist. */
export const DUMMY_HASH = await hashSecret(randomBytes(16).toString('hex'))

/** A session token: 32 random bytes. Only its SHA-256 is stored, so a copy of the database cannot sign anyone in. */
export const newToken = () => randomBytes(32).toString('base64url')
export const tokenHash = (token) => createHash('sha256').update(String(token)).digest('base64url')

// No 0/O, 1/I/L: a code someone writes down should read back the same.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

/** A recovery code like `K7QM-4RTX-9HZC-P2WE`: 16 characters, about 79 bits. */
export function newRecoveryCode() {
  const bytes = randomBytes(16)
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length])
  return [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join('')).join('-')
}

/** Recovery codes are compared without dashes, spaces or case. */
export const normalizeCode = (code) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
