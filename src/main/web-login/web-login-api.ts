// The sign-in's web addresses. Before a sign-in only the public page files and `state` answer.
import { noteClientInput } from '../update-quiet/activity'
import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http'
import {
  WEB_LOGIN_ALERTS_PATH,
  WEB_LOGIN_LINK_COMPUTER_PATH,
  WEB_LOGIN_PUSH_PATH,
  WEB_LOGIN_PUSH_TEST_PATH,
  WEB_LOGIN_SERVICE_WORKER_PATH,
  WEB_LOGIN_SIGN_IN_PATH,
  WEB_LOGIN_SIGN_OUT_PATH,
  WEB_LOGIN_STATE_PATH,
  WEB_LOGIN_VIEWING_PATH,
  type WebLoginComputer,
  type WebLoginErrorCode,
  type WebLoginGrant,
  type WebLoginPublicState,
  type WebPushTestResult
} from '#shared/web-login/web-login-contract'
import type { WebLoginAttemptLimiter } from './web-login-attempt-limiter'
import { watchRestart } from '../update-notice/restart'
import { KNOWN_BROWSER_COOKIE, readCookie, SESSION_COOKIE, setCookies } from './web-login-cookies'
import { PasswordCheckBusyError, verifyPassword } from './web-login-password'
import { WEB_PUSH_SERVICE_WORKER } from './push/web-push-service-worker'
import { Alerts, LinkComputer, Proof, Push, SignIn, Viewing } from './web-login-request-schemas'
import { openSealedMessage, type OpenedMessage } from './web-login-sealed-message'
import { mintSecret, openSecret, type WebLoginSession, type WebLoginStore } from './web-login-store'
import { matchTotpStep } from './web-login-totp'

const MAX_BODY_BYTES = 16 * 1024

export type WebLoginApiOptions = {
  store: WebLoginStore
  limiter: WebLoginAttemptLimiter
  keypair: { publicKeyB64: string; secretKey: Uint8Array }
  computerName: string
  servePage: RequestListener
  vapidPublicKey: () => string
  sessionOf: (request: IncomingMessage) => WebLoginSession | null
  /** The session a device key belongs to, proved by the key itself. */
  provesDevice: (session: WebLoginSession, deviceToken: string) => boolean
  createDevice: (name: string) => WebLoginGrant & { deviceId: string }
  computersFor: (session: WebLoginSession) => Promise<WebLoginComputer[]>
  linkComputer: (session: WebLoginSession, computer: string) => Promise<WebLoginGrant>
  setPush: (session: WebLoginSession, push: WebLoginSession['push']) => void
  testPush: (session: WebLoginSession) => Promise<WebPushTestResult>
  setViewing: (session: WebLoginSession, paneKey: string | null, sentAt: number) => void
  signOut: (session: WebLoginSession) => void
}

const digest = (value: string) =>
  createHash('sha256').update(value.normalize('NFKC').trim().toLowerCase()).digest()

export class WebLoginApi {
  constructor(private readonly options: WebLoginApiOptions) {}

