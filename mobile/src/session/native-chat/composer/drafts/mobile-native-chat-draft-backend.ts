import { PAGE_STORAGE_MAX_VALUE_CHARS } from '../../../../mobile-web-shell/page-storage/page-storage-keys'
import { readPageDeviceStore } from '../../../../mobile-web-shell/bridge/page-storage/page-device-store'
import { persistMirroredReadBack } from '../../../../storage/mirrored-storage-keys'
import { unsavedDraftRows } from '../../../../drafts/unsaved-draft-rows'
import { mobileNativeChatDraftMerge } from './mobile-native-chat-draft-merge'
import {
  parseSavedDrafts,
  savedDraftsValue,
  type MobileNativeChatSavedDraft
} from './mobile-native-chat-saved-drafts'
import {
  deviceStoreDraftBackend,
  splitDraftRowKey,
  fitsDeviceStore,
  type DurableDraftRow,
  type DurableDraftRowBackend
} from '../../../../drafts/durable-draft-rows'
import { encodeLegacySlot, readLegacySlot } from './mobile-native-chat-fallback-draft-slot'
import type {
  ClearedTextSnapshot,
  PersistedDraftTracker
} from './mobile-native-chat-persisted-draft-tracker'
import {
  fitSavedDrafts,
  remainingUnmigratedLegacyDrafts
} from './mobile-native-chat-saved-draft-fit'

export type DraftStorage = {
  hostId: string
  heldBefore: ReadonlyMap<string, MobileNativeChatSavedDraft>
  row: DurableDraftRow
  omittedText: Set<string>
  snapshotClearSeq: number
  tracker: PersistedDraftTracker
  unmigratedLegacy: Map<string, MobileNativeChatSavedDraft> | null
  legacyPruneChain: Promise<void>
}

function pruneUnmigratedLegacy(
  workspace: DraftStorage,
  legacyKey: string,
  seq: number,
  value: unknown,
  kept: ReadonlyMap<string, MobileNativeChatSavedDraft>,
  clearedText: ClearedTextSnapshot
): Promise<void> {
  if (!workspace.unmigratedLegacy) {
    return Promise.resolve()
  }
  const run = async (): Promise<void> => {
    if (!workspace.unmigratedLegacy || !workspace.tracker.isCurrentCommit(seq)) {
      return
    }
    const remaining = remainingUnmigratedLegacyDrafts(
      workspace.unmigratedLegacy,
      workspace.tracker.movedTabs(),
      value,
      kept,
      clearedText
    )
    const nextLegacy = encodeLegacySlot(savedDraftsValue(remaining))
    try {
      if (
        (await persistMirroredReadBack(legacyKey, nextLegacy)) === nextLegacy &&
        workspace.tracker.isCurrentCommit(seq)
      ) {
        workspace.unmigratedLegacy = remaining.size > 0 ? remaining : null
        workspace.tracker.clearObservedClears(clearedText.seq)
      }
    } catch {
      // Retry legacy cleanup on the next successful device-store save.
    }
  }
  workspace.legacyPruneChain = workspace.legacyPruneChain.then(run, run)
  return workspace.legacyPruneChain
}

type DraftSaveStatus = {
  committed: (omitted: Set<string>, unsaved: Set<string>) => void
  failed: (unconfirmed: boolean) => void
}

function legacyBackend(
  key: string,
  workspace: DraftStorage,
  status: DraftSaveStatus
): DurableDraftRowBackend {
  return {
    read: async () => {
      try {
        const drafts = await readLegacySlot(key)
        workspace.tracker.resetFromRead(drafts)
        return { ok: true, value: savedDraftsValue(drafts) }
      } catch {
        return { ok: false }
      }
    },
    write: async (value) => {
      const clearedText = workspace.tracker.snapshotClearedText()
      if (workspace.tracker.hasUnconfirmedWrite()) {
        const readAtSeq = workspace.tracker.writeSeq()
        try {
          workspace.tracker.reconcile(readAtSeq, await readLegacySlot(key))
        } catch {
          if (readAtSeq === workspace.tracker.writeSeq()) {
            status.failed(true)
          }
          return false
        }
      }
      const hadUnconfirmedWrite = workspace.tracker.hasUnconfirmedWrite()
      const seq = workspace.tracker.beginWrite()
      const { encoded, kept, omittedText, unsavedTabs } = fitSavedDrafts(
        value,
        encodeLegacySlot,
        (candidate) => (candidate?.length ?? 0) <= PAGE_STORAGE_MAX_VALUE_CHARS,
        {
          persisted: workspace.tracker.current(),
          clearedText: workspace.tracker.clearedTabsFor(clearedText)
        }
      )
      // Page stores can resolve a dropped write; reading back what stuck makes the next save retry it.
      const ok = await persistMirroredReadBack(key, encoded).then(
        (stored) => stored === encoded,
        () => false
      )
      if (ok) {
        if (workspace.tracker.commit(seq, kept, clearedText.seq)) {
          status.committed(omittedText, unsavedTabs)
        }
      } else {
        workspace.tracker.markAmbiguous(seq)
        if (seq === workspace.tracker.writeSeq()) {
          status.failed(hadUnconfirmedWrite)
        }
      }
      return ok
    }
  }
}

