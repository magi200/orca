import nacl from 'tweetnacl'
import * as z from 'zod'
import { lazyZodSchema } from '../../../../src/shared/schema/lazy-zod-schema'
import {
  DEFAULT_WEB_ALERT_CHOICES,
  WEB_LOGIN_ALERTS_PATH,
  WEB_LOGIN_COMPUTER_SOCKET_PREFIX,
  WEB_LOGIN_LINK_COMPUTER_PATH,
  WEB_LOGIN_PUSH_PATH,
  WEB_LOGIN_PUSH_TEST_PATH,
  WEB_LOGIN_SIGN_IN_PATH,
  WEB_LOGIN_SIGN_OUT_PATH,
  WEB_LOGIN_STATE_PATH,
  WEB_LOGIN_VIEWING_PATH,
  type WebAlertChoices,
  type WebLoginErrorCode,
  type WebLoginGrant,
  type WebLoginPublicState,
  type WebLoginSignInRequest,
  type WebPushSubscriptionInput,
  type WebPushTestResult
} from '../../../../src/shared/web-login/web-login-contract'
import type { PairingOffer } from '../../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import {
  decodeCanonicalBase64Bytes,
  encodeBase64Bytes
} from '../../transport/encryption/base64-byte-codec'
import { randomSecureBytes } from '../../platform/random-secure-bytes'

export type WebLoginFailure = { failed: WebLoginErrorCode }

const StateReply = lazyZodSchema(() =>
  z.object({
    publicKeyB64: z.string(),
    session: z
      .object({
        deviceName: z.string(),
        computerName: z.string(),
        computers: z.array(z.object({ id: z.string(), name: z.string(), linked: z.boolean() })),
        vapidPublicKey: z.string(),
        pushOn: z.boolean(),
        alerts: z
          .object({ onlyWhenDesktopAway: z.boolean(), onlyWhenAgentNeedsInput: z.boolean() })
          .default(DEFAULT_WEB_ALERT_CHOICES)
      })
      .nullable()
  })
)
const SealedReply = lazyZodSchema(() =>
  z.object({
    error: z.enum(['invalid', 'wait', 'busy', 'signed-out', 'unreachable']).optional(),
    nonce: z.string().default(''),
    box: z.string().default('')
  })
)
const GrantReply = lazyZodSchema(() =>
  z.object({ deviceToken: z.string(), publicKeyB64: z.string() })
)
const DoneReply = lazyZodSchema(() => z.object({ ok: z.literal(true) }))
const PushTestReply = lazyZodSchema(() =>
  z.object({ result: z.enum(['sent', 'off', 'gone', 'wait', 'failed']) })
)

/** Null when this address has no sign-in, so the page falls back to a pairing link. */
export async function readWebLoginState(): Promise<WebLoginPublicState | null> {
  // The sign-in only ever answers at an https address; plain addresses at home skip the question.
  if (window.location.protocol !== 'https:') {
    return null
  }
  const reply = await fetch(WEB_LOGIN_STATE_PATH, { cache: 'no-store' })
  if (reply.status >= 500 || reply.status === 429) {
    throw new Error(`sign-in state answered ${String(reply.status)}`)
  }
  return reply.ok && reply.headers.get('content-type')?.startsWith('application/json') === true
    ? StateReply.parse(await reply.json())
    : null
}

async function sendSealed<Reply>(
  path: string,
  publicKeyB64: string,
  value: unknown,
  schema: z.ZodType<Reply>,
  options: Pick<RequestInit, 'keepalive'> = {}
): Promise<Reply | WebLoginFailure> {
  const publicKey = decodeCanonicalBase64Bytes(publicKeyB64)
  if (publicKey === null) {
    return { failed: 'unreachable' }
  }
  const own = nacl.box.keyPair.fromSecretKey(randomSecureBytes(nacl.box.secretKeyLength))
  const shared = nacl.box.before(publicKey, own.secretKey)
  const nonce = randomSecureBytes(nacl.box.nonceLength)
  const box = nacl.box.after(new TextEncoder().encode(JSON.stringify(value)), nonce, shared)
  try {
    const reply = await fetch(path, {
      ...options,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: encodeBase64Bytes(own.publicKey),
        nonce: encodeBase64Bytes(nonce),
        box: encodeBase64Bytes(box)
      })
    })
    const body = SealedReply.parse(await reply.json())
    if (!reply.ok) {
      return { failed: body.error ?? 'unreachable' }
    }
    const opened = nacl.box.open.after(
      decodeCanonicalBase64Bytes(body.box) ?? new Uint8Array(),
      decodeCanonicalBase64Bytes(body.nonce) ?? new Uint8Array(nacl.box.nonceLength),
      shared
    )
    return opened
      ? schema.parse(JSON.parse(new TextDecoder().decode(opened)))
      : { failed: 'unreachable' }
  } catch {
    return { failed: 'unreachable' }
  }
}

