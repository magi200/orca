import { createBridgeRpcClient } from '../mobile-web-shell/bridge/bridge-rpc-client'
import type { BridgeRpcClient } from '../mobile-web-shell/bridge/client-state/bridge-rpc-client-contract'
import {
  createOrcaBridgePageTransport,
  type OrcaBridgePageChannel
} from '../mobile-web-shell/bridge/page-lifecycle/orca-bridge-page-channel'
import { createPageDiagnosticReporter } from '../mobile-web-shell/bridge/page-lifecycle/page-bootstrap'
import { createBridgeHost } from '../mobile-web-shell/host-bridge/bridge-host'
import type { BridgeHost } from '../mobile-web-shell/host-bridge/bridge-host-contract'
import { routeViewOf } from '../mobile-web-shell/routing/page-route-policy'
import {
  browserGrantFilter,
  createBrowserNativeVerbs,
  openInNewTab
} from '../mobile-web-shell/browser-shell/browser-shell-native-verbs'
import type { BridgeInitHost } from '../mobile-web-shell/bridge/protocol/bridge-init-host'
import type { HostStatusReply } from '../transport/hosts/host-status-reply-schema'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { encodeBase64Url } from '../transport/encryption/mobile-session-id-encoding'
import { randomSecureBytes } from '../platform/random-secure-bytes'
import { getMobileColorScheme } from '../theme/mobile-theme'
import { holdBackGuard } from './back-guards'
import { BROWSER_PAGE_ROUTES } from './browser-page-routes'
import { browserKeyboard } from './browser-keyboard'
import { readBrowserSafeAreaInsets } from '../mobile-web-shell/browser-shell/browser-shell-geometry'
import { browserStorage, onBrowserStorageWrite } from './stand-ins/async-storage'

export type InProcessPage = { client: BridgeRpcClient; host: BridgeHost; dispose: () => void }

/**
 * The computer screens talk to the phone app over a bridge. Here both ends live in one page: the same
 * bridge host the app runs, answering the same client, with browser features behind the native verbs.
 */
export function openInProcessPage(args: {
  rpc: RpcClient
  host: BridgeInitHost
  pathname: string
  /** Null outside a computer's own screens, whose links all go to the app's navigator. */
  servesHostRoutes: boolean
  readHostStatus: () => HostStatusReply | null
  readClientIdentity: () => string | null
  navigate: (href: string, replace: boolean) => void
  back: () => boolean
}): InProcessPage {
  const withBrowserGrants = browserGrantFilter()
  const view = routeViewOf(args.servesHostRoutes ? BROWSER_PAGE_ROUTES : [], args.pathname)
  const channel: OrcaBridgePageChannel = {
    // Asynchronous both ways, as a WebView is, so neither side re-enters the other.
    postMessage: (json) => queueMicrotask(() => host.receive(json)),
    onmessage: null
  }
  const host: BridgeHost = createBridgeHost({
    client: args.rpc,
    buildId: 'browser',
    sessionId: encodeBase64Url(randomSecureBytes(32)),
    route: { pathname: args.pathname },
    pageRoutes: view.pageRoutes,
    pageRouteGrants: view.pageRouteGrants.map((pair) => ({
      pathname: pair.pathname,
      grants: withBrowserGrants(pair.grants)
    })),
    routeGrants: args.servesHostRoutes ? withBrowserGrants(view.routeGrants) : HOME_GRANTS,
    ownsHostArea: view.ownsHostArea,
    readHostStatus: args.readHostStatus,
    sessionEstablished: false,
    host: args.host,
    safeAreaInsets: readBrowserSafeAreaInsets(),
    keyboardInset: browserKeyboard.read(),
    colorScheme: getMobileColorScheme(),
    readClientIdentity: args.readClientIdentity,
    readStorage: () => browserStorage.readForInit(args.host.id, args.pathname),
    onStorageWrite: browserStorage.write,
    onNavigate: args.navigate,
    serveNativeVerb: createBrowserNativeVerbs(browserStorage.read, () => args.rpc, args.host.id),
    onExternalLink: openInNewTab,
    onHaptic: () => {
      navigator.vibrate?.(10)
    },
    onNavigateBack: () => (args.back() ? 'popped' : 'nothing-to-pop'),
    onPageFault: (error) => console.error('[browser-app] page fault', error),
    onPageReady: () => {},
    onPagePainted: () => {},
    onPageBackClaim: () => {},
    onPageLocation: () => {},
    onRouteParamClear: () => {},
    onRouteRefused: (issue) => console.error('[browser-app] route refused', issue),
    post: (json) => {
      queueMicrotask(() => channel.onmessage?.({ data: json }))
      return Promise.resolve()
    },
    onDiagnostic: (diagnostic) => console.warn('[browser-app]', diagnostic.kind, diagnostic)
  })
  const bridge = createBridgeRpcClient({
    ...createOrcaBridgePageTransport(channel),
    onDiagnostic: createPageDiagnosticReporter()
  })
  const client: BridgeRpcClient = {
    ...bridge,
    claimBack: (consumer, hold) => {
      const release = bridge.claimBack(consumer, hold)
      const drop = holdBackGuard(consumer, hold)
      return () => {
        release()
        drop()
      }
    }
  }
  const stops = [
    browserKeyboard.subscribe((height) => host.publishKeyboardInset(height)),
    onBrowserStorageWrite(() => host.publishStorage())
  ]
  return {
    client,
    host,
    dispose: () => {
      for (const stop of stops) {
        stop()
      }
      bridge.close()
      host.dispose()
    }
  }
}

// Home's own files use the page's clipboard, link and picker files, so its page holds their grants too.
const HOME_GRANTS = browserGrantFilter()([
  'navigate',
  'storage',
  'externalLink',
  'haptics',
  'native.storage.read',
  'native.clipboard.write',
  'native.clipboard.read',
  'native.link.open',
  'native.media.pick',
  'native.media.read',
  'native.media.release',
  'native.media.name',
  'native.audio.start',
  'native.audio.read',
  'native.audio.stop'
])
