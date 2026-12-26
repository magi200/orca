import {
  PairingOfferSchema,
  type PairingOffer
} from '../../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { parsePairingCode } from '../../pairing/pairing'
import { latchHostToE2EEV2 } from '../../transport/encryption/e2ee-v2-host-latch'
import {
  BROWSER_SHELL_PAIRING_HASH_PARAM as PAIRING_HASH_PARAM,
  BROWSER_SHELL_PAIRING_STORAGE_KEY as PAIRING_STORAGE_KEY
} from './browser-shell-presence'

// One host per document; the page's routes name it in the address bar.
export const BROWSER_HOST_ID = 'web'

/** Dials the computer that served this page, whatever address the code names: a wss page may not open
 *  ws, and one code then works at home and through an HTTPS proxy. The pinned key still proves who answers. */
function browserShellEndpoint(): string {
  return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`
}

function dialedHere(offer: PairingOffer): PairingOffer {
  // The computer that serves this page always speaks v2, and the page cannot persist the app's latch.
  latchHostToE2EEV2(offer.publicKeyB64)
  return { ...offer, endpoint: browserShellEndpoint() }
}

/** The code in `#pairing=, erased from the address bar and history once read. */
export function takeBrowserShellLinkCode(): string | null {
  const code = new URLSearchParams(window.location.hash.slice(1)).get(PAIRING_HASH_PARAM)
  if (code !== null) {
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }
  return code
}

/** A pasted web link, app link or bare code. Null for a damaged, expired or desktop-scoped one. */
export function parseBrowserShellCode(input: string): PairingOffer | null {
  const text = input.trim()
  const linked = /^https?:\/\/[^#]*#(.*)$/i.exec(text)?.[1]
  const code = linked ? new URLSearchParams(linked).get(PAIRING_HASH_PARAM) : text
  const offer = code ? parsePairingCode(code) : null
  if (offer === null || offer.scope === 'runtime') {
    return null
  }
  // A browser dials directly, so a Relay invite in the code goes unused.
  const { relay: _relay, ...direct } = offer
  return dialedHere(direct)
}

export function writeBrowserShellPairing(offer: PairingOffer): void {
  try {
    localStorage.setItem(PAIRING_STORAGE_KEY, JSON.stringify(offer))
  } catch {
    // Private windows refuse storage; the pairing still works for this visit.
  }
}

export function clearBrowserShellPairing(): void {
  try {
    localStorage.removeItem(PAIRING_STORAGE_KEY)
  } catch {
    // Nothing was stored.
  }
}

export function readBrowserShellPairing(): PairingOffer | null {
  try {
    const raw = localStorage.getItem(PAIRING_STORAGE_KEY)
    const parsed = raw === null ? null : PairingOfferSchema.safeParse(JSON.parse(raw))
    return parsed?.success ? dialedHere(parsed.data) : null
  } catch {
    return null
  }
}
