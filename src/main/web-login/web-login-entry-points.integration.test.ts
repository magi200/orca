import '../runtime/rpc/dispatch/testing/unused-default-rpc-methods.test-fixture'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, it, vi } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import { toRuntimeExecutionHostId } from '#shared/execution-host/execution-host'
import {
  WEB_LOGIN_ALERTS_PATH,
  WEB_LOGIN_COMPUTER_SOCKET_PREFIX,
  WEB_LOGIN_LINK_COMPUTER_PATH,
  WEB_LOGIN_PUSH_PATH,
  WEB_LOGIN_PUSH_TEST_PATH,
  WEB_LOGIN_SIGN_IN_PATH,
  WEB_LOGIN_SIGN_OUT_PATH,
  WEB_LOGIN_STATE_PATH,
  WEB_LOGIN_VIEWING_PATH
} from '#shared/web-login/web-login-contract'
import { pair } from '../runtime/mobile-desktop-relay/mobile-desktop-relay-phone.test-fixture'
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
import { PASSWORD, SITE } from './web-login-visitor.test-fixture'

afterEach(cleanUpSites)

type Site = Awaited<ReturnType<typeof startSite>>
type Browser = Awaited<ReturnType<Site['enter']>>

const SIGNED_IN_PATHS = [
  WEB_LOGIN_SIGN_OUT_PATH,
  WEB_LOGIN_LINK_COMPUTER_PATH,
  WEB_LOGIN_PUSH_PATH,
  WEB_LOGIN_PUSH_TEST_PATH,
  WEB_LOGIN_VIEWING_PATH,
  WEB_LOGIN_ALERTS_PATH
]
const HOST = 'Host: orca.example'
const TUNNEL = ['CF-Connecting-IP: 203.0.113.9', 'X-Forwarded-Proto: https']
const ORIGIN = `Origin: ${SITE}`
const JSON_BODY = 'Content-Type: application/json'
const UPGRADE = [
  'Connection: Upgrade',
  'Upgrade: websocket',
  'Sec-WebSocket-Version: 13',
  'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=='
]
const PUSH_SUBSCRIPTION = {
  endpoint: 'https://web.push.apple.com/token',
  p256dh: `B${'A'.repeat(86)}`,
  auth: 'A'.repeat(22)
}

const http = (line: string, headers: string[], body = '') =>
  [
    `${line} HTTP/1.1`,
    ...headers,
    ...(body ? [`Content-Length: ${Buffer.byteLength(body)}`] : []),
    '',
    body
  ].join('\r\n')
