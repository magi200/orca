import { eraseComputer } from '../computer-erasure'
import type { DeviceStore } from '../../device-store/device-store-contract'
import { createBrowserShellDeviceStore } from '../../mobile-web-shell/browser-shell/browser-shell-device-store'

let store: DeviceStore | null = null

function createStore(): DeviceStore {
  const rows = createBrowserShellDeviceStore()
  const fenced = new Set<string>()
  return {
    read: rows.read,
    write: (hostId, table, ops) =>
      table === 'cache' && fenced.has(hostId)
        ? Promise.resolve({ written: false, refusal: 'unavailable' })
        : rows.write(hostId, table, ops),
    wipeHost: rows.wipeHost,
    fenceHostCache: (hostId, isFenced) => {
      if (isFenced) {
        fenced.add(hostId)
      } else {
        fenced.delete(hostId)
      }
    },
    open: () => Promise.resolve('indexedDB' in globalThis ? 'ready' : 'unavailable'),
    // Rows are capped as they are written, so there is nothing to sweep at launch.
    runLaunchMaintenance: () => Promise.resolve()
  }
}

export const processDeviceStore = (): DeviceStore => (store ??= createStore())
export const startDeviceStore = (): void => {}
/** The phone app's last step in removing a computer; here its key lies beside the rows. */
export const wipeHostStore = (hostId: string): Promise<void> => eraseComputer(hostId, false)
