import { withTimeout } from '#shared/concurrency/promise-timeout-fallback'
import { structuredAgentSessionHostRefusal } from '../../runtime/agent-session/installation/structured-agent-session-host-refusal'
import { hasInProcessTerminalSessions } from '../../providers/pty/kill-all'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { hasPlainSshTerminalSessions } from '../../ssh/plain-ssh-terminal/plain-ssh-terminal-sessions'
import { hasPendingOrchestrationRequests } from '../../runtime/orchestration/pending-orchestration-requests'

/** Whether an automatic restart would interrupt work owned by this process. */
export function hasAutomaticInstallBlockingWork(): boolean {
  const host = getStructuredAgentSessionHost()
  return (
    structuredAgentSessionHostRefusal() !== null ||
    host?.reads.hasUpdateWork() ||
    hasPendingOrchestrationRequests() ||
    hasInProcessTerminalSessions() ||
    hasPlainSshTerminalSessions()
  )
}

// The provider confirms idle asynchronously. Keep its generation and journal checks until native handoff.
export async function assessAutomaticInstallChats(): Promise<() => boolean> {
  try {
    const host = getStructuredAgentSessionHost()
    const current = () => host === getStructuredAgentSessionHost()
    if (!host) {
      return current
    }
    const stopped = () => host.reads.agentsStoppedByQuit()
    const ids = new Set(stopped().map(({ sessionId }) => sessionId))
    const assessment = await withTimeout(host.assessUpdateChats(current), 10_000, null)
    return () =>
      current() &&
      assessment?.blockedIds.length === 0 &&
      stopped().every(({ sessionId }) => ids.has(sessionId)) &&
      (assessment.recheckBeforeStop?.(false) ?? ids.size === 0)
  } catch {
    return () => false
  }
}
