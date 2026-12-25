// Pushes what the phone app would be pushed, to browsers that asked for it.
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { botAccessRequestIdOfNotice } from '../../../shared/bots/bot-access-request'
import { botItemUidOfPaneKey } from '../../../shared/bots/bot-notification-pane-keys'
import { isAgentSessionQuestionAttentionKey } from '../../../shared/agent-session/view/agent-session-attention'
import {
  allowsMobilePushDelivery,
  isAgentNeedsInputAlert,
  mapPushAgentState
} from '../../../shared/notifications/mobile-push-alert'
import { MOBILE_PUSH_SOURCES } from '../../../shared/notifications/mobile-push-contract'
import { reserveNotificationCooldown } from '../../../shared/notifications/notification-burst-cooldown'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  WEB_VIEWING_LEASE_MS,
  type WebPushMessage,
  type WebPushTestResult
} from '../../../shared/web-login/web-login-contract'
import { sliceAtGraphemeCodeUnitLimit } from '../../../shared/text/surrogate-safe-text-slice'
import type { WebLoginComputers } from '../web-login-computers'
import type { WebLoginSession, WebLoginStore } from '../web-login-store'
import { sendWebPush, type WebPushOutcome } from './web-push-sender'
import type { VapidKeys } from './web-push-encryption'

const RETRY_MIN_MS = 5_000
const RETRY_MAX_MS = 5 * 60_000
const MAX_NAME_CHARS = 80
const MAX_TOLD_NOTICES = 200

const Alert = lazyZodSchema(() =>
  z.object({
    type: z.literal('notification'),
    source: z.enum(MOBILE_PUSH_SOURCES),
    desktopAllowed: z.boolean().optional(),
    desktopAway: z.boolean().optional(),
    agentState: z.string().optional(),
    worktreeId: z.string().optional(),
    paneKey: z.string().optional(),
    executionHost: z.string().optional(),
    attentionKey: z.string().optional(),
    notificationId: z.string().optional(),
    openNoticeId: z.string().optional(),
    raisedByPaneKey: z.string().optional(),
    placeName: z.string().optional()
  })
)
type Alert = z.infer<typeof Alert>

type Watch = { stream: { close: () => void } | null; live: boolean; closed: boolean }

type NotifierOptions = {
  store: WebLoginStore
  computers: Pick<WebLoginComputers, 'list' | 'watchNotifications' | 'executionHostOf'>
  computerName: string
  vapid: () => VapidKeys
  send?: typeof sendWebPush
}

export class WebPushNotifier {
  private readonly recent = new Map<string, number>()
  private readonly watches = new Map<string, Watch>()
  private readonly viewing = new Map<string, { paneKey: string; until: number }>()
  /** Notices each device already has, so the end of the turn that raised one adds nothing. */
  private readonly told = new Set<string>()
  private names = new Map<string, string>()
  private stopped = false

  constructor(private readonly options: NotifierOptions) {}

  /** An alert this PC raised, its own or one mirrored from another PC's agent. */
  local(event: unknown): void {
    this.deliver(event, null)
  }

  /** The chat a device has on screen, told again while it stays there; null once it leaves. */
  setViewing(sessionId: string, paneKey: string | null): void {
    if (paneKey === null) {
      this.viewing.delete(sessionId)
    } else {
      this.viewing.set(sessionId, { paneKey, until: Date.now() + WEB_VIEWING_LEASE_MS })
    }
  }

  /** Sends through the real push service, whatever the device's choices are. */
  async test(sessionId: string): Promise<WebPushTestResult> {
    const session = this.options.store.state.sessions.find(({ id }) => id === sessionId)
    if (!session?.push) {
      return 'off'
    }
    const key = JSON.stringify([sessionId, 'test'])
    if (!reserveNotificationCooldown(this.recent, key, Date.now())) {
      return 'wait'
    }
    return this.send(session, key, {
      kind: 'test',
      computerName: this.options.computerName,
      target: {}
    })
  }

  /** Follows the other PCs some subscribed browser uses, and only those. */
  async refresh(): Promise<void> {
    const { sessions } = this.options.store.state
    for (const id of this.viewing.keys()) {
      if (!sessions.some((session) => session.id === id)) {
        this.viewing.delete(id)
      }
    }
    const subscribed = sessions.filter((session) => session.push !== null)
    const wanted = new Set(subscribed.flatMap((session) => Object.keys(session.computers)))
    for (const [id, watch] of this.watches) {
      if (!wanted.has(id) || this.stopped) {
        this.watches.delete(id)
        watch.closed = true
        watch.stream?.close()
      }
    }
    if (this.stopped || subscribed.length === 0) {
      return
    }
    const listed = await this.options.computers.list().catch(() => null)
    if (listed) {
      this.names = new Map(listed.map(({ id, name }) => [id, name]))
    }
    for (const id of wanted) {
      if (!this.watches.has(id) && !this.stopped) {
        const watch: Watch = { stream: null, live: false, closed: false }
        this.watches.set(id, watch)
        this.follow(id, watch, RETRY_MIN_MS)
      }
    }
  }

  stop(): void {
    this.stopped = true
    void this.refresh()
  }

  private follow(id: string, watch: Watch, delayMs: number): void {
    let ended = false
    const again = (nextDelayMs: number) => {
      if (ended) {
        return
      }
      ended = true
      watch.live = false
      if (!watch.closed) {
        setTimeout(() => !watch.closed && this.follow(id, watch, nextDelayMs), delayMs).unref()
      }
    }
    this.options.computers
      .watchNotifications(
        id,
        (event) => {
          watch.live = true
          this.deliver(event, id)
        },
        () => again(watch.live ? RETRY_MIN_MS : Math.min(delayMs * 2, RETRY_MAX_MS))
      )
      .then(
        (stream) => {
          watch.stream = stream
          if (watch.closed) {
            stream.close()
          }
        },
        () => again(Math.min(delayMs * 2, RETRY_MAX_MS))
      )
  }

