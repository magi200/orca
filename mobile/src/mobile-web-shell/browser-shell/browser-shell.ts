import { randomSecureBytes } from '../../platform/random-secure-bytes'
import { MOBILE_WEB_BROWSER_MANIFEST_PATH } from '../../../../src/shared/mobile-web-bundle/mobile-web-browser-path'
import { connect } from '../../transport/rpc/direct-rpc-connect'
import { readProbedHostStatus } from '../../transport/connection/host-status-probe-operations'
import type { HostStatusReply } from '../../transport/hosts/host-status-reply-schema'
import { MobileWebBundleManifestReadSchema } from '../../transport/web-bundle/mobile-web-bundle-reply-schemas'
import { encodeBase64Url } from '../../transport/encryption/mobile-session-id-encoding'
import { readDeviceUiLocaleTags, resolveUiLocaleFromTags } from '../../i18n/system-ui-locale'
import { createBridgeHost } from '../host-bridge/bridge-host'
import type { BridgeHost } from '../host-bridge/bridge-host-contract'
import { routeViewOf } from '../routing/page-route-policy'
import { BRIDGE_APP_INACTIVE_FRAME } from '../bridge/page-lifecycle/bridge-app-inactive'
import { BRIDGE_APP_RESUMED_FRAME } from '../bridge/page-lifecycle/bridge-app-resumed'
import type { OrcaBridgePageChannel } from '../bridge/page-lifecycle/orca-bridge-page-channel'
import type { BridgeInitRoute } from '../bridge/protocol/bridge-init-route'
import { browserShellCopy } from './browser-shell-copy'
import { eraseBrowserShellDeviceStore } from './browser-shell-device-store'
import {
  readBrowserKeyboardInset,
  readBrowserSafeAreaInsets,
  watchBrowserGeometry
} from './browser-shell-geometry'
import { createBrowserShellHistory } from './browser-shell-history'
import {
  browserGrantFilter,
  createBrowserNativeVerbs,
  openInNewTab
} from './browser-shell-native-verbs'
import { clearBrowserShellPairing, documentHostId } from './browser-shell-pairing'
import { obtainPairing, pairWithLink } from './browser-shell-pairing-flow'
import { showPairPanel, showSettingsPanel, showStoppedPanel } from './browser-shell-panel'
import { takeNotificationHref } from './browser-shell-push'
import { createBrowserShellStorage } from './browser-shell-storage'
import { enterThroughWebLogin } from './browser-shell-web-login-flow'

async function fetchPageManifest() {
  const reply = await fetch(MOBILE_WEB_BROWSER_MANIFEST_PATH, { cache: 'no-cache' })
  return MobileWebBundleManifestReadSchema.parse(await reply.json())
}

/**
 * Plays the native shell's part for the page in a plain browser: pairs, opens the same E2EE
 * connection the app does, and answers the page's bridge in-process through the app's own bridge host.
 */
