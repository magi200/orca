// Real git repositories, no network: what goes on a release, what is left out, and what stops it.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { applyPatches, chooseVersions, NEVER_OPTIONAL, optionalPatches, OWN_BASE, readStack } from './apply-patches.mjs'
import { config } from './lib.mjs'

function fixture(t) {
  const repo = mkdtempSync(path.join(tmpdir(), 'patches-'))
  t.after(() => rmSync(repo, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const commit = (files, message) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(repo, name)), { recursive: true })
      writeFileSync(path.join(repo, name), text)
    }
    git('add', '-A')
    git('commit', '-q', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'test')
  git('config', 'user.email', 'test@localhost')
  git('config', 'core.autocrlf', 'false')
  const old = commit({ 'app.txt': 'one\n', 'phone.txt': 'one\n', 'web.txt': 'one\n' }, 'old release')
  const patch = (id, files, trailers = '') => ({ id, commit: commit(files, `change ${id}\n\nPrivate-Patch: ${id}${trailers}`) })
  return { repo, git, commit, patch, old, read: (name) => readFileSync(path.join(repo, name), 'utf8') }
}
const none = () => false
const ids = (entries) => entries.map(({ id }) => id)

test('a conflict in an optional patch leaves out all of it and keeps the rest', (t) => {
  const { repo, git, commit, patch, old, read } = fixture(t)
  const patches = [patch('widget', { 'widget.txt': 'w\n' }), patch('widget', { 'phone.txt': 'widget\n' }), patch('web-login', { 'web.txt': 'login\n' })]
  git('checkout', '-q', old)
  const base = commit({ 'phone.txt': 'upstream\n' }, 'new release')
  const result = applyPatches({ repo, base, tag: 'v2', patches, optional: new Set(['widget']), shipped: none })
  assert.equal(result.conflict, null)
  assert.deepEqual(ids(result.applied), ['web-login'])
  assert.deepEqual(ids(result.skipped), ['widget'])
  assert.deepEqual(result.skipped[0].files, ['phone.txt'])
  assert.equal(read('phone.txt') + read('web.txt'), 'upstream\nlogin\n')
  assert.throws(() => read('widget.txt'))
})

test('a conflict in a required patch stops', (t) => {
  const { repo, git, commit, patch, old } = fixture(t)
  const patches = [patch('widget', { 'phone.txt': 'widget\n' }), patch('web-login', { 'web.txt': 'login\n' })]
  git('checkout', '-q', old)
  const base = commit({ 'web.txt': 'upstream\n' }, 'new release')
  const result = applyPatches({ repo, base, tag: 'v2', patches, optional: new Set(['widget']), shipped: none })
  assert.equal(result.conflict.id, 'web-login')
  assert.deepEqual(result.conflict.files, ['web.txt'])
})

test('a required patch that needs a left-out one stops too', (t) => {
  const { repo, git, commit, patch, old } = fixture(t)
  const patches = [patch('widget', { 'phone.txt': 'widget\n' }), patch('web-login', { 'phone.txt': 'widget\nlogin\n' })]
  git('checkout', '-q', old)
  const base = commit({ 'phone.txt': 'upstream\n' }, 'new release')
  assert.equal(applyPatches({ repo, base, tag: 'v2', patches, optional: new Set(['widget']), shipped: none }).conflict.id, 'web-login')
})

test('a patch whose pull request is in the release, or that changes nothing, is dropped', (t) => {
  const { repo, git, commit, patch, old } = fixture(t)
  const patches = [patch('fast', { 'app.txt': 'fast\n' }, '\nUpstream-PR: 7'), patch('same', { 'phone.txt': 'same\n' }), patch('web', { 'web.txt': 'x\n' })]
  git('checkout', '-q', old)
  const base = commit({ 'app.txt': 'reviewed\n', 'phone.txt': 'same\n' }, 'new release')
  const result = applyPatches({ repo, base, tag: 'v2', patches, optional: new Set(), shipped: (pull) => pull === '7' })
  assert.deepEqual(result.dropped.map(({ id, reason }) => [id, reason]), [['fast', 'upstream #7 is in v2'], ['same', 'v2 already contains the same change']])
  assert.deepEqual(ids(result.applied), ['web'])
})

test('a patch that only grew out of a shipped pull request stops, or is left out when optional', (t) => {
  const { repo, old, patch } = fixture(t)
  const options = { repo, base: old, tag: 'v2', patches: [patch('page', { 'web.txt': 'x\n' }, '\nBased-On-PR: 8')], shipped: (pull) => pull === '8' }
  assert.equal(applyPatches({ ...options, optional: new Set() }).conflict.shipped, '8')
  assert.deepEqual(ids(applyPatches({ ...options, optional: new Set(['page']) }).skipped), ['page'])
})