// Each load imports the legacy slot (a document on an older build can write it again), store tabs winning, then deletes it.
export function mobileNativeChatDraftBackend(
  workspace: DraftStorage,
  legacyKey: string,
  status: DraftSaveStatus
): DurableDraftRowBackend {
  const store = readPageDeviceStore(workspace.hostId)
  if (!store?.available()) {
    return legacyBackend(legacyKey, workspace, status)
  }
  const fit = (
    value: unknown,
    persisted: ReadonlyMap<string, MobileNativeChatSavedDraft>,
    clearedText: ClearedTextSnapshot
  ) =>
    fitSavedDrafts(value, (fitted) => fitted, fitsDeviceStore, {
      persisted,
      unmigratedLegacy: workspace.unmigratedLegacy
        ? workspace.tracker.rekey(workspace.unmigratedLegacy)
        : undefined,
      clearedText: workspace.tracker.clearedTabsFor(clearedText, workspace.unmigratedLegacy)
    })
  let mergedFit: ReturnType<typeof fit>
  const merge = store.compareDrafts
    ? mobileNativeChatDraftMerge((value, stored) => {
        mergedFit = fit(value, stored, workspace.tracker.snapshotClearedText())
        return mergedFit.encoded
      })
    : null
  const row = deviceStoreDraftBackend(
    store,
    splitDraftRowKey(workspace.row.key).storeKey,
    merge ? { merge: merge.recompose } : {}
  )

  return {
    startEarlyWrite: store.startEarlyWrite,
    followOtherPages: store.followOtherPages,
    readBack: async () => {
      const stored = await (row.readBack ?? row.read)()
      return stored.ok && merge ? { ok: true, value: merge.readBack(stored.value) } : stored
    },
    read: async () => {
      workspace.heldBefore = workspace.tracker.current()
      const [stored, legacy] = await Promise.all([
        row.read(),
        readLegacySlot(legacyKey).catch(() => new Map<string, MobileNativeChatSavedDraft>())
      ])
      if (!stored.ok) {
        return stored
      }
      merge?.loaded(stored.value)
      const storedDrafts = parseSavedDrafts(stored.value)
      if (legacy.size === 0) {
        workspace.tracker.resetFromRead(storedDrafts)
        return stored
      }
      const merged = new Map([...legacy, ...storedDrafts])
      const value = savedDraftsValue(merged)
      workspace.tracker.resetFromRead(storedDrafts)
      const seq = workspace.tracker.beginWrite()
      workspace.unmigratedLegacy = new Map(
        [...legacy].filter(([tabId]) => !storedDrafts.has(tabId))
      )
      const migrated = await row.write(merge ? merge.compose(value) : value)
      if (migrated) {
        const kept = merge?.landed() ?? merged
        workspace.tracker.commit(seq, kept)
        await pruneUnmigratedLegacy(
          workspace,
          legacyKey,
          seq,
          value,
          kept,
          workspace.tracker.snapshotClearedText()
        )
      } else {
        workspace.tracker.markAmbiguous(seq)
      }
      return { ok: true, value }
    },
    write: async (value, signal) => {
      const clearedText = workspace.tracker.snapshotClearedText()
      // Reconcile the durable row before an over-cap replacement if any earlier write is unconfirmed.
      if (!merge && workspace.tracker.hasUnconfirmedWrite() && !fitsDeviceStore(value)) {
        const readAtSeq = workspace.tracker.writeSeq()
        const live = await row.read()
        if (!live.ok) {
          if (readAtSeq === workspace.tracker.writeSeq()) {
            status.failed(true)
          }
          return false
        }
        workspace.tracker.reconcile(readAtSeq, parseSavedDrafts(live.value))
      }
      const hadUnconfirmedWrite = workspace.tracker.hasUnconfirmedWrite()
      const seq = workspace.tracker.beginWrite()
      const save = merge
        ? { encoded: merge.compose(value), landed: merge.landed }
        : fit(value, workspace.tracker.current(), clearedText)
      const ok = await row.write(save.encoded, signal)
      if (merge) {
        unsavedDraftRows.mark(workspace.row.key, !ok)
      }
      if (ok) {
        const kept = 'landed' in save ? save.landed() : save.kept
        if (workspace.tracker.commit(seq, kept, clearedText.seq, workspace.unmigratedLegacy)) {
          const result = 'landed' in save ? mergedFit : save
          status.committed(result.omittedText, result.unsavedTabs)
          await pruneUnmigratedLegacy(workspace, legacyKey, seq, value, kept, clearedText)
        }
      } else {
        workspace.tracker.markAmbiguous(seq)
        if (seq === workspace.tracker.writeSeq()) {
          status.failed(hadUnconfirmedWrite)
        }
      }
      return ok
    }
  }
}
