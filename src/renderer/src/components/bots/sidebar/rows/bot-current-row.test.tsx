// @vitest-environment happy-dom
// The highlight is derived from the open workspace, its computer, its front tab and the view. A slip in any
// of them marks the wrong bot, or keeps marking one after the user left it.
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConfirmationDialogContext } from '@/lib/confirmation/confirmation-dialog-context'
import { TooltipProvider } from '@/components/ui/tooltip'
import { publishBots, readHostBots, setBotHostListing } from '@/lib/bot-catalog-snapshot'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { createNativeChatSurfaceEntriesSelector } from '@/components/native-chat/pane/routing/NativeChatSurfaceHost'
import { openBotHomeTab, openBotWorkspace } from '@/lib/bot-home-open'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { sharedBotPlaceholder } from '@/lib/shared-bot-placeholder'
import {
  installSharedBotHostCatalog,
  sharedBotHostsAnswered
} from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { publishBotGroups, stampBotGroupHost } from '@/lib/bot-group-catalog-snapshot'
import { makeVisiblePendingWorktreeCreation } from '@/lib/workspace/creation/pending-worktree-creation.test-fixture'
import * as pending from '@/lib/shared-bot-pending-open'
import {
  readSidebarCycleOrigin,
  setSidebarKeyboardPreview
} from '../../../sidebar/worktree-list/navigation/sidebar-keyboard-cycle-state'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { makeTestBot } from '../../../../../../shared/bots/core/bot.test-fixture'
import type { BotChatTreeChat } from '../../../../../../shared/bots/chat-tree/bot-chat-tree'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import { BOT_FOLDER_KEY, notifyBotFolders } from '../../folders/bot-folder-preference'
import { saveBotPins } from '../ordering/bot-pins'
import { SidebarBotsSection } from '../SidebarBotsSection'

const NOW = 1_800_000_000_000
const SECOND: ExecutionHostId = 'runtime:laptop'
const PAIRED: ExecutionHostId = 'runtime:studio'

// Ada here and Ada's namesake on the paired computer share a home id; only the computer tells them apart.
const ada = makeTestBot({ id: 'ada', name: 'Ada', folderWorkspaceId: 'fw-same', sidebarOrder: 0 })
const bea = makeTestBot({ id: 'bea', name: 'Bea', folderWorkspaceId: 'fw-bea', sidebarOrder: 1 })
const far = makeTestBot({ id: 'far', name: 'Far', folderWorkspaceId: 'fw-same', sidebarOrder: 2 })
const sky = makeTestBot({ id: 'sky', name: 'Sky', folderWorkspaceId: 'fw-same', sidebarOrder: 3 })
const listMeta = { threadReplies: false, webhooks: undefined }
const sharedHome = 'folder:fw-same'

function listHosts(state: 'live' | 'offline' | 'connecting' = 'live'): void {
  setBotHostListing({
    hosts: [
      { hostId: 'local', state: 'live' },
      { hostId: PAIRED, state },
      { hostId: SECOND, state: 'live' }
    ],
    updateNeeded: []
  })
}

const chat = (
  chatId: string,
  title: string,
  origin: BotChatTreeChat['origin']
): BotChatTreeChat => ({
  chatId,
  title,
  origin,
  live: 'idle',
  lastActiveAt: NOW - 60_000,
  unread: false,
  closed: false,
  tab: true,
  running: [],
  runningTotal: 0,
  finished: [],
  finishedTotal: 0,
  failedTotal: 0
})

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: async (target: RuntimeClientTarget, method: string, params?: unknown) => {
    if (method === 'bots.chat.open') {
      throw new Error('Computer offline')
    }
    if (method === 'bots.list') {
      return { bots: readHostBots(executionHostIdForStructuredTarget(target)) }
    }
    if (method !== 'bots.chatTree') {
      throw new Error(method)
    }
    const id = ['ada', 'bea', 'far', 'sky', 'nova'].find((each) =>
      JSON.stringify(params).includes(`"${each}"`)
    )
    return {
      chats: [
        chat(id === 'far' ? 'ada-home' : `${id}-home`, 'Home', 'home'),
        chat(`${id}-side`, `${id} side`, 'side')
      ],
      workspaceChats: {}
    }
  }
}))

function open(
  homeId: string,
  hostId: ExecutionHostId | null,
  chatId: string,
  contentType: 'room' | 'agent-session' = 'agent-session'
): void {
  const key = `folder:${homeId}` as const
  useAppStore.setState({
    activeView: 'terminal',
    activeWorkspaceKey: key,
    activeWorktreeId: key,
    activeWorkspaceExecutionHostId: hostId,
    unifiedTabsByWorktree: {
      [key]: [
        {
          id: 'tab',
          entityId: chatId,
          groupId: 'group',
          worktreeId: key,
          contentType,
          agentSessionAgent: contentType === 'agent-session' ? 'codex' : undefined,
          label: 'Chat',
          customLabel: null,
          color: null,
          sortOrder: 0,
          createdAt: 1,
          executionHostId: hostId ?? undefined
        }
      ]
    },
    groupsByWorktree: {
      [key]: [{ id: 'group', worktreeId: key, activeTabId: 'tab', tabOrder: ['tab'] }]
    },
    activeGroupIdByWorktree: { [key]: 'group' }
  })
}

