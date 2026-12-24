import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareReleases, readRevision, releaseFor, releaseOf, titleOf, versionOf } from './revision.mjs'

test('releases sort: a release, its revisions, the next release', () => {
  const ordered = ['v1.4.321', 'v1.4.322', 'v1.4.322+vip.1', 'v1.4.322+vip.2', 'v1.4.322+vip.10', 'v1.4.323', 'v1.5.0', 'v2.0.0']
  assert.deepEqual([...ordered].reverse().sort(compareReleases), ordered)
  assert.equal(compareReleases('v1.4.322+vip.1', 'v1.4.322+vip.1'), 0)
})

test('the version of a revision lies between two upstream versions', () => {
  assert.equal(versionOf('v1.4.322'), '1.4.322')
  assert.equal(versionOf('v1.4.322+vip.3'), '1.4.323-vip.3')
  for (const tag of ['v1.4.322', 'v1.4.322+vip.3']) assert.equal(releaseOf(versionOf(tag)), tag)
  assert.equal(titleOf('v1.4.322+vip.3'), 'v1.4.322, revision 3')
})

test('a revision is made only for the upstream release it names', () => {
  assert.equal(releaseFor('v1.4.322', { upstream: 'v1.4.322', revision: 0 }), 'v1.4.322')
  assert.equal(releaseFor('v1.4.322', { upstream: 'v1.4.322', revision: 2 }), 'v1.4.322+vip.2')
  assert.equal(releaseFor('v1.4.323', { upstream: 'v1.4.322', revision: 2 }), 'v1.4.323')
})

test('a mistake in the file stops the run', () => {
  for (const revision of ['1', -1, 1.5, undefined]) assert.throws(() => releaseFor('v1.4.322', { upstream: 'v1.4.322', revision }))
  assert.throws(() => releaseFor('v1.4.322', { upstream: '1.4.322', revision: 1 }))
  releaseFor('v1.4.322', readRevision())
})
