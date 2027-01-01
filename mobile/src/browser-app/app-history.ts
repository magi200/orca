import { createBrowserHistoryAdapter as createRouterHistory } from 'expo-router/build/global-state/browserHistoryAdapter'
import type { BrowserHistoryAdapter } from 'expo-router/build/global-state/browserHistory.types'
import { addressOf, hrefOfAddress } from './launch-address'

/** From the Home Screen an iPhone has no browser buttons, only its own edge swipe over real history
 *  entries. Leaving none lets the app draw that swipe itself, as the iOS app does. */
export function ownsBackGesture(): boolean {
  const ios =
    /iP(?:hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  return ios && window.matchMedia('(display-mode: standalone)').matches
}

let browserSlidAt = Number.NEGATIVE_INFINITY

/** Safari slides the page itself for its own swipe; a second slide on top would play it twice. */
export function browserDrewThisBack(): boolean {
  return performance.now() - browserSlidAt < 400
}

/** expo-router's own history, with addresses the server can answer. */
export function createBrowserHistoryAdapter(): BrowserHistoryAdapter {
  const router = createRouterHistory()
  const singleEntry = ownsBackGesture()
  const entries: { entryId: string; path: string }[] = []
  let at = -1
  window.addEventListener('popstate', (event) => {
    if ('hasUAVisualTransition' in event && event.hasUAVisualTransition === true) {
      browserSlidAt = performance.now()
    }
  })
  return {
    ...router,
    apply: (command) => {
      if (command.op === 'replace-location') {
        router.apply(command)
        return
      }
      if (!singleEntry) {
        router.apply(command.op === 'go' ? command : { ...command, path: addressOf(command.path) })
        return
      }
      if (command.op === 'go') {
        at = Math.min(Math.max(at + command.delta, 0), entries.length - 1)
      } else {
        at = command.op === 'push' ? at + 1 : Math.max(at, 0)
        entries.splice(at, entries.length, { entryId: command.entryId, path: command.path })
      }
      const entry = entries[at]
      if (entry) {
        router.apply({
          type: 'browser-history',
          op: 'replace',
          entryId: entry.entryId,
          path: addressOf(entry.path)
        })
      }
    },
    listen: (listener) =>
      router.listen((change) => listener({ ...change, path: hrefOfAddress(change.path) }))
  }
}
