import { afterEach, expect, it, vi } from 'vitest'
import { createQuietActivity } from './activity'

afterEach(() => {
  vi.useRealTimers()
})

it('uses local hours across skipped and repeated hours, failing closed until every source is quiet', () => {
  vi.useFakeTimers()
  const { noteClientInput, observeUpdateWork, shouldWaitForQuiet } = createQuietActivity()
  const idle = () => false
  const wait = () => shouldWaitForQuiet(idle)
  vi.setSystemTime(new Date(2026, 2, 8, 3))
  expect(wait()).toBe(true)
  observeUpdateWork(() => {
    throw new Error('unavailable')
  })
  expect(wait()).toBe(true)
  const due = Date.now() + 300_000
  observeUpdateWork((until) => due <= until)
  expect(wait()).toBe(true)
  observeUpdateWork(idle)
  expect(shouldWaitForQuiet(() => true)).toBe(true)
  for (const [hour, held] of [
    [1, true],
    [1, true],
    [3, false],
    [5, false],
    [6, true],
    [23, true],
    [0, true]
  ] as const) {
    vi.setSystemTime(new Date(2026, 10, 1, hour))
    expect(wait()).toBe(held)
  }
  vi.setSystemTime(new Date(2026, 2, 8, 3))
  noteClientInput()
  vi.advanceTimersByTime(599_999)
  expect(wait()).toBe(true)
  vi.advanceTimersByTime(1)
  expect(wait()).toBe(false)
})
