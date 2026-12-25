// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://orca.test/mobile-web"}
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RpcClientContextValue } from '../../transport/connection/rpc-client-context-contract'
import { browserStorage } from '../stand-ins/async-storage'
import {
  computerUpdateState,
  resumeComputerUpdate,
  settleComputerUpdate,
  startComputerUpdate
} from './computer-update'

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }))

const HOST = 'web'
const NOTHING_RUNS = {
  state: 'ready' as const,
  impact: { chats: [], terminalPtyIds: [], plainSshTerminals: [] }
}
const chat = (sessionId: string) => ({ sessionId, agent: 'claude', worktreeId: null, title: 'T' })

/** A PC on 1.4.321 whose releases lead to 1.4.322 and then to its first revision. */
function computer() {
  const next: Record<string, string> = { '1.4.321': '1.4.322', '1.4.322': '1.4.323-vip.1' }
  const pc: {
    version: string
    runtime: number
    status: Record<string, unknown>
    chats: ReturnType<typeof chat>[]
    asked: string[]
    connected: boolean
    failDownload: boolean
    takesInstall: boolean
    onInstall: () => void
  } = {
    version: '1.4.321',
    runtime: 1,
    status: { state: 'idle' },
    chats: [],
    asked: [],
    connected: true,
    failDownload: false,
    takesInstall: true,
    onInstall: () => {}
  }
  const answer = (method: string) => {
    if (method === 'updater.check') {
      const version = next[pc.version]
      pc.status = version ? { state: 'available', version } : { state: 'not-available' }
    } else if (method === 'updater.download') {
      pc.status = pc.failDownload
        ? { state: 'error', message: 'checksum mismatch', failurePhase: 'download' }
        : { state: 'downloaded', version: next[pc.version] }
    } else if (method === 'updater.restartImpact') {
      return { chats: pc.chats, terminalPtyIds: [], plainSshTerminals: [] }
    } else if (method === 'updater.install') {
      const reply = {
        accepted: true,
        fromVersion: pc.version,
        targetVersion: next[pc.version],
        runtimeId: `r${pc.runtime}`
      }
      if (pc.takesInstall) {
        pc.version = next[pc.version]!
        pc.runtime += 1
        pc.status = { state: 'idle' }
      }
      pc.onInstall()
      return reply
    }
    return {
      appVersion: pc.version,
      runtimeId: `r${pc.runtime}`,
      support: { installMode: 'interactive', automatic: true, reason: 'available' },
      status: pc.status
    }
  }
  const client = {
    sendRequest: async (method: string, params?: unknown) => {
      if (!pc.connected) {
        throw new Error('connection closed')
      }
      if (method !== 'updater.getStatus' && method !== 'updater.restartImpact') {
        pc.asked.push(`${method} ${JSON.stringify(params ?? null)}`)
      }
      return { id: method, ok: true, result: answer(method) }
    },
    getState: () => (pc.connected ? 'connected' : 'reconnecting'),
    notifyForeground: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the driver only looks up, holds and asks the client.
  const connections = {
    getAllClients: () => [{ hostId: HOST, client }],
    getState: () => client.getState(),
    acquire: () => client,
    release: () => {}
  } as unknown as RpcClientContextValue
  return { pc, connections }
}

const installs = (asked: readonly string[]) => asked.filter((call) => call.includes('install'))

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
})
afterEach(async () => {
  localStorage.clear()
  await vi.advanceTimersByTimeAsync(60 * 60_000)
  settleComputerUpdate(HOST)
  vi.useRealTimers()
})

it('goes through every step to the newest, naming no version of its own to the check', async () => {
  const { pc, connections } = computer()
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(60_000)
  expect(computerUpdateState(HOST)).toEqual({ at: 'done', version: '1.4.323-vip.1' })
  expect(pc.asked).toEqual([
    'updater.check {}',
    'updater.download null',
    'updater.install {"expectedVersion":"1.4.322"}',
    'updater.check {}',
    'updater.download null',
    'updater.install {"expectedVersion":"1.4.323-vip.1"}',
    'updater.check {}'
  ])
})

it('asks again instead of stopping a chat the person was not told about', async () => {
  const { pc, connections } = computer()
  pc.chats = [chat('new')]
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(60_000)
  expect(computerUpdateState(HOST)).toEqual({ at: 'ask-again' })
  expect(installs(pc.asked)).toEqual([])
})

it('stops with the reason after a failed download and restarts nothing', async () => {
  const { pc, connections } = computer()
  pc.failDownload = true
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(60_000)
  expect(computerUpdateState(HOST)).toMatchObject({ at: 'failed', why: 'download' })
  expect(installs(pc.asked)).toEqual([])
})

it('asks for no further step once this browser was signed out', async () => {
  const { pc, connections } = computer()
  pc.onInstall = () => browserStorage.eraseAll(false)
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(60_000)
  expect(computerUpdateState(HOST)).toBeNull()
  expect(installs(pc.asked)).toHaveLength(1)
  expect(pc.asked.at(-1)).toContain('install')
})

it('never installs the same version twice when the computer stays on the old one', async () => {
  const { pc, connections } = computer()
  pc.takesInstall = false
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(20 * 60_000)
  expect(computerUpdateState(HOST)).toMatchObject({ at: 'failed', why: 'not-installed' })
  expect(installs(pc.asked)).toHaveLength(1)
})

it('waits out a computer that goes away, also when the page was loaded again meanwhile', async () => {
  const { pc, connections } = computer()
  localStorage.setItem(
    'orca.mobileWeb.page.browser-app:computer-update:web',
    JSON.stringify({
      name: 'Desk',
      startedAt: Date.now(),
      accepted: NOTHING_RUNS,
      asked: [{ version: '1.4.322', at: Date.now() }]
    })
  )
  pc.connected = false
  resumeComputerUpdate(connections, HOST, () => {})
  await vi.advanceTimersByTimeAsync(4 * 60_000)
  expect(computerUpdateState(HOST)?.at).toBe('away')
  Object.assign(pc, { connected: true, version: '1.4.322', runtime: 2 })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(computerUpdateState(HOST)).toEqual({ at: 'done', version: '1.4.323-vip.1' })
  expect(installs(pc.asked)).toHaveLength(1)
})
