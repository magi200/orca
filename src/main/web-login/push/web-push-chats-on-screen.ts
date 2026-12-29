import {
  WEB_VIEWING_LEASE_MS,
  WEB_VIEWING_RENEWAL_MS
} from '../../../shared/web-login/web-login-contract'

/** Word this fresh may have left the device before the alert was raised, so it proves nothing. */
const IN_FLIGHT_MS = 5_000
const HOLD_MS = IN_FLIGHT_MS + WEB_VIEWING_RENEWAL_MS + 5_000
const MAX_HELD = 200

type Shown = { paneKey: string | null; sentAt: number; until: number }
type HeldAlert = { sessionId: string; isAbout: (paneKey: string) => boolean; send: () => void }

/** Which chat each device shows, and the alerts about it that wait for the device's word. */
export class WebPushChatsOnScreen {
  private readonly shown = new Map<string, Shown>()
  private readonly held = new Map<HeldAlert, number>()

  /** `sentAt` is the device's own clock: only its order counts. */
  tell(sessionId: string, paneKey: string | null, sentAt: number): void {
    const now = Date.now()
    if (sentAt <= (this.shown.get(sessionId)?.sentAt ?? 0)) {
      return
    }
    this.shown.set(sessionId, { paneKey, sentAt, until: now + WEB_VIEWING_LEASE_MS })
    for (const [alert, raisedAt] of this.held) {
      if (alert.sessionId === sessionId && !(paneKey && alert.isAbout(paneKey))) {
        this.release(alert)
      } else if (alert.sessionId === sessionId && now - raisedAt >= IN_FLIGHT_MS) {
        this.held.delete(alert)
      }
    }
  }

  /** Sends at once, unless the device may be showing the alert's chat. */
  sendUnlessSeen(alert: HeldAlert): void {
    const shown = this.shown.get(alert.sessionId)
    this.held.set(alert, Date.now())
    if (!shown?.paneKey || shown.until <= Date.now() || !alert.isAbout(shown.paneKey)) {
      this.release(alert)
      return
    }
    setTimeout(() => this.release(alert), HOLD_MS).unref()
    const [oldest] = this.held.keys()
    if (this.held.size > MAX_HELD && oldest) {
      this.release(oldest)
    }
  }

  keepOnly(sessionIds: ReadonlySet<string>): void {
    for (const id of this.shown.keys()) {
      if (!sessionIds.has(id)) {
        this.shown.delete(id)
      }
    }
    for (const alert of this.held.keys()) {
      if (!sessionIds.has(alert.sessionId)) {
        this.held.delete(alert)
      }
    }
  }

  private release(alert: HeldAlert): void {
    if (this.held.delete(alert)) {
      alert.send()
    }
  }
}
