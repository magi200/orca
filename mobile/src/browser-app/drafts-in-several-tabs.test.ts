// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import * as z from 'zod'
import { decodeDeviceStoreValue } from '../device-store/device-store-value-codec'
import { memoryIndexedDb, type MemoryIndexedDbFault } from '../test-support/memory-indexed-db'

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }
}))

// Every tab loads the draft modules again, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 })

const HOST = 'web-spare'
const CHATS = JSON.stringify(['draft', HOST, 'draft:chat:ws:'])
const FILE = 'draft:fileEdit:ws:notes.md'
const rows = new Map<string, unknown>()
let faults: MemoryIndexedDbFault[] = []

beforeEach(() => {
  rows.clear()
  faults = []
  vi.stubGlobal(
    'indexedDB',
    memoryIndexedDb(rows, () => faults.shift())
  )
})

/** The app's real draft code with its own memory, as one browser tab has it, over the shared storage. */
async function openTab() {
  vi.resetModules()
  const shell = await import('../mobile-web-shell/browser-shell/browser-shell-device-store')
  const page = await import('../mobile-web-shell/bridge/page-storage/page-device-store')
  const { createComputersStore } = await import('./computers-store')
  const drafts =
    await import('../session/native-chat/composer/drafts/mobile-native-chat-draft-store')
  const chats =
    await import('../session/native-chat/composer/drafts/mobile-native-chat-draft-persistence')
  const files = await import('../drafts/document-edit-draft-rows')
  const { prepareDraftReload } = await import('../drafts/durable-draft-rows')
  const { unsavedDraftRows } = await import('../drafts/unsaved-draft-rows')
  const store = createComputersStore(shell.createBrowserShellDeviceStore(), {
    available: () => true,
    read: async () => ({ status: 'unavailable' }),
    write: async () => ({ written: false, refusal: 'unavailable' })
  })
  const fileKey = page.hostRowKey(HOST, FILE)
  // Rows pick their store when first loaded, which another tab's opening must not change.
  const here = () => page.publishPageDeviceStore(store)
  here()
  await chats.loadMobileNativeChatDrafts(HOST, 'ws')
  await files.loadDocumentEditDraft(fileKey)
  const scope = (chat: string) => [HOST, 'ws', chat].join('\0')
  return {
    type: async (chat: string, text: string) => {
      drafts.editMobileNativeChatDraft(scope(chat), text)
      await chats.flushMobileNativeChatDraftSave(scope(chat))
    },
    shows: (chat: string) => drafts.readMobileNativeChatDraftText(scope(chat)),
    editFile: async (content: string) => {
      files.saveDocumentEditDraft(fileKey, { content, baseHash: 'base', savedAt: 1 })
      await prepareDraftReload()
    },
    saveFileAgain: async () => {
      files.saveDocumentEditDraft(fileKey, files.getDocumentEditDraftSnapshot(fileKey))
      await prepareDraftReload()
    },
    mayReload: async () => (await prepareDraftReload())(),
    saysUnsaved: () => unsavedDraftRows.read().length > 0,
    removeComputer: () => shell.eraseBrowserShellDeviceRowsOf(HOST, 'spare', true),
    addComputer: () => shell.keepBrowserShellDeviceRowsOf(HOST)
  }
}

const decoded = (key: string): unknown => {
  const raw = rows.get(key)
  return typeof raw === 'string' ? decodeDeviceStoreValue(raw) : null
}
const chatRow = z.object({ chatDrafts: z.record(z.string(), z.object({ text: z.string() })) })
function storedChats(): Record<string, string> {
  const { chatDrafts } = chatRow.parse(decoded(CHATS) ?? { chatDrafts: {} })
  return Object.fromEntries(Object.entries(chatDrafts).map(([chat, { text }]) => [chat, text]))
}
const storedFile = () => decoded(JSON.stringify(['draft', HOST, FILE]))

