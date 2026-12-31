import { expect, it, vi } from 'vitest'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { requestWorktreeRemove } from './worktree-remove-request'

vi.mock('#shared/orca-profiles/official-orca', async (original) => ({
  ...(await original<object>()),
  isSeparateFromOfficialOrca: () => true
}))

it.each([
  ['its own', 1, false],
  ["another app's", undefined, true]
])('confirms a delete as the sheet asked it: %s', async (_name, createdAt, confirmed) => {
  const sendRequest = vi.fn(async (_method: string, _params?: unknown) => ({
    id: '1',
    ok: true as const,
    result: { removed: true },
    _meta: { runtimeId: 'r' }
  }))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a delete only sends a request.
  const client = { sendRequest } as unknown as RpcClient
  const row = { worktreeId: 'web::/srv/work/fix', createdAt }
  await requestWorktreeRemove(client, row, { runHooks: false, force: false }, () => {})
  const params = sendRequest.mock.calls[0]?.[1]
  expect(params).toMatchObject({
    worktree: 'id:web::/srv/work/fix',
    force: true,
    keepUncommittedChanges: true
  })
  expect(JSON.stringify(params).includes('confirmedOtherApp')).toBe(confirmed)
})
