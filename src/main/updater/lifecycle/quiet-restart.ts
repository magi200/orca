import type { UpdateStatus } from '#shared/updater/update-status-types'
import { shouldWaitForQuiet } from '../../update-quiet/activity'
import type { InstallHandoff } from '../install/install-handoff'
import type { InstallRequests } from '../install/install-requests'
import { hasAutomaticInstallBlockingWork } from './automatic-install-blocking-work'
import type { AvailableUpdate } from './available-update'
import type { UpdateStatusPublisher } from './update-status-publisher'
import { automaticInstallEnabled, type UpdaterSettings } from './updater-settings'

type DownloadContext = {
  settings: Pick<UpdaterSettings, 'isAutomaticDownloadAndInstallEnabled'>
  available: AvailableUpdate
  installs: Pick<InstallRequests, 'request'>
  status: UpdateStatusPublisher
  handoff: Pick<InstallHandoff, 'isAdmitted' | 'isRequested'>
}

export class QuietRestart {
  private timer?: ReturnType<typeof setTimeout>

  dispose(): void {
    clearTimeout(this.timer)
  }

  publish(
    updater: DownloadContext,
    download: Extract<UpdateStatus, { state: 'downloaded' }>
  ): void {
    if (updater.handoff.isRequested) {
      return
    }
    const { available, settings, installs, status, handoff } = updater
    if (!available.isAutomaticDownload(download.version)) {
      status.send(download)
      return
    }
    this.dispose()

    if (automaticInstallEnabled(settings) === false) {
      status.send(download, { force: true })
      return
    }
    status.send({ ...download, automaticInstallHeld: true }, { force: true })
    const retry = () => {
      const current = status.current
      const automatic = automaticInstallEnabled(settings)
      if (
        current.state !== 'downloaded' ||
        current.version !== download.version ||
        !available.isAutomaticDownload(current.version) ||
        automatic === false
      ) {
        return
      }
      // A last-minute veto restores the downloaded status, so keep watching until handoff.
      this.timer = setTimeout(retry, 60_000)
      this.timer.unref()
      if (
        automatic === true &&
        !handoff.isAdmitted &&
        !current.installing &&
        !shouldWaitForQuiet(hasAutomaticInstallBlockingWork)
      ) {
        installs.request('automatic')
      }
    }
    retry()
  }
}
