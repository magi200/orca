// Everything the web sign-in keeps: hashes of what it issues, never the password, cookie or device key.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import {
  DEFAULT_WEB_ALERT_CHOICES,
  WEB_LOGIN_FRONTS
} from '../../shared/web-login/web-login-contract'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { writeSecureFileAsync } from '../../shared/secure-storage/secure-file-async-write'
import { getSecretStore, hasSecretStore } from '../../shared/secure-storage/secret-store'

const FILENAME = 'web-login.json'
export const WEB_LOGIN_DEFAULT_PORT = 6880
const MAX_KNOWN_BROWSERS = 20
const IDLE_SESSION_MS = 180 * 24 * 60 * 60_000
const TOUCH_INTERVAL_MS = 60_000

const State = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    enabled: z.boolean(),
    port: z.number().int().min(1024).max(65_535),
    publicUrl: z.string(),
    front: z.enum(WEB_LOGIN_FRONTS),
    ownerName: z.string(),
    passwordHash: z.string().nullable(),
    totpSecret: z.string().nullable(),
    lastTotpStep: z.number(),
    offeredComputers: z.array(z.string()),
    knownBrowsers: z.array(z.string()),
    sessions: z.array(
      z.object({
        id: z.string().min(1),
        cookieHash: z.string().length(64),
        deviceId: z.string().min(1),
        name: z.string(),
        createdAt: z.number(),
        lastUsedAt: z.number(),
        /** This browser's own device on another PC, by environment id. */
        computers: z.record(
          z.string(),
          z.object({ deviceId: z.string(), name: z.string().default('') })
        ),
        push: z
          .object({
            endpoint: z.string(),
            p256dh: z.string(),
            auth: z.string(),
            language: z.string().optional()
          })
          .nullable(),
        // Devices signed in before these choices existed get the default, too.
        alerts: z
          .object({ onlyWhenDesktopAway: z.boolean(), onlyWhenAgentNeedsInput: z.boolean() })
          .default(DEFAULT_WEB_ALERT_CHOICES)
      })
    ),
    pendingRevokes: z.array(
      z.object({ computer: z.string(), deviceId: z.string(), name: z.string().default('') })
    ),
    /** Names of PCs that may still list web devices, though their pairing here is gone. */
    leftoversOn: z.array(z.string()).default([]),
    vapid: z.object({ publicKey: z.string(), privateKey: z.string() }).nullable()
  })
)
export type WebLoginState = z.infer<typeof State>
export type WebLoginSession = WebLoginState['sessions'][number]
export type WebLoginPushSubscription = NonNullable<WebLoginSession['push']>

const EMPTY: WebLoginState = {
  version: 1,
  enabled: false,
  port: WEB_LOGIN_DEFAULT_PORT,
  publicUrl: '',
  front: 'cloudflare',
  ownerName: '',
  passwordHash: null,
  totpSecret: null,
  lastTotpStep: 0,
  offeredComputers: [],
  knownBrowsers: [],
  sessions: [],
  pendingRevokes: [],
  leftoversOn: [],
  vapid: null
}

export const hashSecret = (value: string): string =>
  createHash('sha256').update(value).digest('hex')
export const mintSecret = (): string => randomBytes(32).toString('base64url')

const canSeal = () => hasSecretStore() && getSecretStore().isEncryptionAvailable()

/** False where a stored secret could be read by whoever can read the file. */
export function secretsAreProtected(): boolean {
  return canSeal() && getSecretStore().describeProtectionGap() === null
}

// The PC's keychain where there is one; the file itself is owner-only either way.
export function sealSecret(value: string): string {
  return canSeal()
    ? `sealed:${getSecretStore().encryptString(value).toString('base64')}`
    : `plain:${Buffer.from(value).toString('base64')}`
}

export function openSecret(sealed: string): string | null {
  const [kind, payload = ''] = sealed.split(':', 2)
  const bytes = Buffer.from(payload, 'base64')
  try {
    return kind === 'sealed' ? getSecretStore().decryptString(bytes) : bytes.toString()
  } catch {
    return null
  }
}

export class WebLoginStore {
  private writing: Promise<unknown> = Promise.resolve()
  private unsaved = false

  private constructor(
    private readonly path: string,
    private current: WebLoginState,
    private readonly now: () => number
  ) {}

