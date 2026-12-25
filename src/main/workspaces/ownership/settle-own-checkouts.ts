import { homedir } from 'node:os'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { mapWithConcurrency } from '../../../shared/concurrency/map-with-concurrency'
import { isSeparateFromOfficialOrca } from '../../../shared/orca-profiles/official-orca'
import type { Repo } from '../../../shared/repository/repo-types'
import { hostWorktreeTarget } from '../../../shared/worktree/host-qualified-identity'
import { splitWorktreeIdForFilesystem } from '../../../shared/worktree/id'
import type { WorktreeMeta } from '../../../shared/worktree/meta-types'
import { differentCheckoutAtPathError } from '../../../shared/worktree/removal/removal'
import {
  assertMayDeleteWithRecord,
  hasOwnCreationRecord
} from '../../../shared/worktree/visibility/own-creation-record'
import { canonicalWorktreePath } from '../../git/worktrees/catalog/worktree-path-comparison'
import { listCompanionCheckouts } from '../../ipc/workspace-cleanup/workspace-cleanup-companion-checkouts'
import {
  readAllWorktreeMetaForHost,
  readWorktreeMetaForHost
} from '../../persistence/host-qualified-worktree-meta'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { companionMarkerInodeMatches } from '../../runtime/workspaces/task-folder/companion-marker-identity'
import { resolveWorktreeRemovalMetadata } from '../removal/worktree-removal-repo-owner'
import { failedWorktreeRemovals } from '../removal/worktree-removal-table'
import { markOwnCheckout, readLinkedCheckout } from './own-checkout-mark'

type OwnershipStore = Pick<
  RuntimeStore,
  'getAllWorktreeMeta' | 'getAllWorktreeMetaForHost' | 'getWorktreeMetaForHost' | 'setWorktreeMeta'
>
type Checkout = { id: string; path: string }
type Companion = { createdAt: number; markerInode?: string }

const CHECKS_AT_ONCE = 8
/** File times can be coarse, and WSL's clock can run a little ahead. */
const CLOCK_SLACK_MS = 2_000

/** The extra checkouts of this app's multi-repo workspaces, which have no record of their own. */
function readCompanions(store: OwnershipStore): Map<string, Companion> {
  const companions = new Map<string, Companion>()
  const allMeta = readAllWorktreeMetaForHost(store, LOCAL_EXECUTION_HOST_ID)
  for (const [worktreeId, meta] of Object.entries(allMeta)) {
    const parsed = meta.taskFolderMembers && splitWorktreeIdForFilesystem(worktreeId)
    if (!parsed || !hasOwnCreationRecord(meta)) {
      continue
    }
    const workspace = { path: parsed.worktreePath, taskFolderMembers: meta.taskFolderMembers }
    for (const { member, pathKeys } of listCompanionCheckouts(workspace)) {
      for (const key of pathKeys) {
        companions.set(key, {
          createdAt: meta.orcaCreatedAt ?? meta.createdAt ?? Date.now(),
          ...(member.gitMarkerInode ? { markerInode: member.gitMarkerInode } : {})
        })
      }
    }
  }
  return companions
}

const WITHOUT_RECORD: Partial<WorktreeMeta> = {
  orcaCreatedAt: undefined,
  orcaCreationSource: undefined,
  orcaCreationWorkspaceLayout: undefined,
  createdAt: undefined,
  createdWithAgent: undefined
}

/** Makes the creation records say what the checkouts on disk say: a record is found by path, and the path
 *  may since have got another checkout, or lost its record with its project. Returns the ids of this app's
 *  own checkouts. One that cannot be read is not among them, but keeps its record: it may be readable later. */
