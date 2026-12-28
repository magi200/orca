import type { PairingOffer } from '../../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { browserShellCopy } from './browser-shell-copy'
import {
  browserHostIdOf,
  parseBrowserShellCode,
  readBrowserShellPairing,
  takeBrowserShellLinkCode,
  writeBrowserShellPairing
} from './browser-shell-pairing'
import { showInstallPanel, showPairPanel } from './browser-shell-panel'
import { exchangeBrowserShellTicket } from './browser-shell-ticket'

/** Null once `link` has paired this browser, else what to tell the person. */
export async function pairWithLink(
  link: string,
  paired: (offer: PairingOffer) => void
): Promise<string | null> {
  const offer = parseBrowserShellCode(link)
  if (offer === null) {
    return browserShellCopy('linkInvalid')
  }
  const result = await exchangeBrowserShellTicket(offer, browserHostIdOf(null))
  if ('failed' in result) {
    return browserShellCopy(result.failed === 'refused' ? 'linkInvalid' : 'linkFailed')
  }
  writeBrowserShellPairing(result.offer)
  paired(result.offer)
  return null
}

// iPadOS calls itself a Mac, so touch points tell it apart.
export function isIosSafariTab(): boolean {
  const ios =
    /iP(?:hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  return ios && !window.matchMedia('(display-mode: standalone)').matches
}

/** Settles once this browser holds a pairing: the kept one, the one in the link, or one pasted now. */
export function obtainPairing(): Promise<PairingOffer> {
  const code = takeBrowserShellLinkCode()
  const stored = readBrowserShellPairing()
  if (code === null && stored !== null) {
    return Promise.resolve(stored)
  }
  return new Promise((resolve) => {
    const ask = (notice?: string) => showPairPanel((link) => pairWithLink(link, resolve), notice)
    if (code === null) {
      ask()
      return
    }
    const useLink = () => {
      void pairWithLink(code, resolve).then((problem) => {
        if (problem !== null) {
          ask(problem)
        }
      })
    }
    if (isIosSafariTab()) {
      showInstallPanel(code, useLink)
    } else {
      useLink()
    }
  })
}
