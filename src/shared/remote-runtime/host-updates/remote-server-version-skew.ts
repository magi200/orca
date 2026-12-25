import { compareAppVersions, isValidAppVersion } from '../../app-lifecycle/identity/app-version'
import { upstreamVersionOf } from '../../app-lifecycle/identity/private-revision'

/** Servers get upstream's releases, so a private revision on either side is no difference. */
function compareUpstreamVersions(left: string, right: string): number {
  return compareAppVersions(upstreamVersionOf(left), upstreamVersionOf(right))
}

/** Whether the remote host runs an older OrcaVIP version than this client. */
export function isRemoteServerOlderThanClientVersion(
  hostVersion: string | null | undefined,
  clientVersion: string | null | undefined
): boolean {
  const currentVersion = hostVersion?.trim() || null
  const localVersion = clientVersion?.trim() || null
  return (
    currentVersion !== null &&
    localVersion !== null &&
    isValidAppVersion(currentVersion) &&
    isValidAppVersion(localVersion) &&
    compareUpstreamVersions(currentVersion, localVersion) < 0
  )
}

/** How a server with nothing to install reads: its phase and the version it is heading to. */
export function restingRemoteServerVersion(entry: {
  currentVersion: string | null
  clientVersion?: string | null
}): { phase: 'current' | 'manual'; targetVersion: string | null } {
  const { currentVersion, clientVersion } = entry
  if (
    !currentVersion ||
    !clientVersion ||
    !isValidAppVersion(currentVersion) ||
    !isValidAppVersion(clientVersion)
  ) {
    return { phase: 'manual', targetVersion: null }
  }
  const skew = compareAppVersions(currentVersion, clientVersion)
  return {
    phase: skew < 0 ? 'manual' : 'current',
    // A newer server is not heading to this app's version; offering it would read as a downgrade.
    targetVersion: skew > 0 ? currentVersion : clientVersion
  }
}

/** This app's version when the server runs a newer one; updating the server can't close that gap. */
export function getRemoteServerNewerThanClientVersion(entry: {
  currentVersion: string | null
  clientVersion?: string | null
}): string | null {
  const { currentVersion, clientVersion } = entry
  return currentVersion &&
    clientVersion &&
    isValidAppVersion(currentVersion) &&
    isValidAppVersion(clientVersion) &&
    compareUpstreamVersions(currentVersion, clientVersion) > 0
    ? clientVersion
    : null
}

/** A server whose own check found nothing while it is behind this app: at rest, but not "up to date". */
export function isRemoteServerCurrentButOlderThanClient(entry: {
  phase: string
  currentVersion: string | null
  clientVersion?: string | null
}): boolean {
  return (
    entry.phase === 'current' &&
    isRemoteServerOlderThanClientVersion(entry.currentVersion, entry.clientVersion)
  )
}
