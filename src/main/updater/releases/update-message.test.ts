import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { UpdaterSetup } from '../lifecycle/updater-setup'

const { feed, autoUpdater, releases } = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  const releases = 'https://github.com/magi200/orca/releases'
  const tags: string[] = []
  const feed = {
    tags,
    missing: '',
    pinned: '',
    versions: new Map([
      ['v1.4.326+vip.1', '1.4.327-vip.1'],
      ['v1.4.326+vip.2', '1.4.327-vip.2'],
      ['v1.4.327', '1.4.327']
    ])
  }
  const autoUpdater = Object.assign(new EventEmitter(), {
    setFeedURL: ({ url }: { url: string }) => {
      feed.pinned = decodeURIComponent(url.slice(url.lastIndexOf('/') + 1))
    },
    checkForUpdates: async () => {
      autoUpdater.emit('checking-for-update')
      const version = feed.versions.get(feed.pinned)
      autoUpdater.emit(version === '1.4.327-vip.1' ? 'update-not-available' : 'update-available', {
        version
      })
    }
  })
  return { feed, autoUpdater, releases }
})

vi.mock('#shared/updater/app-release-repo', () => ({ APP_RELEASE_REPO: 'magi200/orca' }))
vi.mock('electron', () => ({
  app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.4.327-vip.1' }),
  autoUpdater: new EventEmitter(),
  powerMonitor: new EventEmitter(),
  net: {
    request: ({ url }: { url: string }) => {
      const request = Object.assign(new EventEmitter(), {
        abort: () => {},
        end: () => {
          if (url.endsWith('/latest')) {
            request.emit(
              'redirect',
              302,
              'HEAD',
              `${releases}/tag/${encodeURIComponent(feed.tags[0]!)}`
            )
          } else {
            request.emit('response', { statusCode: 200 })
          }
        }
      })
      return request
    }
  }
}))
vi.mock('../../network/http-client', () => ({
  getMainHttpClient: () => ({
    proxySession: () => null,
    fetch: async (url: string) => {
      if (url === `${releases}.atom`) {
        const entries = feed.tags.map(
          (tag) =>
            `<entry><updated>${new Date().toISOString()}</updated><link href="${
              releases
            }/tag/${encodeURIComponent(tag)}"/></entry>`
        )
        return new Response(`<feed>${entries.join('')}</feed>`)
      }
      const tag = decodeURIComponent(url.split('/').at(-2)!)
      return tag === feed.missing
        ? new Response(null, { status: 404 })
        : new Response(`version: ${feed.versions.get(tag)}\nfiles:\n  - url: orcavip.exe\n`)
    }
  })
}))
vi.mock('../electron-updater-loader', () => ({ loadElectronAutoUpdater: () => autoUpdater }))
vi.mock('../lifecycle/electron-updater-proxy-session')
vi.mock('../nudges/nudge-campaign', () => ({ fetchNudge: async () => null }))
vi.mock('./updater-changelog', () => ({ fetchChangelog: async () => null }))
vi.mock('../updater-lifecycle-diagnostics', () => ({ recordUpdaterLifecycle: vi.fn() }))

it('keeps incomplete releases retryable without hiding a usable intermediate update', async () => {
  vi.useFakeTimers()
  const platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  const current = 'v1.4.326+vip.1'
  const next = 'v1.4.326+vip.2'
  const normal = 'v1.4.327'
  const previous = Date.now() - 5000
  let saved: number | null = previous
  const updater = new UpdaterSetup()
  const check = async (tags: string[], missing = '') => {
    feed.tags = tags
    feed.missing = missing
    updater.checkForUpdatesFromMenu()
    await vi.advanceTimersByTimeAsync(1)
    return updater.getUpdateStatus()
  }
  try {
    updater.setupAutoUpdater(null, {
      getLastUpdateCheckAt: () => saved,
      setLastUpdateCheckAt: (time) => {
        saved = time
      }
    })
    const start = Date.now()
    expect(await check([next, current], next)).toMatchObject({
      state: 'error',
      messageCode: 'releaseNotReady'
    })
    expect(saved).toBe(previous)
    feed.missing = ''
    await vi.advanceTimersByTimeAsync(3599998)
    expect(saved).toBe(previous)
    await vi.advanceTimersByTimeAsync(1)
    expect(updater.getUpdateStatus()).toMatchObject({
      state: 'available',
      version: '1.4.327-vip.2'
    })
    expect(saved).toBe(start + 3600000)
    await vi.advanceTimersByTimeAsync(1000)
    const completed = Date.now()
    expect(await check([current])).toMatchObject({ state: 'not-available', userInitiated: true })
    expect(saved).toBe(completed)
    expect(await check([normal, next, current], normal)).toMatchObject({
      state: 'available',
      version: '1.4.327-vip.2'
    })
    expect(saved).toBe(completed)
    const ready = Date.now()
    expect(await check([normal, current])).toMatchObject({ state: 'available', version: '1.4.327' })
    expect(saved).toBe(ready)
  } finally {
    platform.mockRestore()
    vi.useRealTimers()
  }
})
