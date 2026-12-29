import type { QueryClient } from '@tanstack/react-query'
import type { HostProfile } from '../host-catalog/host-profile'
import {
  createPageDeviceStore,
  type PageDeviceStore
} from '../mobile-web-shell/bridge/page-storage/page-device-store'
import type { BridgeInitHost } from '../mobile-web-shell/bridge/protocol/bridge-init-host'
import { createOrcaQueryClient } from '../query/orca-query-client'
import { awaitFirstPaintRestore, startPageQueryPersistence } from '../query/page-query-persistence'
import { startRuntimeStatusProbe } from '../transport/connection/runtime-status-probe'
import type { HostStatusReply } from '../transport/hosts/host-status-reply-schema'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { appNavigator } from './app-navigation'
import { openInProcessPage, type InProcessPage } from './in-process-page'

/** One computer's side of the app: its bridge, its cached screens and what plain functions read. */
export type ComputerPage = {
  rpc: RpcClient
  page: InProcessPage
  profile: BridgeInitHost
  store: PageDeviceStore
  queryClient: QueryClient
  ready: Promise<void>
}

const pages = new Map<string, ComputerPage>()
const renameListeners = new Set<() => void>()
let renames = 0

export const computerRenames = {
  read: () => renames,
  subscribe: (listener: () => void) => {
    renameListeners.add(listener)
    return () => {
      renameListeners.delete(listener)
    }
  }
}

/** A page is told its computer's name once, as it opens, so open ones start over with the new name. */
export function computerRenamed(): void {
  renames += 1
  for (const listener of renameListeners) {
    listener()
  }
}

function initHostOf(host: HostProfile): BridgeInitHost {
  return {
    id: host.id,
    name: host.name,
    endpoint: host.endpoint,
    lastConnected: host.lastConnected,
    ...(host.personalName ? { personalName: host.personalName } : {}),
    ...(host.lastKnownMachineName ? { lastKnownMachineName: host.lastKnownMachineName } : {}),
    ...(host.lastKnownHostPlatform ? { lastKnownHostPlatform: host.lastKnownHostPlatform } : {})
  }
}

/** Kept between visits, as the phone app keeps its pages, so a computer opens with its last screens. */
export function computerPage(host: HostProfile, rpc: RpcClient, address: string): ComputerPage {
  const known = pages.get(host.id)
  if (known?.rpc === rpc && known.profile.personalName === initHostOf(host).personalName) {
    return known
  }
  known?.page.dispose()
  let status: HostStatusReply | null = null
  const page = openInProcessPage({
    rpc,
    host: initHostOf(host),
    pathname: `/h/${encodeURIComponent(host.id)}`,
    servesHostRoutes: true,
    readHostStatus: () => status,
    readClientIdentity: () => host.deviceToken,
    navigate: (href, replace) => appNavigator()?.open(href, replace),
    back: () => appNavigator()?.back() ?? false
  })
  const read = () =>
    startRuntimeStatusProbe(rpc, (next) => {
      if (next !== null) {
        status = next
        page.host.publishHostStatus()
      }
    })
  let stopProbe = () => {}
  const follow = (state: ReturnType<RpcClient['getState']>) => {
    if (state === 'connected') {
      stopProbe()
      stopProbe = read()
    }
  }
  const stopState = rpc.onStateChange(follow)
  follow(rpc.getState())
  const store = createPageDeviceStore(page.client)
  const queryClient = known?.queryClient ?? createOrcaQueryClient()
  const session = whenSession(page)
  const created: ComputerPage = {
    rpc,
    page: {
      ...page,
      dispose: () => {
        stopProbe()
        stopState()
        page.dispose()
      }
    },
    profile: initHostOf(host),
    store,
    queryClient,
    ready: known
      ? session
      : session.then(() =>
          awaitFirstPaintRestore(
            startPageQueryPersistence(
              queryClient,
              store,
              host.id,
              new URL(address, window.location.origin)
            )
          )
        )
  }
  pages.set(host.id, created)
  return created
}

export function whenSession(page: InProcessPage): Promise<void> {
  return page.client.getShellSession() !== null
    ? Promise.resolve()
    : new Promise((resolve) => {
        page.client.onReady(() => resolve())
      })
}

export function forgetComputerPage(hostId: string): void {
  const known = pages.get(hostId)
  known?.page.dispose()
  known?.queryClient.clear()
  pages.delete(hostId)
}

export function publishToPages(publish: (page: InProcessPage['host']) => void): void {
  for (const { page } of pages.values()) {
    publish(page.host)
  }
}
