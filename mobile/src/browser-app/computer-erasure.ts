import {
  computerOfBrowserHost,
  clearBrowserShellPairing
} from '../mobile-web-shell/browser-shell/browser-shell-pairing'
import {
  eraseBrowserShellDeviceRowsOf,
  keepBrowserShellDeviceRowsOf
} from '../mobile-web-shell/browser-shell/browser-shell-device-store'
import { browserStorage } from './stand-ins/async-storage'

/** The computers shown here at least once; a removed one stays in it, so it is not listed anew. */
export const LISTED_KEY = 'browser-app:listed-computers'

// Sent chat text of every computer in one list, with nothing to tell whose is whose.
const SHARED_HISTORY_KEY = 'orca:terminal-input-history'

/** Erases another computer's key and everything saved from it. `unticked`: its owner took it away, so what
 *  the other computers cached goes too, as that can repeat its bots and chats. */
export async function eraseComputer(hostId: string, unticked: boolean): Promise<void> {
  const computer = computerOfBrowserHost(hostId)
  if (computer !== null) {
    clearBrowserShellPairing(computer)
    browserStorage.eraseNaming(computer, LISTED_KEY)
  }
  if (unticked) {
    browserStorage.write(SHARED_HISTORY_KEY, null)
  }
  await eraseBrowserShellDeviceRowsOf(hostId, computer, unticked)
}

/** On the list again, so its screens may save again. */
export const keepComputer = keepBrowserShellDeviceRowsOf
