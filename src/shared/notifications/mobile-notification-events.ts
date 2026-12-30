import type { AgentStatusState } from '../agent-status/contracts/agent-status-types'
import type { StructuredAttentionOrigin } from '../agent-session/view/agent-session-attention'
import type { ExecutionHostId } from '../execution-host/execution-host'
import type { DeliveredNotificationIdentity } from './mobile-notification-identity'

export type TurnNoticeLinks = {
  /** On a finished turn: the owner notice its agent raised in that turn, still waiting for an answer. */
  openNoticeId?: string
  /** On an owner notice: the pane of the chat that raised it. */
  raisedByPaneKey?: string
  /** The bot or project the alert is about; added for paired desktops and the web app. */
  placeName?: string
}

export type MobileNotificationDispatchEvent = TurnNoticeLinks & {
  type: 'notification'
  legacySocketAllowed?: boolean
  desktopAllowed?: boolean
  desktopAway?: boolean
  emittedAt?: number
  source: 'agent-task-complete' | 'terminal-bell' | 'test' | 'plugin'
  title: string
  body: string
  worktreeId?: string
  workspaceExecutionHostId?: ExecutionHostId | null
  /** The pane the phone opens on tap; old phones ignore it and open the workspace's default tab. */
  paneKey?: string
  /** See `NotificationDispatchRequest.executionHost`; old phones ignore it and open the desktop's. */
  executionHost?: `runtime:${string}`
  notificationId?: string
  notificationSeq?: number
  notificationEpoch?: string
  // Additive state distinguishes input-needed from finished in push; old clients ignore it.
  agentState?: AgentStatusState
  agentTurnId?: string
  /** See `NotificationDispatchRequest.attentionKey`: cooldowns key on it instead of the workspace. */
  attentionKey?: string
  structuredOrigin?: StructuredAttentionOrigin
}

export type MobileNotificationDismissEvent = {
  type: 'dismiss'
  notificationId: string
  notificationSeq?: number
  notificationEpoch?: string
  dismissedDelivery?: DeliveredNotificationIdentity
}

export type MobileNotificationEvent =
  | MobileNotificationDispatchEvent
  | MobileNotificationDismissEvent
