import {
  WEB_LOGIN_SERVICE_WORKER_PATH,
  type WebLoginPublicState,
  type WebPushTestResult,
  type WebPushTarget
} from '../../../../src/shared/web-login/web-login-contract'
import type { PairingOffer } from '../../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { decodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import { getNotificationNavigationTarget } from '../../notifications/navigation/notification-routing'
import { browserHostIdOf } from './browser-shell-pairing'
import { browserShellLanguage } from './browser-shell-copy'
import { savePush, sendTestPush } from './browser-shell-web-login'

const WANTED_KEY = 'orca.mobileWeb.pushWanted'
const OPEN_HASH_PARAM = 'open'
type Session = NonNullable<WebLoginPublicState['session']>
export type PushOutcome = 'on' | 'blocked' | 'failed'

export function canPush(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

function wantsPush(): boolean {
  try {
    return localStorage.getItem(WANTED_KEY) === '1'
  } catch {
    return false
  }
}

function setWanted(wanted: boolean): void {
  try {
    if (wanted) {
      localStorage.setItem(WANTED_KEY, '1')
    } else {
      localStorage.removeItem(WANTED_KEY)
    }
  } catch {
    // Without storage the subscription is only refreshed when it is turned on again.
  }
}

async function subscribe(home: PairingOffer, session: Session): Promise<boolean> {
  const registration = await navigator.serviceWorker.register(WEB_LOGIN_SERVICE_WORKER_PATH, {
    scope: '/',
    updateViaCache: 'none'
  })
  await navigator.serviceWorker.ready
  const base64 = session.vapidPublicKey.replace(/-/g, '+').replace(/_/g, '/')
  const key = new Uint8Array(
    decodeBase64Bytes(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
  )
  const existing = await registration.pushManager.getSubscription()
  const oldKey = existing?.options.applicationServerKey
  // A subscription is tied to the key it was made with; the PC makes a new one if its own is lost.
  if (existing && oldKey && !sameBytes(new Uint8Array(oldKey), key)) {
    await existing.unsubscribe()
  }
  const made = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key
  })
  const { endpoint, keys } = made.toJSON()
  if (!endpoint || !keys?.p256dh || !keys.auth) {
    return false
  }
  const saved = await savePush(home, {
    endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
    language: browserShellLanguage()
  })
  return 'ok' in saved
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index])
}

/** Call from a tap: iOS shows its question only then. */
export async function turnPushOn(home: PairingOffer, session: Session): Promise<PushOutcome> {
  try {
    if ((await Notification.requestPermission()) !== 'granted') {
      return 'blocked'
    }
    if (!(await subscribe(home, session))) {
      return 'failed'
    }
    setWanted(true)
    return 'on'
  } catch (error) {
    console.warn('[browser-shell] notifications could not be turned on', error)
    return 'failed'
  }
}

export async function dropPushSubscription(): Promise<void> {
  setWanted(false)
  if (canPush()) {
    const registration = await navigator.serviceWorker.getRegistration('/')
    const subscription = await registration?.pushManager.getSubscription()
    await subscription?.unsubscribe()
  }
}

export async function turnPushOff(home: PairingOffer): Promise<boolean> {
  const saved = await savePush(home, null)
  await dropPushSubscription().catch(() => undefined)
  return 'ok' in saved
}

/** Browsers replace or drop subscriptions on their own, so each start tells the PC the current one. */
export function refreshPush(home: PairingOffer, session: Session): void {
  if (canPush() && wantsPush() && Notification.permission === 'granted') {
    void subscribe(home, session).catch((error: unknown) => {
      console.warn('[browser-shell] notifications could not be refreshed', error)
    })
  }
}

/** One real push to this browser, after telling the PC its current subscription. */
export async function testPush(home: PairingOffer, session: Session): Promise<WebPushTestResult> {
  try {
    return (await subscribe(home, session)) ? await sendTestPush(home) : 'failed'
  } catch (error) {
    console.warn('[browser-shell] the test notification could not be sent', error)
    return 'failed'
  }
}

/** The page address of the chat a notification is about. */
export function notificationHref(target: WebPushTarget): string {
  const hostId = browserHostIdOf(target.computer ?? null)
  const route = getNotificationNavigationTarget({ ...target, hostId })?.sessionTarget
  if (!route) {
    return `/h/${encodeURIComponent(hostId)}`
  }
  const query = new URLSearchParams(route.params)
  const path = route.name.replace(/\[(\w+)\]/g, (_match, name: string) => {
    query.delete(name)
    return encodeURIComponent(route.params[name] ?? '')
  })
  const search = query.toString()
  return `/h/${path}${search ? `?${search}` : ''}`
}

function readTarget(value: unknown): WebPushTarget {
  const target: WebPushTarget = {}
  if (typeof value === 'object' && value !== null) {
    const fields = new Map<string, unknown>(Object.entries(value))
    for (const name of ['computer', 'worktreeId', 'paneKey', 'executionHost'] as const) {
      const field = fields.get(name)
      if (typeof field === 'string') {
        target[name] = field
      }
    }
  }
  return target
}

/** Where a tapped notification sent this new window, erased from the address once read. */
export function takeNotificationHref(): string | null {
  const raw = new URLSearchParams(window.location.hash.slice(1)).get(OPEN_HASH_PARAM)
  if (raw === null) {
    return null
  }
  history.replaceState(null, '', window.location.pathname + window.location.search)
  try {
    return notificationHref(readTarget(JSON.parse(raw)))
  } catch {
    return null
  }
}

/** A tap while the web app is open arrives as a message from the service worker. */
export function onNotificationTap(open: (href: string) => void): void {
  if (!canPush()) {
    return
  }
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent<unknown>) => {
    const { data } = event
    if (
      typeof data === 'object' &&
      data !== null &&
      'type' in data &&
      data.type === 'orca-open-notification' &&
      'target' in data
    ) {
      open(notificationHref(readTarget(data.target)))
    }
  })
  navigator.serviceWorker.startMessages()
}
