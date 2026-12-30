import {
  WEB_LOGIN_SERVICE_WORKER_PATH,
  type WebLoginPublicState
} from '../../../src/shared/web-login/web-login-contract'
import type { PairingOffer } from '../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import {
  browserHostIdOf,
  clearAllBrowserShellPairings,
  clearBrowserShellPairing,
  offerFromGrant,
  readBrowserShellPairing,
  writeBrowserShellPairing
} from '../mobile-web-shell/browser-shell/browser-shell-pairing'
import {
  isIosSafariTab,
  obtainPairing
} from '../mobile-web-shell/browser-shell/browser-shell-pairing-flow'
import { dropPushSubscription } from '../mobile-web-shell/browser-shell/browser-shell-push'
import { eraseBrowserShellDeviceStore } from '../mobile-web-shell/browser-shell/browser-shell-device-store'
import { exchangeBrowserShellTicket } from '../mobile-web-shell/browser-shell/browser-shell-ticket'
import {
  describeThisDevice,
  linkComputer,
  readWebLoginState,
  signIn,
  signOut
} from '../mobile-web-shell/browser-shell/browser-shell-web-login'
import { webLoginCopy } from '../mobile-web-shell/browser-shell/browser-shell-web-login-copy'
import {
  showAddToHomePanel,
  showChoicePanel,
  showSignInPanel,
  signInProblem
} from '../mobile-web-shell/browser-shell/browser-shell-web-login-panels'
import { browserStorage } from './stand-ins/async-storage'

export type LoginSession = NonNullable<WebLoginPublicState['session']>

/** `login` is null where the page was opened with a pairing link instead of a sign-in. */
export type AppSession = { home: PairingOffer; login: LoginSession | null }

const SESSION_CHECK_INTERVAL_MS = 10_000
let current: AppSession | null = null

export function appSession(): AppSession {
  if (current === null) {
    throw new Error('the web app started without a session')
  }
  return current
}

async function readStateUntilReached(): Promise<WebLoginPublicState | null> {
  for (;;) {
    try {
      return await readWebLoginState()
    } catch {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 3000)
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

/** Settles once this browser may use the computer that serves the page. */
export async function enterApp(): Promise<AppSession> {
  const state = await readStateUntilReached()
  if (state === null) {
    current = { home: await obtainPairing(), login: null }
    return current
  }
  void navigator.serviceWorker
    ?.register(WEB_LOGIN_SERVICE_WORKER_PATH, { scope: '/', updateViaCache: 'none' })
    .catch(() => {})
  let login = state.session
  let home = readBrowserShellPairing()
  if (login === null || home === null || home.publicKeyB64 !== state.publicKeyB64) {
    // It was signed out while closed, so this is the first chance to erase what it kept.
    await forgetEverything(false)
  } else {
    dropEndedKeys(login)
  }
  while (login === null || home === null || home.publicKeyB64 !== state.publicKeyB64) {
    home = await askToSignIn(state.publicKeyB64)
    login = (await readStateUntilReached())?.session ?? null
  }
  current = { home, login }
  return current
}

async function forgetEverything(final: boolean): Promise<void> {
  clearAllBrowserShellPairings()
  browserStorage.eraseAll(final)
  await eraseBrowserShellDeviceStore(final)
  await dropPushSubscription().catch(() => undefined)
}

/** Unticking a computer ends its key for good, also when it is ticked again before this browser looks. */
function dropEndedKeys(login: LoginSession): void {
  for (const { id, linked } of login.computers) {
    if (!linked) {
      clearBrowserShellPairing(id)
    }
  }
}

const sessionListeners = new Set<() => void>()

/** Called with each fresh answer about the sign-in. */
export function onSessionRead(listener: () => void): () => void {
  sessionListeners.add(listener)
  return () => {
    sessionListeners.delete(listener)
  }
}

let lastCheck = 0
let ended = false

/** Call when a connection drops or is refused: a sign-out on the PC looks just like a lost network. */
export async function checkSession(now = false): Promise<void> {
  if (
    current?.login == null ||
    ended ||
    (!now && Date.now() - lastCheck < SESSION_CHECK_INTERVAL_MS)
  ) {
    return
  }
  lastCheck = Date.now()
  const state = await readWebLoginState().catch(() => null)
  if (state === null || ended) {
    return
  }
  if (state.session !== null) {
    current = { ...current, login: state.session }
    dropEndedKeys(state.session)
    for (const listener of sessionListeners) {
      listener()
    }
    return
  }
  ended = true
  await forgetEverything(true)
  await askToSignIn(state.publicKeyB64, webLoginCopy('signedOut'))
  window.location.reload()
}

/** False when the PC could not be told, so this device is still signed in there. */
export async function signOutHere(): Promise<boolean> {
  const result = await signOut(appSession().home)
  if ('failed' in result && result.failed !== 'signed-out') {
    return false
  }
  ended = true
  await forgetEverything(true)
  window.location.assign('/mobile-web')
  return true
}

/** This browser's key for another of the PC's computers, asked for on first use; null while it is off. */
export async function reachComputer(computer: string, renew = false): Promise<PairingOffer | null> {
  if (renew) {
    clearBrowserShellPairing(computer)
  }
  const kept = readBrowserShellPairing(computer)
  if (kept !== null) {
    return kept
  }
  const grant = await linkComputer(appSession().home, computer)
  return 'failed' in grant ? null : keepGrant(grant, computer)
}
