import type { PageDeviceStore } from '../mobile-web-shell/bridge/page-storage/page-device-store'
import type { DurableDraftRowBackend } from './durable-draft-rows'
import {
  DEVICE_STORE_MAX_VALUE_LENGTH,
  decodeDeviceStoreValue,
  encodeDeviceStoreValue
} from '../device-store/device-store-value-codec'

/** `clearOverCap`: write a value past the store's cap as a clear, encoding it once, for owners that don't pre-fit. */
export function deviceStoreDraftBackend(
  store: PageDeviceStore,
  key: string,
  options: { clearOverCap?: boolean } = {}
): DurableDraftRowBackend {
  let expected: string | null | undefined
  const readStored = async (loading: boolean) => {
    const read = await store.read('draft', [key])
    if (read.status !== 'ok') {
      return { ok: false } as const
    }
    const raw = read.values[0] ?? null
    if (!loading) {
      return { ok: true, value: raw === null ? null : decodeDeviceStoreValue(raw) } as const
    }
    if (store.compareDrafts) {
      expected = raw
    }
    const value = raw === null ? null : decodeDeviceStoreValue(raw)
    if (value === undefined) {
      // A value that fails to decode is removed, never shown.
      await save(null)
      return { ok: true, value: null } as const
    }
    return { ok: true, value } as const
  }
  const save = async (value: string | null, signal?: AbortSignal) => {
    const op = store.compareDrafts ? { key, value, expected } : { key, value }
    const { written } = await store.write('draft', [op], signal)
    if (written && store.compareDrafts) {
      expected = value
    }
    return written
  }
  return {
    read: () => readStored(true),
    readBack: () => readStored(false),
    write: async (value, signal) => {
      const encoded = value === null ? null : encodeDeviceStoreValue(value)
      // A value past the cap is refused and would leave an older one behind, so it is cleared instead.
      const clear = options.clearOverCap && (encoded?.length ?? 0) > DEVICE_STORE_MAX_VALUE_LENGTH
      return save(clear ? null : encoded, signal)
    }
  }
}
