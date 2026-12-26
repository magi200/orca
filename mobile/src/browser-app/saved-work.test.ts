// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import {
  closeMobileNativeChatEditInputs,
  updateMobileNativeChatDraftInputs
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-inputs'
import { chatDraftFields } from '../drafts/chat-draft-fields'
import { durableDraftRowKey } from '../drafts/durable-draft-rows'
import { attachmentsAreSaved, textsAreSaved } from './saved-work'

let rows: unknown[] = []
vi.mock('../drafts/durable-draft-rows', async (original) => ({
  ...(await original<typeof import('../drafts/durable-draft-rows')>()),
  savedDraftRows: () =>
    new Map(rows.map((row) => [durableDraftRowKey('host', 'chat', 'ws', ''), JSON.stringify(row)]))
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

it('only trusts the exact prompt of the same saved tab', () => {
  const field = document.createElement('div')
  rows = [chat({ text: 'one two\nthree' })]
  expect(textsAreSaved([field])).toBe(false)
  const saved = (tab: string, text: string) => {
    chatDraftFields.set(field, () => ({ scope: ['host', 'ws', tab].join('\0'), text }))
    return textsAreSaved([field])
  }
  expect(saved('tab', 'one two\nthree')).toBe(true)
  expect(saved('other', 'one two\nthree')).toBe(false)
  expect(saved('tab', 'onetwo three')).toBe(false)
  expect(saved('tab', ' one two\nthree')).toBe(false)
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
