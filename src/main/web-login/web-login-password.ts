import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

// OWASP's scrypt setting: about 128 MB and a few hundred ms for each guess.
const COST = { N: 2 ** 17, r: 8, p: 1 }
const KEY_BYTES = 32
const SALT_BYTES = 16
const MAX_PARALLEL = 2
const MAX_WAITING = 8

export class PasswordCheckBusyError extends Error {}

let running = 0
const waiting: (() => void)[] = []

// Each hash holds 128 MB, so a burst of guesses must not run them all at once.
async function takeTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) {
    if (waiting.length >= MAX_WAITING) {
      throw new PasswordCheckBusyError('Too many password checks at once')
    }
    await new Promise<void>((resolve) => waiting.push(resolve))
  } else {
    running += 1
  }
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    if (next) {
      next()
    } else {
      running -= 1
    }
  }
}

function derive(password: string, salt: Buffer, cost: typeof COST): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // NFKC: a phone and a PC may compose the same Vietnamese letters differently.
    scrypt(
      password.normalize('NFKC'),
      salt,
      KEY_BYTES,
      { ...cost, maxmem: 256 * cost.N * cost.r },
      (error, key) => (error ? reject(error) : resolve(key))
    )
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES)
  const key = await takeTurn(() => derive(password, salt, COST))
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64'), key.toString('base64')].join(
    '$'
  )
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, key] = stored.split('$')
  const expected = Buffer.from(key ?? '', 'base64')
  if (scheme !== 'scrypt' || !salt || expected.length !== KEY_BYTES) {
    return false
  }
  const cost = { N: Number(n), r: Number(r), p: Number(p) }
  const actual = await takeTurn(() => derive(password, Buffer.from(salt, 'base64'), cost))
  return timingSafeEqual(actual, expected)
}
