import { chatPaneKey } from '../../../../shared/agent-session/view/chat-pane-address'

export type TurnNoticeLinks = {
  /** On a finished turn: the owner notice its agent raised in that turn, still waiting for an answer. */
  openNoticeId?: string
  /** On an owner notice: the pane of the chat that raised it. */
  raisedByPaneKey?: string
  /** The bot or project the alert is about; added for paired desktops and the web app. */
  placeName?: string
}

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
