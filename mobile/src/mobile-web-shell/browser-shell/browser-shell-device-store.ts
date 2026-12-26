import type { DeviceStore } from '../../device-store/device-store-contract'
import { DEVICE_STORE_MAX_VALUE_LENGTH } from '../../device-store/device-store-value-codec'

const DB_NAME = 'orca.mobileWeb'
const STORE = 'rows'
const MAX_CACHE_ROWS = 200
// After a sign-out nothing may open the store again: screens still on show would write into the new one.
let erased = false
// Nor may a removed computer's: a save still on its way would bring its text back.
const removedHosts = new Set<string>()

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
        const db = await database()
        if (erased || removedHosts.has(hostId)) {
          return { written: false, refusal: 'unavailable' }
        }
        const transaction = db.transaction(STORE, 'readwrite')
        const rows = transaction.objectStore(STORE)
        const done = committed(transaction)
        let conflict = false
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
          // Check and replace in one transaction so a stale tab cannot overwrite a newer draft.
          for (const op of ops) {
            if (op.expected !== undefined) {
              const current = rows.get([table, hostId, op.key])
              current.onsuccess = () => {
                const stored: unknown = current.result ?? null
                if (stored !== null && stored !== op.expected && stored !== op.value) {
                  conflict = true
                  transaction.abort()
                }
              }
            }
          }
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
        await done.catch((error: unknown) => {
          if (!conflict) {
            throw error
          }
        })
        return conflict ? { written: false, refusal: 'unavailable' } : { written: true }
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

/** Clears the rows `drop` picks, or all of them. Settles once they are gone, or at once where storage is off. */
async function clearRows(drop?: (key: IDBValidKey) => boolean): Promise<void> {
  try {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    const db = await settled(request)
    try {
      const transaction = db.transaction(STORE, 'readwrite')
      const done = committed(transaction)
      const rows = transaction.objectStore(STORE)
      if (drop) {
        for (const key of await settled(rows.getAllKeys())) {
          if (drop(key)) {
            rows.delete(key)
          }
        }
      } else {
        rows.clear()
      }
      await done
    } finally {
      db.close()
    }
  } catch (error) {
    console.warn('[browser-shell] saved rows could not be erased', error)
  }
}

/** `final` when the page is about to leave, so nothing still on show can save again. */
export function eraseBrowserShellDeviceStore(final: boolean): Promise<void> {
  erased ||= final
  return clearRows()
}

/** Another computer's rows and what the others kept about it; `caches` drops every saved screen too. */
export function eraseBrowserShellDeviceRowsOf(
  hostId: string,
  computer: string | null,
  caches: boolean
): Promise<void> {
  removedHosts.add(hostId)
  return clearRows(
    (key) =>
      Array.isArray(key) &&
      (key[1] === hostId ||
        (caches && key[0] === 'cache') ||
        (computer !== null && String(key[2]).includes(computer)))
  )
}

export const browserShellDeviceRowsErased = (hostId: string): boolean =>
  erased || removedHosts.has(hostId)

export function keepBrowserShellDeviceRowsOf(hostId: string): void {
  removedHosts.delete(hostId)
}
