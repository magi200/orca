import { verifyDraftRows, type DraftRow } from './verify-draft-rows'
import {
  hostRowKey,
  readPageDeviceStore,
  type PageDeviceStore
} from '../mobile-web-shell/bridge/page-storage/page-device-store'
import {
  DEVICE_STORE_MAX_VALUE_LENGTH,
  encodeDeviceStoreValue
} from '../device-store/device-store-value-codec'
import { deviceStoreDraftBackend } from './device-store-draft-backend'
import { bareDraftRowKey } from './draft-row-key'

export { deviceStoreDraftBackend }

// Typed text outlives the page: each owner keeps one row, saved after typing settles and at once when emptied.
const SAVE_DEBOUNCE_MS = 250

/** Where a row lives. A failed read leaves the row unloaded; a write answers whether it stuck. */
export type DurableDraftRowBackend = {
  // Only stores that apply writes in call order can start another before the first reply.
  startEarlyWrite?: PageDeviceStore['startEarlyWrite']
  read: () => Promise<{ readonly ok: true; readonly value: unknown } | { readonly ok: false }>
  // Verification must never migrate legacy drafts or clear an undecodable value.
  readBack?: DurableDraftRowBackend['read']
  write: (value: unknown, signal?: AbortSignal) => Promise<boolean>
}

export type DurableDraftRowOwner = {
  // Picked at the first load: the device store when the shell grants it, else the owner's fallback.
  backend: () => DurableDraftRowBackend
  // What the row should hold now; null removes it.
  snapshot: () => unknown
  needsWrite?: () => boolean
  saved?: (unchanged?: boolean) => void
  readFailed?: () => void
  // Hands back what the row held; the owner puts it back only where the input is still untouched.
  restore: (saved: unknown) => void
}

export type DurableDraftRow = {
  readonly key: string
  readonly state: () => 'pending' | 'loaded'
  /** Reads the row once per page; later calls wait for every earlier read and write. */
  load: (mode?: 'retry') => Promise<void>
  save: (timing: 'immediate' | 'deferred', edited?: boolean) => void
  tryEarlySave: () => void
  /** Re-read a shared row on reopen only when no local edit is outstanding. */
  refreshIfIdle: () => boolean
  persisted: (value: unknown, allowMemoryOnly?: boolean) => boolean
}

const rows = new Map<string, DraftRow>()

// One retry per row at most this often, however many hooks open it or saves land.
const READ_RETRY_MS = 10_000

// At most 3 UTF-8 bytes per code unit, gzip barely grows any input, base64 adds a third.
const fitsUnencoded = (json: string) => json.length * 4 + 1024 <= DEVICE_STORE_MAX_VALUE_LENGTH

/** A value past the store's cap is refused and would leave an older value behind, so owners keep none instead. */
export function fitsDeviceStore(value: unknown): boolean {
  if (fitsUnencoded(JSON.stringify(value))) {
    return true
  }
  return encodeDeviceStoreValue(value).length <= DEVICE_STORE_MAX_VALUE_LENGTH
}

/** `draft:<namespace>:<worktree or ''>:<id>`, under its computer (hostRowKey). */
export function durableDraftRowKey(
  hostId: string,
  namespace: string,
  worktreeId: string,
  id: string
): string {
  return hostRowKey(hostId, bareDraftRowKey(namespace, worktreeId, id))
}

/** The host and remote runtime a worktree lives on, so two hosts' same-named worktrees never share a draft. */
export type WorkspaceDraftScope = { hostId: string; executionHost?: string; worktreeId: string }

export function workspaceDraftRowKey(
  namespace: string,
  scope: WorkspaceDraftScope,
  id: string
): string {
  return durableDraftRowKey(
    scope.hostId,
    namespace,
    scope.worktreeId,
    `${scope.hostId}:${scope.executionHost ?? ''}:${id}`
  )
}

type DeviceStoreDraftOptions = { shrinkOverCap?: (value: unknown) => unknown }

// An older shell grants no store; there the row lives only as long as the page.
const MEMORY_BACKEND: DurableDraftRowBackend = {
  read: async () => ({ ok: true, value: null }),
  write: async () => true
}