test('the version for the layout of the release is used', (t) => {
  const { repo, git, commit, patch, old, read } = fixture(t)
  const stack = [patch('fast', { 'phone.txt': 'fast\n' }), patch('web', { 'web.txt': 'x\n' })]
  git('checkout', '-q', old)
  const moved = commit({ 'new/phone.txt': 'one\n', 'phone.txt': 'moved\n' }, 'moved')
  const others = [patch('fast', { 'new/phone.txt': 'fast\n' }, '\nOnly-With: new/phone.txt')]
  const apply = (base) => applyPatches({ repo, base, tag: 'v2', patches: chooseVersions(repo, base, stack, others), optional: new Set(), shipped: none })
  assert.deepEqual(ids(apply(old).applied), ['fast', 'web'])
  assert.equal(read('phone.txt'), 'fast\n')
  const later = apply(moved)
  assert.deepEqual(ids(later.applied), ['fast', 'web'])
  assert.equal(later.applied[0].version, 'new/phone.txt')
  assert.equal(read('new/phone.txt'), 'fast\n')
})

test('a stack is read whole, down to the upstream commit it stands on', (t) => {
  const { repo, commit, patch, old } = fixture(t)
  const read = (options) => readStack({ repo, ref: 'HEAD', depth: 300, isUpstream: (sha) => sha === old, ...options })
  assert.throws(() => read(), /no commit with a Private-Patch/)
  const patches = Array.from({ length: 4 }, (_, index) => patch(`p${index}`, { 'app.txt': `${index}\n` }))
  assert.deepEqual(read(), patches)
  assert.throws(() => read({ depth: 4 }), /raise STACK_DEPTH/)
  assert.throws(() => read({ isUpstream: none }), /is not an upstream commit\. Add/)
  const untagged = commit({ 'web.txt': 'forgotten\n' }, 'forgotten trailer')
  patch('last', { 'phone.txt': 'x\n' })
  assert.throws(() => read(), new RegExp(`${untagged.slice(0, 10)} "forgotten trailer".*4 patch commits below it would be left out`))
})

test('second versions may stand on one commit of ours, itself on an upstream commit', (t) => {
  const { repo, git, commit, patch, old } = fixture(t)
  const read = (ownBase) => readStack({ repo, ref: 'HEAD', depth: 300, isUpstream: (sha) => sha === old, ownBase })
  commit({ 'web.txt': 'prepared\n' }, `${OWN_BASE} to upstream main`)
  const version = patch('fast', { 'app.txt': 'fast\n' })
  assert.deepEqual(read(true), [version])
  assert.throws(() => read(false), /is not an upstream commit/)
  git('checkout', '-q', old)
  patch('lost', { 'phone.txt': 'x\n' })
  commit({ 'web.txt': 'prepared\n' }, `${OWN_BASE} to upstream main`)
  patch('fast', { 'app.txt': 'fast\n' })
  assert.throws(() => read(true), /1 patch commits below it would be left out/)
})

test('the daily trial names every conflict, required ones too', (t) => {
  const { repo, git, commit, patch, old } = fixture(t)
  const patches = [patch('widget', { 'phone.txt': 'widget\n' }), patch('web-login', { 'web.txt': 'login\n' }), patch('app', { 'app.txt': 'x\n' })]
  git('checkout', '-q', old)
  const base = commit({ 'phone.txt': 'u\n', 'web.txt': 'u\n' }, 'main')
  const result = applyPatches({ repo, base, tag: 'main', patches, optional: new Set(['widget']), shipped: none, tryAll: true })
  assert.deepEqual(result.conflicts.map(({ id, optional }) => [id, optional]), [['widget', true], ['web-login', false]])
  assert.deepEqual(ids(result.applied), ['app'])
})

test('patches are required unless named optional, and some always are', () => {
  assert.deepEqual([...optionalPatches({ a: 'required', b: 'optional' })], ['b'])
  for (const id of NEVER_OPTIONAL) assert.throws(() => optionalPatches({ [id]: 'optional' }), /never be optional/)
  assert.throws(() => optionalPatches({ a: 'maybe' }))
  for (const id of NEVER_OPTIONAL) assert.equal(config.patches[id], 'required')
})

test('scripts have no syntax errors', () => {
  for (const name of ['compose', 'publish', 'report-outcome', 'report-forecast', 'plan', 'server-lanes', 'wait-for-template']) {
    assert.equal(spawnSync(process.execPath, ['--check', new URL(`./${name}.mjs`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1')]).status, 0, name)
  }
})
