// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import {
  durableDraftRow,
  saveAllDraftRows,
  savedDraftRows,
  type DurableDraftRowBackend
} from './durable-draft-rows'

afterEach(() => vi.useRealTimers())

it('persists failed draft edits and clears when storage recovers before hide', async () => {
  vi.useFakeTimers()
  let stored: unknown = null
  let available = false
  let current: string | null = null
  const backend: DurableDraftRowBackend = {
    read: async () => ({ ok: true, value: stored }),
    write: async (value) => {
      if (!available) {
        return false
      }
      stored = value
      return true
    }
  }
  const row = durableDraftRow('draft:chat:fixture:retry', {
    backend: () => backend,
    snapshot: () => current,
    restore: () => {}
  })
  const hide = async (): Promise<void> => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    await row.load()
  }

  await row.load()
  current = 'unsent reply'
  row.save('deferred')
  await vi.runOnlyPendingTimersAsync()
  await row.load()
  expect(stored).toBeNull()

  available = true
  await hide()
  expect(stored).toBe('unsent reply')

  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  available = false
  current = null
  row.save('immediate')
  await row.load()
  expect(stored).toBe('unsent reply')

  available = true
  await hide()
  expect(stored).toBeNull()
})

it('says whether everything typed is on disk before a reload', async () => {
  let stored: unknown = null
  let available = true
  let typed = 'typed just now'
  const row = durableDraftRow('draft:chat:fixture:reload', {
    backend: () => ({
      read: async () => ({ ok: true, value: stored }),
      write: async (value) => {
        stored = available ? value : stored
        return available
      }
    }),
    snapshot: () => typed,
    restore: () => {}
  })
  await row.load()
  row.save('deferred')
  expect(await saveAllDraftRows()).toBe(true)
  expect(stored).toBe('typed just now')
  expect(savedDraftRows()).toContain('"typed just now"')

  available = false
  typed = 'does not fit'
  row.save('deferred')
  expect(await saveAllDraftRows()).toBe(false)
  expect(savedDraftRows()).not.toContain('"does not fit"')
})