/** The device store when the shell grants it, else memory only, as before the store existed. */
export function pageDraftRowBackend(
  key: string,
  options: DeviceStoreDraftOptions = {}
): DurableDraftRowBackend {
  const store = readPageDeviceStore()
  return store?.available() ? deviceStoreDraftBackend(store, key, options) : MEMORY_BACKEND
}

function enqueue(row: DraftRow, step: () => Promise<void>): Promise<void> {
  row.steps += 1
  row.chain = row.chain
    .then(step)
    .catch((error: unknown) => {
      console.warn('[draft-rows] a draft could not be saved; it is kept in memory', error)
    })
    .finally(() => {
      row.steps -= 1
      releaseIfIdle(row)
    })
  return row.chain
}

function releaseIfIdle(row: DraftRow): void {
  // A write that didn't land keeps the row, so a cleared draft can't come back from the store.
  if (
    row.onReleased &&
    row.steps === 0 &&
    row.timer === null &&
    !row.writeFailed &&
    rows.get(row.handle.key) === row
  ) {
    const onReleased = row.onReleased
    row.onReleased = null
    rows.delete(row.handle.key)
    onReleased()
  }
}

async function load(row: DraftRow, ignoreRetryWait = false): Promise<void> {
  if (row.state !== 'pending' || (!ignoreRetryWait && Date.now() < row.retryReadAt)) {
    return
  }
  row.backend ??= row.owner.backend()
  const read = await row.backend.read()
  if (!read.ok) {
    // A dropped or refused read is retried later, backend re-picked; until then the text stays in memory.
    row.retryReadAt = Date.now() + READ_RETRY_MS
    row.backend = null
    row.owner.readFailed?.()
    return
  }
  row.state = 'loaded'
  row.latestSnapshot = JSON.stringify(read.value ?? null)
  if (read.value !== null && read.value !== undefined) {
    row.owner.restore(read.value)
  }
}

async function write(row: DraftRow, claim?: () => AbortSignal): Promise<void> {
  if (row.state !== 'loaded' || !row.backend) {
    // Still unread: save again once a read may be retried, so the text doesn't stay only in memory.
    row.timer ??= setTimeout(() => flush(row), Math.max(0, row.retryReadAt - Date.now()))
    if (row.retryReadAt > 0) {
      row.owner.readFailed?.()
    }
    return
  }
  const value = row.owner.snapshot() ?? null
  const serialized = JSON.stringify(value)
  // Leave expensive retries of oversized drafts to the regular save.
  if (claim && !fitsUnencoded(serialized)) {
    return
  }
  row.editedSinceWrite = false
  const changed = serialized !== row.latestSnapshot || row.owner.needsWrite?.() === true
  if (!changed && !row.writeFailed) {
    row.owner.saved?.(true)
    return
  }
  row.latestSnapshot = serialized
  row.writeFailed = true
  const version = changed ? ++row.writeVersion : row.writeVersion
  if ((await row.backend.write(value, claim?.())) && row.writeVersion === version) {
    row.writeFailed = false
    if (!row.editedSinceWrite) {
      row.owner.saved?.()
    }
  }
}

function flush(row: DraftRow, hiding = false): void {
  if (row.timer !== null) {
    clearTimeout(row.timer)
    row.timer = null
  }
  row.hidingQueued ||= hiding
  // Why: a stalled store write would otherwise collect one queued write per typing pause.
  if (row.writeQueued) {
    return
  }
  row.writeQueued = true
  void enqueue(row, async () => {
    const queuedHiding = row.hidingQueued
    row.writeQueued = false
    row.hidingQueued = false
    await load(row, queuedHiding)
    await write(row)
  })
}

// The app going to the background may be the last chance before it is killed, so pending or failed saves run then.
function flushPendingOnHide(): void {
  if (document.visibilityState !== 'hidden') {
    return
  }
  for (const key of rows.keys()) {
    flushPendingDraftRow(key)
  }
}

export function flushPendingDraftRow(key: string): void {
  const row = rows.get(key)
  if (row && (row.timer !== null || row.writeFailed)) {
    // Possibly the last chance before a kill, so a read waiting to be retried is tried now.
    flush(row, true)
  }
}

