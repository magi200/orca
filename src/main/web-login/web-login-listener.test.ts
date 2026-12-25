import { mkdtempSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { connect, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import nacl from 'tweetnacl'
import { afterEach, expect, it, vi } from 'vitest'
import type { WebLoginFront } from '../../shared/web-login/web-login-contract'
import { WebLoginApi } from './web-login-api'
import { WebLoginAttemptLimiter } from './web-login-attempt-limiter'
import { readCookie, SESSION_COOKIE } from './web-login-cookies'
import { readProxyHeader } from './web-login-front'
import { WebLoginListener } from './web-login-listener'
import { hashPassword } from './web-login-password'
import { WebLoginStore } from './web-login-store'
import { cookieOf, createVisitor, PASSWORD, SITE } from './web-login-visitor.test-fixture'

const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const cleanup: (() => Promise<void> | void)[] = []

afterEach(async () => {
  for (const undo of cleanup.splice(0).toReversed()) {
    await undo()
  }
})

async function startSite(front: WebLoginFront = 'cloudflare') {
  const folder = mkdtempSync(join(tmpdir(), 'web-login-'))
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }))
  const store = await WebLoginStore.open(folder)
  vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] })
  cleanup.push(() => void vi.useRealTimers())
  // Below the ports Linux gives to outgoing connections, or one of those may hold it.
  const port = 20_000 + Math.floor(Math.random() * 12_000)
  store.update({
    enabled: true,
    publicUrl: SITE,
    ownerName: 'owner',
    passwordHash: await hashPassword(PASSWORD),
    totpSecret: `plain:${Buffer.from(SECRET).toString('base64')}`
  })
  const pc = nacl.box.keyPair()
  const sessionOf: ConstructorParameters<typeof WebLoginListener>[0]['sessionOf'] = (incoming) =>
    store.findSession(readCookie(incoming, SESSION_COOKIE))
  const api = new WebLoginApi({
    store,
    limiter: new WebLoginAttemptLimiter(),
    keypair: {
      publicKeyB64: Buffer.from(pc.publicKey).toString('base64'),
      secretKey: pc.secretKey
    },
    computerName: 'PC',
    servePage: (_incoming, response) => response.writeHead(200).end('the page'),
    vapidPublicKey: () => 'vapid',
    sessionOf,
    provesDevice: (session, token) => session.deviceId === 'device' && token === 'device-token',
    createDevice: () => ({ deviceId: 'device', deviceToken: 'device-token', publicKeyB64: '' }),
    computersFor: async () => [],
    linkComputer: () => Promise.reject(new Error('none')),
    setPush: () => {},
    testPush: async () => 'off',
    setViewing: () => {},
    signOut: (session) => store.removeSessions(new Set([session.id]))
  })
  const listener = new WebLoginListener({
    port,
    front,
    publicUrl: SITE,
    answer: api.answer,
    sessionOf,
    browserOf: (incoming) => sessionOf(incoming)?.id ?? null,
    ownsDevice: (session, deviceId) => session.deviceId === deviceId,
    computers: { openSocket: () => Promise.reject(new Error('none')) }
  })
  await listener.start()
  cleanup.push(async () => {
    await listener.stop()
    await store.saved()
  })

  return createVisitor({ port, publicKey: pc.publicKey, totpSecret: () => SECRET })
}

it('gives the same answer for a wrong name, password or code, and none of them a cookie', async () => {
  const site = await startSite()
  const answers = [
    await site.signIn({ name: 'other' }),
    await site.signIn({ password: 'wrong password here' }),
    await site.signIn({ code: '000000' })
  ]
  for (const answer of answers) {
    expect(answer.status).toBe(401)
    expect(answer.body).toBe('{"error":"invalid"}')
    expect(answer.headers['set-cookie']).toBeUndefined()
  }
})

it('opens a socket only for the cookie of a sign-in made on this site', async () => {
  const site = await startSite()
  expect((await site.upgrade()).status).toBe(401)
  const signedIn = await site.signIn()
  expect(signedIn.status).toBe(200)
  const cookie = cookieOf(signedIn)
  expect((await site.upgrade({ cookie })).status).toBe(101)
  expect((await site.upgrade({ cookie, origin: 'https://evil.example' })).status).toBe(401)
  expect((await site.upgrade({ cookie: '__Host-orca-web=guess' })).status).toBe(401)
  // The cookie alone changes nothing: the browser's own device key has to come with it.
  expect(
    (await site.post('/web-login/sign-out', { deviceToken: 'stolen' }, { cookie })).status
  ).toBe(401)
  expect(
    (await site.post('/web-login/sign-out', { deviceToken: 'device-token' }, { cookie })).status
  ).toBe(200)
  expect((await site.upgrade({ cookie })).status).toBe(401)
})