it('keeps the newest text of every chat when two tabs write one workspace', async () => {
  const a = await openTab()
  await a.type('one', 'before')
  const b = await openTab()
  await a.type('one', 'from A')
  await b.type('two', 'from B')
  expect(storedChats()).toEqual({ one: 'from A', two: 'from B' })
  await b.type('two', 'from B, later')
  await a.type('one', 'from A, later')
  // B still shows the old text of chat one, and must not write it back.
  expect(b.shows('one')).toBe('before')
  await b.type('two', 'from B, last')
  expect(storedChats()).toEqual({ one: 'from A, later', two: 'from B, last' })
  expect(await a.mayReload()).toBe(true)
  expect(await b.mayReload()).toBe(true)

  await b.type('one', 'typed in B now')
  expect(storedChats().one).toBe('typed in B now')
})

it('does not bring back a draft another tab sent', async () => {
  const a = await openTab()
  await a.type('one', 'to send')
  await a.type('two', 'kept')
  const b = await openTab()
  await a.type('one', '')
  await b.type('two', 'kept and edited')
  expect(storedChats()).toEqual({ two: 'kept and edited' })
})

it('saves again after the computer was removed and added back', async () => {
  const a = await openTab()
  await a.type('one', 'before')
  await a.removeComputer()
  a.addComputer()
  await a.type('one', 'typed after re-adding')
  expect(storedChats()).toEqual({ one: 'typed after re-adding' })
})

it('replaces a stored value it cannot read', async () => {
  rows.set(CHATS, 'not a value')
  const a = await openTab()
  await a.type('one', 'after corrupt')
  expect(storedChats()).toEqual({ one: 'after corrupt' })
  rows.set(CHATS, 'not a value')
  await a.type('one', 'corrupt again')
  expect(storedChats()).toEqual({ one: 'corrupt again' })
})

it('says a draft is not saved after a storage error, and saves it with the next edit', async () => {
  const a = await openTab()
  await a.type('one', 'first')
  faults = ['full']
  await a.type('one', 'second')
  expect(storedChats()).toEqual({ one: 'first' })
  expect(a.shows('one')).toBe('second')
  expect(a.saysUnsaved()).toBe(true)
  expect(await a.mayReload()).toBe(false)
  await a.type('one', 'third')
  expect(storedChats()).toEqual({ one: 'third' })
  expect(a.saysUnsaved()).toBe(false)
})

it('takes a save whose confirmation was lost as saved', async () => {
  const a = await openTab()
  await a.type('one', 'first')
  faults = ['unconfirmed']
  await a.type('one', 'second')
  expect(a.saysUnsaved()).toBe(false)
  expect(await a.mayReload()).toBe(true)
  await a.type('one', 'third')
  expect(storedChats()).toEqual({ one: 'third' })
})

it('refuses a file edit once when another tab changed it, then saves the next edit', async () => {
  const a = await openTab()
  await a.editFile('first')
  const b = await openTab()
  await a.editFile('from A')
  await b.editFile('from B')
  await b.saveFileAgain()
  expect(storedFile()).toMatchObject({ content: 'from A' })
  expect(await b.mayReload()).toBe(false)
  await b.editFile('from B, later')
  expect(storedFile()).toMatchObject({ content: 'from B, later' })
  expect(await b.mayReload()).toBe(true)
})

it('restores an unsent chat from the 1.4.324 browser row and preserves it across a second chat save', async () => {
  rows.set(
    '["draft","web-spare","draft:chat:ws:"]',
    'H4sIAAAAAAAEA6tWSs5ILHEpSkwrKVayqlbKz0sFUSWpFSVKVkqhecWpeSUKSalp+UWpCoZ6JnrGRqZKOkrF2Zk5OUD10bE6Spm5iempUHZaZg6MmZnnlpOZngE0JTq2trYWAAf9FFhoAAAA'
  )
  const page = await openTab()
  expect(page.shows('one')).toBe('Unsent before 1.4.325')
  await page.type('two', 'another draft')
  expect(storedChats()).toEqual({ one: 'Unsent before 1.4.325', two: 'another draft' })
})
