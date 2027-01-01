// Several tabs of one browser share a workspace's row, so each writes only the chats it edited.
import {
  parseSavedDrafts,
  savedDraftsValue,
  type MobileNativeChatSavedDraft
} from './mobile-native-chat-saved-drafts'

type Drafts = Map<string, MobileNativeChatSavedDraft>

export type MobileNativeChatDraftMerge = {
  /** The page took this row over at load. */
  loaded: (value: unknown) => void
  /** What to store for the page's own drafts. */
  compose: (own: unknown) => unknown
  /** The same after another tab changed the row. */
  recompose: (stored: unknown) => unknown
  /** The last composed value is stored. */
  landed: () => Drafts
  /** For the check before a reload: the page's own value if the stored one loses none of its edits. */
  readBack: (stored: unknown) => unknown
}

const jsonOf = (drafts: Drafts, tabId: string) => JSON.stringify(drafts.get(tabId))

export function mobileNativeChatDraftMerge(
  fit: (value: unknown, stored: Drafts) => unknown
): MobileNativeChatDraftMerge {
  // Each chat as this page held it when its last save landed; a chat that differs now was edited here.
  let held: Drafts = new Map()
  let stored: Drafts = new Map()
  let ownValue: unknown = null
  let own: Drafts = new Map()
  let composed: unknown = null
  const editedHere = (tabId: string) => jsonOf(own, tabId) !== jsonOf(held, tabId)

  const build = () => {
    const drafts: Drafts = new Map([...stored].filter(([tabId]) => !editedHere(tabId)))
    // Last, so a draft too big to fit is this page's, never one another tab saved.
    for (const [tabId, draft] of own) {
      if (editedHere(tabId)) {
        drafts.set(tabId, draft)
      }
    }
    composed = fit(savedDraftsValue(drafts), stored)
    return composed
  }

  return {
    loaded: (value) => {
      ownValue = value
      own = parseSavedDrafts(value)
      held = new Map(own)
      stored = new Map(own)
    },
    compose: (value) => {
      ownValue = value
      own = parseSavedDrafts(value)
      return build()
    },
    recompose: (value) => {
      if (value !== undefined) {
        stored = parseSavedDrafts(value)
      }
      return build()
    },
    landed: () => {
      const saved = parseSavedDrafts(composed)
      for (const tabId of new Set([...held.keys(), ...own.keys()])) {
        const draft = own.get(tabId)
        // A draft left out for its size stays an edit, so later saves try it again.
        if (editedHere(tabId) && jsonOf(saved, tabId) === jsonOf(own, tabId)) {
          if (draft) {
            held.set(tabId, draft)
          } else {
            held.delete(tabId)
          }
        }
      }
      stored = saved
      return saved
    },
    readBack: (value) => {
      const kept = value !== null && value !== undefined
      return kept && ![...held.keys(), ...own.keys()].some(editedHere) ? ownValue : value
    }
  }
}