/** What a screen reader hears as current, which must be exactly the rows drawn as current. */
function current(): string[] {
  const spoken = [...document.querySelectorAll('[aria-current="true"]')]
  const drawn = [...document.querySelectorAll('[data-bot-current-row]')]
  expect(drawn).toHaveLength(spoken.length)
  for (const [index, row] of drawn.entries()) {
    expect(row.contains(spoken[index]!)).toBe(true)
  }
  return spoken.map(
    (element) => element.getAttribute('data-bot-sidebar-chat') ?? element.textContent ?? ''
  )
}

const decline = async (): Promise<boolean> => false

async function show(): Promise<void> {
  render(
    <ConfirmationDialogContext.Provider value={decline}>
      <TooltipProvider>
        <SidebarBotsSection onOpenBot={() => {}} />
      </TooltipProvider>
    </ConfirmationDialogContext.Provider>
  )
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(document.querySelector('[data-bot-row]')).not.toBeNull()
  })
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  localStorage.removeItem(BOT_FOLDER_KEY)
  notifyBotFolders()
  const home = (id: string, name: string, executionHostId: ExecutionHostId, isUnread = false) =>
    makeFolderWorkspace({ id, name, executionHostId, isUnread, projectGroupId: 'bots' })
  useAppStore.setState({
    fetchFolderWorkspaces: async () => {},
    activePendingCreationId: null,
    settings: getDefaultSettings('/fixture'),
    collapsedGroups: new Set<string>(),
    folderWorkspaces: [
      home('fw-same', 'Ada', 'local'),
      home('fw-bea', 'Bea', 'local', true),
      home('fw-same', 'Far', PAIRED),
      home('fw-same', 'Sky', SECOND)
    ]
  })
  listHosts()
  publishBots([ada, bea])
  publishBots([far], listMeta, PAIRED)
  publishBots([sky], listMeta, SECOND)
})

