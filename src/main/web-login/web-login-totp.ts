// RFC 6238 codes, as every authenticator app makes them: SHA-1, 6 digits, 30 seconds.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const STEP_MS = 30_000
const DRIFT_STEPS = 1
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function createTotpSecret(): string {
  let bits = ''
  for (const byte of randomBytes(20)) {
    bits += byte.toString(2).padStart(8, '0')
  }
  return (bits.match(/.{5}/g) ?? []).map((five) => BASE32[Number.parseInt(five, 2)]).join('')
}

function decodeBase32(secret: string): Buffer {
  const bits = [...secret].map((char) => BASE32.indexOf(char).toString(2).padStart(5, '0')).join('')
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)))
}

export function totpCodeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest()
  const offset = digest.at(-1)! & 0x0f
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

/** The code's time step, or null. A step at or before `lastUsedStep` is refused, so no code works twice. */
export function matchTotpStep(
  secret: string,
  code: string,
  lastUsedStep: number,
  now = Date.now()
): number | null {
  const given = Buffer.from(code.replace(/\s/g, ''))
  const current = Math.floor(now / STEP_MS)
  let matched: number | null = null
  for (let step = current - DRIFT_STEPS; step <= current + DRIFT_STEPS; step += 1) {
    const expected = Buffer.from(totpCodeAt(secret, step))
    if (
      given.length === expected.length &&
      timingSafeEqual(given, expected) &&
      step > lastUsedStep
    ) {
      matched = step
    }
  }
  return matched
}

export function totpUri(secret: string, account: string, issuer: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`
}
