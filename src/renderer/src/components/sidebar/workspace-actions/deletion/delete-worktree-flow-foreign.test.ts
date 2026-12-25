import { beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { runWorktreeBatchDelete, runWorktreeDelete } from './delete-worktree-flow'

const removed = vi.hoisted(() => vi.fn(async () => []))
vi.mock('./worktree-delete-execution', () => ({ runWorktreeDeletesInParallel: removed }))
vi.mock('../../../../../../shared/orca-profiles/official-orca', async (original) => ({
  ...(await original<object>()),
  isSeparateFromOfficialOrca: () => true
}))

const ID = 'web::/srv/work/fix'

function show(createdAt?: number): void {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the delete funnel reads only these row fields.
  const row = {
    id: ID,
    repoId: 'web',
    path: '/srv/work/fix',
    displayName: 'fix',
    isMainWorktree: false,
    createdAt
  } as Worktree
  useAppStore.setState({
    settings: { ...getDefaultSettings('/home/me'), skipDeleteWorktreeConfirm: true },
    repos: [{ id: 'web', path: '/srv/web', displayName: 'web', badgeColor: 'blue', addedAt: 0 }],
    worktreesByRepo: { web: [row] },
    activeModal: 'none',
    modalData: {}
  })
}

beforeEach(() => removed.mockClear())

it.each([
  ['one', () => runWorktreeDelete(ID)],
  ['a selection', () => runWorktreeBatchDelete([ID])]
])('always asks before deleting a workspace this app did not make: %s', (_name, run) => {
  show()
  run()
  expect(removed).not.toHaveBeenCalled()
  expect(useAppStore.getState().activeModal).toBe('delete-worktree')
  expect(useAppStore.getState().modalData).toMatchObject({ allowSkipConfirm: false })

  show(1)
  run()
  expect(removed).toHaveBeenCalledOnce()
  expect(useAppStore.getState().activeModal).toBe('none')
})
