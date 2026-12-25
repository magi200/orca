import {
  MOBILE_WEB_BROWSER_MANIFEST_PATH,
  MOBILE_WEB_BUILD_META
} from '../../../src/shared/mobile-web-bundle/mobile-web-browser-path'
import { prepareDraftReload } from '../drafts/durable-draft-rows'
import { hasPendingInactiveWork } from '../mobile-web-shell/bridge/page-lifecycle/bridge-app-inactive'
import { createPageSwapSafety } from '../mobile-web-shell/bridge/page-lifecycle/page-swap-safety'
import { browserShellCopy } from '../mobile-web-shell/browser-shell/browser-shell-copy'
import { showStoppedPanel } from '../mobile-web-shell/browser-shell/browser-shell-panel'
import { MobileWebBundleManifestReadSchema } from '../transport/web-bundle/mobile-web-bundle-reply-schemas'
import { pagesLeave, pagesMayReload } from './in-process-page'
import { attachmentsAreSaved, textsAreSaved } from './saved-work'
import { pickedOnThisScreen, sentRequestsSettle, uploadOrDictationRuns } from './work-under-way'

const LEFT_ALONE_MS = 60_000
const SAVE_MS = 4_000
const READ_MS = 10_000
const RELOADED_TO_KEY = 'orca.mobileWeb.reloadedTo'

const within = <Value>(ms: number, work: Promise<Value>, late: Value): Promise<Value> =>
  Promise.race([work, new Promise<Value>((resolve) => setTimeout(() => resolve(late), ms))])

async function readBuildId(): Promise<string | null> {
  try {
    const reply = await fetch(MOBILE_WEB_BROWSER_MANIFEST_PATH, {
      cache: 'no-cache',
      signal: AbortSignal.timeout(READ_MS)
    })
    return MobileWebBundleManifestReadSchema.parse(await reply.json()).buildId
  } catch {
    return null
  }
}

const running = document.querySelector<HTMLMetaElement>(
  `meta[name="${MOBILE_WEB_BUILD_META}"]`
)?.content
const typing = createPageSwapSafety(document)

let newer: string | null = null
let dismissed: string | null = null
const listeners = new Set<() => void>()

/** The newer build the notice offers; null while there is none or the person put it off. */
export const newBuildOffer = {
  read: () => (newer === dismissed ? null : newer),
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  putOff: () => {
    dismissed = newer
    announce()
  }
}

function announce(): void {
  for (const listener of listeners) {
    listener()
  }
}

/** Asks the computer which build it serves. True while it is not the one open here. */
async function look(): Promise<boolean> {
  const served = await readBuildId()
  if (served === null || running === undefined) {
    return newer !== null
  }
  newer = served === running ? null : served
  return newer !== null
}

/** Reloads without being asked, once per build; false where that was done and the old page came back. */
function reloadByItself(): boolean {
  try {
    if (newer === null || sessionStorage.getItem(RELOADED_TO_KEY) === newer) {
      return false
    }
    sessionStorage.setItem(RELOADED_TO_KEY, newer)
  } catch {
    // With no way to remember it, a reload could repeat forever.
    return false
  }
  window.location.reload()
  return true
}

const nothingToLose = () =>
  typing.answer(hasPendingInactiveWork(), null) &&
  !uploadOrDictationRuns() &&
  !pickedOnThisScreen() &&
  attachmentsAreSaved()

async function finishReload(mode: 'automatic' | 'button' | 'anyway'): Promise<LoadNewBuildAnswer> {
  const page = document.body
  if (page.inert) {
    return 'busy'
  }
  let navigating = false
  try {
    page.inert = true
    const verified = await within(SAVE_MS, prepareDraftReload(), () => false)
    if (mode !== 'anyway') {
      if (uploadOrDictationRuns()) {
        return 'busy'
      }
      if (
        !verified() ||
        pickedOnThisScreen() ||
        !attachmentsAreSaved() ||
        !textsAreSaved(typing.drafts())
      ) {
        return 'unsaved'
      }
    }
    if (mode === 'automatic') {
      navigating = nothingToLose() && reloadByItself()
    } else {
      window.location.reload()
      navigating = true
    }
    return navigating ? 'loading' : 'unsaved'
  } catch {
    return 'unsaved'
  } finally {
    // Keep the old editor locked until navigation commits, with an escape if the browser cancels it.
    const unlock = () => {
      page.inert = false
    }
    if (navigating) {
      window.addEventListener('pageshow', unlock, { once: true })
      setTimeout(unlock, READ_MS)
    } else {
      unlock()
    }
  }
}

async function reloadIfSafe(): Promise<void> {
  if (nothingToLose()) {
    await finishReload('automatic')
  }
}

/** After a connection comes back: tells of a newer build, and leaves loading it to the person. */
export async function lookForNewBuild(): Promise<void> {
  await look()
  announce()
}

/** A Home Screen app has no reload button, so an updated computer's new version swaps itself in as the
 *  app opens or comes back, when nothing would be lost, and is offered otherwise. */
export function startFollowingNewBuilds(): void {
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      pagesLeave()
      return
    }
    const leftAlone = hiddenAt > 0 && Date.now() - hiddenAt > LEFT_ALONE_MS
    void look().then(async (out) => {
      if (out && leftAlone && (await pagesMayReload())) {
        await reloadIfSafe()
      }
      dismissed = null
      announce()
    })
  })
  void look().then(async (out) => {
    if (out) {
      await reloadIfSafe()
    }
    announce()
  })
}

/** Loads the new build after a computer finished its update, or offers it where something is under way. */
export async function loadNewBuildIfSafe(): Promise<void> {
  if ((await look()) && nothingToLose()) {
    await sentRequestsSettle(SAVE_MS)
    await reloadIfSafe()
  }
  announce()
}

export type LoadNewBuildAnswer = 'loading' | 'busy' | 'unsaved' | 'unreachable'

/** The notice's button. `anyway`: the person accepted that what is not saved is lost. */
export async function loadNewBuild(anyway: boolean): Promise<LoadNewBuildAnswer> {
  if (!anyway && uploadOrDictationRuns()) {
    return 'busy'
  }
  await sentRequestsSettle(SAVE_MS)
  // Reloading while the computer is away would leave the app on the browser's error page.
  if ((await readBuildId()) === null) {
    return 'unreachable'
  }
  return finishReload(anyway ? 'anyway' : 'button')
}

/** Screens of a replaced build are gone from the computer; its new page works. */
export async function reloadOrShowStopped(): Promise<void> {
  if ((await look()) && (await finishReload('automatic')) === 'loading') {
    return
  }
  showStoppedPanel(browserShellCopy('startFailed'))
}
