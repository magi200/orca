import '../runtime/rpc/dispatch/testing/unused-default-rpc-methods.test-fixture'
import type { Socket } from 'node:net'
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { toRuntimeExecutionHostId } from '#shared/execution-host/execution-host'
import { WEB_LOGIN_COMPUTER_SOCKET_PREFIX } from '#shared/web-login/web-login-contract'
import {
  connectPhone,
  pair
} from '../runtime/mobile-desktop-relay/mobile-desktop-relay-phone.test-fixture'
import type { DeviceEntry } from '../runtime/rpc/server/pairing/device-entry'
import type * as WebLoginPassword from './web-login-password'
import {
  cleanups,
  cleanUpSites,
  newFolder,
  relayTo,
  SECOND_PC,
  startServer,
  startSite,
  stateOf
} from './web-login-site.test-fixture'
import { SITE } from './web-login-visitor.test-fixture'

// Holds a finished password check back, so a test can replace the password while it is under way.
const passwordCheck = vi.hoisted(() => ({
  reached: () => {},
  release: Promise.resolve()
}))
vi.mock('./web-login-password', async (importOriginal) => {
  const original = await importOriginal<typeof WebLoginPassword>()
  return {
    ...original,
    verifyPassword: async (...args: Parameters<typeof original.verifyPassword>) => {
      const right = await original.verifyPassword(...args)
      passwordCheck.reached()
      await passwordCheck.release
      return right
    }
  }
})
afterEach(cleanUpSites)

it.each([
  ['3 addresses', 3],
  ['288 addresses', 288]
])(
  'keeps signed-in browsers in, and recovers at once, under unfinished requests from %s',
  async (_name, addresses) => {
    const site = await startSite()
    const browser = await site.enter()
    // Dials again whenever refused, as an attacker would, until it gives up and sends nothing more.
    const flood = new Set<Socket>()
    let dialled = 0
    const dial = (index: number) => {
      const n = index % addresses
      const socket = site.stall(`198.51.${100 + (n >> 8)}.${n & 255}`)
      dialled += 1
      flood.add(socket)
      socket.once('close', () => {
        flood.delete(socket)
        if (dialled < 1_500) {
          dial(index)
        }
      })
    }
    cleanups.push(() => {
      dialled = 1_500
      flood.forEach((socket) => socket.destroy())
    })
    for (let index = 0; index < 288; index++) {
      dial(index)
    }
    // Every dial answered: the system's own short queue of new connections is not what this is about.
    await vi.waitFor(
      () => {
        expect(dialled).toBe(1_500)
        expect([...flood].filter((socket) => socket.connecting)).toEqual([])
      },
      { timeout: 10_000 }
    )

    const state = await site.send('GET', '/web-login/state', { cookie: browser.cookie })
    expect(state.status).toBe(200)
    expect(stateOf(state)).not.toBeNull()
    await site.connect(browser)

    // The flood's sockets stay open but send nothing more.
    site.nextCode()
    await vi.waitFor(async () => expect((await site.signIn()).status).toBe(200), {
      timeout: 9_000,
      interval: 200
    })
  },
  // The late requests are ended by Node's own clock, some seconds after they start.
  25_000
)

it.each(['password', 'authenticator'] as const)(
  'signs every device out when the %s is replaced, and fails a sign-in already under way',
  async (part) => {
    const site = await startSite()
    const browser = await site.enter()
    const phone = await site.connect(browser)
    site.nextCode()
    const checked = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    Object.assign(passwordCheck, { reached: checked.resolve, release: release.promise })
    const underWay = site.signIn({}, { 'cf-connecting-ip': '203.0.113.50' })
    await checked.promise
    await (part === 'password'
      ? site.settings.setPassword('another long password')
      : site.replaceAuthenticator())
    release.resolve()
    expect((await underWay).status).toBe(401)
    await phone.closed
    const state = await site.send('GET', '/web-login/state', { cookie: browser.cookie })
    expect(stateOf(state)).toBeNull()
    expect((await site.settings.view()).sessions).toEqual([])
    expect(site.server.getDeviceRegistry()!.listDevices()).toEqual([])
  }
)