const statusesOf = (reply: string) =>
  [...reply.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map(([, status]) => Number(status))

/** Everything any address reads, so only the missing sign-in can be what refuses it. */
const everything = (deviceToken: string) => ({
  name: 'owner',
  password: PASSWORD,
  code: '000000',
  deviceName: 'Stranger',
  deviceToken,
  computer: SECOND_PC,
  subscription: PUSH_SUBSCRIPTION,
  alerts: { onlyWhenDesktopAway: true, onlyWhenAgentNeedsInput: true },
  paneKey: null,
  sentAt: 1
})

async function expectNothingOpened(site: Site) {
  expect((await site.settings.view()).sessions).toEqual([])
  expect(site.server.getDeviceRegistry()!.listDevices()).toEqual([])
  expect(site.server['parts'].sockets.current!.connectionCount).toBe(0)
  expect(site.handled).toEqual([])
}

it('answers a stranger’s other methods with a refusal on every address', async () => {
  const site = await startSite()
  const ask = async (method: string, path: string, body = '') =>
    site.bytes(
      http(`${method} ${path}`, [HOST, ...TUNNEL, ORIGIN, JSON_BODY, 'Connection: close'], body)
    )
  const sealed = site.seal(everything('guess')).body
  for (const path of [...SIGNED_IN_PATHS, WEB_LOGIN_SIGN_IN_PATH, WEB_LOGIN_STATE_PATH]) {
    for (const method of ['PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE', 'PROPFIND']) {
      expect(statusesOf(await ask(method, path, sealed)), `${method} ${path}`).toEqual([405])
    }
    expect(statusesOf(await ask('POST', path, sealed)), `POST ${path}`).toEqual([401])
    if (path !== WEB_LOGIN_STATE_PATH) {
      for (const method of ['GET', 'HEAD']) {
        expect(statusesOf(await ask(method, path)), `${method} ${path}`).toEqual([404])
      }
    }
  }
  const head = await ask('HEAD', WEB_LOGIN_STATE_PATH)
  expect(statusesOf(head)).toEqual([200])
  expect(head.split('\r\n\r\n')[1]).toBe('')
  expect(head).not.toMatch(/set-cookie/i)
  expect(statusesOf(await ask('OPTIONS', '*'))).toEqual([405])
  expect(statusesOf(await ask('CONNECT', 'orca.example:443'))).toEqual([])
  expect(statusesOf(await ask('INVENTED', '/'))).toEqual([400])
  await expectNothingOpened(site)
})

it('takes no other spelling of an address for one that needs a sign-in, or for the sign-in', async () => {
  const site = await startSite({
    createDevice: async () => ({ deviceId: 'made', deviceToken: 'token', publicKeyB64: '' })
  })
  await site.settings.configure({ offeredComputers: [SECOND_PC] })
  const browser = await site.enter()
  const spellings = (path: string) => [
    `/${path}`,
    path.replace('/web-login/', '/web-login//'),
    path.replace('/web-login/', '/web-login%2F'),
    path.replace('/web-login/', '/web-login%252f'),
    path.replace('/web-login/', '/%77eb-login/'),
    path.replace('/web-login/', '/web-login/./'),
    path.replace('/web-login/', '/web-login/../web-login/'),
    path.replace('/web-login/', '/mobile-web/../web-login/'),
    path.replace('/web-login/', '/mobile-web/%2e%2e/web-login/'),
    path.replace('/web-login/', '\\web-login\\'),
    path.toUpperCase(),
    `${path}/`,
    `${path};x`,
    `${path}%00`,
    `${path}#x`,
    `${SITE}${path}`,
    `http://localhost${path}`
  ]
  const signIn = (path: string, headers: string[]) => {
    const body = site.seal({ ...everything('guess'), code: site.code() }).body
    return site.bytes(
      http(
        `POST ${path}`,
        [HOST, ...TUNNEL, ORIGIN, JSON_BODY, 'Connection: close', ...headers],
        body
      )
    )
  }
  site.nextCode()
  for (const path of [...SIGNED_IN_PATHS, WEB_LOGIN_SIGN_IN_PATH]) {
    for (const spelling of spellings(path)) {
      const reply = await signIn(spelling, [])
      expect([[400], [401]], spelling).toContainEqual(statusesOf(reply))
      expect(reply, spelling).not.toMatch(/set-cookie/i)
    }
  }
  const get = (path: string, headers: string[]) =>
    site.bytes(http(`GET ${path}`, [HOST, ...TUNNEL, 'Connection: close', ...headers]))
  for (const spelling of spellings(WEB_LOGIN_STATE_PATH)) {
    expect([[400], [404]], spelling).toContainEqual(statusesOf(await get(spelling, [])))
  }
  // A signed-in cookie opens the exact addresses alone, and no other PC before it is linked.
  const cookie = `Cookie: ${browser.cookie}`
  const socketPaths = [
    ...spellings(`${WEB_LOGIN_COMPUTER_SOCKET_PREFIX}${SECOND_PC}`),
    ...['', '__proto__', 'constructor', `${SECOND_PC}`, 'env-2'].map(
      (id) => `${WEB_LOGIN_COMPUTER_SOCKET_PREFIX}${id}`
    ),
    '//',
    '/?x=1',
    '/%2f',
    `${SITE}/`,
    ...SIGNED_IN_PATHS
  ]
  for (const path of socketPaths) {
    const reply = await site.bytes(
      http(`GET ${path}`, [HOST, ...TUNNEL, ORIGIN, cookie, ...UPGRADE])
    )
    expect([[400], [404]], path).toContainEqual(statusesOf(reply))
  }
  expect((await site.settings.view()).sessions).toHaveLength(1)
  expect(site.server['parts'].sockets.current!.connectionCount).toBe(0)
})

it('refuses doubled or odd Host, Origin and Cookie headers', async () => {
  const site = await startSite()
  const browser = await site.enter()
  const known = /__Host-orca-web-known=([^;]+)/.exec(browser.cookie)![1]
  const secret = /__Host-orca-web=([^;]+)/.exec(browser.cookie)![1]
  const cookie = `Cookie: ${browser.cookie}`
  const sealed = () => site.seal(everything(browser.deviceToken)).body
  const evil = 'Origin: https://evil.example'
  const post = async (headers: string[]) =>
    statusesOf(
      await site.bytes(
        http(
          `POST ${WEB_LOGIN_ALERTS_PATH}`,
          [...TUNNEL, JSON_BODY, 'Connection: close', ...headers],
          sealed()
        )
      )
    )
  const upgrade = async (headers: string[]) =>
    statusesOf(await site.bytes(http('GET /', [...TUNNEL, ...UPGRADE, ...headers])))

  for (const host of [
    [],
    ['Host:'],
    ['Host: evil.example', HOST],
    ['Host: orca.example.evil.example'],
    ['Host: orca.example, evil.example'],
    ['Host: evil.example@orca.example'],
    ['Host: orca.example:6880'],
    ['Host: localhost'],
    ['Host: 127.0.0.1'],
    ['Host: evil.example', 'X-Forwarded-Host: orca.example']
  ]) {
    const headers = [...host, ORIGIN, cookie]
    expect([[400], [421]], String(host)).toContainEqual(await post(headers))
    expect([[400], [401]], String(host)).toContainEqual(await upgrade(headers))
  }
  for (const origin of [
    [],
    ['Origin:'],
    ['Origin: null'],
    [ORIGIN, evil],
    [evil, ORIGIN],
    [ORIGIN, ORIGIN],
    ['Origin: http://orca.example'],
    ['Origin: https://ORCA.example'],
    [`${ORIGIN}/`],
    [`${ORIGIN}:443`],
    [`${ORIGIN}.evil.example`],
    ['Origin: https://evil.example', `Referer: ${SITE}/`]
  ]) {
    expect(await post([HOST, cookie, ...origin]), String(origin)).toEqual([403])
    expect(await upgrade([HOST, cookie, ...origin]), String(origin)).toEqual([401])
  }
  for (const odd of [
    [],
    ['Cookie:'],
    ['Cookie: __Host-orca-web'],
    ['Cookie: __Host-orca-web='],
    ['Cookie: __Host-orca-web=undefined'],
    [`Cookie: __host-orca-web=${secret}`],
    [`Cookie: orca-web=${secret}`],
    [`Cookie: __Host-orca-web=${known}`],
    [`Cookie: __Host-orca-web-known=${secret}`],
    [`Cookie: __Host-orca-web="${secret}"`],
    ['Cookie: __Host-orca-web=guess', `Cookie: __Host-orca-web=${secret}`],
    [`Authorization: Bearer ${secret}`]
  ]) {
    expect(await post([HOST, ORIGIN, ...odd]), String(odd)).toEqual([401])
    expect(await upgrade([HOST, ORIGIN, ...odd]), String(odd)).toEqual([401])
  }
  // The same request passes once nothing about it is odd, so it is the header that was refused.
  expect(await post([HOST, ORIGIN, cookie])).toEqual([200])
  expect(site.handled).toEqual([])
  expect(site.server['parts'].sockets.current!.connectionCount).toBe(0)
})

it('opens no socket on a page address, and no page or call on a socket address', async () => {
  const site = await startSite()
  const sealed = site.seal(everything('guess')).body
  const pcPath = `${WEB_LOGIN_COMPUTER_SOCKET_PREFIX}${SECOND_PC}`
  const headers = [HOST, ...TUNNEL, ORIGIN]
  for (const path of [...SIGNED_IN_PATHS, WEB_LOGIN_SIGN_IN_PATH, WEB_LOGIN_STATE_PATH, pcPath]) {
    for (const method of ['GET', 'POST', 'OPTIONS']) {
      const reply = await site.bytes(
        http(`${method} ${path}`, [...headers, JSON_BODY, ...UPGRADE], sealed)
      )
      expect(statusesOf(reply), `${method} ${path}`).toEqual([401])
      expect(reply).not.toMatch(/set-cookie/i)
    }
  }
  const odd = [
    ['Connection: Upgrade, HTTP2-Settings', 'Upgrade: h2c', 'HTTP2-Settings: AAMAAABkAAQAAP__'],
    ['Connection: keep-alive, Upgrade', 'Upgrade: WebSocket'],
    ['Connection: Upgrade', 'Upgrade: tcp']
  ]
  for (const wish of odd) {
    expect(statusesOf(await site.bytes(http('GET /', [...headers, ...wish])))).toEqual([401])
  }
  // Without the word that asks for a socket these are ordinary requests.
  const half = [...UPGRADE.slice(2), 'Connection: close']
  expect(statusesOf(await site.bytes(http(`GET ${pcPath}`, [...headers, ...half])))).toEqual([404])
  expect(
    statusesOf(await site.bytes(http(`POST ${pcPath}`, [...headers, JSON_BODY, ...half], sealed)))
  ).toEqual([401])
  // Nothing sent behind a refused request is read as another one.
  const behind = http(`GET ${WEB_LOGIN_STATE_PATH}`, headers)
  expect(statusesOf(await site.bytes(http('GET /', [...headers, ...UPGRADE]) + behind))).toEqual([
    401
  ])
  const chunked = [...headers, JSON_BODY, 'Transfer-Encoding: chunked', 'Content-Length: 5']
  expect(
    statusesOf(
      await site.bytes(`${http(`POST ${WEB_LOGIN_PUSH_PATH}`, chunked)}0\r\n\r\n${behind}`)
    )
  ).toEqual([400])
  await expectNothingOpened(site)
})

it('believes no header that claims the visitor is local or signed in', async () => {
  const site = await startSite()
  const claims = [
    'X-Forwarded-For: 127.0.0.1',
    'X-Real-IP: 127.0.0.1',
    'X-Client-IP: ::1',
    'Forwarded: for=127.0.0.1;host=localhost;proto=https',
    'X-Forwarded-Host: localhost',
    'X-Forwarded-User: owner',
    'X-Original-URL: /web-login/state',
    'X-HTTP-Method-Override: GET',
    'Cf-Access-Authenticated-User-Email: owner@orca.example'
  ]
  for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '203.0.113.9']) {
    const headers = [HOST, `CF-Connecting-IP: ${address}`, TUNNEL[1]!, ORIGIN, ...claims]
    const state = await site.bytes(
      http(`GET ${WEB_LOGIN_STATE_PATH}`, [...headers, 'Connection: close'])
    )
    // An address the front could not have sent may be refused outright.
    expect([[200], [421]], address).toContainEqual(statusesOf(state))
    if (statusesOf(state)[0] === 200) {
      expect(stateOf({ body: state.split('\r\n\r\n')[1]! }), address).toBeNull()
    }
    const post = await site.bytes(
      http(
        `POST ${WEB_LOGIN_ALERTS_PATH}`,
        [...headers, JSON_BODY, 'Connection: close'],
        site.seal(everything('guess')).body
      )
    )
    expect([[401], [421]], address).toContainEqual(statusesOf(post))
    expect(statusesOf(await site.bytes(http('GET /', [...headers, ...UPGRADE])))).toEqual([401])
  }
  // Claiming another address each time buys no more tries.
  const statuses: number[] = []
  for (let n = 1; n <= 6; n++) {
    const claimed = { 'x-forwarded-for': `198.51.100.${n}`, 'x-real-ip': `198.51.100.${n}` }
    statuses.push((await site.signIn({ code: '000000' }, claimed)).status)
  }
  expect(statuses).toEqual([401, 401, 401, 401, 401, 429])
  await expectNothingOpened(site)
})

