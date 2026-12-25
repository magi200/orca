// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://orca.test/mobile-web"}
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RpcClientContextValue } from '../../transport/connection/rpc-client-context-contract'
import { browserStorage } from '../stand-ins/async-storage'
import { resumeComputerUpdate, settleComputerUpdate, startComputerUpdate } from './computer-update'
import { readPlan } from './computer-update-plan'
import { computerUpdateState } from './computer-update-state'

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }))

const HOST = 'web'
const SPARE = 'web-spare'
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
    refusesInstall: string | Error | null
    downloadMs: number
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
    refusesInstall: null,
    downloadMs: 0,
    onInstall: () => {}
  }
  const answer = (method: string) => {
    if (method === 'updater.check') {
      const version = next[pc.version]
      pc.status = version ? { state: 'available', version } : { state: 'not-available' }
    } else if (method === 'updater.download') {
      const version = next[pc.version]
      if (pc.failDownload) {
        pc.status = { state: 'error', message: 'checksum mismatch', failurePhase: 'download' }
      } else if (pc.downloadMs > 0) {
        pc.status = { state: 'downloading', version, percent: 1 }
        setTimeout(() => (pc.status = { state: 'downloaded', version }), pc.downloadMs)
      } else {
        pc.status = { state: 'downloaded', version }
      }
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
      if (method === 'updater.install' && pc.refusesInstall) {
        if (pc.refusesInstall instanceof Error) {
          throw pc.refusesInstall
        }
        return { id: method, ok: false, error: { code: 'x', message: pc.refusesInstall } }
      }
      return { id: method, ok: true, result: answer(method) }
    },
    getState: () => (pc.connected ? 'connected' : 'reconnecting'),
    notifyForeground: () => {}
  }
  return { pc, client, connections: connectionsTo({ [HOST]: client }) }
}

type Client = { getState: () => string }

function connectionsTo(clients: Record<string, Client>): RpcClientContextValue {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the driver only looks up, holds and asks the client.
  return {
    getAllClients: () => Object.entries(clients).map(([hostId, client]) => ({ hostId, client })),
    getState: (hostId: string) => clients[hostId]?.getState(),
    acquire: (hostId: string) => clients[hostId],
    release: () => {}
  } as unknown as RpcClientContextValue
}

