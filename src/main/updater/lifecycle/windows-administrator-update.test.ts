import { NsisUpdater } from 'electron-updater'
import { expect, it, vi } from 'vitest'
import { prepareWindowsUpdateRelaunch } from './windows-administrator-update'

vi.mock('electron', () => ({ app: {} }))

const KEPT = ['--updated', '--orca-keep-administrator', '/S', '--force-run', '/D=D:\\Apps\\OrcaVIP']
const DROPPED = ['--updated', '/S', '--force-run', '/D=D:\\Apps\\OrcaVIP']

async function installerArgs(...answers: (boolean | null)[]): Promise<string[]> {
  const launched: string[][] = []
  const updater = Object.assign(Object.create(NsisUpdater.prototype), {
    installDirectory: 'D:\\Apps\\OrcaVIP',
    downloadedUpdateHelper: { file: 'C:\\cache\\orca-setup.exe', packageFile: null },
    spawnLog: async (_command: string, args: string[]) => {
      launched.push(args)
      return true
    }
  })
  const readStatus = async () => answers.shift() ?? null
  await prepareWindowsUpdateRelaunch(updater, readStatus)
  await prepareWindowsUpdateRelaunch(updater, readStatus)
  updater.doInstall({ isSilent: true, isForceRunAfter: true, isAdminRightsRequired: false })
  return launched[0]!
}

it('asks the installer to keep administrator rights only when this app has them', async () => {
  expect(await installerArgs(true)).toEqual(KEPT)
  expect(await installerArgs(false)).toEqual(DROPPED)
  expect(await installerArgs(null)).toEqual(DROPPED)
  await expect(prepareWindowsUpdateRelaunch({}, async () => true)).resolves.toBeUndefined()
})

it('keeps them when only the question before installing was answered', async () => {
  expect(await installerArgs(null, true, true)).toEqual(KEPT)
})
