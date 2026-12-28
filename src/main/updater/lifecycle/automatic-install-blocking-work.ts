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
    hasPlainSshTerminalSessions() ||
    (host?.reads.agentsStoppedByQuit().length ?? 0) > 0
  )
}
