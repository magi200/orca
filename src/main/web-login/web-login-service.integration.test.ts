import '../runtime/rpc/dispatch/testing/unused-default-rpc-methods.test-fixture'
import { mkdtempSync } from 'node:fs'
import type { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { removeTreeSync } from '../../shared/file-write/windows-transient-lock-removal'
import type { PairingOffer } from '../../shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { pairedRuntimeConnectionFromOffer } from '../../shared/remote-runtime/pairing/paired-runtime-connection'
import { sendRemoteRuntimeRequestOnOwnSocket } from '../../shared/remote-runtime/requests/remote-runtime-request-own-socket'
import type { MobileDesktopRelayHosts } from '../runtime/mobile-desktop-relay/mobile-desktop-relay-hosts'
import {
  connectPhone,
  pair
} from '../runtime/mobile-desktop-relay/mobile-desktop-relay-phone.test-fixture'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { STATUS_METHODS } from '../runtime/rpc/methods/host-management/status'
import { PAIRING_METHODS } from '../runtime/rpc/methods/pairing/pairing'
import { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import type { WebLoginComputers } from './web-login-computers'
import { WebLoginService } from './web-login-service'
import { cookieOf, createVisitor, PASSWORD, SITE } from './web-login-visitor.test-fixture'

const SECOND_PC = 'env-1'
const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    await cleanup()
  }
})

function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'web-login-service-'))
  cleanups.push(() => removeTreeSync(folder))
  setAppEnvironment({
    getPath: () => folder,
    getAppPath: () => folder,
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  return folder
}

async function startServer(folder: string) {
  const runtime = new OrcaRuntimeService()
  const server = new OrcaRuntimeRpcServer({
    runtime,
    userDataPath: mkdtempSync(join(folder, 'pc-')),
    methods: [...STATUS_METHODS, ...PAIRING_METHODS],
    enableWebSocket: true,
    wsPort: 0
  })
  const handled: string[] = []
  const dispatch = server['handleWebSocketMessage'].bind(server)
  server['handleWebSocketMessage'] = (...args) => {
    handled.push(z.object({ id: z.string() }).parse(JSON.parse(args[0])).id)
    return dispatch(...args)
  }
  await server.start()
  cleanups.push(() => server.stop())
  return { runtime, server, handled }
}

const noComputers: WebLoginComputers = {
  list: async () => [{ id: SECOND_PC, name: 'Second PC', direct: true }],
  createDevice: () => Promise.reject(new Error('none')),
  removeDevice: async () => 'removed',
  isPaired: async () => true,
  openSocket: () => Promise.reject(new Error('none')),
  watchNotifications: () => Promise.reject(new Error('none')),
  executionHostOf: (id) => `runtime:${id}`
}

async function startSite(computers: Partial<WebLoginComputers> = {}, folder = newFolder()) {
  const pc = await startServer(folder)
  vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] })
  cleanups.push(() => void vi.useRealTimers())
  const service = await WebLoginService.open({
    runtime: pc.runtime,
    runtimeRpc: pc.server,
    userDataPath: folder,
    computers: { ...noComputers, ...computers },
    onChanged: () => {}
  })
  const { settings } = service
  const port = 20_000 + Math.floor(Math.random() * 20_000)
  await settings.configure({ publicUrl: SITE, ownerName: 'owner', front: 'cloudflare', port })
  await settings.setPassword(PASSWORD)
  let secret = ''
  const visitor = createVisitor({
    port,
    publicKey: new Uint8Array(Buffer.from(pc.server.getE2EEPublicKey()!, 'base64')),
    totpSecret: () => secret
  })
  const nextCode = () => vi.setSystemTime(Date.now() + 30_000)
  const replaceAuthenticator = async () => {
    const { totpCodeAt } = await import('./web-login-totp')
    const setup = await settings.beginAuthenticator()
    const code = totpCodeAt(setup.secret, Math.floor(Date.now() / 30_000))
    expect((await settings.confirmAuthenticator(code)).ok).toBe(true)
    secret = setup.secret
  }
  await replaceAuthenticator()
  expect((await settings.setEnabled(true)).ok).toBe(true)
  cleanups.push(async () => void (await settings.setEnabled(false)))
  const enter = async (headers: Record<string, string> = {}) => {
    nextCode()
    const answer = await visitor.signIn({}, headers)
    expect(answer.status).toBe(200)
    const { deviceToken } = z.object({ deviceToken: z.string() }).parse(answer.open())
    return { cookie: cookieOf(answer), deviceToken }
  }
  const connect = async (browser: { cookie: string; deviceToken: string }) => {
    const phone = await visitor.openPhone(browser.cookie)
    phone.packet({ type: 'e2ee_auth', deviceToken: browser.deviceToken })
    expect((await phone.next()).type).toBe('e2ee_authenticated')
    return phone
  }
  return { ...pc, ...visitor, service, settings, nextCode, replaceAuthenticator, enter, connect }
}