afterEach(() => {
  cleanup()
  pending.endSharedBotPendingOpen()
  publishBotGroups([], SECOND)
  setSidebarKeyboardPreview(null)
  publishBotGroups([])
  publishBotGroups([], PAIRED)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('marks the open bot and its open chat, follows them, and lets go on another screen', async () => {
  open('fw-same', 'local', 'ada-home')
  await show()
  await vi.waitFor(() => expect(current()).toEqual(['Ada', 'ada-home']))

  act(() => open('fw-same', 'local', 'ada-side'))
  expect(current()).toEqual(['Ada', 'ada-side'])

  act(() => open('fw-same', PAIRED, 'far-side'))
  expect(current()).toEqual(['Far', 'far-side'])

  for (const activeView of ['automations', 'settings', 'activity'] as const) {
    act(() => useAppStore.setState({ activeView }))
    expect(current()).toEqual([])
  }

  act(() => open('fw-elsewhere', 'local', 'other'))
  expect(current()).toEqual([])
})

it('marks a separately pinned bot in Pinned only, not on its folded folder too', async () => {
  open('fw-same', 'local', 'ada-home')
  await show()
  const adaKey = [...document.querySelectorAll('[data-bot-row]')]
    .find((row) => row.textContent?.includes('Ada'))!
    .getAttribute('data-bot-row')!
  const folder = { id: 'team', name: 'Team', icon: { type: 'emoji', emoji: '🔨' }, folded: true }
  act(() => {
    localStorage.setItem(
      BOT_FOLDER_KEY,
      JSON.stringify({ folders: [{ ...folder, keys: [adaKey] }], loose: [] })
    )
    notifyBotFolders()
    saveBotPins(() => ({ keys: [adaKey] }))
  })
  expect(document.querySelector('[data-bot-pins-header]')).not.toBeNull()
  expect(document.querySelector('[data-bot-folder="team"]')).not.toBeNull()
  await vi.waitFor(() => expect(current()).toEqual(['Ada', 'ada-home']))
  act(() => saveBotPins(() => ({ keys: [] })))
  expect(current()).toEqual(['Team'])
})

it('keeps the mark on the row that stands for the open bot when the bot or its folder is folded', async () => {
  open('fw-same', 'local', 'ada-side')
  useAppStore.setState({ collapsedGroups: new Set(['lineage:folder:fw-same']) })
  await show()
  expect(current()).toEqual(['Ada'])

  const folder = { id: 'team', name: 'Team', icon: { type: 'emoji', emoji: '🔨' }, folded: true }
  const adaRow = [...document.querySelectorAll('[data-bot-row]')].find((row) =>
    row.textContent?.includes('Ada')
  )!
  act(() => {
    localStorage.setItem(
      BOT_FOLDER_KEY,
      JSON.stringify({
        folders: [{ ...folder, keys: [adaRow.getAttribute('data-bot-row')] }],
        loose: []
      })
    )
    notifyBotFolders()
  })
  expect(current()).toEqual(['Team'])
})

it('resolves identical home and chat ids from the front tab and leaves unknown twins unmarked', async () => {
  open('fw-same', PAIRED, 'ada-home')
  await show()
  await vi.waitFor(() =>
    expect(document.querySelectorAll('[data-bot-sidebar-chat="ada-home"]')).toHaveLength(2)
  )
  expect(current()).toEqual(['Far', 'ada-home'])
  act(() => useAppStore.setState({ activeWorkspaceExecutionHostId: null }))
  expect(current()).toEqual(['Far', 'ada-home'])
  act(() => open('fw-same', null, 'ada-home'))
  expect(current()).toEqual([])
})

const group = {
  id: 'team',
  name: 'Here',
  hostId: 'local' as const,
  folder: 'team',
  folderWorkspaceId: 'fw-same',
  createdAt: 1,
  revision: 1,
  members: [],
  threads: [{ id: 'thread', createdAt: 2, members: [] }],
  replyMode: { kind: 'all' as const }
}

it('tracks the group the room renderer resolves as computers join and leave', async () => {
  publishBotGroups([{ ...group, name: 'There' }], PAIRED)
  open('fw-same', PAIRED, 'team', 'room')
  await show()
  expect(current()).toEqual(['There'])
  act(() => publishBotGroups([group]))
  expect(current()).toEqual(['Here'])
  act(() => open('fw-same', PAIRED, 'thread', 'room'))
  expect(current()).toEqual(['Here'])
  act(() => publishBotGroups([]))
  expect(current()).toEqual(['There'])
  act(() => publishBotGroups([], PAIRED))
  expect(current()).toEqual([])
})

it('clears the old workspace during creation', async () => {
  open('fw-same', 'local', 'ada-side')
  await show()
  await vi.waitFor(() => expect(current()).toEqual(['Ada', 'ada-side']))
  act(() =>
    useAppStore.setState({
      activePendingCreationId: 'new',
      pendingWorktreeCreations: { new: makeVisiblePendingWorktreeCreation('new') }
    })
  )
  expect(current()).toEqual([])
})

it('keeps the previous chat out of a held keyboard preview', async () => {
  open('fw-same', 'local', 'ada-side')
  await show()
  await vi.waitFor(() => expect(current()).toEqual(['Ada', 'ada-side']))
  const from = readSidebarCycleOrigin(useAppStore.getState())
  act(() =>
    setSidebarKeyboardPreview({ worktreeId: 'folder:fw-bea', executionHostId: 'local', from })
  )
  expect(current()).toEqual([expect.stringContaining('Bea')])
  act(() => setSidebarKeyboardPreview(null))
  expect(current()).toEqual(['Ada', 'ada-side'])
})

function visibleChatHost() {
  const state = useAppStore.getState()
  return createNativeChatSurfaceEntriesSelector()(state, state.activeWorktreeId, true).find(
    (entry) => entry.isFocusedGroup
  )?.owner
}

it('keeps marking the local composer when a paired open leaves it in front, including offline', async () => {
  open('fw-same', 'local', 'ada-side')
  await show()
  await vi.waitFor(() => expect(current()).toEqual(['Ada', 'ada-side']))
  const paired = readHostBots(PAIRED)[0]
  await act(async () => {
    await openBotWorkspace(paired)
  })
  expect(useAppStore.getState().activeWorkspaceExecutionHostId).toBe(PAIRED)
  expect(visibleChatHost()).toBe('local')
  expect(current()).toEqual(['Ada', 'ada-side'])
  act(() => listHosts('offline'))
  await act(async () => {
    await openBotHomeTab(paired)
  })
  expect(visibleChatHost()).toBe('local')
  expect(current()).toEqual(['Ada', 'ada-side'])
})

it('follows the visible chat across startup, reconnect and switches between computers', async () => {
  open('fw-same', PAIRED, 'far-side')
  await show()
  await vi.waitFor(() => expect(current()).toEqual(['Far', 'far-side']))
  act(() => listHosts('offline'))
  expect(current()).toEqual([expect.stringContaining('Far')])
  act(() => listHosts('connecting'))
  act(() => {
    listHosts()
    publishBots([far], listMeta, PAIRED)
  })
  await vi.waitFor(() => expect(current()).toEqual(['Far', 'far-side']))

  for (const [host, name, entityId] of [
    [SECOND, 'Sky', 'sky-side'],
    ['local', 'Ada', 'ada-side'],
    [PAIRED, 'Far', 'far-side']
  ] as const) {
    act(() => {
      useAppStore.getState().createUnifiedTab(sharedHome, 'agent-session', {
        executionHostId: host,
        agentSessionAgent: 'codex',
        entityId,
        label: 'Chat'
      })
    })
    expect(visibleChatHost()).toBe(host)
    expect(current()).toEqual([name, entityId])
  }
})

it('marks only the rendered group for both copies of a room tab', async () => {
  open('fw-same', 'local', 'team', 'room')
  const paired = stampBotGroupHost(PAIRED, { ...group, name: 'There', sidebarOrder: 0 })
  publishBotGroups([{ ...group, sidebarOrder: 5 }])
  publishBotGroups([paired], PAIRED)
  await show()
  expect(current()).toEqual(['Here'])
  await act(async () => {
    await openBotGroup(paired)
  })
  expect(useAppStore.getState().activeWorkspaceExecutionHostId).toBe(PAIRED)
  expect(current()).toEqual(['Here'])
  act(() => {
    useAppStore.getState().createUnifiedTab(sharedHome, 'room', {
      executionHostId: PAIRED,
      entityId: 'team',
      label: 'There'
    })
  })
  expect(current()).toEqual(['Here'])
})

it('uses the selected computer for an unstamped tab and drops ambiguous marks', async () => {
  open('fw-same', null, 'ada-home')
  useAppStore.setState({ activeWorkspaceExecutionHostId: PAIRED })
  await show()
  expect(visibleChatHost()).toBe(PAIRED)
  await vi.waitFor(() => expect(current()).toEqual(['Far', 'ada-home']))
  act(() => useAppStore.setState({ activeWorkspaceExecutionHostId: null }))
  expect(visibleChatHost()).toBeUndefined()
  expect(current()).toEqual([])
})

it('notifies mounted rows when a shared bot starts connecting and opens', async () => {
  const share = {
    environmentId: 'share',
    shareId: 's',
    botId: 'nova',
    botName: 'Nova',
    ownerName: 'Owner',
    link: 'unpaired' as const,
    accepting: true,
    placedAt: 1,
    agentCard: { mascot: 'H1' as const },
    holds: false,
    held: []
  }
  const host = 'runtime:share'
  const original = window.api
  Reflect.set(window, 'api', {
    ...original,
    sharedBotHosts: {
      list: async () => ({ hosts: [share], sharing: true, requests: [] }),
      onChanged: () => () => {}
    }
  })
  const stop = installSharedBotHostCatalog()
  try {
    await sharedBotHostsAnswered()
    const nova = makeTestBot({ id: 'nova', name: 'Nova', folderWorkspaceId: 'fw-nova' })
    setBotHostListing({
      hosts: [
        { hostId: 'local', state: 'live' },
        { hostId: host, state: 'connecting', placeholder: sharedBotPlaceholder(share) }
      ],
      updateNeeded: []
    })
    open('fw-same', 'local', 'ada-side')
    useAppStore.setState((state) => ({
      folderWorkspaces: [
        ...state.folderWorkspaces,
        makeFolderWorkspace({
          id: 'fw-nova',
          name: 'Nova',
          executionHostId: host,
          projectGroupId: 'bots'
        })
      ]
    }))
    useAppStore.getState().createUnifiedTab('folder:fw-nova', 'agent-session', {
      executionHostId: host,
      agentSessionAgent: 'codex',
      entityId: 'nova-home',
      label: 'Home'
    })
    await show()
    await vi.waitFor(() => expect(current()).toEqual(['Ada', 'ada-side']))
    const placeholder = readHostBots(host)[0]
    const connect = async () => {
      await act(async () => {
        expect(await openBotWorkspace(placeholder)).toBe(true)
      })
    }
    await connect()
    expect(current()).toEqual([expect.stringContaining('Nova')])
    act(() => pending.endSharedBotPendingOpen())
    expect(current()).toEqual(['Ada', 'ada-side'])
    await connect()
    await act(async () => {
      setBotHostListing({
        hosts: [
          { hostId: 'local', state: 'live' },
          { hostId: host, state: 'live' }
        ],
        updateNeeded: []
      })
      publishBots([nova], listMeta, host)
    })
    await vi.waitFor(() =>
      expect(current()).toEqual([expect.stringContaining('Nova'), 'nova-home'])
    )
    expect(visibleChatHost()).toBe(host)
    expect(pending.readSharedBotPendingOpen()).toBeNull()
  } finally {
    cleanup()
    stop()
    Reflect.set(window, 'api', original)
  }
})
