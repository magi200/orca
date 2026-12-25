import { NsisUpdater } from 'electron-updater'
import { expect, it, vi } from 'vitest'
import { keepAdministratorAcrossUpdate } from './windows-administrator-update'

vi.mock('electron', () => ({ app: {} }))

async function installerArgs(administrator: boolean | null): Promise<string[]> {
  const launched: string[][] = []
  const updater = Object.assign(Object.create(NsisUpdater.prototype), {
    installDirectory: 'D:\\Apps\\OrcaVIP',
    downloadedUpdateHelper: { file: 'C:\\cache\\orca-setup.exe', packageFile: null },
    spawnLog: async (_command: string, args: string[]) => {
      launched.push(args)
      return true
    }
  })
  await keepAdministratorAcrossUpdate(updater, Promise.resolve(administrator))
  updater.doInstall({ isSilent: true, isForceRunAfter: true, isAdminRightsRequired: false })
  return launched[0]!
}

it('asks the installer to keep administrator rights only when this app has them', async () => {
  expect(await installerArgs(true)).toEqual([
    '--updated',
    '--orca-keep-administrator',
    '/S',
    '--force-run',
    '/D=D:\\Apps\\OrcaVIP'
  ])
  for (const administrator of [false, null]) {
    expect(await installerArgs(administrator)).toEqual([
      '--updated',
      '/S',
      '--force-run',
      '/D=D:\\Apps\\OrcaVIP'
    ])
  }
})
