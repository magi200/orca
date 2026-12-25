import { getWindowsAdministratorStatus } from '../../windows/windows-administrator-status'

/** Sync with config/nsis/orca-relaunch.nsh. */
const KEEP_ADMINISTRATOR_ARG = '--orca-keep-administrator'

type SpawnInstaller = (command: string, args?: string[], ...rest: unknown[]) => Promise<boolean>

/** The installer reopens OrcaVIP without administrator rights, which this app's terminal service refuses. */
export async function keepAdministratorAcrossUpdate(
  updater: object,
  administrator: Promise<boolean | null> = getWindowsAdministratorStatus()
): Promise<void> {
  if ((await administrator) !== true) {
    return
  }
  // NsisUpdater has no option for extra installer arguments.
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: administrator status is true only on Windows, where the updater is an NsisUpdater.
  const nsis = updater as { spawnLog: SpawnInstaller }
  const spawnInstaller = nsis.spawnLog.bind(updater)
  nsis.spawnLog = (command, args = [], ...rest) => {
    const updated = args.indexOf('--updated')
    // Not at the end: NSIS reads everything after /D= as the install folder.
    return spawnInstaller(
      command,
      updated === -1 || args.includes(KEEP_ADMINISTRATOR_ARG)
        ? args
        : args.toSpliced(updated + 1, 0, KEEP_ADMINISTRATOR_ARG),
      ...rest
    )
  }
}
