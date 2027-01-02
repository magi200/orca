import { afterEach, expect, it, vi } from 'vitest'
import { observeUpdateWork } from '../../update-quiet/activity'
import { createUpdaterCollaborators } from '../updater-collaborators'

vi.mock('electron', () => ({ app: { getVersion: () => '1.0.0' } }))
vi.mock('./mac-install-preflight', () => ({ preflightMacInstall: async () => true }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it.each(['before restart', 'during the window save'])(
  'holds an automatic restart for backend work that starts %s',
  async (when) => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    vi.setSystemTime(new Date(2027, 0, 1, 4))
    observeUpdateWork(() => false)
    const observed: boolean[] = []
    let runningWork = when === 'before restart'
    const { installer, settings, preparation, status, available } = createUpdaterCollaborators()
    settings.connect({ getAutomaticUpdateMode: () => 'auto' })
    available.offer('2.0.0')
    preparation.connect({
      createBackendCheck: () => ({
        read: async () => {
          observed.push(runningWork)
          return { runningWork, chatMove: false, wslMove: null }
        },
        assertConnected() {}
      })
    })
    vi.spyOn(preparation, 'prepareRenderer').mockImplementation(async () => {
      runningWork = true
      return true
    })

    await installer.run('automatic')

    expect(observed).toEqual(when === 'before restart' ? [true] : [false, true])
    expect(status.current).toMatchObject({
      state: 'downloaded',
      version: '2.0.0',
      automaticInstallHeld: true
    })
  }
)
