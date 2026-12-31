import { hostname } from 'node:os'
import type {
  WebLoginGrant,
  WebLoginSettingsResult,
  WebLoginSettingsView
} from '#shared/web-login/web-login-contract'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { withNotificationPlace } from '../runtime/push/notifications/notification-place'
import { WEB_LOGIN_DEVICE_CREATOR } from '../runtime/rpc/server/web-login-server-access'
import { createMobileWebPageHandler } from '../runtime/rpc/transports/websocket/mobile-web-page-handler'
import { loadBrowserAppBundle } from '../runtime/rpc/methods/mobile-delivery/browser-app-bundle'
import { createVapidKeys, type VapidKeys } from './push/web-push-encryption'
import { WebPushNotifier } from './push/web-push-notifier'
import { WebLoginApi } from './web-login-api'
import { WebLoginAttemptLimiter } from './web-login-attempt-limiter'
import type { WebLoginComputers } from './web-login-computers'
import { KNOWN_BROWSER_COOKIE, readCookie, SESSION_COOKIE } from './web-login-cookies'
import { WebLoginLinkedComputers } from './web-login-linked-computers'
import { WebLoginListener } from './web-login-listener'
import { WebLoginSettings } from './web-login-settings'
import { openSecret, sealSecret, WebLoginStore, type WebLoginSession } from './web-login-store'

type WebLoginServiceOptions = {
  runtime: OrcaRuntimeService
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
  private readonly linked: WebLoginLinkedComputers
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
    this.linked = new WebLoginLinkedComputers({
      store: this.store,
      computers: options.computers,
      onChanged: () => {
        void this.running?.notifier.refresh()
        options.onChanged()
      }
    })
    this.settings = new WebLoginSettings({
      store: this.store,
      computers: options.computers,
      status: () => ({ running: this.running !== null, problem: this.problem }),
      isConnected: (id) => this.running?.listener.isConnected(id) ?? false,
      signOutAll: () => this.endAll(),
      apply: () => this.inTurn(() => this.apply())
    })
  }

  /** Null signs out every device. */
  async signOut(id: string | null): Promise<WebLoginSettingsView> {
    if (id === null) {
      this.endAll()
    } else {
      this.endSessions(this.store.state.sessions.filter((session) => session.id === id))
    }
    await this.store.saved().catch(() => undefined)
    return this.settings.view()
  }

  async turnOffAndSignOutAll(): Promise<WebLoginSettingsResult> {
    this.endAll()
    return this.settings.setEnabled(false)
  }

  /** The owner's way out of a flood of wrong tries. */
  resetTries(): void {
    this.limiter.clear()
  }

  async view(): Promise<WebLoginSettingsView> {
    await this.linked.dropDeleted()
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
    void this.linked.revokePending()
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
    this.options.runtimeRpc.webLoginServers.setOffered((id) =>
      this.store.state.offeredComputers.includes(id)
    )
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
        loadBrowserAppBundle,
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
          .filter(({ id, direct }) => direct && this.store.state.offeredComputers.includes(id))
          .map(({ id, name }) => ({ id, name, linked: Object.hasOwn(session.computers, id) })),
      linkComputer: (session, computer) => this.linked.link(session, computer),
      setPush: (session, push) => {
        this.store.patchSession(session.id, { push })
        void notifier.refresh()
        this.options.onChanged()
      },
      testPush: (session) => notifier.test(session.id),
      setViewing: (session, paneKey, sentAt) => notifier.setViewing(session.id, paneKey, sentAt),
      signOut: (session) => this.endSessions([session])
    })
    const listener = new WebLoginListener({
      port: state.port,
      front: state.front,
      publicUrl: state.publicUrl,
      answer: api.answer,
      sessionOf: this.sessionOf,
      browserOf: (request) =>
        this.sessionOf(request)?.id ??
        this.store.knownBrowser(readCookie(request, KNOWN_BROWSER_COOKIE)),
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
    const detachAlerts = this.options.runtime.parts.events.mobileNotifications.onDispatched(
      (event) => notifier.local(withNotificationPlace(this.options.runtime, event))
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
      createdByDeviceId: WEB_LOGIN_DEVICE_CREATOR
    })
    return { deviceId: device.deviceId, deviceToken: device.token, publicKeyB64 }
  }

  /** Browsers known from before lose their own allowance of tries, too. */
  private endAll(): void {
    this.store.update({ knownBrowsers: [] })
    this.limiter.clear()
    this.endSessions(this.store.state.sessions)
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
    void this.linked.revokePending()
    this.options.onChanged()
  }
}
