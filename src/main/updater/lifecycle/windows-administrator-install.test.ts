import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import type * as PrereleaseFeed from '../releases/updater-prerelease-feed'
import { noteClientInput, observeUpdateWork } from '../../update-quiet/activity'
import { UpdaterSetup } from './updater-setup'

const { autoUpdater, nativeUpdater, getWindowsAdministratorStatus } = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  return {
    autoUpdater: Object.assign(new EventEmitter(), {
      setFeedURL: vi.fn(),
      checkForUpdates: vi.fn<() => Promise<unknown>>(),
      downloadUpdate: vi.fn(async () => []),
      quitAndInstall: vi.fn()
    }),
    nativeUpdater: new EventEmitter(),
    getWindowsAdministratorStatus: vi.fn<() => Promise<boolean | null>>()
  }
})

vi.mock('electron', () => ({
  app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.0.0' }),
  autoUpdater: nativeUpdater,
  powerMonitor: new EventEmitter()
}))
vi.mock('./electron-updater-proxy-session')
vi.mock(import('./metered-network'), async (original) => ({
  ...(await original()),
  isMeteredNetwork: async () => false
}))
vi.mock('../electron-updater-loader', () => ({ loadElectronAutoUpdater: () => autoUpdater }))
vi.mock('../mac-install/macos-shipit-scheduling', () => ({ configureMacShipItScheduling: vi.fn() }))
vi.mock('../linux-package/linux-update-package-type', () => ({
  getLinuxPackageType: () => 'non-root',
  getLinuxRootPackageType: () => null,
  isExternallyManagedLinuxInstall: async () => false
}))
vi.mock('../nudges/nudge-campaign', () => ({ fetchNudge: async () => null }))
vi.mock('../releases/updater-latest-stable-release', () => ({
  fetchLatestStableReleaseTag: async () => ({ tag: null })
}))
vi.mock('../releases/updater-prerelease-feed', async (original) => ({
  ...(await original<typeof PrereleaseFeed>()),
  fetchNewerReleaseTagsWithReadiness: async () => ({ state: 'ready', tags: ['v1.1.0'] })
}))
vi.mock(import('../../update-quiet/activity'), async (original) => {
  const activity = await original()
  return { ...activity, ...activity.createQuietActivity() }
})
vi.mock('./automatic-install-blocking-work', () => ({
  assessAutomaticInstallChats: async () => () => true,
  hasAutomaticInstallBlockingWork: () => false
}))
vi.mock('../../windows/windows-administrator-status', () => ({ getWindowsAdministratorStatus }))
vi.mock('../releases/updater-changelog', () => ({ fetchChangelog: async () => null }))
vi.mock('../../window/renderer-relays/native-unload-coordinator', () => ({
  prepareRendererForUpdate: async () => () => {}
}))
vi.mock('./serve-supervisor-install-park', () => ({
  commitServeSupervisorPark: async () => {},
  releaseServeSupervisorPark: async () => {}
}))
vi.mock('../updater-lifecycle-diagnostics', () => ({ recordUpdaterLifecycle: vi.fn() }))
vi.mock('../../cli/appimage/appimage-copy-pre-extraction', () => ({
  preExtractDownloadedAppImageUpdate: async () => false
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('waits for quiet, checks again after elevation and honors a manual restart while busy', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 0, 1, 23, 59))
  let working = true
  observeUpdateWork(() => working)
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  autoUpdater.checkForUpdates.mockImplementation(async () => {
    autoUpdater.emit('checking-for-update')
    autoUpdater.emit('update-available', { version: '1.1.0' })
  })
  const answer = Promise.withResolvers<boolean | null>()
  getWindowsAdministratorStatus.mockReturnValue(answer.promise)
  const updater = new UpdaterSetup()
  updater.setupAutoUpdater(null, {
    getAutomaticUpdateMode: () => 'auto',
    getLastUpdateCheckAt: Date.now
  })
  updater.checkForUpdates()
  await vi.advanceTimersByTimeAsync(0)
  autoUpdater.emit('update-downloaded', { version: '1.1.0', files: [] })
  await vi.advanceTimersByTimeAsync(1000)
  expect(updater.getUpdateStatus()).toMatchObject({
    state: 'downloaded',
    automaticInstallHeld: true
  })
  vi.setSystemTime(new Date(2026, 0, 2, 0))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(getWindowsAdministratorStatus).not.toHaveBeenCalled()
  vi.setSystemTime(new Date(2026, 0, 2, 3))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(getWindowsAdministratorStatus).not.toHaveBeenCalled()
  working = false
  await vi.advanceTimersByTimeAsync(61_000)
  expect(getWindowsAdministratorStatus).toHaveBeenCalled()
  expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled()
  noteClientInput()
  answer.resolve(null)
  await vi.advanceTimersByTimeAsync(61_000)
  expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled()
  expect(updater.getUpdateStatus()).toMatchObject({
    state: 'downloaded',
    automaticInstallHeld: true
  })
  expect(updater.quitAndInstall('manual').accepted).toBe(true)
  await vi.advanceTimersByTimeAsync(1000)
  expect(autoUpdater.quitAndInstall).toHaveBeenCalledTimes(1)
})
