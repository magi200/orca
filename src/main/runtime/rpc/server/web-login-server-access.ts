// Which paired servers a browser signed in through the web may reach: only those the owner ticked.
import type { DelegatedPhone } from '../../../../shared/remote-runtime/pairing/delegated-mobile-device-contract'
import { parseExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { MobileRelayHostCatalog } from '../../mobile-desktop-relay/mobile-relay-host-catalog'
import type { RpcContext, RpcRequest } from '../core'
import type { DeviceEntry } from './pairing/device-entry'

/** Marks the device rows a web sign-in made, so a pairing QR on screen never reuses or replaces one. */
export const WEB_LOGIN_DEVICE_CREATOR = 'web-login'

const UPDATE_STARTS: ReadonlySet<string> = new Set([
  'updater.check',
  'updater.download',
  'updater.install'
])

type RelayHosts = NonNullable<RpcContext['mobileRelayHosts']> &
  Pick<MobileRelayHostCatalog, 'relayReady'>

export class WebLoginServerAccess {
  private offered: ((environmentId: string) => boolean) | null = null

  constructor(
    private readonly getDevice: (deviceId: string) => DeviceEntry | null,
    private readonly phonesChanged: () => void
  ) {}

  /** Call again whenever the owner's choice changes, so an unticked server drops its web devices. */
  setOffered(offered: (environmentId: string) => boolean): void {
    this.offered = offered
    this.phonesChanged()
  }

  /** A browser's row, a key it moved to, or a device it paired in turn. */
  isWebDevice(device: DeviceEntry): boolean {
    return this.originOf(device) === 'web-login'
  }

  manualUpdateOnly(device: DeviceEntry): boolean {
    return device.scope === 'mobile' && this.originOf(device) === null
  }

  /**
   * The update call a phone may make, or null. It must come from a web sign-in here, or from a code
   * made here at a paired computer's request, and only ever asks for the newest release: what it names is dropped.
   */
  phoneUpdateCall(device: DeviceEntry, request: RpcRequest): RpcRequest | null {
    if (!UPDATE_STARTS.has(request.method)) {
      return request
    }
    if (this.manualUpdateOnly(device)) {
      return null
    }
    return request.method === 'updater.check' ? { ...request, params: {} } : request
  }

  private originOf(device: DeviceEntry): 'web-login' | 'paired-computer' | null {
    const seen = new Set<string>()
    for (let row: DeviceEntry | null = device; row && !seen.has(row.deviceId);) {
      if (row.createdByDeviceId === WEB_LOGIN_DEVICE_CREATOR) {
        return 'web-login'
      }
      if (row.scope === 'runtime') {
        return 'paired-computer'
      }
      if (row.parentDeviceId !== undefined) {
        // Relayed in by a paired computer, which passes on every phone of its own, also one that scanned a code.
        return null
      }
      seen.add(row.deviceId)
      const from: string | undefined = row.forkedFrom ?? row.createdByDeviceId
      row = from === undefined ? null : this.getDevice(from)
    }
    return null
  }

  /** Whether the call names a server, in any of the ways a phone may, that this device may not reach. */
  refuses(device: DeviceEntry, request: RpcRequest): boolean {
    if (!this.isWebDevice(device)) {
      return false
    }
    const params: Record<string, unknown> =
      typeof request.params === 'object' && request.params !== null ? { ...request.params } : {}
    const named = [request.executionHost, params.executionHost, params.hostId].flatMap((value) => {
      const host = parseExecutionHostId(typeof value === 'string' ? value : null)
      return host?.kind === 'runtime' ? [host.environmentId] : []
    })
    if (request.method.startsWith('managedServer.')) {
      // Also accepts a server's name, which is refused here: only the ticked id proves the choice.
      named.push(String(params.selector))
    }
    return named.some((environmentId) => !this.isOffered(environmentId))
  }

  /** The phones a server is told of. Before the list is known nobody is dropped, only refused above. */
  phonesFor(environmentId: string, phones: DelegatedPhone[]): DelegatedPhone[] {
    if (this.offered === null || this.offered(environmentId)) {
      return phones
    }
    return phones.filter(({ phoneKey }) => {
      const device = this.getDevice(phoneKey)
      return device === null || !this.isWebDevice(device)
    })
  }

  hostsFor(device: DeviceEntry, hosts: RelayHosts | null): RelayHosts | null {
    if (!hosts || !this.isWebDevice(device)) {
      return hosts
    }
    const offers = (hostId: string) => {
      const host = parseExecutionHostId(hostId)
      return host?.kind === 'runtime' && this.isOffered(host.environmentId)
    }
    return {
      list: async (reader) => ({
        hosts: (await hosts.list(reader)).hosts.filter(({ hostId }) => offers(hostId))
      }),
      relayReady: async (hostId) => offers(hostId) && (await hosts.relayReady(hostId)),
      worktrees: async (hostId, reader, options) =>
        offers(hostId) ? await hosts.worktrees(hostId, reader, options) : { worktrees: null },
      projectCatalogs: async (onChanged) =>
        (await hosts.projectCatalogs(onChanged)).filter(({ hostId }) => offers(hostId)),
      pauseProjectCatalogs: () => hosts.pauseProjectCatalogs?.(),
      releaseRowHolds: (connectionId) => hosts.releaseRowHolds?.(connectionId)
    }
  }

  private isOffered(environmentId: string): boolean {
    return this.offered?.(environmentId) === true
  }
}
