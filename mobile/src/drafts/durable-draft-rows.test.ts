// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import {
  deviceStoreDraftBackend,
  durableDraftRow,
  prepareDraftReload,
  resetDurableDraftRowsForTests,
  savedDraftRows,
  type DurableDraftRowBackend
} from './durable-draft-rows'

afterEach(() => {
  vi.useRealTimers()
  resetDurableDraftRowsForTests()
})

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
  expect((await prepareDraftReload())()).toBe(true)
  expect(stored).toBe('typed just now')
  expect([...savedDraftRows().values()]).toContain('"typed just now"')

  available = false
  typed = 'does not fit'
  row.save('deferred')
  expect((await prepareDraftReload())()).toBe(false)
  expect([...savedDraftRows().values()]).not.toContain('"does not fit"')
})

it('keeps the reload warning when a successful write cleared an oversized document', async () => {
  let stored: string | null = null
  const key = 'draft:fileEdit:fixture:large'
  const backend = deviceStoreDraftBackend(
    {
      available: () => true,
      read: async () => ({ status: 'ok', values: [stored] }),
      write: async (_, ops) => {
        stored = ops[0]!.value
        return { written: true }
      }
    },
    key,
    { clearOverCap: true }
  )
  let content = 'recoverable'
  const row = durableDraftRow(key, {
    backend: () => backend,
    snapshot: () => ({ content }),
    restore: () => {}
  })
  await row.load()
  row.save('deferred')
  expect((await prepareDraftReload())()).toBe(true)
  expect(await backend.read()).toEqual({ ok: true, value: { content: 'recoverable' } })

  content = Array.from({ length: 300_000 }, (_, i) => i.toString(36)).join(' ')
  row.save('immediate')
  await row.load()
  expect(await backend.read()).toEqual({ ok: true, value: null })
  expect((await prepareDraftReload())()).toBe(false)
})

it('invalidates a checked row edited while another row is still being read', async () => {
  const waiting = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  let slow = false
  let text = 'first'
  const first = durableDraftRow('first', {
    backend: () => ({
      read: async () => ({ ok: true, value: text }),
      write: async () => true
    }),
    snapshot: () => text,
    restore: () => {}
  })
  const other = durableDraftRow('other', {
    backend: () => ({
      read: async () => {
        if (slow) {
          waiting.resolve()
          await resume.promise
        }
        return { ok: true, value: 'other' }
      },
      write: async () => true
    }),
    snapshot: () => 'other',
    restore: () => {}
  })
  await Promise.all([first.load(), other.load()])
  slow = true
  const check = prepareDraftReload()
  await waiting.promise
  text = 'newer'
  first.save('immediate')
  await first.load()
  resume.resolve()
  expect((await check)()).toBe(false)
})

it('still allows a reload when a save with nothing new ran during the check', async () => {
  const waiting = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  let slow = false
  const row = durableDraftRow('settled', {
    backend: () => ({
      read: async () => {
        if (slow) {
          waiting.resolve()
          await resume.promise
        }
        return { ok: true, value: 'saved' }
      },
      write: async () => true
    }),
    snapshot: () => 'saved',
    restore: () => {}
  })
  await row.load()
  slow = true
  const check = prepareDraftReload()
  await waiting.promise
  row.save('immediate')
  await row.load()
  resume.resolve()
  expect((await check)()).toBe(true)
})
