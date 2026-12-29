import { chatPaneKey } from '#shared/agent-session/view/chat-pane-address'
import type { TurnNoticeLinks } from '#shared/notifications/mobile-notification-events'

/** The owner notice each chat raised in its running turn, so that turn's end can point at it. */
export class OpenTurnNotices {
  private readonly bySession = new Map<string, string>()

  note(sessionId: string | undefined, noticeId: string): TurnNoticeLinks {
    if (!sessionId) {
      return {}
    }
    this.bySession.set(sessionId, noticeId)
    return { raisedByPaneKey: chatPaneKey(sessionId) }
  }

  /** Call once as the turn ends; a notice answered meanwhile is no longer open. */
  take(sessionId: string, isLive: (noticeId: string) => boolean): string | undefined {
    const id = this.bySession.get(sessionId)
    this.bySession.delete(sessionId)
    return id !== undefined && isLive(id) ? id : undefined
  }
}
