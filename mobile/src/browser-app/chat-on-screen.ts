import { WEB_VIEWING_RENEWAL_MS } from '../../../src/shared/web-login/web-login-contract'
import { tellViewing } from '../mobile-web-shell/browser-shell/browser-shell-web-login'
import { appSession } from './app-session'

const shown: string[] = []
let told: string | null = null
let renewal: ReturnType<typeof setInterval> | null = null
let listening = false

/** Tells the PC which chat is on screen, so it sends this device no notification about it. */
function tell(): void {
  const paneKey = document.visibilityState === 'visible' ? (shown.at(-1) ?? null) : null
  const { home, login } = appSession()
  if (!login || (paneKey === null && told === null)) {
    return
  }
  told = paneKey
  void tellViewing(home, paneKey)
  if (renewal !== null) {
    clearInterval(renewal)
    renewal = null
  }
  if (paneKey !== null) {
    renewal = setInterval(() => void tellViewing(home, paneKey), WEB_VIEWING_RENEWAL_MS)
  }
}

/** Call while a chat's screen has the focus; the answer takes it back. */
export function showChat(paneKey: string): () => void {
  if (!listening) {
    listening = true
    document.addEventListener('visibilitychange', tell)
  }
  shown.push(paneKey)
  tell()
  return () => {
    shown.splice(shown.lastIndexOf(paneKey), 1)
    // Moving from one chat to the next is one change, not a gap.
    queueMicrotask(() => {
      if (told !== (shown.at(-1) ?? null)) {
        tell()
      }
    })
  }
}
