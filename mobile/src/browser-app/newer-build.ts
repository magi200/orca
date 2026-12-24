import { MOBILE_WEB_BROWSER_MANIFEST_PATH } from '../../../src/shared/mobile-web-bundle/mobile-web-browser-path'
import { browserShellCopy } from '../mobile-web-shell/browser-shell/browser-shell-copy'
import { showStoppedPanel } from '../mobile-web-shell/browser-shell/browser-shell-panel'
import { MobileWebBundleManifestReadSchema } from '../transport/web-bundle/mobile-web-bundle-reply-schemas'

const LEFT_ALONE_MS = 60_000

async function readBuildId(): Promise<string> {
  const reply = await fetch(MOBILE_WEB_BROWSER_MANIFEST_PATH, { cache: 'no-cache' })
  return MobileWebBundleManifestReadSchema.parse(await reply.json()).buildId
}

let running: Promise<string | null> = Promise.resolve(null)

async function newerBuildIsOut(): Promise<boolean> {
  const mine = await running
  const current = await readBuildId().catch(() => null)
  running = Promise.resolve(mine ?? current)
  return mine !== null && current !== null && current !== mine
}

// Drafts are kept as they are typed; only a field in use or an open sheet would be lost.
const busy = () =>
  document.activeElement?.matches('input,textarea,[contenteditable]') === true ||
  document.querySelector('[aria-modal="true"]') !== null

/** A Home Screen app has no reload button, so an updated computer's new version swaps itself in when
 *  the app comes back after a while. */
export function startFollowingNewBuilds(): void {
  running = readBuildId().catch(() => null)
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
    } else if (hiddenAt > 0 && Date.now() - hiddenAt > LEFT_ALONE_MS && !busy()) {
      void newerBuildIsOut().then((newer) => {
        if (newer && !busy()) {
          window.location.reload()
        }
      })
    }
  })
}

/** Screens of a replaced build are gone from the computer; its new page works. */
export async function reloadOrShowStopped(): Promise<void> {
  if (await newerBuildIsOut()) {
    window.location.reload()
    return
  }
  showStoppedPanel(browserShellCopy('startFailed'))
}
