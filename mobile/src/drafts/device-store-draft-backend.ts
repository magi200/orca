import type { PageDeviceStore } from '../mobile-web-shell/bridge/page-storage/page-device-store'
import type { DurableDraftRowBackend } from './durable-draft-rows'
import {
  DEVICE_STORE_MAX_VALUE_LENGTH,
  decodeDeviceStoreValue,
  encodeDeviceStoreValue
} from '../device-store/device-store-value-codec'

type DeviceStoreDraftBackendOptions = {
  clearOverCap?: boolean
  shrinkOverCap?: (value: unknown) => unknown
  /** What to write instead once another tab of this browser has changed the row; without it that tab's value stays. */
  merge?: (stored: unknown) => unknown
}

export function deviceStoreDraftBackend(
  store: PageDeviceStore,
  key: string,
  options: DeviceStoreDraftBackendOptions = {}
): DurableDraftRowBackend {
  // The raw row as this page last knew it.
  let expected: string | null | undefined
  // Values that lost to another tab. Only a newer edit may replace that tab's value, not a repeat of these.
  const refused = new Set<string>()

  const readRaw = async (): Promise<string | null | undefined> => {
    const read = await store.read('draft', [key])
    return read.status === 'ok' ? (read.values[0] ?? null) : undefined
  }
  const encode = (value: unknown): string | null => {
    let kept = value
    let encoded = kept === null ? null : encodeDeviceStoreValue(kept)
    while (options.shrinkOverCap && (encoded?.length ?? 0) > DEVICE_STORE_MAX_VALUE_LENGTH) {
      kept = options.shrinkOverCap(kept)
      encoded = kept === null ? null : encodeDeviceStoreValue(kept)
    }
    return options.clearOverCap && (encoded?.length ?? 0) > DEVICE_STORE_MAX_VALUE_LENGTH
      ? null
      : encoded
  }
  const landed = (raw: string | null): true => {
    expected = raw
    refused.clear()
    return true
  }
  const put = async (raw: string | null, over: string | null | undefined): Promise<boolean> => {
    const op = { key, value: raw, expected: over }
    return (await store.write('draft', [op])).written && landed(raw)
  }

  const compareAndSave = async (value: unknown): Promise<boolean> => {
    const raw = encode(value)
    const json = JSON.stringify(value)
    if (await put(raw, refused.has(json) ? null : expected)) {
      return true
    }
    const stored = await readRaw()
    if (stored === undefined) {
      return false
    }
    if (stored === raw) {
      // It was saved; only the confirmation was lost.
      return landed(raw)
    }
    if (stored === null) {
      return put(raw, null)
    }
    if (stored === expected) {
      return false
    }
    const before = expected
    expected = stored
    const current = decodeDeviceStoreValue(stored)
    if (options.merge) {
      return put(encode(options.merge(current)), stored)
    }
    refused.add(json)
    if (before !== undefined) {
      refused.add(JSON.stringify(before === null ? null : decodeDeviceStoreValue(before)))
    }
    return false
  }
  const save = async (value: unknown, signal?: AbortSignal): Promise<boolean> =>
    store.compareDrafts
      ? compareAndSave(value)
      : (await store.write('draft', [{ key, value: encode(value) }], signal)).written

  return {
    followOtherPages: store.followOtherPages,
    read: async () => {
      const raw = await readRaw()
      if (raw === undefined) {
        return { ok: false }
      }
      expected = raw
      const value = raw === null ? null : decodeDeviceStoreValue(raw)
      if (value === undefined) {
        // A value that fails to decode is removed, never shown.
        await save(null)
        return { ok: true, value: null }
      }
      return { ok: true, value }
    },
    readBack: async () => {
      const raw = await readRaw()
      return raw === undefined
        ? { ok: false }
        : { ok: true, value: raw === null ? null : decodeDeviceStoreValue(raw) }
    },
    write: save
  }
}
