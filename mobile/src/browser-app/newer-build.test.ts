// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { durableDraftRow, resetDurableDraftRowsForTests } from '../drafts/durable-draft-rows'
import { loadNewBuild } from './newer-build'

vi.mock('./in-process-page', () => ({}))
vi.mock('../mobile-web-shell/browser-shell/browser-shell-panel', () => ({}))
vi.mock('../transport/web-bundle/mobile-web-bundle-reply-schemas', () => ({
  MobileWebBundleManifestReadSchema: { parse: (value: unknown) => value }
}))
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }
}))

afterEach(() => {
  resetDurableDraftRowsForTests()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it.each(['late edit', 'another tab', 'read failure', 'timeout'])(
  'keeps the page editable when a draft cannot be recovered after the manifest wait (%s)',
  async (change) => {
    vi.useFakeTimers()
    const manifest = Promise.withResolvers<void>()
    const fetching = Promise.withResolvers<void>()
    vi.stubGlobal('fetch', async () => {
      fetching.resolve()
      await manifest.promise
      return { json: async () => ({ buildId: 'new' }) }
    })
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    let text = 'saved'
    let stored = text
    let verifying = false
    let inert = false
    const row = durableDraftRow('draft:chat:fixture:reload', {
      backend: () => ({
        read: async () => {
          inert = document.body.inert
          if (verifying && change === 'read failure') {
            throw new Error('offline')
          }
          if (verifying && change === 'timeout') {
            await new Promise(() => {})
          }
          return { ok: true, value: stored }
        },
        write: async () => {
          inert = document.body.inert
          return false
        }
      }),
      snapshot: () => text,
      restore: () => {}
    })
    await row.load()
    const loading = loadNewBuild(false)
    await fetching.promise
    if (change === 'late edit') {
      text = 'edited during fetch'
      row.save('deferred')
    } else if (change === 'another tab') {
      stored = 'other tab'
    }
    verifying = true
    manifest.resolve()
    await vi.advanceTimersByTimeAsync(5000)
    expect(await loading).toBe('unsaved')
    expect(inert).toBe(true)
    expect(reload).not.toHaveBeenCalled()
    expect(document.body.inert).toBeFalsy()
    expect(stored).toBe(change === 'another tab' ? 'other tab' : 'saved')
  }
)
