import { execFileSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Repo } from '../../../shared/repository/repo-types'
import type { WorktreeMeta } from '../../../shared/worktree/meta-types'
import { hasOwnCreationRecord } from '../../../shared/worktree/visibility/own-creation-record'
import { mergeWorktreeMetaForWrite } from '../../persistence/loading-store/worktree-metadata/worktree-meta-write-normalization'
import type { WorktreeRemovalRecord } from '../removal/worktree-removal-records'
import { failedWorktreeRemovals } from '../removal/worktree-removal-table'
import {
  assertMayDeleteCheckout,
  markRestoredCheckout,
  settleOwnCheckouts
} from './settle-own-checkouts'

const separate = vi.hoisted(() => ({ value: true }))
vi.mock('../../../shared/orca-profiles/official-orca', async (original) => ({
  ...(await original<object>()),
  isSeparateFromOfficialOrca: () => separate.value
}))

let root: string
let repo: Repo
let records: Record<string, WorktreeMeta>
const git = (...args: string[]) =>
  execFileSync('git', ['-C', repo.path, ...args], { stdio: 'pipe' })
const checkoutAt = (name: string) => {
  const path = join(root, 'workspaces', name)
  return { id: `app::${path}`, path }
}
const markOf = (name: string) => join(repo.path, '.git', 'worktrees', name, 'orcavip-created')
const MADE = Date.UTC(2026, 0, 1)
const LATER = MADE + 60_000
const add = (name: string, writtenAt = MADE) => {
  const checkout = checkoutAt(name)
  git('worktree', 'add', '--detach', checkout.path)
  utimesSync(join(checkout.path, '.git'), new Date(writtenAt), new Date(writtenAt))
  return checkout
}
const replace = (name: string) => {
  git('worktree', 'remove', '--force', checkoutAt(name).path)
  return add(name, LATER)
}
const store: Parameters<typeof settleOwnCheckouts>[0] = {
  getAllWorktreeMeta: () => records,
  getAllWorktreeMetaForHost: () => records,
  getWorktreeMetaForHost: (id) => records[id],
  setWorktreeMeta: ({ id }, updates) =>
    (records[id] = mergeWorktreeMetaForWrite(records[id], updates))
}
const record = (id: string, updates: Partial<WorktreeMeta>) => {
  records[id] = mergeWorktreeMetaForWrite(undefined, updates)
}
const isOwn = async (checkout: { id: string; path: string }) =>
  (await settleOwnCheckouts(store, repo, [checkout])).has(checkout.id)
const mayDelete = (checkout: { id: string; path: string }, confirmedOtherApp = false) =>
  assertMayDeleteCheckout(store, repo, checkout, () => records[checkout.id], { confirmedOtherApp })

beforeEach(() => {
  separate.value = true
  root = mkdtempSync(join(tmpdir(), 'own-checkouts-'))
  records = {}
  repo = { id: 'app', path: join(root, 'app'), displayName: 'app', badgeColor: '', addedAt: 1 }
  execFileSync('git', ['init', '-q', repo.path])
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'start')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('knows its own workspace, also from before it marked them', async () => {
  const fix = add('fix')
  record(fix.id, { orcaCreatedAt: MADE })
  expect(await isOwn(fix)).toBe(true)
  await expect(mayDelete(fix)).resolves.toBeUndefined()
})

it('does not take a new checkout at the same path for its own', async () => {
  record(add('fix').id, { orcaCreatedAt: MADE, displayName: 'kept' })
  expect(await isOwn(checkoutAt('fix'))).toBe(true)
  const other = replace('fix')
  await expect(mayDelete(other)).rejects.toThrow('A different checkout is now at')
  expect(hasOwnCreationRecord(records[other.id])).toBe(false)
  expect(records[other.id].displayName).toBe('kept')
  expect(await isOwn(other)).toBe(false)
  // Asked again, now knowing that it is another one, a person decides.
  await expect(mayDelete(other)).rejects.toThrow('Only a person can delete it')
  await expect(mayDelete(other, true)).resolves.toBeUndefined()
  expect(existsSync(other.path)).toBe(true)
})

it.each([
  [
    'a checkout that cannot be read',
    (path: string) => {
      rmSync(join(path, '.git'))
      mkdirSync(join(path, '.git'))
    }
  ],
  ['a mark without its time', () => writeFileSync(markOf('fix'), '')]
])('takes %s for another one, whatever its record says', async (_name, spoil) => {
  const fix = add('fix')
  record(fix.id, { orcaCreatedAt: MADE, displayName: 'kept' })
  expect(await isOwn(fix)).toBe(true)
  spoil(fix.path)
  expect(await isOwn(fix)).toBe(false)
  // Looking alone does not cost the record: it may be readable again later.
  expect(records[fix.id].orcaCreatedAt).toBe(MADE)
  await expect(mayDelete(fix)).rejects.toThrow('A different checkout is now at')
  await expect(mayDelete(fix)).rejects.toThrow('Only a person can delete it')
  await expect(mayDelete(fix, true)).resolves.toBeUndefined()
})

it('may finish an own delete that left files without their .git', async () => {
  const fix = add('fix')
  record(fix.id, { orcaCreatedAt: MADE })
  rmSync(join(fix.path, '.git'))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only whether there is an entry counts here.
  failedWorktreeRemovals.set(fix.id, {
    worktreeId: fix.id,
    worktreePath: fix.path
  } as WorktreeRemovalRecord)
  try {
    await expect(mayDelete(fix)).resolves.toBeUndefined()
  } finally {
    failedWorktreeRemovals.delete(fix.id)
  }
})

it('finds its own workspace again after the project was removed and added', async () => {
  const fix = add('fix')
  record(fix.id, { orcaCreatedAt: MADE })
  await isOwn(fix)
  records = {}
  await expect(mayDelete(fix)).resolves.toBeUndefined()
  expect(records[fix.id].createdAt).toBe(MADE)
})

it('keeps knowing an extra checkout once its multi-repo workspace is gone', async () => {
  const web = checkoutAt('web')
  const api = add('api')
  const marker = lstatSync(join(api.path, '.git'))
  record(web.id, {
    orcaCreatedAt: MADE,
    taskFolderMembers: [
      {
        memberId: 'api',
        displayName: 'api',
        kind: 'git',
        sourcePath: repo.path,
        checkoutPath: api.path,
        relativePath: 'api',
        gitMarkerInode: `${marker.dev}:${marker.ino}`
      }
    ]
  })
  expect(await isOwn(api)).toBe(true)
  // It gets no row of its own while its workspace is there.
  expect(records[api.id]).toBeUndefined()
  delete records[web.id]
  expect(await isOwn(api)).toBe(true)
  expect(hasOwnCreationRecord(records[api.id])).toBe(true)
})

it('takes a restored workspace for its own, and a missing one by its record', async () => {
  record(add('fix').id, { orcaCreatedAt: MADE })
  const restored = replace('fix')
  await markRestoredCheckout(restored.path)
  expect(await isOwn(restored)).toBe(true)
  rmSync(restored.path, { recursive: true, force: true })
  expect(await isOwn(restored)).toBe(true)
  expect(await isOwn(add('theirs'))).toBe(false)
})

it("changes nothing under upstream's own name", async () => {
  separate.value = false
  const fix = add('fix')
  record(fix.id, { orcaCreatedAt: 1 })
  expect(await isOwn(fix)).toBe(true)
  expect(records[fix.id].orcaCreatedAt).toBe(1)
  expect(existsSync(markOf('fix'))).toBe(false)
})