export async function installBrowserShell(): Promise<void> {
  const notified = takeNotificationHref()
  if (notified !== null) {
    window.location.replace(notified)
    return new Promise(() => {})
  }
  const atEntry = !window.location.pathname.startsWith('/h/')
  const hostId = documentHostId()
  const storage = createBrowserShellStorage(globalThis.localStorage ?? null)
  const visit = await enterThroughWebLogin(storage.eraseAll)
  const offer = visit?.offer ?? (await obtainPairing())
  const withBrowserGrants = browserGrantFilter()
  const manifest = await fetchPageManifest()
  const route = bootRouteFromLocation()
  const view = routeViewOf(manifest.routes, route.pathname)
  const client = connect(offer.endpoint, offer.deviceToken, offer.publicKeyB64, {
    hostId,
    onLog: (entry) => {
      if (entry.level !== 'info') {
        console.warn('[browser-shell]', entry.message, entry.detail ?? '')
      }
    }
  })
  let hostStatus: HostStatusReply | null = null
  let newerBuild = false
  let resumeRound = 0
  const colorScheme = window.matchMedia('(prefers-color-scheme: light)')

  const pairAgain = (notice?: string) =>
    showPairPanel((link) => pairWithLink(link, () => window.location.assign('/mobile-web')), notice)
  // The app's own screens (its computer list, settings) have no page here; this panel stands in.
  const tabHistory = createBrowserShellHistory(atEntry, (href) => {
    if (visit !== null) {
      visit.showComputers()
    } else if (href.startsWith('/pair')) {
      pairAgain()
    } else {
      showSettingsPanel(() => {
        client.close()
        clearBrowserShellPairing()
        storage.eraseAll()
        eraseBrowserShellDeviceStore()
        window.location.assign('/mobile-web')
      })
    }
  })

  const channel: OrcaBridgePageChannel = {
    // Deliver asynchronously in both directions, as a WebView does, so neither side re-enters the other.
    postMessage: (json) => {
      queueMicrotask(() => host.receive(json))
    },
    onmessage: null
  }

  const host: BridgeHost = createBridgeHost({
    client,
    buildId: manifest.buildId,
    sessionId: encodeBase64Url(randomSecureBytes(32)),
    route,
    pageRoutes: view.pageRoutes,
    pageRouteGrants: view.pageRouteGrants.map((pair) => ({
      pathname: pair.pathname,
      grants: withBrowserGrants(pair.grants)
    })),
    routeGrants: withBrowserGrants(view.routeGrants),
    ownsHostArea: view.ownsHostArea,
    readHostStatus: () => hostStatus,
    sessionEstablished: false,
    host: {
      id: hostId,
      name: visit?.computerName ?? new URL(offer.endpoint).hostname,
      endpoint: offer.endpoint,
      lastConnected: Date.now()
    },
    safeAreaInsets: readBrowserSafeAreaInsets(),
    keyboardInset: readBrowserKeyboardInset(),
    colorScheme: colorScheme.matches ? 'light' : 'dark',
    uiLocale: resolveUiLocaleFromTags(readDeviceUiLocaleTags()),
    readClientIdentity: () => offer.deviceToken,
    readStorage: () => storage.readForInit(hostId, route.pathname),
    onStorageWrite: storage.write,
    // A target outside this document opens as a new one; the server serves the page at every /h/ path.
    onNavigate: tabHistory.navigate,
    serveNativeVerb: createBrowserNativeVerbs(storage.read, () => client),
    onExternalLink: openInNewTab,
    onHaptic: () => {
      navigator.vibrate?.(10)
    },
    onNavigateBack: tabHistory.back,
    onPageFault: (error) => {
      console.error('[browser-shell] page fault', error)
      // Lazy chunks of a replaced build are gone from the computer; its new page works.
      void noticeNewerBuild().then(() => {
        if (newerBuild) {
          window.location.reload()
        } else {
          showStoppedPanel(browserShellCopy('startFailed'))
        }
      })
    },
    onPageReady: () => {},
    onPagePainted: () => {},
    onPageBackClaim: () => {},
    onPageLocation: () => {},
    onPageSwapSafe: (safe) => {
      if (safe && newerBuild) {
        window.location.reload()
      }
    },
    onRouteParamClear: () => {},
    onRouteRefused: (issue) => {
      console.error('[browser-shell] route refused', issue)
      showStoppedPanel(browserShellCopy('startFailed'))
    },
    post: (json) => {
      queueMicrotask(() => channel.onmessage?.({ data: json }))
      return Promise.resolve()
    },
    onDiagnostic: (diagnostic) => {
      console.warn('[browser-shell]', diagnostic.kind, diagnostic)
    }
  })

  const scope: typeof globalThis & { orcaBridge?: OrcaBridgePageChannel } = globalThis
  scope.orcaBridge = channel

  // A Home Screen app has no reload button, so an updated computer's new page has to swap itself in.
  const noticeNewerBuild = async (): Promise<void> => {
    newerBuild ||= await fetchPageManifest().then(
      (current) => current.buildId !== manifest.buildId,
      () => false
    )
  }
  const askToSwap = async (): Promise<void> => {
    await noticeNewerBuild()
    resumeRound += 1
    host.sendAppFrame({ type: BRIDGE_APP_RESUMED_FRAME, round: resumeRound })
  }

  // The app's compatibility gate reads status before it shows a page; here the desktop serves its
  // own page, so the status only has to be read, and is read again on every reconnect.
  const verifyHostStatus = async (): Promise<void> => {
    const landed = readProbedHostStatus(await client.sendRequest('status.get'))
    if (landed?.status) {
      hostStatus = landed.status
      host.publishHostStatus()
    }
  }
  let connections = 0
  const followState = (state: ReturnType<typeof client.getState>) => {
    if (state === 'auth-failed') {
      if (visit !== null) {
        visit.onRefused()
      } else {
        pairAgain(browserShellCopy('revoked'))
      }
    }
    if (state !== 'connected') {
      if (state === 'reconnecting' || state === 'disconnected') {
        visit?.onDisconnected()
      }
      return
    }
    connections += 1
    void verifyHostStatus().catch((error: unknown) => {
      console.warn('[browser-shell] status.get failed', error)
    })
    if (connections > 1) {
      void askToSwap()
    }
  }
  client.onStateChange(followState)
  followState(client.getState())
  visit?.followNotifications((href) => tabHistory.navigate(href, false))

  watchBrowserGeometry(() => {
    host.publishSafeAreaInsets(readBrowserSafeAreaInsets())
    host.publishKeyboardInset(readBrowserKeyboardInset())
  })
  colorScheme.addEventListener('change', () => {
    host.publishColorScheme(colorScheme.matches ? 'light' : 'dark')
  })
  // iOS suspends a hidden web app and drops its socket without a close event.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      client.notifyForeground('app-resume')
      void askToSwap()
    } else {
      host.sendAppFrame({ type: BRIDGE_APP_INACTIVE_FRAME })
    }
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      client.notifyForeground('app-resume')
    }
  })
  window.addEventListener('online', () => client.notifyForeground('network-change'))
}

// The page rewrites the address to its route, so a reload or a cross-document hop lands here with it.
function bootRouteFromLocation(): BridgeInitRoute {
  const { pathname, search } = window.location
  const params = Object.fromEntries(new URLSearchParams(search))
  const routePathname = pathname.startsWith('/h/') ? pathname : `/h/${documentHostId()}`
  return Object.keys(params).length === 0
    ? { pathname: routePathname }
    : { pathname: routePathname, params }
}
