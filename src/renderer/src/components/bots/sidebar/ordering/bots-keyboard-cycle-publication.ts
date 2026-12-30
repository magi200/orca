import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '@/store'
import { useSharedBotPendingOpen } from '@/lib/shared-bot-pending-open'
import { selectWorktreeCreationSurfaceShown } from '@/lib/workspace/creation/worktree-creation-surface'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { useShallow } from '@/store/shallow'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useRowKeyboardPreview } from '@/components/sidebar/worktree-list/navigation/sidebar-keyboard-cycle-state'
import { composeWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import { folderWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import {
  clearBotsKeyboardCycleEntries,
  publishBotsKeyboardCycleEntries,
  type BotsKeyboardCycleEntry
} from '@/components/sidebar/worktree-list/navigation/bots-keyboard-cycle-entries'
import type { Bot } from '../../../../../../shared/bot-types'
import { botsListIsCyclable, planBotsCycleRows } from './bots-keyboard-cycle-rows'
import { openBotFromSidebar } from '../rows/BotRow'
import { botSidebarEntryKey } from '../../hosts/bot-sidebar-entry-keys'
import { findBotGroupRoom, type BotGroup } from '#shared/bots/groups/bot-group'

type CycleBotEntry = { id: string; bot: Bot; home: { id: string } }
/** A list entry: a bot's row, or a group's, which is not a stop. */
type CycleListEntry =
  | ({ kind: 'bot' } & CycleBotEntry)
  | { kind: 'group'; id: string; group: BotGroup; home: { id: string } }

/**
 * Hands the Previous/Next workspace shortcut the Bots rows on screen, in order: one per bot, read
 * at key press so folds, search and reordering apply. Worker lines under a bot are not stops.
 */
export function useBotsKeyboardCyclePublication(args: {
  entries: readonly CycleListEntry[]
  listRef: React.RefObject<HTMLDivElement | null>
  /** The list is unfolded and has rows. */
  listShown: boolean
  onOpenBot: () => void
}): void {
  const [owner] = useState(() => Symbol('bots-keyboard-cycle'))
  const latest = useRef(args)
  useEffect(() => {
    latest.current = args
  })
  useEffect(() => {
    publishBotsKeyboardCycleEntries(owner, () => readCycleEntries(latest.current))
    return () => clearBotsKeyboardCycleEntries(owner)
  }, [owner])
}

function readCycleEntries(args: {
  entries: readonly CycleListEntry[]
  listRef: React.RefObject<HTMLDivElement | null>
  listShown: boolean
  onOpenBot: () => void
}): BotsKeyboardCycleEntry[] {
  const list = args.listRef.current
  const cyclable = botsListIsCyclable({
    shown: args.listShown,
    mounted: list !== null,
    underSearchResults: list?.closest('[data-bot-sidebar-list-under-results]') != null
  })
  if (!cyclable || !list) {
    return []
  }
  const rows = planBotsCycleRows(
    args.entries
      .flatMap((entry) => (entry.kind === 'bot' ? [entry] : []))
      .map((entry) => ({
        entryKey: entry.id,
        homeId: entry.home.id,
        hostId: entry.bot.hostId,
        bot: entry.bot
      }))
  )
  // A home the store doesn't hold (its server away, a shared agent not listed yet) can't open now,
  // and the row's open reports success before that settles, so it is no stop: neither a press nor a
  // held key's preview lands on it.
  const { getKnownWorktreeById } = useAppStore.getState()
  return rows
    .filter((row) => getKnownWorktreeById(row.worktreeId, row.executionHostId) !== undefined)
    .map((row) => ({
      entryKey: row.owner.entryKey,
      worktreeId: row.worktreeId,
      executionHostId: row.executionHostId,
      open: () => openBotFromSidebar(row.owner.bot, args.onOpenBot)
    }))
}

export function useBotsActiveHome(
  activeWorkspaceId: string | null,
  entries: readonly CycleListEntry[],
  groups: readonly BotGroup[] = []
) {
  const pending = useSharedBotPendingOpen()
  const { shown, roomId, hostId, chat } = useAppStoreFields(
    [
      'activeView',
      'activeWorkspaceKey',
      ...workspaceOwnerKeys,
      'startPages',
      'activePendingCreationId',
      'pendingWorktreeCreations',
      'activeGroupIdByWorktree',
      'groupsByWorktree',
      'unifiedTabsByWorktree'
    ],
    useShallow((state) => {
      const tab = selectFrontTab(state)
      const chat = tab?.contentType === 'agent-session'
      return {
        shown: state.activeView === 'terminal' && !selectWorktreeCreationSurfaceShown(state),
        roomId: tab?.contentType === 'room' ? tab.entityId : null,
        hostId: chat
          ? structuredAgentSessionOwnerForTab(state, tab)
          : (state.activeWorkspaceExecutionHostId ?? tab?.executionHostId),
        chat
      }
    })
  )
  const homes = useMemo(() => {
    const keys = new Set<string>()
    for (const entry of entries) {
      if (entry.kind === 'bot') {
        keys.add(composeWorktreeHostIdentity(entry.bot.hostId, folderWorkspaceKey(entry.home.id)))
      }
    }
    return keys
  }, [entries])
  const keyboardPreview = useRowKeyboardPreview((preview) =>
    homes.has(composeWorktreeHostIdentity(preview.executionHostId, preview.worktreeId))
  )
  const openEntry = useMemo(() => {
    if (!shown || pending || !activeWorkspaceId) {
      return null
    }
    if (roomId !== null) {
      // BotGroupChat looks up the room in catalog order, before sidebar sorting or window filtering.
      const group = findBotGroupRoom(groups, roomId)?.group
      const key = group && botSidebarEntryKey(group)
      return entries.find((entry) => entry.kind === 'group' && entry.id === key) ?? null
    }
    if (chat && !hostId) {
      return null
    }
    const matches = entries.filter(
      (entry) =>
        entry.kind === 'bot' &&
        folderWorkspaceKey(entry.home.id) === activeWorkspaceId &&
        (!hostId || entry.bot.hostId === hostId)
    )
    return matches.length === 1 ? matches[0] : null
  }, [entries, groups, activeWorkspaceId, hostId, roomId, shown, pending, chat])

  const openEntryId = openEntry?.id ?? null
  const current = keyboardPreview ? null : openEntry
  const isActiveHome = (bot: Bot, homeId: string): boolean =>
    keyboardPreview
      ? shown &&
        !pending &&
        keyboardPreview.worktreeId === folderWorkspaceKey(homeId) &&
        keyboardPreview.executionHostId === bot.hostId
      : current?.kind === 'bot' && current.bot.hostId === bot.hostId && current.bot.id === bot.id
  const isActiveEntry = (entry: CycleListEntry): boolean =>
    entry.kind === 'group' ? entry.id === current?.id : isActiveHome(entry.bot, entry.home.id)
  return {
    keyboardPreview,
    isActiveHome,
    isActiveEntry,
    roomId,
    openEntryId,
    chatEntryId: chat ? (current?.id ?? null) : null
  }
}
