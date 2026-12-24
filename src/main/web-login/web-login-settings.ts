// What the owner sets in Settings: checks each change, saves it, then has the listener follow.
import {
  WEB_LOGIN_FRONTS,
  WEB_LOGIN_MAX_PASSWORD_CHARS,
  WEB_LOGIN_MIN_PASSWORD_CHARS,
  type WebLoginSettingsResult,
  type WebLoginSettingsUpdate,
  type WebLoginSettingsView
} from '../../shared/web-login/web-login-contract'
import type { WebLoginComputers } from './web-login-computers'
import { hashPassword } from './web-login-password'
import {
  openSecret,
  sealSecret,
  secretsAreProtected,
  type WebLoginState,
  type WebLoginStore
} from './web-login-store'
import { createTotpSecret, matchTotpStep, totpUri } from './web-login-totp'

const APP_NAME = 'My Orca'
const LISTENER_FIELDS = ['enabled', 'port', 'publicUrl', 'front', 'offeredComputers'] as const

type WebLoginComputerRow = Awaited<ReturnType<WebLoginComputers['list']>>[number]

type WebLoginSettingsOptions = {
  store: WebLoginStore
  computers: Pick<WebLoginComputers, 'list'>
  status: () => Pick<WebLoginSettingsView, 'running' | 'problem'>
  isConnected: (sessionId: string) => boolean
  signOutAll: () => void
  /** Restarts the listener with what is now saved. */
  apply: () => Promise<void>
}

export class WebLoginSettings {
  private pendingSecret: string | null = null

  constructor(private readonly options: WebLoginSettingsOptions) {}

  async view(): Promise<WebLoginSettingsView> {
    const { state } = this.options.store
    const computers = await this.options.computers.list().catch((): WebLoginComputerRow[] => [])
    const names = new Map(computers.map(({ id, name }) => [id, name]))
    return {
      enabled: state.enabled,
      ...this.options.status(),
      port: state.port,
      publicUrl: state.publicUrl,
      front: state.front,
      ownerName: state.ownerName,
      hasPassword: state.passwordHash !== null,
      hasAuthenticator: state.totpSecret !== null && openSecret(state.totpSecret) !== null,
      secretsProtected: secretsAreProtected(),
      leftoversOn: state.leftoversOn,
      computers: computers.map(({ id, name }) => ({
        id,
        name,
        offered: state.offeredComputers.includes(id)
      })),
      sessions: state.sessions
        .map((session) => ({
          id: session.id,
          name: session.name,
          createdAt: session.createdAt,
          lastUsedAt: session.lastUsedAt,
          connected: this.options.isConnected(session.id),
          pushOn: session.push !== null,
          computers: Object.keys(session.computers).flatMap((id) => names.get(id) ?? [])
        }))
        .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
    }
  }

  async configure(update: WebLoginSettingsUpdate): Promise<WebLoginSettingsResult> {
    const change: Partial<WebLoginState> = {}
    if (update.publicUrl !== undefined) {
      const url = readPublicUrl(update.publicUrl)
      if (url === null) {
        return { ok: false, problem: 'url' }
      }
      change.publicUrl = url
    }
    if (update.port !== undefined) {
      if (!Number.isInteger(update.port) || update.port < 1024 || update.port > 65_535) {
        return { ok: false, problem: 'port' }
      }
      change.port = update.port
    }
    if (update.ownerName !== undefined) {
      const ownerName = update.ownerName.trim()
      if (ownerName.length === 0 || ownerName.length > 100) {
        return { ok: false, problem: 'name' }
      }
      change.ownerName = ownerName
    }
    if (update.front !== undefined && WEB_LOGIN_FRONTS.includes(update.front)) {
      change.front = update.front
    }
    if (update.offeredComputers !== undefined) {
      change.offeredComputers = [...new Set(update.offeredComputers.map(String))]
      Object.assign(change, this.withoutComputersExcept(change.offeredComputers))
    }
    return this.save(change)
  }

  async setPassword(password: string): Promise<WebLoginSettingsResult> {
    if (
      password.length < WEB_LOGIN_MIN_PASSWORD_CHARS ||
      password.length > WEB_LOGIN_MAX_PASSWORD_CHARS
    ) {
      return { ok: false, problem: 'password' }
    }
    return this.save({ passwordHash: await hashPassword(password) })
  }

  /** The new secret counts only once a code from it is confirmed, so a failed scan locks nobody out. */
  async beginAuthenticator(): Promise<{ secret: string; qrDataUrl: string }> {
    this.pendingSecret = createTotpSecret()
    const { default: QRCode } = await import('qrcode')
    const uri = totpUri(this.pendingSecret, this.options.store.state.ownerName || 'owner', APP_NAME)
    return { secret: this.pendingSecret, qrDataUrl: await QRCode.toDataURL(uri, { margin: 2 }) }
  }

  async confirmAuthenticator(code: string): Promise<WebLoginSettingsResult> {
    const step = this.pendingSecret && matchTotpStep(this.pendingSecret, code, 0)
    if (!this.pendingSecret || !step) {
      return { ok: false, problem: 'code' }
    }
    const totpSecret = sealSecret(this.pendingSecret)
    this.pendingSecret = null
    return this.save({ totpSecret, lastTotpStep: step })
  }

  async setEnabled(enabled: boolean): Promise<WebLoginSettingsResult> {
    const { state } = this.options.store
    if (
      enabled &&
      !(state.publicUrl && state.ownerName && state.passwordHash && state.totpSecret)
    ) {
      return { ok: false, problem: 'incomplete' }
    }
    return this.save({ enabled })
  }

  async forgetLeftovers(): Promise<WebLoginSettingsResult> {
    return this.save({ leftoversOn: [] })
  }

  private async save(change: Partial<WebLoginState>): Promise<WebLoginSettingsResult> {
    this.options.store.update(change)
    // Whoever got in with the old password or code goes with it.
    if ('passwordHash' in change || 'totpSecret' in change) {
      this.options.signOutAll()
    }
    try {
      await this.options.store.saved()
    } catch {
      return { ok: false, problem: 'storage' }
    }
    if (LISTENER_FIELDS.some((field) => field in change)) {
      await this.options.apply()
    }
    return { ok: true, view: await this.view() }
  }

  /** A PC taken out of the switcher loses the devices made for it. */
  private withoutComputersExcept(offered: readonly string[]): Partial<WebLoginState> {
    const { sessions, pendingRevokes } = this.options.store.state
    const dropped: WebLoginState['pendingRevokes'] = []
    const kept = sessions.map((session) => ({
      ...session,
      computers: Object.fromEntries(
        Object.entries(session.computers).filter(([computer, made]) => {
          const keep = offered.includes(computer)
          if (!keep) {
            dropped.push({ computer, ...made })
          }
          return keep
        })
      )
    }))
    return { sessions: kept, pendingRevokes: [...pendingRevokes, ...dropped] }
  }
}

/** An https address alone, as a browser spells it: it is compared with every request. */
function readPublicUrl(value: string): string | null {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && !url.username && url.pathname === '/' && !url.search
      ? url.origin
      : null
  } catch {
    return null
  }
}
