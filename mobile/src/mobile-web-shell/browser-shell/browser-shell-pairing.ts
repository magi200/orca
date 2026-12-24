import {
  PAIRING_OFFER_VERSION,
  PairingOfferSchema,
  type PairingOffer
} from '../../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { parsePairingCode } from '../../pairing/pairing'
import type { WebLoginGrant } from '../../../../src/shared/web-login/web-login-contract'
import { latchHostToE2EEV2 } from '../../transport/encryption/e2ee-v2-host-latch'
import {
  BROWSER_SHELL_PAIRING_HASH_PARAM as PAIRING_HASH_PARAM,
  BROWSER_SHELL_PAIRING_STORAGE_KEY as PAIRING_STORAGE_KEY
} from './browser-shell-presence'
import { computerSocketPath } from './browser-shell-web-login'

// One host per document; the page's routes name it in the address bar. `web` is the computer that
// serves the page, `web-<id>` another one reached through it after a web sign-in.
const BROWSER_HOST_ID = 'web'

export function browserHostIdOf(computer: string | null): string {
  return computer === null ? BROWSER_HOST_ID : `${BROWSER_HOST_ID}-${computer}`
}

/** The other computer this document shows; null for the one that serves it. */
export function documentComputer(): string | null {
  return /^\/h\/web-([\w-]+)/.exec(window.location.pathname)?.[1] ?? null
}

export function documentHostId(): string {
  return browserHostIdOf(documentComputer())
}

function storageKey(computer: string | null): string {
  return computer === null ? PAIRING_STORAGE_KEY : `${PAIRING_STORAGE_KEY}.${computer}`
}

/** Dials the computer that served this page, whatever address the code names: a wss page may not open
 *  ws, and one code then works at home and through an HTTPS proxy. The pinned key still proves who answers. */
function browserShellEndpoint(computer: string | null): string {
  const origin = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`
  return computer === null ? origin : origin + computerSocketPath(computer)
}

function dialedHere(offer: PairingOffer, computer: string | null = null): PairingOffer {
  // The computer that serves this page always speaks v2, and the page cannot persist the app's latch.
  latchHostToE2EEV2(offer.publicKeyB64)
  return { ...offer, endpoint: browserShellEndpoint(computer) }
}

/** What a web sign-in hands this browser, in the shape a scanned code has. */
export function offerFromGrant(grant: WebLoginGrant, computer: string | null): PairingOffer {
  const offer = PairingOfferSchema.parse({
    v: PAIRING_OFFER_VERSION,
    endpoint: browserShellEndpoint(computer),
    ...grant,
    scope: 'mobile'
  })
  return dialedHere(offer, computer)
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

export function writeBrowserShellPairing(
  offer: PairingOffer,
  computer: string | null = null
): void {
  try {
    localStorage.setItem(storageKey(computer), JSON.stringify(offer))
  } catch {
    // Private windows refuse storage; the pairing still works for this visit.
  }
}

export function clearBrowserShellPairing(computer: string | null = null): void {
  try {
    localStorage.removeItem(storageKey(computer))
  } catch {
    // Nothing was stored.
  }
}

/** Every computer's key, for a sign-out. */
export function clearAllBrowserShellPairings(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key === PAIRING_STORAGE_KEY || key.startsWith(`${PAIRING_STORAGE_KEY}.`)) {
        localStorage.removeItem(key)
      }
    }
  } catch {
    // Nothing was stored.
  }
}

export function readBrowserShellPairing(computer: string | null = null): PairingOffer | null {
  try {
    const raw = localStorage.getItem(storageKey(computer))
    const parsed = raw === null ? null : PairingOfferSchema.safeParse(JSON.parse(raw))
    return parsed?.success ? dialedHere(parsed.data, computer) : null
  } catch {
    return null
  }
}
