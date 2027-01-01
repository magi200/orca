import { connect } from 'node:net'
import { getDaemonRuntimeDirPath } from '../../daemon/launch/daemon-launch-paths'
import { getDaemonSocketPath } from '../../daemon/launch/daemon-spawner'
import { startSpan } from '../../observability/tracer'
import { noteKeptProviderRelaysUnderAdministrator } from '../../provider-relay/provider-relay-kept-rebind'
import { getWindowsAdministratorStatus } from '../../windows/windows-administrator-status'

const CONNECT_TIMEOUT_MS = 500

function connectOutcome(socketPath: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = connect({ path: socketPath })
    const settle = (outcome: string): void => {
      clearTimeout(timer)
      socket.destroy()
      resolve(outcome)
    }
    const timer = setTimeout(() => settle('timeout'), CONNECT_TIMEOUT_MS)
    socket.once('connect', () => settle('connected'))
    socket.on('error', (error: NodeJS.ErrnoException) => settle(error.code ?? error.message))
  })
}

/** Records why the terminal service could not be used, and whether it needs administrator rights. */
export async function recordDaemonStartupFailure(reason: string): Promise<void> {
  const [endpoint, administrator] = await Promise.all([
    connectOutcome(getDaemonSocketPath(getDaemonRuntimeDirPath())),
    getWindowsAdministratorStatus()
  ])
  // Windows refuses a pipe opened by an administrator process to every process without those rights.
  noteKeptProviderRelaysUnderAdministrator(endpoint === 'EPERM' && administrator === false)
  startSpan('daemon.startup-failed', { attributes: { reason, endpoint, administrator } }).end()
}
