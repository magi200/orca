import { mkdtempSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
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
  const port = 20_000 + Math.floor(Math.random() * 20_000)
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
    servePage: (_incoming, response) => response.writeHead(404).end(),
    vapidPublicKey: () => 'vapid',
    sessionOf,
    provesDevice: (session, token) => session.deviceId === 'device' && token === 'device-token',
    createDevice: () => ({ deviceId: 'device', deviceToken: 'device-token', publicKeyB64: '' }),
    computersFor: async () => [],
    linkComputer: () => Promise.reject(new Error('none')),
    setPush: () => {},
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
