import assert from 'node:assert/strict'
import { test } from 'node:test'
import { splitTypeErrors } from './type-errors.mjs'

const own = "src/a.ts(7,33): error TS2307: Cannot find module './gone'."
const theirs = 'src/b.test.ts(173,53): error TS2739: Type is missing savedExpanded'

test('an error upstream has by itself is not blamed on a patch, even on another line', () => {
  assert.deepEqual(splitTypeErrors(`> tsc\n${own}\n${theirs}\n`, theirs.replace('173', '170')), { ours: [own], upstreams: [theirs] })
})

test('without a result for upstream alone every error counts as ours', () => {
  assert.deepEqual(splitTypeErrors(`${own}\n${theirs}`, ''), { ours: [own, theirs], upstreams: [] })
})
