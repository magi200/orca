import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { makeTestBotItem } from '../../../shared/bots/items/bot-item.test-fixture'
import { makeTestBot } from '../../../shared/bots/core/bot.test-fixture'
import { chatPaneKey } from '../../../shared/agent-session/view/chat-pane-address'
import { getDefaultNotificationSettings } from '../../../shared/notifications/notification-settings-defaults'
import type { WebPushMessage } from '../../../shared/web-login/web-login-contract'
import {
  notifyBotItemQuestion,
  withdrawBotItemQuestion
} from '../../bots/items/bot-item-question-notice'
import { createStructuredAttentionMobileDelivery } from '../../runtime/agent-session/lifecycle/structured-agent-session-mobile-attention'
import { notificationPlaceName } from '../../runtime/push/notifications/notification-place'
import { RuntimeMobileNotificationController } from '../../runtime/push/notifications/runtime-mobile-notification-controller'
import { WebLoginStore, type WebLoginSession } from '../web-login-store'
import { WebPushNotifier } from './web-push-notifier'

const OTHER_PC = 'env-1'
const bot = makeTestBot()
const cleanups: (() => Promise<void> | void)[] = []

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    await cleanup()
  }
  vi.useRealTimers()
})

function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'web-push-'))
  cleanups.push(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

/** A device as the file kept it before it had any choices. */
const device = (id: string, computers: WebLoginSession['computers'] = {}) => ({
  id,
  cookieHash: id.padEnd(64, '0'),
  deviceId: id,
  name: id,
  createdAt: 1,
  lastUsedAt: 1,
  computers,
  push: { endpoint: `https://web.push.apple.com/${id}`, p256dh: 'p', auth: 'a' }
})

async function startNotifier(devices = [device('phone')]) {
  const folder = newFolder()
  writeFileSync(
    join(folder, 'web-login.json'),
    JSON.stringify({
      version: 1,
      enabled: true,
      port: 6880,
      publicUrl: 'https://orca.example',
      front: 'cloudflare',
      ownerName: 'owner',
      passwordHash: null,
      totpSecret: null,
      lastTotpStep: 0,
      offeredComputers: [],
      knownBrowsers: [],
      sessions: devices,
      pendingRevokes: [],
      vapid: null
    })
  )
  const store = await WebLoginStore.open(folder)
  cleanups.push(() => store.saved())
  const sent: (WebPushMessage & { to: string })[] = []
  let answer: 'sent' | 'gone' | 'failed' = 'sent'
  let otherPc: (event: unknown) => void = () => {}
  const notifier = new WebPushNotifier({
    store,
    computerName: 'Main PC',
    vapid: () => ({ publicKey: '', privateKey: '' }),
    computers: {
      list: async () => [{ id: OTHER_PC, name: 'Second PC', direct: true }],
      executionHostOf: (id) => `runtime:${id}`,
      watchNotifications: async (_id, onEvent) => {
        otherPc = onEvent
        return { close: () => {} }
      }
    },
    send: async ({ message, subscription }) => {
      sent.push({ ...message, to: subscription.endpoint.split('/').at(-1)! })
      return answer
    }
  })
  await notifier.refresh()
  let deviceClock = 0
  cleanups.push(() => notifier.stop())
  return {
    folder,
    store,
    notifier,
    sent,
    show: (paneKey: string | null, sentAt = (deviceClock += 1), id = 'phone') =>
      notifier.setViewing(id, paneKey, sentAt),
    kinds: () => sent.map(({ kind }) => kind),
    fromOtherPc: (event: unknown) => otherPc(event),
    answerWith: (next: typeof answer) => (answer = next)
  }
}

let turn = 0
const finished = (over: Record<string, unknown> = {}) => ({
  type: 'notification',
  source: 'agent-task-complete',
  agentState: 'done',
  desktopAway: false,
  worktreeId: 'repo::/w',
  paneKey: chatPaneKey('chat'),
  attentionKey: `turn-${(turn += 1)}`,
  title: 'secret title',
  body: 'secret words',
  ...over
})
const needsInput = (over: Record<string, unknown> = {}) =>
  finished({ agentState: 'blocked', ...over })

it('alerts a device subscribed before the choices existed while the PC is in use', async () => {
  const { notifier, kinds, store } = await startNotifier()
  expect(store.state.sessions[0]?.alerts).toEqual({
    onlyWhenDesktopAway: false,
    onlyWhenAgentNeedsInput: false
  })
  notifier.local(finished())
  notifier.local(needsInput())
  expect(kinds()).toEqual(['finished', 'needs-input'])
})

it('follows each device’s own choices, also after a restart', async () => {
  const { folder, notifier, sent, store } = await startNotifier([device('away'), device('needs')])
  store.patchSession('away', {
    alerts: { onlyWhenDesktopAway: true, onlyWhenAgentNeedsInput: false }
  })
  store.patchSession('needs', {
    alerts: { onlyWhenDesktopAway: false, onlyWhenAgentNeedsInput: true }
  })
  notifier.local(finished())
  expect(sent).toEqual([])
  notifier.local(needsInput())
  expect(sent.map(({ to }) => to)).toEqual(['needs'])
  notifier.local(finished({ desktopAway: true }))
  expect(sent.map(({ to }) => to)).toEqual(['needs', 'away'])
  await store.saved()
  const reopened = await WebLoginStore.open(folder)
  expect(reopened.state.sessions.map(({ alerts }) => alerts)).toEqual(
    store.state.sessions.map(({ alerts }) => alerts)
  )
})

/** The real path from a bot's item write and its turn's end to this PC's listeners. */
function startBots(onEvent: (event: unknown) => void) {
  const controller = new RuntimeMobileNotificationController()
  controller.configureDismissalStore(newFolder())
  cleanups.push(() => controller.closeDismissals())
  controller.onDispatched(onEvent)
  const settings = getDefaultNotificationSettings()
  const attention = createStructuredAttentionMobileDelivery({
    readNotificationSettings: () => settings,
    readWorkspaceLabels: () => ({}),
    isMuted: () => false,
    readOrchestration: () => undefined,
    isBotHome: () => true,
    takeOpenNotice: controller.takeOpenNoticeOfTurn,
    dispatch: (event) => controller.dispatch(event),
    reconcile: () => {}
  })
  let event = 0
  return {
    ask: (uid: string, sessionId: string) => {
      event += 1
      notifyBotItemQuestion(
        {
          notify: (notice) => controller.dispatchOwnerNotice(notice, settings),
          withdrawReplacedQuestion: (item) => withdrawBotItemQuestion(controller, item, true)
        },
        bot,
        makeTestBotItem(1, { uid }),
        [
          {
            id: event,
            itemUid: uid,
            kind: 'status',
            createdAt: event,
            actor: { kind: 'bot', botId: bot.id, chatId: sessionId },
            data: { to: 'needs_you' }
          }
        ],
        null,
        sessionId
      )
    },
    answer: (uid: string) => withdrawBotItemQuestion(controller, uid),
    endTurn: (sessionId: string, quiet?: true) => {
      turn += 1
      attention.deliver(
        {
          type: 'completion',
          completion: {
            scope: {
              executionHostId: 'local',
              workspaceId: `folder:${bot.folderWorkspaceId}`,
              workspaceKind: 'folder',
              wslDistro: null
            },
            sessionId,
            turnId: `t${turn}`,
            outcome: 'success',
            completedAt: turn,
            ...(quiet ? { quiet } : {})
          }
        },
        undefined
      )
    }
  }
}

it('sends one alert for a bot turn that ends on a Needs you item, and it asks for the owner', async () => {
  const { notifier, sent, kinds } = await startNotifier()
  const bots = startBots((event) => notifier.local(event))
  bots.ask('item', 'chat')
  bots.endTurn('chat')
  expect(kinds()).toEqual(['needs-input'])
  expect(sent[0]?.target.paneKey).toBe('bot-item:item')

  bots.endTurn('chat')
  bots.endTurn('another-chat')
  expect(kinds()).toEqual(['needs-input', 'finished', 'finished'])
})

it('says finished again once the item was answered, or after a turn that ended quietly', async () => {
  const { notifier, kinds } = await startNotifier()
  const bots = startBots((event) => notifier.local(event))
  bots.ask('answered', 'chat')
  bots.answer('answered')
  bots.endTurn('chat')
  bots.ask('open', 'chat')
  bots.endTurn('chat', true)
  bots.endTurn('chat')
  expect(kinds()).toEqual(['needs-input', 'finished', 'needs-input', 'finished'])
})

it('asks for the owner at the turn’s end when the first alert did not get through', async () => {
  const { notifier, kinds, answerWith } = await startNotifier()
  const bots = startBots((event) => notifier.local(event))
  answerWith('failed')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  bots.ask('item', 'chat')
  await Promise.resolve()
  await Promise.resolve()
  answerWith('sent')
  bots.endTurn('chat')
  expect(kinds()).toEqual(['needs-input', 'needs-input'])
})

it('stays quiet about a chat only on the device that shows it, and only while it says so', async () => {
  const { notifier, sent, show } = await startNotifier([device('phone'), device('tablet')])
  const to = () => sent.splice(0).map((message) => message.to)
  show(chatPaneKey('chat'))
  notifier.local(finished())
  vi.advanceTimersByTime(10_000)
  show(chatPaneKey('chat'))
  vi.advanceTimersByTime(60_000)
  show(chatPaneKey('chat'))
  expect(to()).toEqual(['tablet'])
  notifier.local(finished({ paneKey: chatPaneKey('other') }))
  expect(to()).toEqual(['phone', 'tablet'])
  show(null)
  notifier.local(finished())
  expect(to()).toEqual(['phone', 'tablet'])
  show(chatPaneKey('chat'))
  vi.setSystemTime(Date.now() + 46_000)
  notifier.local(finished())
  expect(to()).toEqual(['phone', 'tablet'])
})

it('asks for the owner once when they leave without seeing the question the turn ends on', async () => {
  const { notifier, kinds, show } = await startNotifier()
  const bots = startBots((event) => notifier.local(event))
  show(chatPaneKey('chat'))
  bots.ask('item', 'chat')
  vi.advanceTimersByTime(10_000)
  show(chatPaneKey('chat'))
  show(null)
  expect(kinds()).toEqual([])
  vi.advanceTimersByTime(600_000)
  bots.endTurn('chat')
  expect(kinds()).toEqual(['needs-input'])
})

it('asks once when both the question and the end of its turn waited for an open chat', async () => {
  for (const left of [true, false]) {
    const { notifier, kinds, show } = await startNotifier()
    const bots = startBots((event) => notifier.local(event))
    show(chatPaneKey('chat'))
    bots.ask('item', 'chat')
    vi.advanceTimersByTime(2_000)
    bots.endTurn('chat')
    expect(kinds()).toEqual([])
    if (left) {
      show(null)
    }
    vi.advanceTimersByTime(60_000)
    expect(kinds()).toEqual(['needs-input'])
  }
})

it('still tells of a finish when the word that the chat was left is lost', async () => {
  const { notifier, kinds, show } = await startNotifier()
  show(chatPaneKey('chat'))
  notifier.local(finished())
  // Sent before the finish, received just after it.
  vi.advanceTimersByTime(1_000)
  show(chatPaneKey('chat'))
  expect(kinds()).toEqual([])
  vi.advanceTimersByTime(20_000)
  expect(kinds()).toEqual(['finished'])
  vi.advanceTimersByTime(60_000)
  expect(kinds()).toHaveLength(1)
})

it('believes the newest word of a device, not the last to arrive', async () => {
  const { notifier, kinds, show } = await startNotifier()
  show(null, 20)
  show(chatPaneKey('chat'), 10)
  notifier.local(finished())
  expect(kinds()).toEqual(['finished'])
})

it('forgets a held alert once its device signs out', async () => {
  const { notifier, store, sent, show } = await startNotifier()
  show(chatPaneKey('chat'))
  notifier.local(finished())
  store.removeSessions(new Set(['phone']))
  await notifier.refresh()
  vi.advanceTimersByTime(60_000)
  expect(sent).toEqual([])
})

it('names the PC each alert is about, and tells a linked PC’s news once', async () => {
  const { notifier, sent, fromOtherPc } = await startNotifier([
    device('both', { [OTHER_PC]: { deviceId: 'd', name: 'Second PC' } }),
    device('main')
  ])
  const told = () => sent.splice(0).map(({ to, computerName }) => `${to}: ${computerName}`)
  notifier.local(finished())
  expect(told()).toEqual(['both: Main PC', 'main: Main PC'])

  const news = finished()
  fromOtherPc({ type: 'ready' })
  fromOtherPc(news)
  notifier.local({ ...news, executionHost: `runtime:${OTHER_PC}` })
  expect(told()).toEqual(['both: Second PC', 'main: Second PC'])
})

it('tells a mirrored alert once when the other PC’s stream comes up just after it', async () => {
  const { notifier, sent, fromOtherPc } = await startNotifier([
    device('both', { [OTHER_PC]: { deviceId: 'd', name: 'Second PC' } })
  ])
  const news = finished()
  notifier.local({ ...news, executionHost: `runtime:${OTHER_PC}` })
  fromOtherPc(news)
  expect(sent).toHaveLength(1)
})

it('sends names and no words of the chat', async () => {
  const { notifier, sent } = await startNotifier()
  notifier.local(finished({ placeName: 'Shop', terminalTitle: 'secret' }))
  expect(sent).toEqual([
    {
      to: 'phone',
      kind: 'finished',
      placeName: 'Shop',
      computerName: 'Main PC',
      target: { worktreeId: 'repo::/w', paneKey: chatPaneKey('chat') }
    }
  ])
})

it('names the bot or project, never a workspace that may be named after a prompt', () => {
  const store = {
    getRepo: (id: string) => (id === 'repo' ? { displayName: 'Shop' } : undefined),
    getFolderWorkspaces: () => [{ id: 'f', projectGroupId: 'g', name: 'my secret prompt' }],
    getProjectGroups: () => [{ id: 'g', name: 'Home' }]
  }
  const source = { bots: [{ name: 'Linh', folderWorkspaceId: 'b' }], botGroups: [], store }
  expect(
    ['folder:b', 'folder:f', 'repo::/w/secret-branch', 'gone::/x'].map((id) =>
      notificationPlaceName(source, id)
    )
  ).toEqual(['Linh', 'Home', 'Shop', undefined])
})

it('tests one device whatever its choices, and forgets a subscription the service dropped', async () => {
  const { notifier, store, sent, answerWith } = await startNotifier()
  store.patchSession('phone', {
    alerts: { onlyWhenDesktopAway: true, onlyWhenAgentNeedsInput: true }
  })
  expect(await notifier.test('phone')).toBe('sent')
  expect(sent[0]?.kind).toBe('test')
  expect(await notifier.test('phone')).toBe('wait')
  vi.setSystemTime(Date.now() + 6_000)
  answerWith('gone')
  expect(await notifier.test('phone')).toBe('gone')
  expect(await notifier.test('phone')).toBe('off')
})
