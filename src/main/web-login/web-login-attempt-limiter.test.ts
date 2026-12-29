import { expect, it } from 'vitest'
import { WebLoginAttemptLimiter } from './web-login-attempt-limiter'

const MINUTE = 60_000

function createLimiter() {
  const clock = { now: 0 }
  const limiter = new WebLoginAttemptLimiter(() => clock.now)
  const tries = (source: string, known: string | null, count: number) =>
    Array.from({ length: count }, () => 'refund' in limiter.take(source, known)).filter(Boolean)
      .length
  return { clock, tries }
}

it('slows one source, then lets it try again', () => {
  const { clock, tries } = createLimiter()
  expect(tries('a', null, 20)).toBe(5)
  expect(tries('b', null, 1)).toBe(1)
  clock.now = 3 * MINUTE
  expect(tries('a', null, 20)).toBe(1)
})

it('caps strangers overall, whatever addresses they use, without touching a known browser', () => {
  const { clock, tries } = createLimiter()
  const flood = () =>
    Array.from({ length: 200 }, (_, index) => tries(`${clock.now}-${index}`, null, 1)).reduce(
      (sum, count) => sum + count,
      0
    )
  expect(flood()).toBe(40)
  clock.now = 10 * MINUTE
  expect(flood()).toBe(10)
  expect(tries('a', 'owner', 20)).toBe(10)
})
