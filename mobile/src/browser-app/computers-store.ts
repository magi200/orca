import {
  splitHostRowKey,
  type PageDeviceStore
} from '../mobile-web-shell/bridge/page-storage/page-device-store'
import type { DeviceStore } from '../device-store/device-store-contract'

/** The page's store where screens of several computers are open: a row goes to the computer its key names,
 *  and only one that names none to the computer on screen. */
export function createComputersStore(
  rows: Pick<DeviceStore, 'read' | 'write'>,
  onScreen: PageDeviceStore
): PageDeviceStore {
  const hostOf = (keys: readonly string[]): string | null => splitHostRowKey(keys[0] ?? '').hostId
  return {
    available: onScreen.available,
    compareDrafts: true,
    forHost: (hostId) => ({
      available: onScreen.available,
      compareDrafts: true,
      read: (table, keys, signal) =>
        hostId
          ? rows.read(
              hostId,
              table,
              keys.map((key) => splitHostRowKey(key).key)
            )
          : onScreen.read(table, keys, signal),
      write: (table, ops, signal) =>
        hostId
          ? rows.write(
              hostId,
              table,
              ops.map((op) => ({ ...op, key: splitHostRowKey(op.key).key }))
            )
          : onScreen.write(table, ops, signal)
    }),
    read: (table, keys, signal) => {
      const hostId = hostOf(keys)
      return hostId === null
        ? onScreen.read(table, keys, signal)
        : rows.read(
            hostId,
            table,
            keys.map((key) => splitHostRowKey(key).key)
          )
    },
    write: async (table, ops, signal) => {
      const hostId = hostOf(ops.map(({ key }) => key))
      if (hostId === null) {
        return onScreen.write(table, ops, signal)
      }
      return rows.write(
        hostId,
        table,
        ops.map((op) => ({ ...op, key: splitHostRowKey(op.key).key }))
      )
    }
  }
}
