import type {
  DurableDraftRow,
  DurableDraftRowBackend,
  DurableDraftRowOwner
} from './durable-draft-rows'

export type DraftRow = {
  owner: DurableDraftRowOwner
  backend: DurableDraftRowBackend | null
  // Every read and write of the row runs in order, the load first.
  chain: Promise<void>
  state: 'pending' | 'loaded'
  // After a failed read, no hook or save reads again until then; the text stays in memory meanwhile.
  retryReadAt: number
  // Concurrent writes of the same snapshot need just one acknowledgment.
  latestSnapshot: string | undefined
  // What the store is known to hold: a write that failed is in `latestSnapshot` alone.
  confirmed: string
  // Hashes of saves nobody confirmed. One the store turns out to hold is this page's own, not another's.
  unconfirmed: Set<string>
  // The last read failed, so the row is not written: it could hold another page's text.
  behind: boolean
  // Another page may be writing the row now.
  shared: boolean
  // Called once it no longer is.
  returns: (() => void)[]
  unfollow: (() => void) | undefined
  // The last write didn't land, so the store may still hold what it was replacing.
  writeFailed: boolean
  writeVersion: number
  editedSinceWrite: boolean
  timer: ReturnType<typeof setTimeout> | null
  // A write is queued and not started; it snapshots when it runs, so a second would add nothing.
  writeQueued: boolean
  hidingQueued: boolean
  // Reads and writes queued or running; a row with any is released only once they settle.
  steps: number
  // The one read queued or running, which every load joins.
  loading: Promise<void> | null
  loadingIsRetry: boolean
  // Set when the row's owner closed it; runs when the row is dropped.
  onReleased: (() => void) | null
  handle: DurableDraftRow
}

// Run the last check synchronously at reload, including changes to earlier rows while later reads ran.
export async function verifyDraftRows(rows: ReadonlyMap<string, DraftRow>): Promise<() => boolean> {
  const checked = [...rows.values()].map((row) => ({
    row,
    version: row.writeVersion,
    expected: row.latestSnapshot
  }))
  const verified = await Promise.all(
    checked.map(async ({ row, expected }) => {
      if (row.writeFailed || row.state !== 'loaded' || !row.backend) {
        return false
      }
      const stored = await (row.backend.readBack ?? row.backend.read)()
      return stored.ok && JSON.stringify(stored.value) === expected
    })
  ).catch(() => [false])
  return () =>
    rows.size === checked.length &&
    verified.every(Boolean) &&
    checked.every(
      ({ row, version }) =>
        rows.get(row.handle.key) === row &&
        row.writeVersion === version &&
        !row.writeFailed &&
        !row.steps &&
        row.timer === null
    )
}
