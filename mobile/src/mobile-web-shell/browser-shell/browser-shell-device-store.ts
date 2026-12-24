import type { DeviceStore } from '../../device-store/device-store-contract'
import { DEVICE_STORE_MAX_VALUE_LENGTH } from '../../device-store/device-store-value-codec'

const DB_NAME = 'orca.mobileWeb'
const STORE = 'rows'
const MAX_CACHE_ROWS = 200
// After a sign-out nothing may open the store again: screens still on show would write into the new one.
let erased = false

function settled<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB aborted'))
  })
}

/** Keeps drafts and last-seen screens, so iOS closing the web app in the background loses neither. */
export function createBrowserShellDeviceStore(): Pick<DeviceStore, 'read' | 'write' | 'wipeHost'> {
  let opened: Promise<IDBDatabase> | null = null
  const database = () => {
    opened ??= (async () => {
      if (erased) {
        throw new Error('signed out')
      }
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      const db = await settled(request)
      // iOS drops connections of a suspended app; the next call opens another.
      db.onclose = () => {
        opened = null
      }
      // Erasing waits for every open connection.
      db.onversionchange = () => {
        opened = null
        db.close()
      }
      return db
    })().catch((error: unknown) => {
      opened = null
      throw error
    })
    return opened
  }
  return {
    read: async (hostId, table, keys) => {
      try {
        const rows = (await database()).transaction(STORE).objectStore(STORE)
        const values = await Promise.all(
          keys.map((key) => settled<unknown>(rows.get([table, hostId, key])))
        )
        return {
          status: 'ok',
          values: values.map((value) => (typeof value === 'string' ? value : null))
        }
      } catch {
        opened = null
        return { status: 'unavailable' }
      }
    },
    write: async (hostId, table, ops) => {
      if (ops.some((op) => (op.value?.length ?? 0) > DEVICE_STORE_MAX_VALUE_LENGTH)) {
        return { written: false, refusal: 'too-large' }
      }
      try {
        const transaction = (await database()).transaction(STORE, 'readwrite')
        const rows = transaction.objectStore(STORE)
        const done = committed(transaction)
        if (table === 'cache') {
          const cached = IDBKeyRange.bound(['cache'], ['cache', []])
          const count = rows.count(cached)
          count.onsuccess = () => {
            if (count.result > MAX_CACHE_ROWS) {
              rows.delete(cached)
            }
            apply()
          }
        } else {
          apply()
        }
        function apply() {
          for (const op of ops) {
            if (op.value === null) {
              rows.delete([table, hostId, op.key])
            } else {
              rows.put(op.value, [table, hostId, op.key])
            }
          }
        }
        await done
        return { written: true }
      } catch {
        opened = null
        return { written: false, refusal: 'unavailable' }
      }
    },
    wipeHost: async (hostId, tables = ['cache', 'draft']) => {
      const transaction = (await database()).transaction(STORE, 'readwrite')
      const done = committed(transaction)
      for (const table of tables) {
        transaction
          .objectStore(STORE)
          .delete(IDBKeyRange.bound([table, hostId], [table, hostId, []]))
      }
      await done
    }
  }
}

export function eraseBrowserShellDeviceStore(): void {
  erased = true
  try {
    indexedDB.deleteDatabase(DB_NAME)
  } catch {
    // Storage is off; nothing was kept.
  }
}
