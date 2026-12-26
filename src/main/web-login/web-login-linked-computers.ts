// The devices a web sign-in made on other PCs: made on request, and removed there when it ends here.
import type { WebLoginGrant } from '../../shared/web-login/web-login-contract'
import type { WebLoginComputers } from './web-login-computers'
import type { WebLoginSession, WebLoginStore } from './web-login-store'

const REVOKE_RETRY_MIN_MS = 60_000
const REVOKE_RETRY_MAX_MS = 30 * 60_000

type LinkedComputersOptions = {
  store: WebLoginStore
  computers: Pick<WebLoginComputers, 'createDevice' | 'removeDevice' | 'isPaired' | 'list'>
  onChanged: () => void
}

export class WebLoginLinkedComputers {
  private linking: Promise<unknown> = Promise.resolve()
  private revoking = false
  private retry: ReturnType<typeof setTimeout> | null = null
  private retryMs = REVOKE_RETRY_MIN_MS

  constructor(private readonly options: LinkedComputersOptions) {}

  /** One at a time: the other PC drops this PC's unused codes when it makes a new one. */
  link(session: WebLoginSession, computer: string): Promise<WebLoginGrant> {
    const turn = this.linking.then(() => this.linkNow(session, computer))
    this.linking = turn.catch(() => undefined)
    return turn
  }

  private async linkNow(session: WebLoginSession, computer: string): Promise<WebLoginGrant> {
    const { store, computers } = this.options
    if (!this.isOffered(computer)) {
      throw new Error('That computer is not offered')
    }
    const name = (await computers.list()).find((entry) => entry.id === computer)?.name ?? ''
    const { deviceId, ...grant } = await computers.createDevice(computer)
    // Read after the wait: the owner may have signed this browser out or unticked the PC meanwhile.
    const current = this.isOffered(computer)
      ? store.state.sessions.find((entry) => entry.id === session.id)
      : undefined
    const replaced = current ? current.computers[computer] : { deviceId, name }
    if (replaced) {
      store.update({
        pendingRevokes: [...store.state.pendingRevokes, { computer, ...replaced }]
      })
      void this.revokePending()
    }
    if (!current) {
      throw new Error('Signed out or no longer offered')
    }
    store.patchSession(session.id, {
      computers: { ...current.computers, [computer]: { deviceId, name } }
    })
    this.options.onChanged()
    return grant
  }

  private isOffered(computer: string): boolean {
    return this.options.store.state.offeredComputers.includes(computer)
  }

  /** A PC whose pairing was deleted here can no longer be told; its devices become a note for the owner. */
  async dropDeleted(): Promise<void> {
    const { store, computers } = this.options
    const linked = new Set(store.state.sessions.flatMap((entry) => Object.keys(entry.computers)))
    for (const computer of linked) {
      if (!(await computers.isPaired(computer).catch(() => true))) {
        store.dropComputer(computer)
      }
    }
    await this.revokePending()
  }

  /** The other PC may be off; its devices stay queued until it confirms. */
  async revokePending(): Promise<void> {
    if (this.revoking) {
      return
    }
    const { store, computers } = this.options
    this.revoking = true
    try {
      for (const item of store.state.pendingRevokes) {
        const outcome = await computers
          .removeDevice(item.computer, item.deviceId)
          .catch(() => 'later' as const)
        if (outcome !== 'later') {
          store.finishRevoke(item, outcome === 'unpaired')
        }
      }
    } finally {
      this.revoking = false
    }
    if (store.state.pendingRevokes.length === 0) {
      this.retryMs = REVOKE_RETRY_MIN_MS
    } else if (this.retry === null) {
      this.retry = setTimeout(() => {
        this.retry = null
        void this.revokePending()
      }, this.retryMs)
      this.retry.unref()
      this.retryMs = Math.min(this.retryMs * 2, REVOKE_RETRY_MAX_MS)
    }
  }
}
