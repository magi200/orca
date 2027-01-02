import type { autoUpdater as electronUpdaterAutoUpdater } from 'electron-updater'
import {
  askAdministratorForUpdate,
  keepAdministratorAcrossUpdate
} from './lifecycle/windows-administrator-update'

export type ElectronAutoUpdater = typeof electronUpdaterAutoUpdater

export function loadElectronAutoUpdater(): ElectronAutoUpdater {
  // Loading validates app.getVersion(); defer until packaged-update guards pass.
  const updater = (require('electron-updater') as { autoUpdater: ElectronAutoUpdater }).autoUpdater
  if (process.platform === 'win32') {
    keepAdministratorAcrossUpdate(updater)
    void askAdministratorForUpdate()
  }
  return updater
}
