import { describe, expect, it, vi } from 'vitest'
import { getOfficialOrcaWorkspaceDir } from '../../orca-profiles/official-orca'
import type { WorktreeMeta } from '../meta-types'
import {
  assertMayDeleteWithRecord,
  belongsToOfficialOrca,
  maySuggestRemoval
} from './own-creation-record'
import { buildKnownOrcaWorkspaceLayouts, classifyWorktreeOwnership } from './ownership'

// Under upstream's own name both folders are one; the rule is judged as the separate app.
const names = vi.hoisted(() => ({ separate: true }))
vi.mock('../../orca-profiles/official-orca', async (original) => ({
  ...(await original<object>()),
  isSeparateFromOfficialOrca: () => names.separate
}))

const repo = { path: '/home/me/code/app' }
const official = getOfficialOrcaWorkspaceDir('/home/me')
const path = `${official}/app/feature`
const base: WorktreeMeta = {
  displayName: 'feature',
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 1
}
const own: WorktreeMeta = {
  ...base,
  createdAt: 1,
  orcaCreatedAt: 1,
  orcaCreationSource: 'desktop'
}
// What this app writes about any workspace it merely shows or pushes from.
const seen: WorktreeMeta = {
  ...base,
  instanceId: 'x',
  pushTarget: { remoteName: 'origin', branchName: 'feature' }
}

describe.each([true, false])('the old shared folder, nested: %s', (nestWorkspaces) => {
  const settings = {
    workspaceDir: '/home/me/own/workspaces',
    nestWorkspaces,
    workspaceDirHistory: [{ path: official, nestWorkspaces }]
  }
  const ownership = (meta?: WorktreeMeta) =>
    classifyWorktreeOwnership({
      repo,
      worktree: { path, isMainWorktree: false },
      meta,
      settings,
      knownOrcaLayouts: buildKnownOrcaWorkspaceLayouts(settings, repo)
    })

  it("keeps this app's workspaces and leaves official OrcaVIP's alone", () => {
    expect(ownership(own)).toBe('orca-managed')
    expect(ownership(seen)).toBe('external')
    expect(ownership()).toBe('external')
  })

  it('is not one of the folders this app looks after', () => {
    expect(buildKnownOrcaWorkspaceLayouts(settings, repo).map((layout) => layout.path)).toEqual([
      '/home/me/own/workspaces'
    ])
  })
})

it.each([
  path,
  `${getOfficialOrcaWorkspaceDir('C:\\Users\\me')}\\app\\feature`,
  `//wsl.localhost/Ubuntu${path}`,
  ...['/Users/me', '/root', '/mnt/c/Users/me'].map(
    (home) => `${getOfficialOrcaWorkspaceDir(home)}/app/feature`
  )
])('gives %s to official OrcaVIP unless this app has it on record', (place) => {
  expect(belongsToOfficialOrca(place, undefined)).toBe(true)
  expect(belongsToOfficialOrca(place, seen)).toBe(true)
  expect(belongsToOfficialOrca(place, own)).toBe(false)
})

it.each([
  `${getOfficialOrcaWorkspaceDir('D:\\')}\\app\\feature`,
  `${getOfficialOrcaWorkspaceDir('/srv')}/app/feature`
])('does not take %s, a folder somebody chose, for the default of official OrcaVIP', (place) => {
  expect(belongsToOfficialOrca(place, undefined)).toBe(false)
  // Somebody else's all the same: only a person who was told so may delete it.
  expect(() => assertMayDeleteWithRecord(place, undefined, '/home/me')).toThrow(
    'Only a person can delete it'
  )
  expect(() => assertMayDeleteWithRecord(place, undefined, '/home/me', true)).not.toThrow()
  expect(maySuggestRemoval(undefined)).toBe(false)
})

it('knows the default folder in a home that lies somewhere else', () => {
  const place = `${getOfficialOrcaWorkspaceDir('/srv/people/me')}/app/feature`
  expect(() => assertMayDeleteWithRecord(place, undefined, '/srv/people/me', true)).toThrow(
    `git worktree remove "${place}"`
  )
  expect(() => assertMayDeleteWithRecord(place, own, '/srv/people/me')).not.toThrow()
})

it('leaves other folders to the person who asks, but suggests only recorded workspaces', () => {
  expect(belongsToOfficialOrca('/srv/elsewhere/feature', undefined)).toBe(false)
  expect(maySuggestRemoval(undefined)).toBe(false)
  expect(maySuggestRemoval(seen)).toBe(false)
  expect(maySuggestRemoval(own)).toBe(true)
})

it("changes nothing under upstream's own name", () => {
  names.separate = false
  expect(belongsToOfficialOrca(path, undefined)).toBe(false)
  expect(maySuggestRemoval(undefined)).toBe(true)
  names.separate = true
})
