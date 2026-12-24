import { hostname } from 'node:os'
import type { WebLoginGrant, WebLoginSettingsView } from '../../shared/web-login/web-login-contract'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { createMobileWebPageHandler } from '../runtime/rpc/transports/websocket/mobile-web-page-handler'
import { loadBundledMobileWebBundle } from '../runtime/rpc/methods/mobile-delivery/bundled-mobile-web-bundle'
import { createVapidKeys, type VapidKeys } from './push/web-push-encryption'
import { WebPushNotifier } from './push/web-push-notifier'
import { WebLoginApi } from './web-login-api'
import { WebLoginAttemptLimiter } from './web-login-attempt-limiter'
import type { WebLoginComputers } from './web-login-computers'
import { readCookie, SESSION_COOKIE } from './web-login-cookies'
import { WebLoginListener } from './web-login-listener'
import { WebLoginSettings } from './web-login-settings'
import { openSecret, sealSecret, WebLoginStore, type WebLoginSession } from './web-login-store'

// Marks the device rows a sign-in made, so a pairing QR on screen never reuses or replaces one.
const CREATED_BY = 'web-login'
const REVOKE_RETRY_MIN_MS = 60_000
const REVOKE_RETRY_MAX_MS = 30 * 60_000

type WebLoginServiceOptions = {
  runtime: Pick<OrcaRuntimeService, 'onNotificationDispatched'>
  runtimeRpc: OrcaRuntimeRpcServer
  userDataPath: string
  computers: WebLoginComputers
  onChanged: () => void
}

type Running = {
  listener: WebLoginListener
  notifier: WebPushNotifier
  detach: () => void
}

export class WebLoginService {
  readonly settings: WebLoginSettings
  private readonly limiter = new WebLoginAttemptLimiter()
  private running: Running | null = null
  private problem: WebLoginSettingsView['problem'] = null
  private revokeRetryMs = REVOKE_RETRY_MIN_MS
  private linking: Promise<unknown> = Promise.resolve()
  private revoking = false
  private revokeRetry: ReturnType<typeof setTimeout> | null = null
  private changes: Promise<unknown> = Promise.resolve()

  static async open(options: WebLoginServiceOptions): Promise<WebLoginService> {
    const service = new WebLoginService(options, await WebLoginStore.open(options.userDataPath))
    await service.inTurn(() => service.apply())
    return service
  }

  private constructor(
    private readonly options: WebLoginServiceOptions,
    private readonly store: WebLoginStore
  ) {
    this.settings = new WebLoginSettings({
      store: this.store,
      computers: options.computers,
      status: () => ({ running: this.running !== null, problem: this.problem }),
      isConnected: (id) => this.running?.listener.isConnected(id) ?? false,
      apply: () => this.inTurn(() => this.apply())
    })
  }

  /** Null signs out every device. */
  async signOut(id: string | null): Promise<WebLoginSettingsView> {
    const { sessions } = this.store.state
    this.endSessions(sessions.filter((session) => id === null || session.id === id))
    if (id === null) {
      // The owner's way out of a flood of wrong tries, too.
      this.limiter.clear()
    }
    await this.store.saved().catch(() => undefined)
    return this.settings.view()
  }

  /** Ends sessions whose device was removed elsewhere, like Settings > Mobile, or has sat unused. */
  reconcile(): void {
    const registry = this.options.runtimeRpc.getDeviceRegistry()
    if (registry?.isReadable()) {
      const idle = this.store.idleSessionIds()
      this.endSessions(
        this.store.state.sessions.filter(
          (session) => idle.has(session.id) || registry.getDevice(session.deviceId) === null
        )
      )
    }
    void this.revokePending()
  }

  private inTurn(work: () => Promise<void>): Promise<void> {
    const turn = this.changes.then(work)
    this.changes = turn.catch((error: unknown) => console.error('[web-login]', error))
    return turn
  }

  private async apply(): Promise<void> {
    await this.close()
    this.problem = null
    const { state } = this.store
    const keypair = this.options.runtimeRpc.getE2EEKeypair()
    const wiring = this.options.runtimeRpc.getMobileSocketWiring()
    this.reconcile()
    if (!state.enabled) {
      return
    }
    if (!keypair || !wiring) {
      this.problem = 'failed'
      return
    }
    const computerName = hostname()
    const notifier = new WebPushNotifier({
      store: this.store,
      computers: this.options.computers,
      computerName,
      vapid: this.vapid
    })
    const api = new WebLoginApi({
      store: this.store,
      limiter: this.limiter,
      keypair,
      computerName,
      // The desktop's own web client is not served here: nothing but the phone page's public files.
      servePage: createMobileWebPageHandler(
        loadBundledMobileWebBundle,
        (_request, response) => response.writeHead(404).end(),
        { serviceWorker: true }
      ),
      vapidPublicKey: () => this.vapid().publicKey,
      sessionOf: this.sessionOf,
      provesDevice: (session, token) => {
        const device = this.options.runtimeRpc.getDeviceRegistry()?.validateToken(token)
        return device !== null && device !== undefined && this.ownsDevice(session, device.deviceId)
      },
      createDevice: (name) => this.createDevice(name, keypair.publicKeyB64),
      computersFor: async (session) =>
        (await this.options.computers.list())
          .filter(({ id }) => this.store.state.offeredComputers.includes(id))
          .map(({ id, name }) => ({ id, name, linked: Object.hasOwn(session.computers, id) })),
      linkComputer: (session, computer) => this.linkComputer(session, computer),
      setPush: (session, push) => {
        this.store.patchSession(session.id, { push })
        void notifier.refresh()
        this.options.onChanged()
      },
      signOut: (session) => this.endSessions([session])
    })
    const listener = new WebLoginListener({
      port: state.port,
      front: state.front,
      publicUrl: state.publicUrl,
      answer: api.answer,
      sessionOf: this.sessionOf,
      ownsDevice: this.ownsDevice,
      computers: this.options.computers
    })
    try {
      await listener.start()
    } catch (error) {
      console.error('[web-login] could not listen:', error)
      this.problem =
        error instanceof Error && 'code' in error && error.code === 'EADDRINUSE'
          ? 'port-in-use'
          : 'failed'
      return
    }
    const detachSockets = wiring.attachTransport(listener, () => ({
      transport: 'direct',
      offComputer: true,
      hasUpgradeOrigin: true
    }))
    const detachAlerts = this.options.runtime.onNotificationDispatched((event) =>
      notifier.local(event)
    )
    this.running = {
      listener,
      notifier,
      detach: () => {
        detachSockets()
        detachAlerts()
      }
    }
    void notifier.refresh()
  }