  private deliver(raw: unknown, computer: string | null): void {
    const parsed = Alert.safeParse(raw)
    if (
      !parsed.success ||
      mapPushAgentState(parsed.data.source, parsed.data.agentState) === undefined
    ) {
      return
    }
    // A turn that ends on an open question is not finished for its owner.
    const alert: Alert = parsed.data.openNoticeId
      ? { ...parsed.data, agentState: 'needs-input' }
      : parsed.data
    for (const session of this.options.store.state.sessions) {
      if (
        session.push &&
        allowsMobilePushDelivery(session.alerts, alert) &&
        this.isFor(session, alert, computer)
      ) {
        void this.push(session, alert, computer)
      }
    }
  }

  private isFor(session: WebLoginSession, alert: Alert, computer: string | null): boolean {
    if (computer !== null) {
      return Object.hasOwn(session.computers, computer)
    }
    // The other PC tells about its own agents while its stream is up; this PC's mirrored copy is spare.
    return !Object.keys(session.computers).some(
      (id) =>
        this.watches.get(id)?.live === true &&
        alert.executionHost === this.options.computers.executionHostOf(id)
    )
  }

  private async push(
    session: WebLoginSession,
    alert: Alert,
    computer: string | null
  ): Promise<void> {
    const notice = alert.openNoticeId ?? (alert.raisedByPaneKey ? alert.notificationId : undefined)
    const toldKey = notice === undefined ? null : JSON.stringify([session.id, notice])
    if (toldKey !== null && this.told.has(toldKey)) {
      return
    }
    if (this.isViewing(session, alert)) {
      this.noteTold(toldKey)
      return
    }
    const subject = alert.attentionKey ?? alert.worktreeId ?? 'global'
    const host =
      computer === null ? alert.executionHost : this.options.computers.executionHostOf(computer)
    const key = JSON.stringify([session.id, host, subject])
    if (!reserveNotificationCooldown(this.recent, key, Date.now())) {
      return
    }
    this.noteTold(toldKey)
    const outcome = await this.send(session, key, this.messageFor(alert, computer))
    if (outcome !== 'sent' && toldKey !== null) {
      this.told.delete(toldKey)
    }
  }

  private isViewing(session: WebLoginSession, alert: Alert): boolean {
    const viewing = this.viewing.get(session.id)
    return (
      viewing !== undefined &&
      viewing.until > Date.now() &&
      (viewing.paneKey === alert.paneKey || viewing.paneKey === alert.raisedByPaneKey)
    )
  }

  private noteTold(key: string | null): void {
    if (key === null) {
      return
    }
    this.told.add(key)
    const [oldest] = this.told
    if (this.told.size > MAX_TOLD_NOTICES && oldest !== undefined) {
      this.told.delete(oldest)
    }
  }

  private async send(
    session: WebLoginSession,
    key: string,
    message: WebPushMessage
  ): Promise<WebPushOutcome> {
    const subscription = session.push!
    const { language } = subscription
    try {
      const outcome = await (this.options.send ?? sendWebPush)({
        subscription,
        message: { ...message, ...(language ? { language } : {}) },
        vapid: this.options.vapid(),
        subject: this.options.store.state.publicUrl,
        topic: createHash('sha256').update(key).digest('base64url').slice(0, 32)
      })
      const current = this.options.store.state.sessions.find((entry) => entry.id === session.id)
      if (outcome === 'gone' && current?.push?.endpoint === subscription.endpoint) {
        this.options.store.patchSession(session.id, { push: null })
        void this.refresh()
      }
      return outcome
    } catch (error) {
      // Name only: a fetch error's text can carry the subscription's private address.
      console.warn('[web-login] push failed:', error instanceof Error ? error.name : 'unknown')
      return 'failed'
    }
  }

  private messageFor(alert: Alert, computer: string | null): WebPushMessage {
    const asksOwner =
      botItemUidOfPaneKey(alert.paneKey) !== null ||
      botAccessRequestIdOfNotice(alert.notificationId) !== null
    return {
      kind:
        asksOwner || isAgentNeedsInputAlert(alert.source, alert.agentState)
          ? 'needs-input'
          : alert.source === 'agent-task-complete' &&
              !isAgentSessionQuestionAttentionKey(alert.notificationId ?? '')
            ? 'finished'
            : 'other',
      ...(alert.placeName ? { placeName: clipName(alert.placeName) } : {}),
      computerName: this.computerNameFor(alert, computer),
      target: {
        ...(computer === null ? {} : { computer }),
        ...(alert.worktreeId ? { worktreeId: alert.worktreeId } : {}),
        ...(alert.paneKey ? { paneKey: alert.paneKey } : {}),
        ...(alert.executionHost ? { executionHost: alert.executionHost } : {})
      }
    }
  }

  /** An alert this PC only mirrors is about the PC the agent runs on. */
  private computerNameFor(alert: Alert, computer: string | null): string {
    const id =
      computer ??
      [...this.names.keys()].find(
        (entry) => this.options.computers.executionHostOf(entry) === alert.executionHost
      )
    return id === undefined ? this.options.computerName : clipName(this.names.get(id) ?? '')
  }
}

const clipName = (name: string) => sliceAtGraphemeCodeUnitLimit(name, MAX_NAME_CHARS)
