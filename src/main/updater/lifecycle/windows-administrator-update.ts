import { getWindowsAdministratorStatus } from '../../windows/windows-administrator-status'

/** Sync with config/nsis/orca-relaunch.nsh. */
const KEEP_ADMINISTRATOR_ARG = '--orca-keep-administrator'

type SpawnInstaller = (command: string, args?: string[], ...rest: unknown[]) => Promise<boolean>

let administrator: boolean | null = null

/** Await before installing: the first check can go unanswered on a busy start, and the installer starts at once. */
export async function askAdministratorForUpdate(
  ask: () => Promise<boolean | null> = getWindowsAdministratorStatus
): Promise<void> {
  administrator = await ask()
}

/** The installer reopens OrcaVIP without administrator rights, which this app's terminal service refuses. */
export function keepAdministratorAcrossUpdate(updater: object): void {
  // NsisUpdater has no option for extra installer arguments.
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only called on Windows, where the updater is an NsisUpdater.
  const nsis = updater as { spawnLog?: SpawnInstaller }
  // Losing administrator rights is better than losing the update.
  if (typeof nsis.spawnLog !== 'function') {
    return
  }
  const spawnInstaller = nsis.spawnLog.bind(updater)
  nsis.spawnLog = (command, args = [], ...rest) => {
    const updated = args.indexOf('--updated')
    // Not at the end: NSIS reads everything after /D= as the install folder.
    return spawnInstaller(
      command,
      administrator !== true || updated === -1 || args.includes(KEEP_ADMINISTRATOR_ARG)
        ? args
        : args.toSpliced(updated + 1, 0, KEEP_ADMINISTRATOR_ARG),
      ...rest
    )
  }
}