const stateOf = (answer: { body: string }) =>
  z.object({ session: z.unknown() }).parse(JSON.parse(answer.body)).session

it.each([
  ['3 addresses', 3],
  ['288 addresses', 288]
])(
  'keeps signed-in browsers in, and recovers at once, under unfinished requests from %s',
  async (_name, addresses) => {
    const site = await startSite()
    const browser = await site.enter()
    const dial = (index: number) => {
      const n = index % addresses
      return site.stall(`198.51.${100 + (n >> 8)}.${n & 255}`)
    }
    let flood: Socket[] = []
    cleanups.push(() => flood.forEach((socket) => socket.destroy()))
    // Dialled again where refused, as an attacker would, until 288 are held or keep being refused.
    for (let round = 0; round < 6; round++) {
      flood = Array.from({ length: 288 }, (_, index) =>
        flood[index]?.destroyed === false ? flood[index] : dial(index)
      )
      await new Promise((resolve) => setTimeout(resolve, 200))
    }

    const state = await site.send('GET', '/web-login/state', { cookie: browser.cookie })
    expect(state.status).toBe(200)
    expect(stateOf(state)).not.toBeNull()
    await site.connect(browser)

    // The flood's sockets stay open but send nothing more.
    const stoppedAt = performance.now()
    site.nextCode()
    let status = 0
    while (status !== 200 && performance.now() - stoppedAt < 9_000) {
      status = (await site.signIn().catch(() => ({ status: 0 }))).status
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    expect(status).toBe(200)
  },
  25_000
)

it.each(['password', 'authenticator'] as const)(
  'signs every device out when the %s is replaced, and fails a sign-in already under way',
  async (part) => {
    const site = await startSite()
    const browser = await site.enter()
    const phone = await site.connect(browser)
    site.nextCode()
    const signIn = () => site.signIn({}, { 'cf-connecting-ip': '203.0.113.50' })
    const soon = () => new Promise((resolve) => setTimeout(resolve, 60))
    let underWay: ReturnType<typeof signIn>
    if (part === 'password') {
      // Hashing the new password takes as long as checking the old one, so it starts first.
      const replaced = site.settings.setPassword('another long password')
      await soon()
      underWay = signIn()
      await replaced
    } else {
      underWay = signIn()
      await soon()
      await site.replaceAuthenticator()
    }
    expect((await underWay).status).toBe(401)
    await phone.closed
    const state = await site.send('GET', '/web-login/state', { cookie: browser.cookie })
    expect(stateOf(state)).toBeNull()
    expect((await site.settings.view()).sessions).toEqual([])
    expect(site.server.getDeviceRegistry()!.listDevices()).toEqual([])
  },
  20_000
)

it('drops a request that arrives together with another browser’s device key', async () => {
  const site = await startSite()
  const [first, second] = [await site.enter(), await site.enter()]
  const request = { id: 'req-1', method: 'status.get', deviceToken: second.deviceToken }
  const phone = await site.openPhone(first.cookie)
  phone.packet({ type: 'e2ee_auth', deviceToken: second.deviceToken }, request)
  await phone.closed
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(site.handled).toEqual([])

  const own = await site.openPhone(second.cookie)
  own.packet({ type: 'e2ee_auth', deviceToken: second.deviceToken }, request)
  await own.next()
  expect(await own.next()).toMatchObject({ id: 'req-1', ok: true })
})

function relayTo(pairing: PairingOffer): MobileDesktopRelayHosts {
  return {
    list: () => ({
      environments: [],
      statusByEnvironmentId: new Map(),
      sshTargetLabels: new Map(),
      sshConnectionStates: new Map()
    }),
    resolve: async (environmentId) => ({ environmentId, fence: pairing.endpoint, pairing }),
    call: (_host, method, params) =>
      sendRemoteRuntimeRequestOnOwnSocket(
        pairedRuntimeConnectionFromOffer(pairing),
        method,
        params,
        5_000
      ),
    hostsBrowserPage: () => false,
    onEnvironmentRetired: () => () => {},
    onStatusChanged: () => () => {},
    watchChanges: () => ({ close: () => {}, current: () => true })
  }
}

it('relays a web browser only to ticked PCs, and a paired phone to any', async () => {
  const folder = newFolder()
  const second = await startServer(folder)
  const site = await startSite({}, folder)
  site.server.setMobileDesktopRelayHosts(relayTo(pair(second.server, 'runtime', 'Main PC')))
  const browser = await site.enter()
  const ask = async (id: string, extra: Record<string, unknown> = {}) => {
    const socket = await site.connect(browser)
    socket.packet({
      id,
      method: 'status.get',
      deviceToken: browser.deviceToken,
      executionHost: `runtime:${SECOND_PC}`,
      ...extra
    })
    return socket.next()
  }
  const refused = { ok: false, error: { code: 'forbidden' } }
  expect(await ask('unticked')).toMatchObject(refused)
  expect(
    await ask('rows', {
      method: 'mobileRelay.hosts.worktrees',
      executionHost: undefined,
      params: { hostId: `runtime:${SECOND_PC}` }
    })
  ).toMatchObject(refused)
  expect(second.handled).not.toContain('unticked')

  const phone = await connectPhone(site.server, 'Phone', cleanups)
  phone.send('phone', 'status.get', {}, `runtime:${SECOND_PC}`)
  expect(await phone.next('phone')).toMatchObject({ ok: true })
  // The second PC is told of the phone alone.
  const relayed = () =>
    second.server
      .getDeviceRegistry()!
      .listDevices()
      .filter((device) => device.parentDeviceId !== undefined).length
  expect(relayed()).toBe(1)

  await site.settings.configure({ offeredComputers: [SECOND_PC] })
  expect(await ask('ticked')).toMatchObject({ ok: true })
  expect(relayed()).toBe(2)
  await site.settings.configure({ offeredComputers: [] })
  expect(await ask('unticked-again')).toMatchObject(refused)
  await vi.waitFor(() => expect(relayed()).toBe(1))
}, 20_000)

it('takes back a device made on a PC that was unticked meanwhile, and names a PC it can no longer tell', async () => {
  const removed: string[] = []
  const made = Promise.withResolvers<void>()
  let paired = true
  let deviceId = 'late'
  const site = await startSite({
    createDevice: async () => {
      await made.promise
      return { deviceId, deviceToken: 'token', publicKeyB64: '' }
    },
    removeDevice: async (_id, device) => {
      removed.push(device)
      return paired ? 'removed' : 'unpaired'
    },
    isPaired: async () => paired
  })
  const { settings } = site
  await settings.configure({ offeredComputers: [SECOND_PC] })
  const browser = await site.enter()
  const link = () =>
    site.post(
      '/web-login/link-computer',
      { deviceToken: browser.deviceToken, computer: SECOND_PC },
      { cookie: browser.cookie }
    )
  const linking = link()
  await new Promise((resolve) => setTimeout(resolve, 100))
  await settings.configure({ offeredComputers: [] })
  made.resolve()
  expect((await linking.catch(() => ({ status: 0 }))).status).not.toBe(200)
  await vi.waitFor(() => expect(removed).toEqual(['late']))

  await settings.configure({ offeredComputers: [SECOND_PC] })
  deviceId = 'kept'
  expect((await link()).status).toBe(200)
  expect((await site.service.view()).leftoversOn).toEqual([])
  paired = false
  expect((await site.service.view()).leftoversOn).toEqual(['Second PC'])
  expect((await site.service.view()).sessions[0]?.computers).toEqual([])
})
