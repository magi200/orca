import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { RELEASE_CHANNELS } from '#shared/updater/release-channel'
import { UpdaterSetup } from '../lifecycle/updater-setup'

const { asked, autoUpdater, nativeUpdater, serve, latest } = await vi.hoisted(async () => {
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
    latest: { redirect: '', assetRedirect: '' },
    autoUpdater,
    nativeUpdater: new EventEmitter(),
    serve: async (url: string) => {
      asked.push(url)
      if (url.includes('/download/v3.0.0/')) {
        return new Response(
          `version: 3.0.0\nfiles:\n  - url: ${RELEASES}/download/v3.0.0/orcavip.exe\n`
        )
      }
      return url === `${RELEASES}.atom`
        ? new Response(
            `<feed><entry><link href="https://github.com/stablyai/orca/releases/tag/v9.0.0"/></entry><entry><link href="${RELEASES}/tag/v1.1.0"/><updated>2026-01-01T00:00:00Z</updated></entry></feed>`
          )
        : url.includes('/download/v2.0.0/')
          ? new Response(
              'version: 2.0.0\nfiles:\n  - url: https://github.com/stablyai/orca/releases/download/v2.0.0/orca.exe\n'
            )
          : new Response('version: 1.1.0\nfiles: []\n')
    }
  }
})

// The automation gives the constant upstream's value while it runs upstream's own tests.
vi.mock('#shared/updater/app-release-repo', () => ({ APP_RELEASE_REPO: 'magi200/orca' }))
vi.mock('electron', () => ({
  app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.0.0' }),
  autoUpdater: nativeUpdater,
  powerMonitor: new EventEmitter(),
  net: {
    request: ({ url }: { url: string }) => {
      asked.push(url)
      const request = Object.assign(new EventEmitter(), {
        abort: () => {},
        end: () =>
          queueMicrotask(() => {
            if (latest.redirect && url.endsWith('/latest')) {
              request.emit('redirect', 302, 'GET', latest.redirect)
            } else if (latest.assetRedirect && url.endsWith('/orcavip.exe')) {
              request.emit('redirect', 302, 'GET', latest.assetRedirect)
            } else {
              request.emit('response', { statusCode: 200 })
            }
          })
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

it('selects only fork tags under the bounded feed wait and rejects foreign redirects and assets', async () => {
  const { fetchNewerReleaseTagsWithReadiness, REMOTE_SERVER_FEED_WAIT_MS } =
    await import('./updater-prerelease-feed')
  const { fetchLatestStableReleaseTag } = await import('./updater-latest-stable-release')
  const { getPlatformManifestStatus } = await import('./updater-release-readiness')
  const ready = async () => ({ readiness: 'ready' as const, daemonProtocolVersion: null })
  const result = await fetchNewerReleaseTagsWithReadiness('1.0.0', 2, {
    feedWaitMs: REMOTE_SERVER_FEED_WAIT_MS,
    probeManifestStatus: ready
  })
  expect(result.tags).toEqual(['v1.1.0'])
  try {
    latest.redirect = 'https://github.com/stablyai/orca/releases/tag/v9.0.0'
    expect(
      await fetchLatestStableReleaseTag('1.0.0', undefined, { probeTagReadiness: ready })
    ).toEqual({ tag: null })
    latest.redirect = 'https://github.com/magi200/orca/releases/tag/v1.1.0'
    expect(
      await fetchLatestStableReleaseTag('1.0.0', undefined, { probeTagReadiness: ready })
    ).toEqual({ tag: 'v1.1.0' })
  } finally {
    latest.redirect = ''
  }
  expect((await getPlatformManifestStatus('v2.0.0')).readiness).toBe('not-ready')
  expect(asked.filter((url) => !OURS.test(url))).toEqual([])
})

it('probes the fork installer and accepts only GitHub asset storage redirects', async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  const { getPlatformManifestStatus } = await import('./updater-release-readiness')
  const before = asked.length
  try {
    latest.assetRedirect = 'https://github.com/stablyai/orca/releases/download/v3.0.0/orca.exe'
    expect((await getPlatformManifestStatus('v3.0.0')).readiness).toBe('unavailable')
    latest.assetRedirect = 'https://release-assets.githubusercontent.com/asset'
    expect((await getPlatformManifestStatus('v3.0.0')).readiness).toBe('ready')
    expect(asked.slice(before)).toContain(
      'https://github.com/magi200/orca/releases/download/v3.0.0/orcavip.exe'
    )
    expect(asked.slice(before).filter((url) => !OURS.test(url))).toEqual([])
  } finally {
    latest.assetRedirect = ''
  }
})
