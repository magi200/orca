// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import {
  closeMobileNativeChatEditInputs,
  updateMobileNativeChatDraftInputs
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-inputs'
import { attachmentsAreSaved, textsAreSaved } from './saved-work'

let rows: unknown[] = []
vi.mock('../drafts/durable-draft-rows', async (original) => ({
  ...(await original<typeof import('../drafts/durable-draft-rows')>()),
  savedDraftRows: () => ['', ...rows.map((row) => JSON.stringify(row))]
}))
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }
}))

const chat = (fields: object) => ({ chatDrafts: { tab: { text: '', ...fields } } })
const COMMENT = 'item-comment'
const photo = (path: string) => ({ id: 'one', path, previewUri: 'data:image/png;base64,AA' })

afterEach(() => {
  rows = []
  closeMobileNativeChatEditInputs(COMMENT)
})

it('takes a text as saved only when the whole of it is', () => {
  rows = [chat({ text: 'say "ok" to\nall of them', targetSelection: { agent: 'claude' } })]
  expect(textsAreSaved([])).toBe(true)
  expect(textsAreSaved(['say "ok" to all of them'])).toBe(true)
  for (const unsaved of ['ok', 'say "ok" to', 'all of them', 'claude', 'chatDrafts', 'text']) {
    expect(textsAreSaved([unsaved]), unsaved).toBe(false)
  }
})

it('wants the same words in two fields saved twice', () => {
  rows = [{ note: 'same' }]
  expect(textsAreSaved(['same', 'same'])).toBe(false)
  rows = [{ note: 'same' }, chat({ text: 'same' })]
  expect(textsAreSaved(['same', 'same'])).toBe(true)
})

it('takes an attached photo as saved once its path is, and as gone once its draft closed', () => {
  expect(attachmentsAreSaved()).toBe(true)
  const attach = (path: string) =>
    updateMobileNativeChatDraftInputs(COMMENT, (held) => ({ ...held, images: [photo(path)] }))
  attach('')
  expect(attachmentsAreSaved()).toBe(false)
  attach('/tmp/one.png')
  expect(attachmentsAreSaved()).toBe(false)
  rows = [chat({ images: [{ path: '/tmp/one.png' }] })]
  expect(attachmentsAreSaved()).toBe(true)
  rows = []
  closeMobileNativeChatEditInputs(COMMENT)
  expect(attachmentsAreSaved()).toBe(true)
})
