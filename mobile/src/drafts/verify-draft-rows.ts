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
  // Set when the row's owner closed it; runs when the row is dropped.
  onReleased: (() => void) | null
  handle: DurableDraftRow
}

export async function verifyDraftRows(rows: ReadonlyMap<string, DraftRow>): Promise<boolean> {
  // A successful write can still clear an oversized document or omit a chat that did not fit.
  const verified = await Promise.all(
    [...rows.values()].map(async (row) => {
      if (row.writeFailed || row.state !== 'loaded' || !row.backend) {
        return false
      }
      const expected = row.latestSnapshot
      if (expected === 'null') {
        return true
      }
      const stored = await row.backend.read()
      return (
        stored.ok && JSON.stringify(stored.value) === expected && row.latestSnapshot === expected
      )
    })
  ).catch(() => [false])
  return (
    verified.every(Boolean) &&
    [...rows.values()].every((row) => !row.writeFailed && !row.steps && row.timer === null)
  )
}
