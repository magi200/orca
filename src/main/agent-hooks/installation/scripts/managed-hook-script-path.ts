import { homedir } from 'node:os'
import { join } from 'node:path'

export const MANAGED_HOOK_SCRIPTS_DIR_NAME = 'orcavip-hooks'

// Parallel OrcaVIP instances must share one user-wide script path.
export function getSharedManagedScriptPath(scriptFileName: string): string {
  return join(homedir(), '.orcavip', MANAGED_HOOK_SCRIPTS_DIR_NAME, scriptFileName)
}