export async function settleOwnCheckouts(
  store: OwnershipStore,
  repo: Repo,
  checkouts: readonly Checkout[],
  wslDistro?: string
): Promise<ReadonlySet<string>> {
  const recorded = (id: string): WorktreeMeta | undefined =>
    readWorktreeMetaForHost(store, id, LOCAL_EXECUTION_HOST_ID)
  if (!isSeparateFromOfficialOrca() || getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
    return new Set(checkouts.map(({ id }) => id))
  }
  // Reads every record, so only for a checkout without one.
  let companions: ReturnType<typeof readCompanions> | undefined
  const companionAt = (path: string) =>
    (companions ??= readCompanions(store)).get(canonicalWorktreePath(path))
  const own = await mapWithConcurrency(checkouts, CHECKS_AT_ONCE, async ({ id, path }) => {
    const found = await readLinkedCheckout(path, wslDistro)
    const record = recorded(id)
    const hasRecord = hasOwnCreationRecord(record)
    if (found === 'absent') {
      return hasRecord
    }
    if (!found) {
      // What an unfinished delete of its own left behind; the retry checks that it is still that.
      return hasRecord && failedWorktreeRemovals.has(id)
    }
    const target = hostWorktreeTarget({ id, hostId: LOCAL_EXECUTION_HOST_ID })
    if (found.markedAt !== undefined) {
      if (!hasRecord && !companionAt(path)) {
        store.setWorktreeMeta(target, { orcaCreatedAt: found.markedAt, createdAt: found.markedAt })
      }
      return true
    }
    const companion = hasRecord ? undefined : companionAt(path)
    if (companion?.markerInode && companionMarkerInodeMatches(companion.markerInode, found.inode)) {
      await markOwnCheckout(found.gitDir, companion.createdAt)
      return true
    }
    if (!hasRecord) {
      return false
    }
    const recordedAt = record?.orcaCreatedAt ?? record?.createdAt
    if (recordedAt === undefined || found.writtenAt <= recordedAt + CLOCK_SLACK_MS) {
      await markOwnCheckout(found.gitDir, recordedAt ?? found.writtenAt)
      return true
    }
    // Made after this app's own workspace at this path, by another app or by hand.
    store.setWorktreeMeta(target, WITHOUT_RECORD)
    return false
  })
  return new Set(checkouts.filter((_, index) => own[index]).map(({ id }) => id))
}

/** Before a delete, whoever asks for it. Only a person who was told that another app made the workspace may
 *  delete one that this app has no record of. A confirmation given for this app's own workspace does not
 *  cover what replaced it, and those in official OrcaVIP's own folder are never deleted. */
export async function assertMayDeleteCheckout(
  store: OwnershipStore,
  repo: Repo,
  checkout: Checkout,
  readRecord: () => WorktreeMeta | undefined,
  { wslDistro, confirmedOtherApp }: { wslDistro?: string; confirmedOtherApp?: boolean } = {}
): Promise<void> {
  const before = readRecord()
  const own = await settleOwnCheckouts(store, repo, [checkout], wslDistro)
  if (hasOwnCreationRecord(before) && !own.has(checkout.id)) {
    // So that the next request comes with the question for another app's workspace.
    store.setWorktreeMeta(
      hostWorktreeTarget({ id: checkout.id, hostId: LOCAL_EXECUTION_HOST_ID }),
      WITHOUT_RECORD
    )
    throw differentCheckoutAtPathError(checkout.path)
  }
  const isLocal = getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
  // An extra checkout of a multi-repo workspace is this app's without a record of its own.
  if (!(isLocal && own.has(checkout.id))) {
    assertMayDeleteWithRecord(checkout.path, readRecord(), homedir(), confirmedOtherApp)
  }
}

/** The record to delete by, once `assertMayDeleteCheckout` allows it. */
export async function readRemovableRecord(
  store: Parameters<typeof resolveWorktreeRemovalMetadata>[0] & OwnershipStore,
  repo: Repo,
  checkout: Checkout & { hostId: ExecutionHostId },
  options: { wslDistro?: string; confirmedOtherApp?: boolean }
): Promise<WorktreeMeta | undefined> {
  const readRecord = () =>
    resolveWorktreeRemovalMetadata(store, repo.id, checkout.id, checkout.hostId)
  await assertMayDeleteCheckout(store, repo, checkout, readRecord, options)
  return readRecord()
}

/** After this app put an archived workspace back: its record is older than the new checkout. */
export async function markRestoredCheckout(path: string, wslDistro?: string): Promise<void> {
  const found = isSeparateFromOfficialOrca() ? await readLinkedCheckout(path, wslDistro) : null
  if (found && found !== 'absent' && found.markedAt === undefined) {
    await markOwnCheckout(found.gitDir, Date.now())
  }
}
