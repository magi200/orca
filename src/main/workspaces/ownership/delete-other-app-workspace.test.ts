// The real requests, on real Git, for a workspace that another app made in a folder somebody chose.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Repo } from '../../../shared/repository/repo-types'
import type { WorktreeMeta } from '../../../shared/worktree/meta-types'
import { CLI_AGENT_CALLER_CLIENT_CAPABILITY } from '../../../shared/remote-runtime/cli-agent-caller-capability'
import { listWorktreesStrict } from '../../git/worktrees/catalog/worktree-listing'
import { mergeWorktreeMetaForWrite } from '../../persistence/loading-store/worktree-metadata/worktree-meta-write-normalization'
import { partialRuntimeStore } from '../../runtime/construction/test-context/runtime-store-partial-fixture'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import {
  DESKTOP_RPC_CALLER,
  LOCAL_CLI_RPC_CALLER
} from '../../runtime/rpc/callers/rpc-caller-identity'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { WORKTREE_ARCHIVE_METHODS } from '../../runtime/rpc/methods/workspaces/worktree-archive-methods'
import { WORKTREE_METHODS } from '../../runtime/rpc/methods/workspaces/worktree'
import { installRealWorkerThreadChildProcesses } from '../../worker-thread-child-process/worker-thread-child-process-real.test-fixtures'
import { loadWorktreeRemovalRecords } from '../removal/worktree-background-removal'
import { closeWorktreeRemovalRecords } from '../removal/worktree-removal-table'

installRealWorkerThreadChildProcesses()
vi.mock('../../../shared/orca-profiles/official-orca', async (original) => ({
  ...(await original<object>()),
  isSeparateFromOfficialOrca: () => true
}))

// After any checkout of a test run, so the record is not older than its checkout.
const MADE_LATER = Date.UTC(2200, 0, 1)
const PHONE = { clientKind: 'mobile', pairedDeviceId: 'phone' } as const
const CLI_ON_A_PAIRING = {
  clientKind: 'runtime',
  pairedDeviceId: 'laptop',
  clientCapabilities: [CLI_AGENT_CALLER_CLIENT_CAPABILITY]
} as const

let root: string
let path: string
let id: string
let rpc: RpcDispatcher
let metas: Record<string, WorktreeMeta>
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    stdio: 'pipe'
  })

beforeEach(async () => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'other-app-')))
  const repo: Repo = {
    id: 'app',
    path: join(root, 'app'),
    displayName: 'app',
    badgeColor: '',
    addedAt: 1
  }
  path = join(root, 'chosen', 'app', 'fix')
  execFileSync('git', ['init', '-q', repo.path])
  writeFileSync(join(repo.path, '.gitignore'), 'secret.env\n')
  git(repo.path, 'add', '.')
  git(repo.path, 'commit', '-qm', 'start')
  git(repo.path, 'worktree', 'add', '-qb', 'fix', path)
  writeFileSync(join(path, 'secret.env'), 'only copy')
  writeFileSync(join(path, 'uncommitted.txt'), 'only copy')
  mkdirSync(join(root, 'records'))
  await loadWorktreeRemovalRecords(join(root, 'records'))
  id = `app::${(await listWorktreesStrict(repo.path))[1].path}`
  metas = {}
  const runtime = new OrcaRuntimeService(
    partialRuntimeStore({
      getRepos: () => [repo],
      getProjects: () => [],
      getRepo: () => repo,
      getAllWorktreeMeta: () => metas,
      getWorktreeMeta: (key) => metas[key],
      getWorktreeMetaForHost: (key) => metas[key],
      setWorktreeMeta: (target, updates) => {
        const key = typeof target === 'string' ? target : target.id
        return (metas[key] = mergeWorktreeMetaForWrite(metas[key], updates))
      },
      removeWorktreeMeta: (target) => {
        delete metas[typeof target === 'string' ? target : target.id]
      }
    })
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a removal only asks the provider for its processes.
  const provider = { listProcesses: async () => [] } as unknown as ReturnType<
    OrcaRuntimeService['parts']['host']['getLocalProvider']
  >
  vi.spyOn(runtime.parts.host, 'getLocalProvider').mockReturnValue(provider)
  vi.spyOn(runtime.parts.queries, 'listTerminals').mockResolvedValue({
    terminals: [],
    totalCount: 0,
    truncated: false
  })
  rpc = new RpcDispatcher({ runtime, methods: [...WORKTREE_METHODS, ...WORKTREE_ARCHIVE_METHODS] })
})
afterEach(async () => {
  vi.restoreAllMocks()
  await closeWorktreeRemovalRecords()
  rmSync(root, { recursive: true, force: true })
})

type Transport = Parameters<RpcDispatcher['dispatch']>[1]
async function ask(
  transport: Transport,
  params: Record<string, unknown> = {},
  method = 'worktree.rm'
): Promise<string> {
  const request = { id: '1', authToken: 't', method, params: { worktree: `id:${id}`, ...params } }
  const reply = await rpc.dispatch(request, transport)
  return reply.ok ? 'done' : reply.error.message
}
const FORCE = { force: true, allowUnverifiedPtyStop: true, waitForBackgroundRemoval: true }
const CONFIRMED = { ...FORCE, confirmedOtherApp: true }

const expectKept = (answer: string): void => {
  expect(answer).toContain('left it in place')
  expect(answer).toContain('Only a person can delete it')
  expect(existsSync(join(path, 'secret.env'))).toBe(true)
  expect(existsSync(join(path, 'uncommitted.txt'))).toBe(true)
}

it.each<[string, Transport, Record<string, unknown>]>([
  ['a command', { caller: LOCAL_CLI_RPC_CALLER }, { waitForBackgroundRemoval: true }],
  ['a forced command', { caller: LOCAL_CLI_RPC_CALLER }, FORCE],
  ['a command that claims a confirmation', { caller: LOCAL_CLI_RPC_CALLER }, CONFIRMED],
  ['a caller that does not say who it is', undefined, CONFIRMED],
  ['a command on another computer that claims one', CLI_ON_A_PAIRING, CONFIRMED],
  ['a window that did not ask', { caller: DESKTOP_RPC_CALLER }, FORCE],
  ['a phone that does not know the question', PHONE, FORCE]
])("keeps another app's workspace: %s", async (_name, transport, params) => {
  expectKept(await ask(transport, params))
})

it.each([{ caller: LOCAL_CLI_RPC_CALLER }, { caller: DESKTOP_RPC_CALLER }])(
  "does not archive another app's workspace",
  async (transport) => {
    expectKept(await ask(transport, {}, 'worktree.archive'))
    expectKept(await ask(transport, { confirmedOtherApp: true }, 'worktree.archive'))
  }
)

it.each<[string, Transport]>([
  ['window', { caller: DESKTOP_RPC_CALLER }],
  ['phone', PHONE]
])('deletes it once a person confirmed it in the %s', async (_name, transport) => {
  expect(await ask(transport, CONFIRMED)).toBe('done')
  expect(existsSync(path)).toBe(false)
})

it('still lets a command delete a workspace of its own', async () => {
  metas[id] = mergeWorktreeMetaForWrite(undefined, { orcaCreatedAt: MADE_LATER })
  expect(await ask({ caller: LOCAL_CLI_RPC_CALLER }, FORCE)).toBe('done')
  expect(existsSync(path)).toBe(false)
})
