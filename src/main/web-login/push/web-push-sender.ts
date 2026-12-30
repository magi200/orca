import type { WebPushMessage } from '../../../shared/web-login/web-login-contract'
import { mainSessionFetch } from '../../network/main-session-fetch'
import type { WebLoginPushSubscription } from '../web-login-store'
import { encryptWebPush, vapidAuthorization, type VapidKeys } from './web-push-encryption'

const TTL_SECONDS = 4 * 60 * 60
const TIMEOUT_MS = 15_000
const MAX_PAYLOAD_BYTES = 3_000

// The browser names the address this PC calls, so only the browsers' own push services count.
const PUSH_SERVICES = [
  /^web\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[\w-]+\.notify\.windows\.com$/
]

export function isPushServiceEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint)
    return (
      url.protocol === 'https:' &&
      url.port === '' &&
      url.username === '' &&
      PUSH_SERVICES.some((service) => service.test(url.hostname))
    )
  } catch {
    return false
  }
}

export type WebPushOutcome = 'sent' | 'gone' | 'failed'

export async function sendWebPush(
  args: {
    subscription: WebLoginPushSubscription
    message: WebPushMessage
    vapid: VapidKeys
    /** The site's own address: push services want a contact, and an email would be personal. */
    subject: string
    topic: string
  },
  fetchImpl: typeof mainSessionFetch = mainSessionFetch
): Promise<WebPushOutcome> {
  const { subscription, message, vapid, subject, topic } = args
  let payload = Buffer.from(JSON.stringify(message))
  if (payload.length > MAX_PAYLOAD_BYTES) {
    payload = Buffer.from(JSON.stringify({ ...message, target: {} }))
  }
  const response = await fetchImpl(subscription.endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      Authorization: vapidAuthorization(subscription.endpoint, subject, vapid),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(TTL_SECONDS),
      Urgency: 'high',
      // A newer alert for the same chat replaces one the phone has not received yet.
      Topic: topic
    },
    body: new Uint8Array(encryptWebPush(payload, subscription))
  })
  await response.body?.cancel()
  if (response.status === 404 || response.status === 410) {
    return 'gone'
  }
  return response.ok ? 'sent' : 'failed'
}
