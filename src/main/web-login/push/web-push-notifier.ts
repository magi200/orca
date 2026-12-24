// Pushes what the phone app would be pushed, to browsers that asked for it.
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { isAgentSessionQuestionAttentionKey } from '../../../shared/agent-session/view/agent-session-attention'
import {
  allowsMobilePushDelivery,
  isAgentNeedsInputAlert,
  mapPushAgentState
} from '../../../shared/notifications/mobile-push-alert'
import { MOBILE_PUSH_SOURCES } from '../../../shared/notifications/mobile-push-contract'
import { reserveNotificationCooldown } from '../../../shared/notifications/notification-burst-cooldown'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { WebPushMessage } from '../../../shared/web-login/web-login-contract'
import type { WebLoginComputers } from '../web-login-computers'
import type { WebLoginSession, WebLoginStore } from '../web-login-store'
import { sendWebPush } from './web-push-sender'
import type { VapidKeys } from './web-push-encryption'

const RETRY_MIN_MS = 5_000
const RETRY_MAX_MS = 5 * 60_000
// The phone app's own default: quiet while someone is using the PC.
const FILTER = { onlyWhenDesktopAway: true }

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
    notificationId: z.string().optional()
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
  private names = new Map<string, string>()
  private stopped = false

  constructor(private readonly options: NotifierOptions) {}

  /** An alert this PC raised, its own or one mirrored from another PC's agent. */
  local(event: unknown): void {
    this.deliver(event, null)
  }

  /** Follows the other PCs some subscribed browser uses, and only those. */
  async refresh(): Promise<void> {
    const wanted = new Set(
      this.options.store.state.sessions
        .filter((session) => session.push !== null)
        .flatMap((session) => Object.keys(session.computers))
    )
    for (const [id, watch] of this.watches) {
      if (!wanted.has(id) || this.stopped) {
        this.watches.delete(id)
        watch.closed = true
        watch.stream?.close()
      }
    }
    if (this.stopped || wanted.size === 0) {
      return
    }
    this.names = new Map((await this.options.computers.list()).map(({ id, name }) => [id, name]))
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
      mapPushAgentState(parsed.data.source, parsed.data.agentState) === undefined ||
      !allowsMobilePushDelivery(FILTER, parsed.data)
    ) {
      return
    }
    const alert = parsed.data
    for (const session of this.options.store.state.sessions) {
      if (session.push && this.isFor(session, alert, computer)) {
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
    const subject = alert.attentionKey ?? alert.worktreeId ?? 'global'
    const key = JSON.stringify([session.id, computer ?? alert.executionHost, subject])
    if (!reserveNotificationCooldown(this.recent, key, Date.now())) {
      return
    }
    const subscription = session.push!
    try {
      const outcome = await (this.options.send ?? sendWebPush)({
        subscription,
        message: this.messageFor(alert, computer),
        vapid: this.options.vapid(),
        subject: this.options.store.state.publicUrl,
        topic: createHash('sha256').update(key).digest('base64url').slice(0, 32)
      })
      const current = this.options.store.state.sessions.find((entry) => entry.id === session.id)
      if (outcome === 'gone' && current?.push?.endpoint === subscription.endpoint) {
        this.options.store.patchSession(session.id, { push: null })
        void this.refresh()
      }
    } catch (error) {
      // Name only: a fetch error's text can carry the subscription's private address.
      console.warn('[web-login] push failed:', error instanceof Error ? error.name : 'unknown')
    }
  }

  private messageFor(alert: Alert, computer: string | null): WebPushMessage {
    return {
      kind: isAgentNeedsInputAlert(alert.source, alert.agentState)
        ? 'needs-input'
        : alert.source === 'agent-task-complete' &&
            !isAgentSessionQuestionAttentionKey(alert.notificationId ?? '')
          ? 'finished'
          : 'other',
      computerName:
        computer === null ? this.options.computerName : (this.names.get(computer) ?? ''),
      target: {
        ...(computer === null ? {} : { computer }),
        ...(alert.worktreeId ? { worktreeId: alert.worktreeId } : {}),
        ...(alert.paneKey ? { paneKey: alert.paneKey } : {}),
        ...(alert.executionHost ? { executionHost: alert.executionHost } : {})
      }
    }
  }
}