  answer = async (
    request: IncomingMessage,
    response: ServerResponse,
    source: string
  ): Promise<void> => {
    response.setHeader('Strict-Transport-Security', 'max-age=31536000')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()')
    const path = (request.url ?? '').split('?', 1)[0]
    if (request.method === 'POST') {
      await this.post(path ?? '', request, response, source)
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405).end()
      return
    }
    if (
      path === '/mobile-web' &&
      request.headers['x-orca-input'] === '1' &&
      this.options.sessionOf(request)
    ) {
      noteClientInput()
      response.writeHead(204).end()
      return
    }
    if (path === '/') {
      response.writeHead(302, { Location: '/mobile-web' }).end()
      return
    }
    if (path === WEB_LOGIN_STATE_PATH) {
      await this.state(request, response)
      return
    }
    if (path === '/web-login/restart' && request.method === 'GET') {
      if (!this.options.sessionOf(request)) {
        response.writeHead(401).end()
        return
      }
      watchRestart(response)
      return
    }
    if (path === WEB_LOGIN_SERVICE_WORKER_PATH) {
      response.setHeader('Service-Worker-Allowed', '/')
      response.setHeader('Cache-Control', 'no-cache')
      response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
      response.end(request.method === 'HEAD' ? undefined : WEB_PUSH_SERVICE_WORKER)
      return
    }
    this.options.servePage(request, response)
  }

  private async state(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const session = this.options.sessionOf(request)
    const cookie = readCookie(request, SESSION_COOKIE)
    if (session) {
      this.options.store.touchSession(session)
      // Browsers cap a cookie's life, so each visit starts it again.
      setCookies(response, { [SESSION_COOKIE]: cookie })
    }
    const state: WebLoginPublicState = {
      publicKeyB64: this.options.keypair.publicKeyB64,
      session: session
        ? {
            deviceName: session.name,
            computerName: this.options.computerName,
            computers: await this.options.computersFor(session),
            vapidPublicKey: this.options.vapidPublicKey(),
            pushOn: session.push !== null,
            alerts: session.alerts
          }
        : null
    }
    json(response, 200, state)
  }

  private async post(
    path: string,
    request: IncomingMessage,
    response: ServerResponse,
    source: string
  ): Promise<void> {
    if (
      request.headers.origin !== this.options.store.state.publicUrl ||
      request.headers['content-type'] !== 'application/json'
    ) {
      response.writeHead(403, { Connection: 'close' }).end()
      return
    }
    const body = await readBody(request)
    const message = body && openSealedMessage(body, this.options.keypair.secretKey)
    if (!message) {
      response.writeHead(400, { Connection: 'close' }).end()
      return
    }
    if (path === WEB_LOGIN_SIGN_IN_PATH) {
      await this.signIn(message, request, response, source)
      return
    }
    const session = this.options.sessionOf(request)
    const proof = Proof.safeParse(message.value)
    if (!session || !proof.success || !this.provesDevice(session, proof.data.deviceToken)) {
      refuse(response, 401, 'signed-out')
      return
    }
    await this.signedInPost(path, message, session, response)
  }

  private provesDevice(session: WebLoginSession, deviceToken: string): boolean {
    return this.options.provesDevice(session, deviceToken)
  }

  private async signedInPost(
    path: string,
    message: OpenedMessage,
    session: WebLoginSession,
    response: ServerResponse
  ): Promise<void> {
    if (path === WEB_LOGIN_SIGN_OUT_PATH) {
      this.options.signOut(session)
      setCookies(response, { [SESSION_COOKIE]: null })
      json(response, 200, message.reply({ ok: true }))
      return
    }
    if (path === WEB_LOGIN_LINK_COMPUTER_PATH) {
      const input = LinkComputer.safeParse(message.value)
      const grant = input.success
        ? await this.options.linkComputer(session, input.data.computer).catch(() => null)
        : null
      if (grant) {
        json(response, 200, message.reply(grant))
      } else {
        refuse(response, 502, 'unreachable')
      }
      return
    }
    if (path === WEB_LOGIN_PUSH_TEST_PATH) {
      json(response, 200, message.reply({ result: await this.options.testPush(session) }))
      return
    }
    const viewing = path === WEB_LOGIN_VIEWING_PATH ? Viewing.safeParse(message.value) : null
    if (viewing?.success) {
      this.options.setViewing(session, viewing.data.paneKey, viewing.data.sentAt)
      json(response, 200, message.reply({ ok: true }))
      return
    }
    const alerts = path === WEB_LOGIN_ALERTS_PATH ? Alerts.safeParse(message.value) : null
    if (alerts?.success) {
      this.options.store.patchSession(session.id, { alerts: alerts.data.alerts })
      await this.options.store.saved()
      json(response, 200, message.reply({ ok: true }))
      return
    }
    const push = path === WEB_LOGIN_PUSH_PATH ? Push.safeParse(message.value) : null
    if (!push?.success) {
      response.writeHead(404).end()
      return
    }
    this.options.setPush(session, push.data.subscription)
    await this.options.store.saved()
    json(response, 200, message.reply({ ok: true }))
  }

  private async signIn(
    message: OpenedMessage,
    request: IncomingMessage,
    response: ServerResponse,
    source: string
  ): Promise<void> {
    const { store, limiter } = this.options
    const input = SignIn.safeParse(message.value)
    const secret = store.state.totpSecret && openSecret(store.state.totpSecret)
    if (!input.success || !store.state.passwordHash || !secret) {
      refuse(response, 401, 'invalid')
      return
    }
    const known = readCookie(request, KNOWN_BROWSER_COOKIE)
    const attempt = limiter.take(source, store.knownBrowser(known))
    if ('retryAfterMs' in attempt) {
      response.setHeader('Retry-After', Math.ceil(attempt.retryAfterMs / 1000))
      refuse(response, 429, 'wait')
      return
    }
    const { passwordHash, totpSecret } = store.state
    let passwordRight: boolean
    try {
      // Always checked, so a wrong name takes as long as a wrong password.
      passwordRight = await verifyPassword(input.data.password, passwordHash)
    } catch (error) {
      attempt.refund()
      if (error instanceof PasswordCheckBusyError) {
        refuse(response, 503, 'busy')
        return
      }
      throw error
    }
    const nameRight = timingSafeEqual(digest(input.data.name), digest(store.state.ownerName))
    // Read after the wait: two requests with one code must not both see it unused.
    const step = matchTotpStep(secret, input.data.code, store.state.lastTotpStep)
    // The owner may have replaced either one during the wait.
    const stillCurrent =
      store.state.passwordHash === passwordHash && store.state.totpSecret === totpSecret
    if (!passwordRight || !nameRight || step === null || !stillCurrent) {
      refuse(response, 401, 'invalid')
      return
    }
    attempt.refund()
    store.update({ lastTotpStep: step })
    const name = cleanDeviceName(input.data.deviceName)
    const { deviceId, ...grant } = this.options.createDevice(name)
    const previous = this.options.sessionOf(request)
    if (previous) {
      this.options.signOut(previous)
    }
    const cookie = mintSecret()
    const browser = known !== null && store.knownBrowser(known) !== null ? known : mintSecret()
    store.addSession({ cookie, deviceId, name })
    store.rememberBrowser(browser)
    // On disk before the browser relies on it.
    await store.saved()
    setCookies(response, { [SESSION_COOKIE]: cookie, [KNOWN_BROWSER_COOKIE]: browser })
    json(response, 200, message.reply(grant))
  }
}

function cleanDeviceName(value: string): string {
  const name = value.replace(/[\p{C}\s]+/gu, ' ').trim()
  return [...name].slice(0, 60).join('') || 'Web'
}

async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function json(response: ServerResponse, status: number, value: unknown): void {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Type', 'application/json')
  response.statusCode = status
  response.end(JSON.stringify(value))
}

function refuse(response: ServerResponse, status: number, error: WebLoginErrorCode): void {
  json(response, status, { error })
}