it('refuses the next request on the connection that signed out', async () => {
  const site = await startSite()
  const browser = await site.enter()
  const { ask, socket } = site.keepAlive()
  const headers = [HOST, ...TUNNEL, ORIGIN, JSON_BODY, `Cookie: ${browser.cookie}`]
  const post = (path: string) =>
    ask(http(`POST ${path}`, headers, site.seal(everything(browser.deviceToken)).body))
  const state = async () => {
    const reply = await ask(http(`GET ${WEB_LOGIN_STATE_PATH}`, headers))
    return stateOf({ body: reply.split('\r\n\r\n')[1]! })
  }
  expect(await state()).not.toBeNull()
  expect(statusesOf(await post(WEB_LOGIN_ALERTS_PATH))).toEqual([200])
  expect(statusesOf(await post(WEB_LOGIN_SIGN_OUT_PATH))).toEqual([200])
  expect(await state()).toBeNull()
  for (const path of SIGNED_IN_PATHS) {
    expect(statusesOf(await post(path)), path).toEqual([401])
  }
  expect(socket.closed).toBe(false)
  expect(statusesOf(await ask(http('GET /', [...headers, ...UPGRADE])))).toEqual([401])
  await expectNothingOpened(site)
})

/** A second PC that only notes what reaches it. */
async function startLinkedComputer() {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(server, 'listening')
  const received: string[] = []
  const closed = Promise.withResolvers<void>()
  server.on('connection', (socket) => {
    socket.on('message', (data) => {
      received.push(String(data))
      socket.send(data)
    })
    socket.once('close', () => closed.resolve())
  })
  cleanups.push(() => {
    server.clients.forEach((client) => client.terminate())
    server.close()
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a TCP server's address.
  const { port } = server.address() as AddressInfo
  return { received, closed: closed.promise, dial: () => new WebSocket(`ws://127.0.0.1:${port}`) }
}

type End = (site: Site, browser: Browser, sessionId: string) => Promise<unknown>
const ENDS: [string, End][] = [
  [
    'its browser signs out',
    (site, { cookie, deviceToken }) =>
      site.post(WEB_LOGIN_SIGN_OUT_PATH, { deviceToken }, { cookie })
  ],
  [
    'the owner signs it out in Settings',
    (site, _browser, sessionId) => site.service.signOut(sessionId)
  ],
  [
    'its device is removed',
    (site) => {
      const [device] = site.server.getDeviceRegistry()!.listDevices()
      return site.server.revokeMobileDevice(device!.deviceId)
    }
  ],
  [
    'the key its page moved to is removed',
    (site) => {
      const registry = site.server.getDeviceRegistry()!
      const [device] = registry.listDevices()
      const key = Buffer.alloc(32, 7).toString('base64')
      return site.server.revokeMobileDevice(
        registry.forkDeviceKey(device!.deviceId, key, 'Web').deviceId
      )
    }
  ]
]

it.each(ENDS)('cuts the open local and linked sockets when %s', async (_name, end) => {
  const other = await startLinkedComputer()
  const site = await startSite({
    createDevice: async () => ({ deviceId: 'made', deviceToken: 'token', publicKeyB64: '' }),
    openSocket: async () => other.dial()
  })
  await site.settings.configure({ offeredComputers: [SECOND_PC] })
  const [browser, bystander] = [await site.enter(), await site.enter()]
  const { cookie, deviceToken } = browser
  expect(
    (
      await site.post(
        WEB_LOGIN_LINK_COMPUTER_PATH,
        { deviceToken, computer: SECOND_PC },
        { cookie }
      )
    ).status
  ).toBe(200)
  const local = await site.connect(browser)
  const stays = await site.connect(bystander)
  const linked = new WebSocket(
    `ws://127.0.0.1:${site.port}${WEB_LOGIN_COMPUTER_SOCKET_PREFIX}${SECOND_PC}`,
    {
      headers: {
        host: 'orca.example',
        origin: SITE,
        cookie,
        'cf-connecting-ip': '203.0.113.9',
        'x-forwarded-proto': 'https'
      }
    }
  )
  linked.on('error', () => {})
  const linkedClosed = once(linked, 'close')
  await once(linked, 'open')
  // Listed newest first; the browser that ends is the first that came in.
  const session = (await site.settings.view()).sessions.at(-1)
  linked.send('before')
  await once(linked, 'message')
  expect(other.received).toEqual(['before'])

  await end(site, browser, session!.id)
  linked.send('after', () => {})
  await Promise.all([local.closed, linkedClosed, other.closed])
  expect(other.received).toEqual(['before'])
  expect(stays.ws.readyState).toBe(WebSocket.OPEN)
  expect((await site.upgrade({ cookie })).status).toBe(401)
})

it.each(ENDS.slice(1))('handles no binary message that arrives after %s', async (_name, end) => {
  const site = await startSite()
  const browser = await site.enter()
  const phone = await site.connect(browser)
  const [session] = (await site.settings.view()).sessions
  const taken: number[] = []
  let ended: Promise<unknown> | null = null
  const { binaryStreams } = site.server['parts']
  vi.spyOn(binaryStreams, 'receive').mockImplementation((bytes) => {
    taken.push(bytes[0]!)
    if (bytes[0] === 2) {
      ended = end(site, browser, session!.id)
    }
  })
  phone.binary(Uint8Array.of(1))
  await vi.waitFor(() => expect(taken).toEqual([1]))
  // One packet: the last two are already on this side when the second ends the sign-in.
  phone.binary(Uint8Array.of(2), Uint8Array.of(3), Uint8Array.of(4))
  await phone.closed
  await ended
  expect(taken).toEqual([1, 2])
})

it('saves a push subscription only for a cookie together with its own device key', async () => {
  const site = await startSite()
  const [first, second] = [await site.enter(), await site.enter()]
  const save = async (deviceToken: string | undefined, headers: Record<string, string>) =>
    (
      await site.post(
        WEB_LOGIN_PUSH_PATH,
        { deviceToken, subscription: PUSH_SUBSCRIPTION },
        headers
      )
    ).status
  const pushOn = async () => (await site.settings.view()).sessions.map((session) => session.pushOn)
  const { cookie } = first
  expect(await save(first.deviceToken, {})).toBe(401)
  expect(await save(first.deviceToken, { cookie: '__Host-orca-web=guess' })).toBe(401)
  expect(await save(undefined, { cookie })).toBe(401)
  expect(await save('guess', { cookie })).toBe(401)
  expect(await save(second.deviceToken, { cookie })).toBe(401)
  expect(await save(first.deviceToken, { cookie, origin: 'https://evil.example' })).toBe(403)
  expect(await pushOn()).toEqual([false, false])
  expect(await save(first.deviceToken, { cookie })).toBe(200)
  expect((await pushOn()).toSorted()).toEqual([false, true])
})

it('sends a tracker call that names no PC to the default one only while that is ticked', async () => {
  const folder = newFolder()
  const second = await startServer(folder)
  const site = await startSite({}, folder)
  site.server.setMobileDesktopRelayHosts(relayTo(pair(second.server, 'runtime', 'Main PC')))
  const { serverRelay } = site.server['parts']
  const defaultHost = toRuntimeExecutionHostId(SECOND_PC)
  vi.spyOn(site.runtime.parts.host, 'getClientDefaultScopeHost').mockReturnValue(defaultHost)
  vi.spyOn(serverRelay.hostCatalog!, 'relayReady').mockResolvedValue(true)
  const browser = await site.enter()
  const call = async (method: string) => {
    const socket = await site.connect(browser)
    socket.packet({ id: method, method, deviceToken: browser.deviceToken, params: {} })
    return socket.next()
  }
  const refused = { ok: false, error: { code: 'forbidden' } }
  // Reading falls back to this PC, which has no tracker method in this test; an account never does.
  expect(await call('linear.status')).toMatchObject({ error: { code: 'method_not_found' } })
  expect(await call('linear.connect')).toMatchObject(refused)
  expect(second.handled).toEqual([])

  await site.settings.configure({ offeredComputers: [SECOND_PC] })
  await call('linear.status')
  expect(second.handled).toContain('linear.status')
  await site.settings.configure({ offeredComputers: [] })
  second.handled.length = 0
  expect(await call('linear.status')).toMatchObject({ error: { code: 'method_not_found' } })
  expect(await call('linear.connect')).toMatchObject(refused)
  expect(second.handled).not.toContain('linear.status')
  expect(second.handled).not.toContain('linear.connect')
})
