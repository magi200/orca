// What of the typed text and attached photos a reload would bring back.
import { savedDraftRows } from '../drafts/durable-draft-rows'
import {
  mobileNativeChatDraftInputScopes,
  readMobileNativeChatDraftInputs
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-inputs'

// Saved beside a chat's words and never typed: the agent's name must not pass for the same word in a field.
const NOT_TYPED: ReadonlySet<string> = new Set(['skills', 'targetSelection', 'images', 'files'])

function textsIn(value: unknown, skip: ReadonlySet<string>): string[] {
  if (typeof value === 'string') {
    return [value]
  }
  if (typeof value !== 'object' || value === null) {
    return []
  }
  return Object.entries(value).flatMap(([key, item]) => (skip.has(key) ? [] : textsIn(item, skip)))
}

const savedTexts = (skip: ReadonlySet<string>): string[] =>
  savedDraftRows().flatMap((row) => (row === '' ? [] : textsIn(JSON.parse(row), skip)))

// A field may show the text's line breaks as spaces, or not at all.
const withoutSpace = (text: string): string => text.replace(/\s+/g, '')

/** Each text is saved whole, and two fields with the same words need them saved twice. */
export function textsAreSaved(texts: readonly string[]): boolean {
  if (texts.length === 0) {
    return true
  }
  const saved = savedTexts(NOT_TYPED).map(withoutSpace)
  return texts.every((text) => {
    const at = saved.indexOf(withoutSpace(text))
    if (at === -1) {
      return false
    }
    saved.splice(at, 1)
    return true
  })
}

/** Comments and posts keep their photos only while the page is open; a chat's are saved with its text. */
export function attachmentsAreSaved(): boolean {
  const held = mobileNativeChatDraftInputScopes().map(readMobileNativeChatDraftInputs)
  const paths = held.flatMap(({ images, files }) => [...images, ...files].map(({ path }) => path))
  if (held.some(({ pending }) => (pending ?? 0) > 0) || paths.some((path) => !path)) {
    return false
  }
  if (paths.length === 0) {
    return true
  }
  const saved = new Set(savedTexts(new Set()))
  return paths.every((path) => path !== null && saved.has(path))
}
