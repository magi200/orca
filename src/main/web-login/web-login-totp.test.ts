import { expect, it } from 'vitest'
import { matchTotpStep, totpCodeAt } from './web-login-totp'

// RFC 6238 appendix B's SHA-1 secret, "12345678901234567890".
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

it('makes the RFC 6238 codes', () => {
  expect(totpCodeAt(SECRET, 1)).toBe('287082')
  expect(totpCodeAt(SECRET, 37_037_036)).toBe('081804')
})

it('accepts a code once, near its time only', () => {
  expect(matchTotpStep(SECRET, '287082', 0, 59_000)).toBe(1)
  expect(matchTotpStep(SECRET, '287082', 1, 59_000)).toBeNull()
  expect(matchTotpStep(SECRET, '287082', 0, 300_000)).toBeNull()
  expect(matchTotpStep(SECRET, '', 0, 59_000)).toBeNull()
})