it('uses each code once, even for two sign-ins at the same moment', async () => {
  const site = await startSite()
  const answers = await Promise.all([site.signIn(), site.signIn()])
  expect(answers.map((answer) => answer.status).toSorted()).toEqual([200, 401])
})

it('refuses other sites, other host names and visitors the front did not name', async () => {
  const site = await startSite()
  expect((await site.signIn({}, { origin: 'https://evil.example' })).status).toBe(403)
  expect((await site.signIn({}, { origin: 'null' })).status).toBe(403)
  expect((await site.send('GET', '/web-login/state', { host: '127.0.0.1' })).status).toBe(421)
  expect((await site.send('GET', '/web-login/state', { 'cf-connecting-ip': '' })).status).toBe(421)
})

it('ignores a Cloudflare header when the PROXY protocol is configured', async () => {
  const site = await startSite('proxy-protocol')
  await expect(site.send('GET', '/web-login/state')).rejects.toThrow()
  const reply = await new Promise<string>((resolve, reject) => {
    const socket = connect(site.port, '127.0.0.1', () => {
      // Split mid-header, as TCP may.
      socket.write('PROXY TCP4 203.0.')
      setTimeout(
        () =>
          socket.write(
            '113.9 10.0.0.1 5555 443\r\nGET /web-login/state HTTP/1.1\r\nHost: orca.example\r\nConnection: close\r\n\r\n'
          ),
        20
      )
    })
    let text = ''
    socket.on('data', (chunk) => (text += String(chunk)))
    socket.on('close', () => resolve(text))
    socket.on('error', reject)
  })
  expect(reply).toMatch(/^HTTP\/1\.1 200 /)
})

it('reads the visitor from PROXY v1 and v2 and refuses anything else', () => {
  const v2 = Buffer.concat([
    Buffer.from('0d0a0d0a000d0a515549540a', 'hex'),
    Buffer.from([0x21, 0x11, 0, 12, 203, 0, 113, 9, 10, 0, 0, 1, 0x15, 0xb3, 0x01, 0xbb])
  ])
  expect(readProxyHeader(v2)).toEqual({ address: '203.0.113.9', length: 28 })
  expect(readProxyHeader(v2.subarray(0, 20))).toBe('more')
  expect(readProxyHeader(Buffer.from('PROXY TCP6 2001:db8::1 ::1 1 2\r\nrest'))).toEqual({
    address: '2001:db8::1',
    length: 32
  })
  expect(readProxyHeader(Buffer.from('GET / HTTP/1.1\r\n'))).toBe('invalid')
  expect(readProxyHeader(Buffer.from('PROXY UNKNOWN\r\n'))).toBe('invalid')
  expect(readProxyHeader(Buffer.from('PROXY TCP4 localhost 1.1.1.1 1 2\r\n'))).toBe('invalid')
})

const HTTP = { 'x-forwarded-proto': 'http', 'cf-visitor': '{"scheme":"http"}' }