const installs = (asked: readonly string[]) => asked.filter((call) => call.includes('install'))

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', {
    locks: {
      request: async (_key: string, _opts: unknown, run: (lock: object) => Promise<boolean>) =>
        run({})
    }
  })
  localStorage.clear()
})
afterEach(async () => {
  localStorage.clear()
  await vi.advanceTimersByTimeAsync(60 * 60_000)
  settleComputerUpdate(HOST)
  settleComputerUpdate(SPARE)
  vi.unstubAllGlobals()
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

it('looks at the computer before giving up when the phone slept past the time limit', async () => {
  const { pc, connections } = computer()
  pc.onInstall = () => {
    pc.onInstall = () => {}
    pc.connected = false
    vi.setSystemTime(Date.now() + 31 * 60_000)
    setTimeout(() => (pc.connected = true), 3.5 * 60_000)
  }
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(computerUpdateState(HOST)).toEqual({ at: 'done', version: '1.4.322' })
  expect(installs(pc.asked)).toHaveLength(1)
})

it('says the computer is not back when it stays away past the time limit', async () => {
  const { pc, connections } = computer()
  pc.onInstall = () => (pc.connected = false)
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(29 * 60_000)
  expect(computerUpdateState(HOST)?.at).toBe('away')
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(computerUpdateState(HOST)).toMatchObject({ at: 'failed', why: 'not-back' })
})

it.each([
  ['This server is already updating.', 'install'],
  ['remote_update_version_mismatch', 'install'],
  ['remote_update_not_downloaded', 'install'],
  ['remote_update_manual_required', 'by-hand'],
  ['remote_update_policy_blocked', 'policy']
])('ends at once when the computer refuses the install with %s', async (code, why) => {
  const { pc, connections } = computer()
  pc.refusesInstall = code
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(20_000)
  expect(computerUpdateState(HOST)).toMatchObject({ at: 'failed', why })
  expect(installs(pc.asked)).toHaveLength(1)
})

it('waits for the outcome, asking only once, when the answer to the install was lost', async () => {
  const { pc, connections } = computer()
  pc.refusesInstall = new Error('connection closed')
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(60_000)
  expect(computerUpdateState(HOST)?.at).toBe('working')
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(computerUpdateState(HOST)).toMatchObject({ at: 'failed', why: 'not-installed' })
  expect(installs(pc.asked)).toHaveLength(1)
})

it('starts a waiting computer’s time at its turn, and keeps it for a page loaded again', async () => {
  const first = computer()
  const second = computer()
  first.pc.downloadMs = 40 * 60_000
  const both = connectionsTo({ [HOST]: first.client, [SPARE]: second.client })
  startComputerUpdate(both, HOST, 'Desk', NOTHING_RUNS, () => {})
  startComputerUpdate(both, SPARE, 'Spare', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(29 * 60_000)
  expect(computerUpdateState(SPARE)).toEqual({ at: 'queued' })
  expect(Date.now() - (readPlan(SPARE)?.startedAt ?? 0)).toBeLessThan(2 * 60_000)
  await vi.advanceTimersByTimeAsync(20 * 60_000)
  expect(computerUpdateState(SPARE)).toEqual({ at: 'done', version: '1.4.323-vip.1' })
})

it('fences the install after losing ownership during the final impact read', async () => {
  const { pc, client, connections } = computer()
  const lost = Promise.withResolvers<boolean>()
  const resume = Promise.withResolvers<void>()
  let first = true
  vi.stubGlobal('navigator', {
    locks: {
      request: async (_key: string, _opts: unknown, run: (lock: object) => Promise<boolean>) => {
        if (!first) {
          return run({})
        }
        first = false
        return Promise.race([run({}), lost.promise])
      }
    }
  })
  const request = client.sendRequest
  client.sendRequest = async (method, params) => {
    if (method === 'updater.restartImpact' && readPlan(HOST)?.asked.length) {
      await resume.promise
    }
    return request(method, params)
  }
  startComputerUpdate(connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(5000)
  expect(readPlan(HOST)?.asked.map((step) => step.version)).toEqual(['1.4.322'])
  lost.reject(new DOMException('suspended', 'AbortError'))
  await vi.advanceTimersByTimeAsync(3000)
  resume.resolve()
  await vi.advanceTimersByTimeAsync(15000)
  expect(installs(pc.asked)).toEqual([])
  expect(computerUpdateState(HOST)?.at).toBe('working')
  expect(readPlan(HOST)?.asked.map((step) => step.version)).toEqual(['1.4.322'])
})

it('does not install twice when a suspended lock callback outlives its ownership', async () => {
  const first = computer()
  const second = computer()
  first.pc.downloadMs = 16_000
  first.pc.takesInstall = second.pc.takesInstall = false
  const lost = Promise.withResolvers<boolean>()
  const released = Promise.withResolvers<void>()
  let requests = 0
  vi.stubGlobal('navigator', {
    locks: {
      request: async (_key: string, _opts: unknown, run: (lock: object) => Promise<boolean>) => {
        const turn = ++requests
        if (turn === 1) {
          return Promise.race([run({}), lost.promise])
        }
        if (turn === 2) {
          await lost.promise.catch(() => {})
          return run({}).finally(released.resolve)
        }
        await released.promise
        return run({})
      }
    }
  })
  startComputerUpdate(first.connections, HOST, 'Desk', NOTHING_RUNS, () => {})
  await vi.advanceTimersByTimeAsync(5000)
  expect(first.pc.status.state).toBe('downloading')
  vi.resetModules()
  const other = await import('./computer-update')
  other.resumeComputerUpdate(second.connections, HOST, () => {})
  lost.reject(new DOMException('suspended', 'AbortError'))
  await vi.advanceTimersByTimeAsync(30_000)
  expect(installs([...second.pc.asked, ...first.pc.asked])).toEqual([
    'updater.install {"expectedVersion":"1.4.322"}'
  ])
  expect(installs(first.pc.asked)).toEqual([])
  expect(requests).toBe(3)
  expect(computerUpdateState(HOST)?.at).not.toBe('failed')
  expect(readPlan(HOST)?.asked.map((step) => step.version)).toEqual(['1.4.322'])
})
