// One project open in both apps, with workspaces of both in the folder they used to share.
import { expect, it, vi } from 'vitest'
import { getOfficialOrcaWorkspaceDir } from '../../../shared/orca-profiles/official-orca'
import type { Repo } from '../../../shared/repository/repo-types'
import type { WorktreeMeta } from '../../../shared/worktree/meta-types'
import { worktreeMeta } from '../../persistence/__fixtures__/wsl-mover/wsl-mover-profile-rows'
import { partialRuntimeStore } from '../../runtime/construction/test-context/runtime-store-partial-fixture'
import { assertMayDeleteRemovalTarget } from '../../runtime/workspaces/removal/runtime-worktree-removal-target'
import { executeWorktreeRemoval } from '../../workspaces/removal/execution/execute-worktree-removal'
import type { WorktreeIpcContext } from '../worktrees/worktree-ipc-context'
import { discoverWorkspaceCleanupRepo } from '../../workspaces/cleanup/scan/workspace-cleanup-worktree-listing'
import { synthesizeDisconnectedSshCleanupCandidates } from '../../workspaces/cleanup/scan/workspace-cleanup-disconnected-ssh'

vi.mock('../../../shared/orca-profiles/official-orca', async (original) => ({
  ...(await original<object>()),
  isSeparateFromOfficialOrca: () => true
}))

const repo: Repo = {
  id: 'app',
  path: '/home/me/app',
  displayName: 'app',
  badgeColor: '',
  addedAt: 0
}
const shared = `${getOfficialOrcaWorkspaceDir('/home/me')}/app`
const ours = `app::${shared}/ours`
const theirs = `app::${shared}/theirs`
const theirsElsewhere = 'app::/srv/their-folder/feature'
const metas: Record<string, WorktreeMeta> = {
  [ours]: {
    ...worktreeMeta('ours'),
    createdAt: 1,
    orcaCreatedAt: 1,
    orcaCreationSource: 'desktop'
  },
  [theirs]: worktreeMeta('theirs')
}
const store = partialRuntimeStore({
  getRepos: () => [repo],
  getRepo: () => repo,
  getProjects: () => [],
  getWorktreeMeta: (id) => metas[id],
  getWorktreeMetaForHost: (id) => metas[id],
  getAllWorktreeMeta: () => metas,
  getSettings: () => ({})
})
const row = (path: string, isMainWorktree = false) => ({
  path,
  head: 'a',
  branch: 'refs/heads/x',
  isBare: false,
  isMainWorktree
})

it.each([undefined, new Set([ours, theirs, theirsElsewhere])])(
  "suggests removing only this app's workspaces, targets: %s",
  async (targetWorktreeIds) => {
    const gitWorktrees = [
      row(repo.path, true),
      ...[ours, theirs, theirsElsewhere].map((id) => row(id.slice('app::'.length)))
    ]
    const found = await discoverWorkspaceCleanupRepo({
      store,
      repo,
      repoOwnerCount: 1,
      scannedAt: 2,
      targetWorktreeIds,
      includeAllWorkspaces: true,
      listing: {
        listRepo: async () => ({ route: { kind: 'local', hostId: 'local' }, gitWorktrees }),
        checkoutsByPath: async () => new Map(),
        withoutCompanionCheckouts: async (rows) => [...rows]
      }
    })
    const ids = 'result' in found ? [] : found.candidateWorktrees.map((worktree) => worktree.id)
    expect(ids).toEqual(targetWorktreeIds ? [ours] : [`app::${repo.path}`, ours])
  }
)

it("refuses to delete official Orca's workspace, from the window and from a command", async () => {
  const path = theirs.slice('app::'.length)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the refusal reads only the store.
  const context = { store } as unknown as WorktreeIpcContext
  for (const requireMissingCheckout of [false, true]) {
    await expect(
      executeWorktreeRemoval(
        context,
        { worktreeId: theirs, requireMissingCheckout, force: true, confirmedOtherApp: true },
        repo,
        'app',
        path,
        'local'
      )
    ).rejects.toThrow('left it in place')
  }
  await expect(
    assertMayDeleteRemovalTarget(store, { id: theirs, repoId: 'app', path }, repo, {
      hostId: 'local',
      confirmedOtherApp: true
    })
  ).rejects.toThrow('left it in place')
  await expect(
    assertMayDeleteRemovalTarget(
      store,
      { id: ours, repoId: 'app', path: ours.slice('app::'.length) },
      repo,
      { hostId: 'local' }
    )
  ).resolves.toBeUndefined()
})

it("deletes another app's workspace elsewhere only after a person confirmed it", async () => {
  const target = {
    id: theirsElsewhere,
    repoId: 'app',
    path: theirsElsewhere.slice('app::'.length)
  }
  const mayDelete = (confirmedOtherApp?: boolean) =>
    assertMayDeleteRemovalTarget(store, target, repo, { hostId: 'local', confirmedOtherApp })
  await expect(mayDelete()).rejects.toThrow('Only a person can delete it')
  await expect(mayDelete(true)).resolves.toBeUndefined()
})

it.each([undefined, new Set([ours, theirs])])(
  'keeps foreign workspaces out of disconnected SSH cleanup: %s',
  (targets) => {
    const sshRepo = { ...repo, connectionId: 'box' }
    const remote: Record<string, WorktreeMeta> = {
      [ours]: { ...metas[ours]!, hostId: 'ssh:box' },
      [theirs]: { ...metas[theirs]!, hostId: 'ssh:box' }
    }
    const sshStore = partialRuntimeStore({
      getWorktreeMeta: (id) => remote[id],
      getAllWorktreeMeta: () => remote
    })
    const rows = synthesizeDisconnectedSshCleanupCandidates(sshStore, sshRepo, 2, 1, targets, true)
    expect(rows.map((row) => row.worktreeId)).toEqual([ours])
  }
)
