import type { WebLoginPublicState } from '../../../../src/shared/web-login/web-login-contract'
import type { PairingOffer } from '../../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { eraseBrowserShellDeviceStore } from './browser-shell-device-store'
import {
  browserHostIdOf,
  clearAllBrowserShellPairings,
  clearBrowserShellPairing,
  documentComputer,
  offerFromGrant,
  readBrowserShellPairing,
  writeBrowserShellPairing
} from './browser-shell-pairing'
import { isIosSafariTab } from './browser-shell-pairing-flow'
import { openPanel } from './browser-shell-panel'
import {
  canPush,
  dropPushSubscription,
  onNotificationTap,
  refreshPush,
  turnPushOff,
  turnPushOn
} from './browser-shell-push'
import { exchangeBrowserShellTicket } from './browser-shell-ticket'
import {
  describeThisDevice,
  linkComputer,
  readWebLoginState,
  signIn,
  signOut
} from './browser-shell-web-login'
import { webLoginCopy } from './browser-shell-web-login-copy'
import {
  showAddToHomePanel,
  showChoicePanel,
  showComputersPanel,
  showSignInPanel,
  signInProblem
} from './browser-shell-web-login-panels'

type Session = NonNullable<WebLoginPublicState['session']>
const SESSION_CHECK_INTERVAL_MS = 10_000

const openComputer = (computer: string | null) =>
  window.location.assign(
    computer === null ? '/mobile-web' : `/h/${encodeURIComponent(browserHostIdOf(computer))}`
  )

async function readStateUntilReached(): Promise<WebLoginPublicState | null> {
  for (;;) {
    try {
      return await readWebLoginState()
    } catch {
      await new Promise<void>((resolve) => {
        showChoicePanel(webLoginCopy('unreachable'), [
          { label: webLoginCopy('retry'), press: resolve }
        ])
      })
    }
  }
}

/** Swaps the PC's one-time grant for a key made in this browser, as a scanned code is. */
async function keepGrant(
  grant: { deviceToken: string; publicKeyB64: string },
  computer: string | null
): Promise<PairingOffer | null> {
  const result = await exchangeBrowserShellTicket(
    offerFromGrant(grant, computer),
    browserHostIdOf(computer)
  )
  if ('failed' in result) {
    return null
  }
  writeBrowserShellPairing(result.offer, computer)
  return result.offer
}

function askToSignIn(publicKeyB64: string, notice?: string): Promise<PairingOffer> {
  return new Promise((resolve) => {
    const ask = () =>
      showSignInPanel(async (fields) => {
        const grant = await signIn(publicKeyB64, { ...fields, deviceName: describeThisDevice() })
        if ('failed' in grant) {
          return signInProblem(grant.failed)
        }
        // Keys of an earlier sign-in ended with it.
        clearAllBrowserShellPairings()
        const home = await keepGrant(grant, null)
        if (home === null) {
          return webLoginCopy('unreachable')
        }
        resolve(home)
        return null
      }, notice)
    if (isIosSafariTab() && notice === undefined) {
      showAddToHomePanel(ask)
    } else {
      ask()
    }
  })
}

async function reachComputer(
  home: PairingOffer,
  computer: Session['computers'][number]
): Promise<PairingOffer> {
  for (;;) {
    const waiting = openPanel(webLoginCopy('connecting', computer.name))
    const grant = await linkComputer(home, computer.id)
    const offer = 'failed' in grant ? null : await keepGrant(grant, computer.id)
    waiting.close()
    if (offer !== null) {
      return offer
    }
    await new Promise<void>((resolve) => {
      showChoicePanel(webLoginCopy('computerOff', computer.name), [
        { label: webLoginCopy('retry'), press: resolve },
        { label: webLoginCopy('otherComputer'), press: () => openComputer(null) }
      ])
    })
  }
}

export type WebLoginVisit = {
  offer: PairingOffer
  computerName: string
  showComputers: () => void
  /** The PC on screen refused this browser's key. */
  onRefused: () => void
  /** Call when the connection drops: a sign-out on the PC looks just like a lost network. */
  onDisconnected: () => void
  followNotifications: (open: (href: string) => void) => void
}

/** Null when this address has no sign-in. Otherwise settles once this browser may use the PC it names. */
export async function enterThroughWebLogin(
  eraseStorage: () => void
): Promise<WebLoginVisit | null> {
  let state = await readStateUntilReached()
  if (state === null) {
    return null
  }
  let home = readBrowserShellPairing()
  while (state.session === null || home === null || home.publicKeyB64 !== state.publicKeyB64) {
    home = await askToSignIn(state.publicKeyB64)
    state = await readStateUntilReached()
    if (state === null) {
      return null
    }
  }
  const { session } = state
  const signedInHome = home
  const computerId = documentComputer()
  const computer = session.computers.find((entry) => entry.id === computerId) ?? null
  if (computerId !== null && computer === null) {
    // No longer offered by the PC's owner.
    clearBrowserShellPairing(computerId)
    openComputer(null)
    return new Promise(() => {})
  }
  const offer =
    computer === null
      ? home
      : (readBrowserShellPairing(computer.id) ?? (await reachComputer(home, computer)))

  const forgetEverything = async () => {
    await dropPushSubscription().catch(() => undefined)
    clearAllBrowserShellPairings()
    eraseStorage()
    eraseBrowserShellDeviceStore()
  }
  let lastCheck = 0
  let ended = false
  const checkSession = async () => {
    if (ended || Date.now() - lastCheck < SESSION_CHECK_INTERVAL_MS) {
      return
    }
    lastCheck = Date.now()
    const current = await readWebLoginState().catch(() => null)
    if (current === null || current.session !== null || ended) {
      return
    }
    ended = true
    await forgetEverything()
    void askToSignIn(current.publicKeyB64, webLoginCopy('signedOut')).then(() =>
      window.location.reload()
    )
  }
  return {
    offer,
    computerName: computer?.name ?? session.computerName,
    showComputers: () =>
      showComputersPanel({
        session,
        current: computerId,
        open: openComputer,
        pushAvailable: canPush(),
        turnPushOn: () => turnPushOn(signedInHome, session),
        turnPushOff: () => turnPushOff(signedInHome),
        signOut: async () => {
          const result = await signOut(signedInHome)
          if ('failed' in result && result.failed !== 'signed-out') {
            return false
          }
          ended = true
          await forgetEverything()
          window.location.assign('/mobile-web')
          return true
        }
      }),
    onRefused: () => {
      if (computer === null) {
        lastCheck = 0
        void checkSession()
        return
      }
      showChoicePanel(webLoginCopy('computerRemoved', computer.name), [
        { label: webLoginCopy('otherComputer'), press: () => openComputer(null) },
        {
          label: webLoginCopy('connectAgain'),
          press: () => {
            clearBrowserShellPairing(computer.id)
            window.location.reload()
          }
        }
      ])
    },
    onDisconnected: () => void checkSession(),
    followNotifications: (open) => {
      onNotificationTap(open)
      refreshPush(signedInHome, session)
    }
  }
}