  /** A damaged or unreadable file throws: starting empty would drop the owner's devices silently. */
  static async open(userDataPath: string, now: () => number = Date.now): Promise<WebLoginStore> {
    const path = join(userDataPath, FILENAME)
    const text = await readFile(path, 'utf8').catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return null
      }
      throw error
    })
    return new WebLoginStore(path, text === null ? EMPTY : State.parse(JSON.parse(text)), now)
  }

  get state(): Readonly<WebLoginState> {
    return this.current
  }

  /** Counts at once, so two requests cannot both act on the old state; `saved` tells when it is kept. */
  update(change: Partial<WebLoginState>): void {
    this.current = { ...this.current, ...change }
    this.unsaved = true
    this.writing = this.writing
      .then(() => this.write())
      .catch((error: unknown) => console.error('[web-login] could not save:', error))
  }

  async saved(): Promise<void> {
    await this.writing
    if (this.unsaved) {
      throw new Error('The web sign-in could not be saved')
    }
  }

  private async write(): Promise<void> {
    if (this.unsaved) {
      const written = this.current
      await writeSecureFileAsync(this.path, JSON.stringify(written, null, 2), {
        durable: 'compatible'
      })
      this.unsaved = this.current !== written
    }
  }

  findSession(cookie: string | null): WebLoginSession | null {
    const hash = cookie === null ? null : hashSecret(cookie)
    const session = this.current.sessions.find((entry) => entry.cookieHash === hash)
    return session && this.now() - session.lastUsedAt < IDLE_SESSION_MS ? session : null
  }

  addSession(input: { cookie: string; deviceId: string; name: string }): WebLoginSession {
    const at = this.now()
    const session: WebLoginSession = {
      id: randomUUID(),
      cookieHash: hashSecret(input.cookie),
      deviceId: input.deviceId,
      name: input.name,
      createdAt: at,
      lastUsedAt: at,
      computers: {},
      push: null,
      alerts: DEFAULT_WEB_ALERT_CHOICES
    }
    this.update({ sessions: [...this.current.sessions, session] })
    return session
  }

  patchSession(id: string, patch: Partial<WebLoginSession>): void {
    this.update({
      sessions: this.current.sessions.map((entry) =>
        entry.id === id ? { ...entry, ...patch } : entry
      )
    })
  }

  touchSession(session: WebLoginSession): void {
    if (this.now() - session.lastUsedAt >= TOUCH_INTERVAL_MS) {
      this.patchSession(session.id, { lastUsedAt: this.now() })
    }
  }

  /** Drops sessions and queues their devices on other PCs for removal, in one write. */
  removeSessions(removed: ReadonlySet<string>): WebLoginSession[] {
    const gone = this.current.sessions.filter((entry) => removed.has(entry.id))
    if (gone.length > 0) {
      this.update({
        sessions: this.current.sessions.filter((entry) => !removed.has(entry.id)),
        pendingRevokes: [
          ...this.current.pendingRevokes,
          ...gone.flatMap((entry) =>
            Object.entries(entry.computers).map(([computer, made]) => ({ computer, ...made }))
          )
        ]
      })
    }
    return gone
  }

  dropComputer(computer: string): void {
    const { sessions, pendingRevokes } = this.current
    this.update({
      sessions: sessions.map((session) => ({
        ...session,
        computers: Object.fromEntries(
          Object.entries(session.computers).filter(([id]) => id !== computer)
        )
      })),
      pendingRevokes: [
        ...pendingRevokes,
        ...sessions.flatMap(({ computers }) =>
          Object.hasOwn(computers, computer) ? [{ computer, ...computers[computer]! }] : []
        )
      ]
    })
  }

  finishRevoke(item: WebLoginState['pendingRevokes'][number], leftThere: boolean): void {
    const { pendingRevokes, leftoversOn } = this.current
    this.update({
      pendingRevokes: pendingRevokes.filter((entry) => entry.deviceId !== item.deviceId),
      ...(leftThere ? { leftoversOn: [...new Set([...leftoversOn, item.name])] } : {})
    })
  }

  idleSessionIds(): Set<string> {
    return new Set(
      this.current.sessions
        .filter((entry) => this.now() - entry.lastUsedAt >= IDLE_SESSION_MS)
        .map((entry) => entry.id)
    )
  }

  rememberBrowser(secret: string): void {
    const hash = hashSecret(secret)
    this.update({
      knownBrowsers: [hash, ...this.current.knownBrowsers.filter((entry) => entry !== hash)].slice(
        0,
        MAX_KNOWN_BROWSERS
      )
    })
  }

  knownBrowser(secret: string | null): string | null {
    const hash = secret === null ? null : hashSecret(secret)
    return this.current.knownBrowsers.find((entry) => entry === hash) ?? null
  }
}
