// Shared by the PC's sign-in listener, its Settings section and the phone page.
export const WEB_LOGIN_PATH = '/web-login'
export const WEB_LOGIN_STATE_PATH = `${WEB_LOGIN_PATH}/state`
export const WEB_LOGIN_SIGN_IN_PATH = `${WEB_LOGIN_PATH}/sign-in`
export const WEB_LOGIN_SIGN_OUT_PATH = `${WEB_LOGIN_PATH}/sign-out`
export const WEB_LOGIN_LINK_COMPUTER_PATH = `${WEB_LOGIN_PATH}/link-computer`
export const WEB_LOGIN_PUSH_PATH = `${WEB_LOGIN_PATH}/push`
/** The other PC's socket, carried by this one: `/web-login/pc/<environment id>`. */
export const WEB_LOGIN_COMPUTER_SOCKET_PREFIX = `${WEB_LOGIN_PATH}/pc/`
export const WEB_LOGIN_SERVICE_WORKER_PATH = '/mobile-web/sw.js'

export const WEB_LOGIN_MIN_PASSWORD_CHARS = 12
export const WEB_LOGIN_MAX_PASSWORD_CHARS = 256

/** Where a visitor's real address comes from; only the named front is ever believed. */
export const WEB_LOGIN_FRONTS = ['none', 'cloudflare', 'proxy-protocol'] as const
export type WebLoginFront = (typeof WEB_LOGIN_FRONTS)[number]

export type WebLoginComputer = { id: string; name: string; linked: boolean }

export type WebLoginPublicState = {
  /** The PC's pinned encryption key; the sign-in itself is sealed to it. */
  publicKeyB64: string
  session: {
    deviceName: string
    computerName: string
    computers: WebLoginComputer[]
    vapidPublicKey: string
    pushOn: boolean
  } | null
}

export type WebLoginSealedRequest = { key: string; nonce: string; box: string }
export type WebLoginSealedReply = { nonce: string; box: string }

export type WebLoginSignInRequest = {
  name: string
  password: string
  code: string
  deviceName: string
}
export type WebLoginErrorCode = 'invalid' | 'wait' | 'busy' | 'signed-out' | 'unreachable'
export type WebLoginGrant = { deviceToken: string; publicKeyB64: string }

export type WebPushSubscriptionInput = { endpoint: string; p256dh: string; auth: string }

/** What a tap on a notification opens. Travels encrypted to the browser, never in a request URL. */
export type WebPushTarget = {
  /** Another PC's environment id; absent for the PC that serves the page. */
  computer?: string
  worktreeId?: string
  paneKey?: string
  executionHost?: string
}
export type WebPushMessage = {
  kind: 'needs-input' | 'finished' | 'other'
  computerName: string
  target: WebPushTarget
}

export type WebLoginSessionSummary = {
  id: string
  name: string
  createdAt: number
  lastUsedAt: number
  connected: boolean
  pushOn: boolean
  computers: string[]
}

export type WebLoginSettingsView = {
  enabled: boolean
  running: boolean
  problem: 'port-in-use' | 'failed' | null
  port: number
  publicUrl: string
  front: WebLoginFront
  ownerName: string
  hasPassword: boolean
  hasAuthenticator: boolean
  /** False where this PC cannot keep the authenticator and notification keys encrypted. */
  secretsProtected: boolean
  /** PCs that may still list web devices, though their pairing here was deleted. */
  leftoversOn: string[]
  /** Paired servers the web app may be allowed to reach. */
  computers: { id: string; name: string; offered: boolean }[]
  sessions: WebLoginSessionSummary[]
}

export type WebLoginSettingsUpdate = {
  publicUrl?: string
  front?: WebLoginFront
  port?: number
  ownerName?: string
  offeredComputers?: string[]
}
export type WebLoginSettingsProblem =
  | 'url'
  | 'port'
  | 'name'
  | 'password'
  | 'code'
  | 'incomplete'
  | 'storage'
export type WebLoginSettingsResult =
  | { ok: true; view: WebLoginSettingsView }
  | { ok: false; problem: WebLoginSettingsProblem }
