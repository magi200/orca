// Which bot the user is working with: the open bot beside an unread one, a working one and a paired one.
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { stubBots, stubServerBots } from '../../../../component-fixtures/fixture-bots'
import { publishBots, setBotHostListing } from '@/lib/bot-catalog-snapshot'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { createCompatibleRuntimeStatusResponse } from '@/runtime/rpc/testing/runtime-compatibility-test-fixture'
import type { AppState } from '@/store/types'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { chatPaneKey } from '../../../../../../shared/agent-session/view/chat-pane-address'
import { mascotAvatar } from '../../../../../../shared/bot-avatar'
import type { Bot } from '../../../../../../shared/bot-types'
import { makeTestBot } from '../../../../../../shared/bots/core/bot.test-fixture'
import { getLineageGroupKey } from '../../../../../../shared/sidebar-list/sections/group-keys'
import { folderWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import { ConfirmationDialogProvider } from '../../../dismiss/confirmation/confirmation-dialog'
import { SidebarBotsSection } from '../SidebarBotsSection'
import { chat } from './bot-sidebar-entry-fixture'
import { BOT_FOLDER_KEY, notifyBotFolders } from '../../folders/bot-folder-preference'
import { botSidebarEntryKey } from '../../hosts/bot-sidebar-entry-keys'

const NOW = Date.now()
const PAIRED = 'runtime:studio' as const

const bot = (id: string, name: string, avatar: Parameters<typeof mascotAvatar>[0], order: number) =>
  makeTestBot({
    id,
    name,
    avatar: mascotAvatar(avatar),
    folder: id,
    folderWorkspaceId: `fw-${id}`,
    chatSessionId: `home-${id}`,
    sidebarOrder: order
  })
const atlas = bot('atlas', 'Atlas', 'F1', 0)
const birch = bot('birch', 'Birch', 'K2', 1)
const cedar = bot('cedar', 'Cedar', 'H1', 2)
const delta = bot('delta', 'Delta', 'B1', 3)
const BOTS: Bot[] = [atlas, birch, cedar, delta]
// A host stores its own bots as `local`; the listing stamps the host that read them.
const hostOf = (owner: Bot) => (owner === delta ? PAIRED : 'local')

const chatsOf = (id: string) => [
  chat(`home-${id}`, 'Home Chat', 'home', {}, { tab: true, lastActiveAt: NOW - 60_000 }),
  chat(
    `side-${id}`,
    'Sample side chat',
    'side',
    {},
    {
      tab: true,
      unread: id === 'birch',
      lastActiveAt: NOW - 120_000
    }
  )
]

function status(owner: Bot, state: AgentStatusEntry['state'], text: string): AgentStatusEntry {
  return {
    paneKey: chatPaneKey(owner.chatSessionId!),
    worktreeId: folderWorkspaceKey(owner.folderWorkspaceId),
    agentType: 'claude',
    prompt: '',
    state,
    updatedAt: NOW - 60_000,
    stateStartedAt: NOW - 60_000,
    stateHistory: [],
    lastAssistantMessage: text
  }
}

type Scene = {
  open?: Bot
  chatId?: string
  view?: AppState['activeView']
  /** Bots folded to their own row. */
  folded?: readonly Bot[]
  /** The open bot sits in a folded folder. */
  inFolder?: boolean
  sectionFolded?: boolean
}

function scene({
  open = atlas,
  chatId = `home-${open.id}`,
  view = 'terminal',
  folded = [],
  inFolder = false,
  sectionFolded = false
}: Scene = {}) {
  const homeKey = folderWorkspaceKey(open.folderWorkspaceId)
  const statuses = [
    status(atlas, 'done', 'Sample reply from Atlas'),
    status(birch, 'done', 'Sample reply from Birch'),
    status(cedar, 'working', 'Sample work in progress')
  ]
  return defineFixture({
    width: 280,
    store: {
      activeView: view,
      activeWorkspaceKey: homeKey,
      activeWorktreeId: homeKey,
      activeWorkspaceExecutionHostId: hostOf(open),
      unifiedTabsByWorktree: {
        [homeKey]: [
          {
            id: 'tab-open',
            entityId: chatId,
            groupId: 'group-home',
            worktreeId: homeKey,
            contentType: 'agent-session',
            label: 'Sample chat',
            customLabel: null,
            color: null,
            sortOrder: 0,
            createdAt: NOW,
            executionHostId: hostOf(open)
          }
        ]
      },
      groupsByWorktree: {
        [homeKey]: [
          { id: 'group-home', worktreeId: homeKey, activeTabId: 'tab-open', tabOrder: ['tab-open'] }
        ]
      },
      activeGroupIdByWorktree: { [homeKey]: 'group-home' },
      collapsedGroups: new Set([
        ...(sectionFolded ? ['bots'] : []),
        ...folded.map((owner) => getLineageGroupKey(folderWorkspaceKey(owner.folderWorkspaceId)))
      ]),
      folderWorkspaces: BOTS.map((owner) =>
        makeFolderWorkspace({
          id: owner.folderWorkspaceId,
          projectGroupId: 'bots',
          name: owner.name,
          folderPath: `/sample/bots/${owner.id}`,
          executionHostId: hostOf(owner),
          isUnread: owner === birch
        })
      ),
      agentStatusByPaneKey: acceptedAgentStatuses(statuses.map((entry) => [entry.paneKey, entry])),
      runtimeEnvironments: [
        {
          id: 'studio',
          name: 'Studio computer',
          createdAt: 1,
          updatedAt: 1,
          lastUsedAt: null,
          runtimeId: null,
          endpoints: [],
          preferredEndpointId: 'studio'
        }
      ],
      runtimeStatusByEnvironmentId: new Map([
        ['studio', { status: createCompatibleRuntimeStatusResponse('studio').result, checkedAt: 1 }]
      ])
    },
    setup: () => {
      if (inFolder) {
        const folder = {
          id: 'team',
          name: 'Sample folder',
          icon: { type: 'emoji', emoji: '🔨' },
          folded: true,
          keys: [botSidebarEntryKey(open)]
        }
        localStorage.setItem(BOT_FOLDER_KEY, JSON.stringify({ folders: [folder], loose: [] }))
      } else {
        localStorage.removeItem(BOT_FOLDER_KEY)
      }
      notifyBotFolders()
      const local = BOTS.filter((owner) => owner !== delta)
      setBotHostListing({
        hosts: [
          { hostId: 'local', state: 'live' },
          { hostId: PAIRED, state: 'live' }
        ],
        updateNeeded: []
      })
      stubBots(local)
      publishBots([delta], { threadReplies: false, webhooks: undefined }, PAIRED)
      stubServerBots({ studio: [delta] })
      // Every bot answers with its own two chats, on either computer.
      const answerChats = <Request extends { method: string }>(
        bridge: object,
        call: (request: Request) => Promise<unknown>
      ) =>
        Reflect.set(bridge, 'call', async (request: Request) => {
          if (request.method !== 'bots.chatTree') {
            return call(request)
          }
          const owner = BOTS.find(({ id }) => JSON.stringify(request).includes(`"${id}"`))
          return { ok: true, result: { chats: owner ? chatsOf(owner.id) : [], workspaceChats: {} } }
        })
      const { runtime, runtimeEnvironments } = window.api
      answerChats(runtime, runtime.call.bind(runtime))
      answerChats(runtimeEnvironments, runtimeEnvironments.call.bind(runtimeEnvironments))
    },
    render: () => (
      <ConfirmationDialogProvider>
        <div className="flex flex-col bg-worktree-sidebar py-2 text-worktree-sidebar-foreground">
          <SidebarBotsSection onOpenBot={() => {}} />
        </div>
      </ConfirmationDialogProvider>
    )
  })
}

export const homeChat = scene()
export const childChat = scene({ chatId: 'side-atlas' })
/** The unread bot sits right under the open one, both folded. */
export const besideUnread = scene({ folded: BOTS })
export const working = scene({ open: cedar })
export const paired = scene({ open: delta })
export const inFoldedFolder = scene({ inFolder: true })
export const sectionFolded = scene({ sectionFolded: true })
export const sectionFoldedWorking = scene({ open: cedar, sectionFolded: true })
/** Automations covers the bot's home: nothing in the list is open. */
export const otherScreen = scene({ view: 'automations' })

export const focusedChat = defineFixture({
  ...homeChat,
  interact(frame) {
    const chat = frame.querySelector<HTMLElement>('[data-bot-sidebar-chat][aria-current="true"]')
    if (!chat) {
      throw new Error('Expected the current chat')
    }
    const before = getComputedStyle(chat).boxShadow
    chat.focus()
    const style = getComputedStyle(chat)
    if (
      !chat.matches(':focus-visible') ||
      (style.boxShadow === before && style.outlineStyle === 'none')
    ) {
      throw new Error('Keyboard focus must be visible on the current chat')
    }
  }
})