it('drops a request that arrives together with another browser’s device key', async () => {
  const site = await startSite()
  const [first, second] = [await site.enter(), await site.enter()]
  const request = { id: 'stolen', method: 'status.get', deviceToken: second.deviceToken }
  const phone = await site.openPhone(first.cookie)
  phone.packet({ type: 'e2ee_auth', deviceToken: second.deviceToken }, request)
  await phone.closed

  const own = await site.openPhone(second.cookie)
  own.packet({ type: 'e2ee_auth', deviceToken: second.deviceToken }, { ...request, id: 'own' })
  await own.next()
  expect(await own.next()).toMatchObject({ id: 'own', ok: true })
  expect(site.handled).toEqual(['own'])
})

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
})

it('opens nothing on the RPC server to a visitor who has not signed in', async () => {
  const site = await startSite()
  const sockets = site.server['parts'].sockets.current!
  const upgrade = {
    connection: 'Upgrade',
    upgrade: 'websocket',
    'sec-websocket-version': '13',
    'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
    origin: SITE
  }
  for (const path of [
    '/',
    '/ws',
    '/rpc',
    '/mobile-web',
    `${WEB_LOGIN_COMPUTER_SOCKET_PREFIX}${SECOND_PC}`
  ]) {
    expect((await site.send('GET', path, upgrade)).status, path).toBe(401)
  }
  // The desktop's own web client and pairing page belong to the RPC server's listener alone.
  for (const path of ['/index.html', '/web-index.html', '/pair', '/rpc', '/health']) {
    expect((await site.send('GET', path)).status, path).toBe(404)
  }
  expect(sockets.connectionCount).toBe(0)
  await site.connect(await site.enter())
  expect(sockets.connectionCount).toBe(1)
})

it('cuts a browser off when its device is removed in Settings > Mobile', async () => {
  const site = await startSite()
  const browser = await site.enter()
  const phone = await site.connect(browser)
  const [device] = site.server.getDeviceRegistry()!.listDevices()
  expect(await site.server.revokeMobileDevice(device!.deviceId)).toMatchObject({ revoked: true })
  await phone.closed
  expect((await site.upgrade({ cookie: browser.cookie })).status).toBe(401)
})

it('announces a browser’s first sign-in as one from the internet', async () => {
  const site = await startSite()
  const told: unknown[] = []
  site.server.setOnDesktopPairingNotification((notification) => told.push(notification))
  await site.connect(await site.enter())
  expect(told).toMatchObject([{ kind: 'device-paired', source: 'public' }])
})

it('refuses an unticked PC however a call reaches it, and an update a phone may not start', async () => {
  const site = await startSite()
  const second = toRuntimeExecutionHostId(SECOND_PC)
  vi.spyOn(site.runtime.parts.host, 'getClientDefaultScopeHost').mockReturnValue(second)
  const browser = await site.enter()
  const call = async (request: Record<string, unknown>) => {
    const socket = await site.connect(browser)
    socket.packet({ id: 'call', deviceToken: browser.deviceToken, ...request })
    return socket.next()
  }
  const refused = { ok: false, error: { code: 'forbidden' } }
  for (const request of [
    { method: 'status.get', executionHost: second },
    { method: 'status.get', params: { executionHost: second } },
    { method: 'rpc.callInParts', params: { method: 'status.get' }, executionHost: second },
    { method: 'managedServer.status', params: { selector: SECOND_PC } },
    // Names no PC, so it would follow this computer's default one.
    { method: 'linear.connect', params: { apiKey: 'x' } }
  ]) {
    expect(await call(request), JSON.stringify(request)).toMatchObject(refused)
  }

  const dispatched = vi.spyOn(site.server['parts'].dispatcher, 'dispatchStreamingObjects')
  await call({ method: 'updater.check', params: { targetTag: 'v1.0.0' } })
  expect(dispatched.mock.calls[0]?.[0]).toMatchObject({ method: 'updater.check', params: {} })
  dispatched.mockClear()
  const phone = await connectPhone(site.server, 'Phone', cleanups)
  phone.send('phone', 'updater.install', {})
  expect(await phone.next('phone')).toMatchObject({
    ok: false,
    error: { code: 'remote_update_manual_required' }
  })
  expect(dispatched).not.toHaveBeenCalled()
})

