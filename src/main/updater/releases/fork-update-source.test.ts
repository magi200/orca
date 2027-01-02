import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { RELEASE_CHANNELS } from '../../../shared/updater/release-channel'
import { UpdaterSetup } from '../lifecycle/updater-setup'

const { asked, autoUpdater, nativeUpdater, serve } = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  const asked: string[] = []
  const RELEASES = 'https://github.com/magi200/orca/releases'
  const autoUpdater = Object.assign(new EventEmitter(), {
    setFeedURL: vi.fn(({ url }: { url: string }) => void asked.push(url)),
    checkForUpdates: vi.fn(async () => {
      autoUpdater.emit('checking-for-update')
      autoUpdater.emit('update-not-available', { version: '1.0.0' })
    })
  })
  return {
    asked,
    autoUpdater,
    nativeUpdater: new EventEmitter(),
    serve: async (url: string) => {
      asked.push(url)
      return url === `${RELEASES}.atom`
        ? new Response(
            `<feed><entry><link href="${RELEASES}/tag/v1.1.0"/><updated>2026-01-01T00:00:00Z</updated></entry></feed>`
          )
        : new Response('version: 1.1.0\nfiles: []\n')
    }
  }
})

// The automation gives the constant upstream's value while it runs upstream's own tests.
vi.mock('../../../shared/updater/app-release-repo', () => ({ APP_RELEASE_REPO: 'magi200/orca' }))
vi.mock('electron', () => ({
  app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.0.0' }),
  autoUpdater: nativeUpdater,
  powerMonitor: new EventEmitter(),
  net: {
    request: ({ url }: { url: string }) => {
      asked.push(url)
      const request = Object.assign(new EventEmitter(), {
        abort: () => {},
        end: () => queueMicrotask(() => request.emit('response', { statusCode: 200 }))
      })
      return request
    }
  }
}))
vi.mock('../../network/http-client', () => ({
  getMainHttpClient: () => ({ fetch: serve, proxySession: () => null })
}))
vi.mock('../electron-updater-loader', () => ({ loadElectronAutoUpdater: () => autoUpdater }))
vi.mock('../lifecycle/electron-updater-proxy-session')
vi.mock('../nudges/nudge-campaign', () => ({ fetchNudge: async () => null }))
vi.mock('./updater-changelog', () => ({ fetchChangelog: async () => null }))
vi.mock('../updater-lifecycle-diagnostics', () => ({ recordUpdaterLifecycle: vi.fn() }))

const OURS = /^https:\/\/(?:github\.com|api\.github\.com\/repos)\/magi200\/orca\/releases/

it('looks for updates only among the releases of this fork, however it is asked', async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  const updater = new UpdaterSetup()
  updater.setupAutoUpdater(null, { getLastUpdateCheckAt: Date.now })
  const ways: Record<string, () => unknown> = {
    'by itself': () => updater.checkForUpdates(),
    'from the menu': () => updater.checkForUpdatesFromMenu(),
    'with prereleases': () => updater.checkForUpdatesFromMenu({ includePrerelease: true })
  }
  for (const channel of RELEASE_CHANNELS) {
    ways[`list of ${channel}`] = () => updater.listAvailableReleaseBuilds(channel).catch(() => {})
  }
  ways['chosen build'] = () =>
    updater.checkForUpdatesFromMenu({ channel: 'stable', targetTag: 'v1.1.0' })
  expect(asked.length).toBeGreaterThan(0)
  for (const [way, ask] of Object.entries(ways)) {
    const before = asked.length
    await ask()
    await vi.waitFor(() => expect(asked.length, way).toBeGreaterThan(before))
    await vi.waitFor(() => expect(updater.getUpdateStatus().state, way).not.toBe('checking'))
  }
  expect(asked.filter((url) => !OURS.test(url))).toEqual([])
})