let flushOnHideInstalled = false

/** One row per key for the page's life; the first owner to open a key keeps it. */
export function durableDraftRow(key: string, owner: DurableDraftRowOwner): DurableDraftRow {
  const existing = rows.get(key)
  if (existing) {
    return existing.handle
  }
  if (!flushOnHideInstalled && typeof document !== 'undefined') {
    flushOnHideInstalled = true
    document.addEventListener('visibilitychange', flushPendingOnHide)
  }
  const row: DraftRow = {
    owner,
    backend: null,
    chain: Promise.resolve(),
    state: 'pending',
    retryReadAt: 0,
    latestSnapshot: undefined,
    writeFailed: false,
    writeVersion: 0,
    editedSinceWrite: false,
    timer: null,
    writeQueued: false,
    hidingQueued: false,
    steps: 0,
    loading: null,
    onReleased: null,
    handle: {
      key,
      state: () => row.state,
      // Why join: an editor asks again on every keystroke while a read is stalled. A joining call
      // waits for the queue's tail, so it still settles after writes queued since that read.
      load: (mode) => {
        if (row.loading) {
          return row.chain
        }
        row.loading = enqueue(row, () => load(row, mode === 'retry')).finally(() => {
          row.loading = null
        })
        return row.loading
      },
      persisted: (value, allowMemoryOnly = false) =>
        row.state === 'loaded' &&
        (row.backend !== MEMORY_BACKEND || value === null || allowMemoryOnly) &&
        !row.writeFailed &&
        row.latestSnapshot === JSON.stringify(value),
      refreshIfIdle: () => {
        if (
          row.state !== 'loaded' ||
          row.loading ||
          row.steps ||
          row.timer !== null ||
          row.writeFailed ||
          row.backend === MEMORY_BACKEND
        ) {
          return false
        }
        row.state = 'pending'
        row.backend = null
        row.retryReadAt = 0
        return true
      },
      tryEarlySave: () => {
        // An oversized draft can still block a reload without needing another snapshot.
        if (!row.steps && (row.timer !== null || row.writeFailed)) {
          // A lost early reply must not block the scheduled save or next edit.
          row.backend?.startEarlyWrite?.(key, (claim) => write(row, claim))
        }
      },
      save: (timing, edited) => {
        // A late reply still records what landed, but cannot clear a newer edit.
        row.editedSinceWrite ||= edited === true
        if (timing === 'immediate') {
          flush(row)
          return
        }
        row.timer ??= setTimeout(() => flush(row), SAVE_DEBOUNCE_MS)
      }
    }
  }
  rows.set(key, row)
  return row.handle
}

/** Flush pending edits once, without rewriting a failed or already settled row to force a match. */
export async function prepareDraftReload(): Promise<() => boolean> {
  const saving = [...rows.values()].filter((r) => r.timer !== null || r.steps)
  saving.filter((row) => row.timer !== null).forEach((row) => flush(row, true))
  await Promise.all(saving.map((row) => row.chain))
  return verifyDraftRows(rows)
}

/** Snapshots of the drafts open here, as JSON. */
export const savedDraftRows = (): Map<string, string> =>
  new Map([...rows].map(([key, row]) => [key, row.writeFailed ? '' : (row.latestSnapshot ?? '')]))

/**
 * Forgets a closed row once nothing is pending, so documents the page has left don't pile up.
 * `onReleased` runs when it goes; opening the key again first keeps it.
 */
export function releaseDurableDraftRow(key: string, onReleased: () => void): void {
  const row = rows.get(key)
  if (!row) {
    onReleased()
    return
  }
  row.onReleased = onReleased
  releaseIfIdle(row)
}

/** Cancels a pending release: the row's owner opened the key again. */
export function keepDurableDraftRow(key: string): void {
  const row = rows.get(key)
  if (row) {
    row.onReleased = null
  }
}

export function resetDurableDraftRowsForTests(): void {
  for (const row of rows.values()) {
    if (row.timer !== null) {
      clearTimeout(row.timer)
    }
  }
  rows.clear()
}
