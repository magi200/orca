import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { getOfficialOrcaName } from '../../../../../../shared/orca-profiles/official-orca'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import { getOtherAppWorkspacesWarning } from './delete-worktree-dialog-copy'
import { otherAppWorkspaces } from './worktree-delete-request'
import { runWorktreeDeletesInParallel } from './worktree-delete-execution'

vi.mock('../../../../../../shared/orca-profiles/official-orca', async (original) => ({
  ...(await original<object>()),
  isSeparateFromOfficialOrca: () => true
}))

const initial = useAppStore.getState()
afterEach(() => useAppStore.setState(initial, true))

const row = (name: string, createdAt?: number) =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the delete reads only these row fields.
  ({
    id: `web::/srv/work/${name}`,
    repoId: 'web',
    path: `/srv/work/${name}`,
    displayName: name,
    isMainWorktree: false,
    createdAt
  }) as Worktree

it('sends the confirmation only for the workspaces that the question named', async () => {
  const rows = [row('ours', 1), row('theirs')]
  const removeWorktree = vi.fn<typeof initial.removeWorktree>(async () => ({ ok: true }))
  useAppStore.setState({ worktreesByRepo: { web: rows }, removeWorktree })
  const named = otherAppWorkspaces(rows)
  expect(named.map(({ displayName }) => displayName)).toEqual(['theirs'])

  await runWorktreeDeletesInParallel(rows, {
    force: true,
    confirmedOtherApps: new Set(named.map(getWorktreeHostIdentity))
  })
  const sent = (name: string) =>
    removeWorktree.mock.calls.find(([target]) => target.id.endsWith(name))?.[2]
  expect(sent('theirs')).toMatchObject({ confirmedOtherApp: true })
  expect(sent('ours') ?? {}).not.toHaveProperty('confirmedOtherApp')
})

it('says how many are not its own, and whose they may be', () => {
  expect(getOtherAppWorkspacesWarning(0, 3)).toBeNull()
  expect(getOtherAppWorkspacesWarning(1, 1)).toBe(
    `OrcaVIP did not make this workspace. ${getOfficialOrcaName()} may still be using it.`
  )
  expect(getOtherAppWorkspacesWarning(1, 3)).toBe(
    `OrcaVIP did not make 1 of these workspaces. ${getOfficialOrcaName()} may still be using it.`
  )
  expect(getOtherAppWorkspacesWarning(2, 3)).toBe(
    `OrcaVIP did not make 2 of these workspaces. ${getOfficialOrcaName()} may still be using them.`
  )
})
