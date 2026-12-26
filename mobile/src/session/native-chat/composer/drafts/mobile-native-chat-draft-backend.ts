import AsyncStorage from '@react-native-async-storage/async-storage'
import { PAGE_STORAGE_MAX_VALUE_CHARS } from '../../../../mobile-web-shell/page-storage/page-storage-keys'
import { readPageDeviceStore } from '../../../../mobile-web-shell/bridge/page-storage/page-device-store'
import { persistMirroredReadBack } from '../../../../storage/mirrored-storage-keys'
import { unsavedDraftRows } from '../../../../drafts/unsaved-draft-rows'
import { mobileNativeChatDraftMerge } from './mobile-native-chat-draft-merge'
import {
  fitSavedDrafts,
  parseSavedDrafts,
  savedDraftsValue,
  type MobileNativeChatSavedDraft
} from './mobile-native-chat-saved-drafts'
import {
  deviceStoreDraftBackend,
  fitsDeviceStore,
  type DurableDraftRowBackend
} from '../../../../drafts/durable-draft-rows'

const encodeLegacySlot = (value: unknown): string | null =>
  value === null ? null : JSON.stringify(value)

async function readLegacySlot(key: string): Promise<Map<string, MobileNativeChatSavedDraft>> {
  const raw = await AsyncStorage.getItem(key)
  try {
    return parseSavedDrafts(JSON.parse(raw ?? 'null'))
  } catch {
    return new Map()
  }
}

function legacyBackend(key: string, omittedText: Set<string>): DurableDraftRowBackend {
  return {
    read: async () => {
      try {
        return { ok: true, value: savedDraftsValue(await readLegacySlot(key)) }
      } catch {
        return { ok: false }
      }
    },
    write: async (value) => {
      const fitted = fitSavedDrafts(
        value,
        encodeLegacySlot,
        (encoded) => (encoded?.length ?? 0) <= PAGE_STORAGE_MAX_VALUE_CHARS,
        omittedText
      )
      // Page stores can resolve a dropped write; reading back what stuck makes the next save retry it.
      return (await persistMirroredReadBack(key, fitted)) === fitted
    }
  }
}

// Each load imports the legacy slot (a document on an older build can write it again), store tabs winning, then deletes it.
export function mobileNativeChatDraftBackend(
  rowKey: string,
  omittedText: Set<string>,
  legacyKey: string
): DurableDraftRowBackend {
  const store = readPageDeviceStore()
  if (!store?.available()) {
    return legacyBackend(legacyKey, omittedText)
  }
  const fit = (value: unknown) =>
    fitSavedDrafts(value, (fitted) => fitted, fitsDeviceStore, omittedText)
  const merge = store.compareDrafts ? mobileNativeChatDraftMerge(fit) : null
  const row = deviceStoreDraftBackend(store, rowKey, merge ? { merge: merge.recompose } : {})
  const write = async (value: unknown, signal?: AbortSignal) => {
    if (!merge) {
      return row.write(fit(value), signal)
    }
    const written = await row.write(merge.compose(value))
    if (written) {
      merge.landed()
    }
    unsavedDraftRows.mark(rowKey, !written)
    return written
  }
  return {
    startEarlyWrite: store.startEarlyWrite,
    readBack: async () => {
      const stored = await (row.readBack ?? row.read)()
      return stored.ok && merge ? { ok: true, value: merge.readBack(stored.value) } : stored
    },
    read: async () => {
      const [stored, legacy] = await Promise.all([
        row.read(),
        readLegacySlot(legacyKey).catch(() => new Map<string, MobileNativeChatSavedDraft>())
      ])
      if (stored.ok) {
        merge?.loaded(stored.value)
      }
      if (!stored.ok || legacy.size === 0) {
        return stored
      }
      const merged = new Map([...legacy, ...parseSavedDrafts(stored.value)])
      const value = savedDraftsValue(merged)
      if (await (merge ? write(value) : row.write(value))) {
        await persistMirroredReadBack(legacyKey, null)
      }
      return { ok: true, value }
    },
    write
  }
}
