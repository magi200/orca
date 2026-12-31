// What of the typed text and attached photos a reload would bring back.
import { chatDraftFields } from '../drafts/chat-draft-fields'
import { parseSavedDrafts } from '../session/native-chat/composer/drafts/mobile-native-chat-saved-drafts'
import { durableDraftRowKey, savedDraftRows } from '../drafts/durable-draft-rows'
import {
  mobileNativeChatDraftInputScopes,
  readMobileNativeChatDraftInputs
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-inputs'

// An unbound field (a search, comment or form) cannot borrow another field's saved text.
export function textsAreSaved(fields: readonly Element[]): boolean {
  const saved = savedDraftRows()
  return fields.every((field) => {
    const draft = chatDraftFields.get(field)?.()
    if (!draft) {
      return false
    }
    const [host, workspace, tab, ...rest] = draft.scope.split('\0')
    if (!host || !workspace || !tab || rest.length) {
      return false
    }
    const row = saved.get(durableDraftRowKey(host, 'chat', workspace, ''))
    return !!row && parseSavedDrafts(JSON.parse(row)).get(tab)?.text === draft.text
  })
}

function textsIn(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value]
  }
  if (typeof value !== 'object' || value === null) {
    return []
  }
  return Object.values(value).flatMap(textsIn)
}

const savedTexts = (): string[] =>
  [...savedDraftRows().values()].flatMap((row) => (row === '' ? [] : textsIn(JSON.parse(row))))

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
  const saved = new Set(savedTexts())
  return paths.every((path) => path !== null && saved.has(path))
}