export function signIn(
  publicKeyB64: string,
  request: WebLoginSignInRequest
): Promise<WebLoginGrant | WebLoginFailure> {
  return sendSealed(WEB_LOGIN_SIGN_IN_PATH, publicKeyB64, request, GrantReply)
}

/** `home` is this browser's pairing with the PC that serves the page; its key proves who asks. */
export function linkComputer(
  home: PairingOffer,
  computer: string
): Promise<WebLoginGrant | WebLoginFailure> {
  return sendSealed(
    WEB_LOGIN_LINK_COMPUTER_PATH,
    home.publicKeyB64,
    {
      deviceToken: home.deviceToken,
      computer
    },
    GrantReply
  )
}

export function savePush(
  home: PairingOffer,
  subscription: WebPushSubscriptionInput | null
): Promise<{ ok: true } | WebLoginFailure> {
  return sendSealed(
    WEB_LOGIN_PUSH_PATH,
    home.publicKeyB64,
    {
      deviceToken: home.deviceToken,
      subscription
    },
    DoneReply
  )
}

export function saveAlertChoices(
  home: PairingOffer,
  alerts: WebAlertChoices
): Promise<{ ok: true } | WebLoginFailure> {
  return sendSealed(
    WEB_LOGIN_ALERTS_PATH,
    home.publicKeyB64,
    { deviceToken: home.deviceToken, alerts },
    DoneReply
  )
}

export async function sendTestPush(home: PairingOffer): Promise<WebPushTestResult> {
  const reply = await sendSealed(
    WEB_LOGIN_PUSH_TEST_PATH,
    home.publicKeyB64,
    { deviceToken: home.deviceToken },
    PushTestReply
  )
  return 'failed' in reply ? 'failed' : reply.result
}

/** `paneKey` names the chat on this screen; the PC keeps alerts about it back for a short while. */
let lastViewingSentAt = 0

export async function tellViewing(home: PairingOffer, paneKey: string | null): Promise<void> {
  // Later words can overtake earlier ones on the way, so each is stamped in order.
  lastViewingSentAt = Math.max(Date.now(), lastViewingSentAt + 1)
  // The last word is often sent as the app leaves the screen, which would cancel a plain request.
  await sendSealed(
    WEB_LOGIN_VIEWING_PATH,
    home.publicKeyB64,
    { deviceToken: home.deviceToken, paneKey, sentAt: lastViewingSentAt },
    DoneReply,
    { keepalive: true }
  )
}

export function signOut(home: PairingOffer): Promise<{ ok: true } | WebLoginFailure> {
  return sendSealed(
    WEB_LOGIN_SIGN_OUT_PATH,
    home.publicKeyB64,
    { deviceToken: home.deviceToken },
    DoneReply
  )
}

export function computerSocketPath(computer: string): string {
  return WEB_LOGIN_COMPUTER_SOCKET_PREFIX + computer
}

/** What the PC lists this browser as, so its owner can tell their devices apart. */
export function describeThisDevice(): string {
  const { userAgent, maxTouchPoints } = navigator
  const device = userAgent.includes('iPhone')
    ? 'iPhone'
    : userAgent.includes('iPad') || (userAgent.includes('Macintosh') && maxTouchPoints > 1)
      ? 'iPad'
      : (/Android|Windows|Macintosh|Linux/.exec(userAgent)?.[0].replace('Macintosh', 'Mac') ??
        'Web')
  const place = window.matchMedia('(display-mode: standalone)').matches
    ? 'OrcaVIP'
    : (/Edg|Firefox|FxiOS|CriOS|Chrome|Safari/
        .exec(userAgent)?.[0]
        .replace('Edg', 'Edge')
        .replace('FxiOS', 'Firefox')
        .replace('CriOS', 'Chrome') ?? 'Web')
  return `${device} · ${place}`
}
