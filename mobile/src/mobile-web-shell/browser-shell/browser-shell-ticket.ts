import type { PairingOffer } from '../../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { exchangePairingTicket } from '../../pairing/pairing-ticket-exchange'
import { connect } from '../../transport/rpc/direct-rpc-connect'
import { readProbedHostStatus } from '../../transport/connection/host-status-probe-operations'

const EXCHANGE_TIMEOUT_MS = 15_000

export type BrowserShellTicketResult =
  | { offer: PairingOffer }
  | { failed: 'refused' | 'unreachable' }

/**
 * Proves the code against the computer, then swaps it for a token made in this browser, as the app
 * does after a scan, so the copied link stops working once this browser has signed in.
 */
export async function exchangeBrowserShellTicket(
  offer: PairingOffer,
  hostId: string
): Promise<BrowserShellTicketResult> {
  const client = connect(offer.endpoint, offer.deviceToken, offer.publicKeyB64, { hostId })
  let timer: ReturnType<typeof setTimeout> | undefined
  const failed = new Promise<BrowserShellTicketResult>((resolve) => {
    timer = setTimeout(() => resolve({ failed: 'unreachable' }), EXCHANGE_TIMEOUT_MS)
    client.onStateChange((state) => {
      if (state === 'auth-failed') {
        resolve({ failed: 'refused' })
      }
    })
  })
  const exchanged = async (): Promise<BrowserShellTicketResult> => {
    const status = readProbedHostStatus(await client.sendRequest('status.get'))?.status ?? null
    const deviceToken = await exchangePairingTicket({
      client,
      status,
      ticket: offer.deviceToken,
      log: (level, message) => console.warn('[browser-shell]', level, message)
    })
    // The app keeps the scanned code here; a link stays in history and clipboards, so it must not become the key.
    return deviceToken === offer.deviceToken
      ? { failed: 'refused' }
      : { offer: { ...offer, deviceToken } }
  }
  try {
    return await Promise.race([exchanged(), failed])
  } catch {
    return { failed: client.getState() === 'auth-failed' ? 'refused' : 'unreachable' }
  } finally {
    clearTimeout(timer)
    client.close()
  }
}
