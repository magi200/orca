// The rename turns the first folder into this app's own and leaves the second alone.
const OWN_WORKSPACES: string = '~/orcavip/workspaces'
const OFFICIAL_NAME = 'orca'

/** False under upstream's own name, where both folders belong to one app. */
export function isSeparateFromOfficialOrca(): boolean {
  return OWN_WORKSPACES !== `~/${OFFICIAL_NAME}/workspaces`
}

/** Official OrcaVIP's default workspaces folder, on any host: its home may be written in any style. */
const OFFICIAL_WORKSPACES = new RegExp(
  `[\\\\/]${OFFICIAL_NAME}[\\\\/]+workspaces(?=[\\\\/]|$)`,
  'i'
)

export function isInOfficialOrcaWorkspaces(path: string): boolean {
  return OFFICIAL_WORKSPACES.test(path)
}

/** What this app used as its default before it had its own folder. */
export function getOfficialOrcaWorkspaceDir(homeDir: string): string {
  const separator = homeDir.includes('\\') ? '\\' : '/'
  return [homeDir.replace(/[\\/]+$/, ''), OFFICIAL_NAME, 'workspaces'].join(separator)
}