it('lists only ticked PCs to a browser, and every PC to a paired phone', async () => {
  const site = await startSite()
  const { serverRelay, pairedDeviceContexts } = site.server['parts']
  const hostId = toRuntimeExecutionHostId(SECOND_PC)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the list is read.
  const catalog = { list: async () => ({ hosts: [{ hostId }] }) } as unknown as NonNullable<
    typeof serverRelay.hostCatalog
  >
  vi.spyOn(serverRelay, 'hostCatalog', 'get').mockReturnValue(catalog)
  await site.enter()
  const registry = site.server.getDeviceRegistry()!
  const [browser] = registry.listDevices()
  const phone = registry.addDevice('Phone', 'mobile')
  const seenBy = async (device: DeviceEntry) => {
    const context = pairedDeviceContexts.contextFor(device, undefined, undefined)
    const { hosts } = await context.mobileRelayHosts!.list()
    return { manualUpdateOnly: context.manualUpdateOnly, hosts: hosts.map((host) => host.hostId) }
  }
  expect(await seenBy(browser!)).toEqual({ manualUpdateOnly: false, hosts: [] })
  expect(await seenBy(phone)).toEqual({ manualUpdateOnly: true, hosts: [hostId] })
  await site.settings.configure({ offeredComputers: [SECOND_PC] })
  expect((await seenBy(browser!)).hosts).toEqual([hostId])
})

it('takes back a device made on a PC that was unticked meanwhile, and names a PC it can no longer tell', async () => {
  const removed: string[] = []
  const asked = Promise.withResolvers<void>()
  const made = Promise.withResolvers<void>()
  let paired = true
  let deviceId = 'late'
  const site = await startSite({
    createDevice: async () => {
      asked.resolve()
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
  await asked.promise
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

it('keeps the alert choices of a device for its own cookie and key alone', async () => {
  const site = await startSite()
  const [first, second] = [await site.enter(), await site.enter()]
  const alerts = { onlyWhenDesktopAway: true, onlyWhenAgentNeedsInput: true }
  const save = (deviceToken: string, headers: Record<string, string>) =>
    site.post('/web-login/alerts', { deviceToken, alerts }, headers).then(({ status }) => status)
  const choicesOf = async ({ cookie }: { cookie: string }) =>
    z
      .object({ alerts: z.unknown() })
      .parse(stateOf(await site.send('GET', '/web-login/state', { cookie }))).alerts
  const fresh = { onlyWhenDesktopAway: false, onlyWhenAgentNeedsInput: false }

  for (const path of ['alerts', 'push-test', 'viewing']) {
    const body = { deviceToken: second.deviceToken, alerts, paneKey: 'x', sentAt: 1 }
    const { cookie } = first
    expect((await site.post(`/web-login/${path}`, body)).status).toBe(401)
    expect((await site.post(`/web-login/${path}`, body, { cookie })).status).toBe(401)
    expect(
      (
        await site.post(
          `/web-login/${path}`,
          { ...body, deviceToken: first.deviceToken },
          { cookie, origin: 'https://evil.example' }
        )
      ).status
    ).toBe(403)
  }
  expect(await choicesOf(first)).toEqual(fresh)

  expect(await save(first.deviceToken, { cookie: first.cookie })).toBe(200)
  expect(await choicesOf(first)).toEqual(alerts)
  expect(await choicesOf(second)).toEqual(fresh)
})