it('answers a tunnel visitor on plain http with nothing but the saved https address', async () => {
  const site = await startSite()
  const cookie = cookieOf(await site.signIn())
  for (const method of ['GET', 'HEAD']) {
    const answer = await site.send(method, '/mobile-web/a%20b?x=1', { ...HTTP, cookie })
    expect(answer.status).toBe(308)
    expect(answer.headers.location).toBe('https://orca.example/mobile-web/a%20b?x=1')
    expect(answer.headers['cache-control']).toBe('no-store')
    expect(answer.headers['set-cookie']).toBeUndefined()
    expect(answer.body).toBe('')
  }
  // Targets that would name another site if they were only glued to the address.
  expect((await site.send('GET', '//evil.example/x', HTTP)).headers.location).toBe(
    'https://orca.example//evil.example/x'
  )
  for (const target of ['@evil.example/x', '.evil.example/x', 'http://evil.example/x']) {
    const reply = await site.raw(`GET ${target} HTTP/1.1`, HTTP)
    expect(reply).toMatch(/^HTTP\/1\.1 (308|400) /)
    expect(reply).not.toMatch(/evil/)
  }
  const otherHost = await site.send('GET', '/', { ...HTTP, host: 'evil.example' })
  expect(otherHost.status).toBe(421)
  expect(otherHost.headers.location).toBeUndefined()

  for (const method of ['PUT', 'DELETE', 'OPTIONS']) {
    expect((await site.send(method, '/mobile-web', HTTP)).status).toBe(403)
  }
  const refused = await site.signIn({}, HTTP)
  expect(refused.status).toBe(403)
  expect(refused.headers['set-cookie']).toBeUndefined()
  expect((await site.upgrade({ ...HTTP, cookie })).status).toBe(403)
  expect((await site.upgrade({ cookie })).status).toBe(101)
})

it.each([
  ['both headers', {}, 200],
  ['only X-Forwarded-Proto', { 'cf-visitor': undefined }, 200],
  ['only CF-Visitor', { 'x-forwarded-proto': undefined }, 200],
  ['other letter case', { 'x-forwarded-proto': 'HTTPS', 'cf-visitor': '{"scheme":"HTTPS"}' }, 200],
  ['neither header', { 'x-forwarded-proto': undefined, 'cf-visitor': undefined }, 421],
  ['http against https', { 'x-forwarded-proto': 'http' }, 421],
  ['https against http', { 'cf-visitor': '{"scheme":"http"}' }, 421],
  ['a list', { 'x-forwarded-proto': 'https, http' }, 421],
  ['X-Forwarded-Proto twice', { 'x-forwarded-proto': ['https', 'https'] }, 421],
  ['CF-Visitor twice', { 'cf-visitor': ['{"scheme":"https"}', '{"scheme":"https"}'] }, 421],
  ['an empty value', { 'x-forwarded-proto': '' }, 421],
  ['an unknown scheme', { 'x-forwarded-proto': 'ftp' }, 421],
  ['a broken CF-Visitor', { 'cf-visitor': '{"scheme":' }, 421],
  ['a CF-Visitor without a scheme', { 'cf-visitor': '{}' }, 421]
])('answers a page request through the tunnel with %s', async (_name, headers, status) => {
  const site = await startSite()
  const answer = await site.send('GET', '/mobile-web', headers)
  expect(answer.status).toBe(status)
  expect(answer.body).toBe(status === 200 ? 'the page' : '')
  expect(answer.headers.location).toBeUndefined()
})

it('opens a socket labelled wss or not labelled, but none with an insecure or odd label', async () => {
  const site = await startSite()
  const cookie = cookieOf(await site.signIn())
  const upgrade = async (proto: string | undefined) =>
    (await site.upgrade({ cookie, 'x-forwarded-proto': proto, 'cf-visitor': undefined })).status
  expect(await upgrade('wss')).toBe(101)
  expect(await upgrade(undefined)).toBe(101)
  expect(await upgrade('ws')).toBe(403)
  expect(await upgrade('https, http')).toBe(403)
})

it('believes no scheme header where the front is not Cloudflare', async () => {
  const site = await startSite('none')
  expect((await site.send('GET', '/mobile-web', HTTP)).status).toBe(200)
})

it('caps one address’s connections behind a PROXY protocol front, not another’s', async () => {
  const site = await startSite('proxy-protocol')
  const dial = async (address: string) => {
    const socket = connect(site.port, '127.0.0.1')
    socket.on('error', () => {})
    cleanup.push(() => void socket.destroy())
    await once(socket, 'connect')
    socket.write(`PROXY TCP4 ${address} 10.0.0.1 5555 443\r\nGET /web-login/state HTTP/1.1\r\n`)
    return socket
  }
  const held: Socket[] = []
  for (let count = 0; count < 200; count++) {
    held.push(await dial('203.0.113.9'))
  }
  await vi.waitFor(() => expect(held.filter((socket) => socket.closed)).toHaveLength(40))
  const other = await dial('203.0.113.10')
  other.write('Host: orca.example\r\n\r\n')
  const [reply] = await once(other, 'data')
  expect(String(reply)).toMatch(/^HTTP\/1\.1 200 /)
})