  private async close(): Promise<void> {
    const running = this.running
    this.running = null
    if (running) {
      running.notifier.stop()
      // Sockets close first: their goodbyes still need the wiring.
      await running.listener.stop()
      running.detach()
    }
  }

  private readonly vapid = (): VapidKeys => {
    const saved = this.store.state.vapid
    const privateKey = saved && openSecret(saved.privateKey)
    if (saved && privateKey) {
      return { publicKey: saved.publicKey, privateKey }
    }
    const keys = createVapidKeys()
    this.store.update({
      vapid: { publicKey: keys.publicKey, privateKey: sealSecret(keys.privateKey) },
      // Browsers tie a subscription to the key it was made with.
      sessions: this.store.state.sessions.map((session) => ({ ...session, push: null }))
    })
    return keys
  }

  private readonly sessionOf = (
    request: Parameters<typeof readCookie>[0]
  ): WebLoginSession | null => {
    const session = this.store.findSession(readCookie(request, SESSION_COOKIE))
    const registry = this.options.runtimeRpc.getDeviceRegistry()
    return session && registry?.getDevice(session.deviceId) ? session : null
  }

  private readonly ownsDevice = (session: WebLoginSession, deviceId: string): boolean =>
    session.deviceId === deviceId ||
    // The page may move its pairing onto a device key, which becomes a child row.
    this.options.runtimeRpc.getDeviceRegistry()?.getDevice(deviceId)?.forkedFrom ===
      session.deviceId

  private createDevice(name: string, publicKeyB64: string): WebLoginGrant & { deviceId: string } {
    const registry = this.options.runtimeRpc.getDeviceRegistry()
    if (!registry) {
      throw new Error('This computer cannot pair devices right now')
    }
    // this-computer: the front dials loopback, so a restart need not open the network listener.
    const device = registry.addDevice(name, 'mobile', 'this-computer', [], {
      offerTtlMs: 10 * 60_000,
      createdByDeviceId: CREATED_BY
    })
    return { deviceId: device.deviceId, deviceToken: device.token, publicKeyB64 }
  }

  // One at a time: the other PC drops this PC's unused codes when it makes a new one.
  private linkComputer(session: WebLoginSession, computer: string): Promise<WebLoginGrant> {
    const link = async (): Promise<WebLoginGrant> => {
      if (!this.store.state.offeredComputers.includes(computer)) {
        throw new Error('That computer is not offered')
      }
      const { deviceId, ...grant } = await this.options.computers.createDevice(computer)
      const current = this.store.state.sessions.find((entry) => entry.id === session.id)
      const replaced = current?.computers[computer]?.deviceId ?? (current ? null : deviceId)
      if (replaced) {
        this.store.update({
          pendingRevokes: [...this.store.state.pendingRevokes, { computer, deviceId: replaced }]
        })
        void this.revokePending()
      }
      if (!current) {
        throw new Error('Signed out meanwhile')
      }
      this.store.patchSession(session.id, {
        computers: { ...current.computers, [computer]: { deviceId } }
      })
      void this.running?.notifier.refresh()
      this.options.onChanged()
      return grant
    }
    const turn = this.linking.then(link)
    this.linking = turn.catch(() => undefined)
    return turn
  }

  private endSessions(sessions: readonly WebLoginSession[]): void {
    if (sessions.length === 0) {
      return
    }
    this.store.removeSessions(new Set(sessions.map((session) => session.id)))
    for (const session of sessions) {
      this.running?.listener.endSession(session.id)
      void this.options.runtimeRpc.revokeMobileDevice(session.deviceId)
    }
    void this.running?.notifier.refresh()
    void this.revokePending()
    this.options.onChanged()
  }

  /** The other PC may be off; its devices stay queued until it confirms. */
  private async revokePending(): Promise<void> {
    if (this.revoking) {
      return
    }
    this.revoking = true
    try {
      for (const item of this.store.state.pendingRevokes) {
        const removed = await this.options.computers
          .removeDevice(item.computer, item.deviceId)
          .catch(() => false)
        if (removed) {
          this.store.update({
            pendingRevokes: this.store.state.pendingRevokes.filter(
              (entry) => entry.deviceId !== item.deviceId
            )
          })
        }
      }
    } finally {
      this.revoking = false
    }
    if (this.store.state.pendingRevokes.length === 0) {
      this.revokeRetryMs = REVOKE_RETRY_MIN_MS
    } else if (this.revokeRetry === null) {
      this.revokeRetry = setTimeout(() => {
        this.revokeRetry = null
        void this.revokePending()
      }, this.revokeRetryMs)
      this.revokeRetry.unref()
      this.revokeRetryMs = Math.min(this.revokeRetryMs * 2, REVOKE_RETRY_MAX_MS)
    }
  }
}
