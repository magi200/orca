import { request, type OutgoingHttpHeaders } from 'node:http'
import { connect } from 'node:net'
import nacl from 'tweetnacl'
import { WebSocket } from 'ws'
import { z } from 'zod'
import {
  decrypt,
  deriveSharedKey,
  encrypt,
  encryptBytes,
  generateKeyPair,
  publicKeyFromBase64,
  publicKeyToBase64
} from '../../shared/remote-runtime/e2ee/node/e2ee-crypto'
import { totpCodeAt } from './web-login-totp'

export const SITE = 'https://orca.example'
export const PASSWORD = 'correct horse battery'

/** What Cloudflare adds for a visitor on https; a test leaves one out by setting it undefined. */
const THROUGH_TUNNEL: OutgoingHttpHeaders = {
  host: 'orca.example',
  'cf-connecting-ip': '203.0.113.9',
  'x-forwarded-proto': 'https',
  'cf-visitor': '{"scheme":"https"}'
}

export type Answer = { status: number; headers: Record<string, unknown>; body: string }

/** A browser on the other side of the tunnel, speaking the page's own protocol. */
export function createVisitor(site: {
  port: number
  publicKey: Uint8Array
  totpSecret: () => string
}) {
  const { port } = site
  const send = (
    method: string,
    path: string,
    headers: OutgoingHttpHeaders = {},
    body = ''
  ): Promise<Answer> =>
    new Promise((resolve, reject) => {
      const outgoing = request(
        {
          host: '127.0.0.1',
          port,
          method,
          path,
          agent: false,
          headers: Object.fromEntries(
            Object.entries({ ...THROUGH_TUNNEL, ...headers }).filter(
              ([, value]) => value !== undefined
            )
          )
        },
        (incoming) => {
          let text = ''
          incoming.on('data', (chunk) => (text += String(chunk)))
          incoming.on('end', () =>
            resolve({ status: incoming.statusCode ?? 0, headers: incoming.headers, body: text })
          )
        }
      )
      outgoing.on('upgrade', (incoming, socket) => {
        socket.destroy()
        resolve({ status: incoming.statusCode ?? 0, headers: incoming.headers, body: '' })
      })
      outgoing.on('error', reject)
      outgoing.end(body)
    })
  const seal = (value: unknown) => {
    const own = nacl.box.keyPair()
    const nonce = nacl.randomBytes(24)
    const box = nacl.box(
      new Uint8Array(Buffer.from(JSON.stringify(value))),
      nonce,
      site.publicKey,
      own.secretKey
    )
    const [key, sentNonce, sentBox] = [own.publicKey, nonce, box].map((bytes) =>
      Buffer.from(bytes).toString('base64')
    )
    const open = (answer: Answer): unknown => {
      const reply = z.object({ nonce: z.string(), box: z.string() }).parse(JSON.parse(answer.body))
      const opened = nacl.box.open(
        new Uint8Array(Buffer.from(reply.box, 'base64')),
        new Uint8Array(Buffer.from(reply.nonce, 'base64')),
        site.publicKey,
        own.secretKey
      )
      return JSON.parse(Buffer.from(opened!).toString())
    }
    return { body: JSON.stringify({ key, nonce: sentNonce, box: sentBox }), open }
  }
  const post = async (path: string, value: unknown, headers: OutgoingHttpHeaders = {}) => {
    const sealed = seal(value)
    const answer = await send(
      'POST',
      path,
      { origin: SITE, 'content-type': 'application/json', ...headers },
      sealed.body
    )
    return { ...answer, open: () => sealed.open(answer) }
  }
  /** What the owner's authenticator shows now. */
  const code = () => totpCodeAt(site.totpSecret(), Math.floor(Date.now() / 30_000))
  const signIn = (
    change: { name?: string; password?: string; code?: string } = {},
    headers: OutgoingHttpHeaders = {}
  ) =>
    post(
      '/web-login/sign-in',
      {
        name: 'owner',
        password: PASSWORD,
        code: code(),
        deviceName: 'Test',
        ...change
      },
      headers
    )
  const upgrade = (headers: OutgoingHttpHeaders = {}) =>
    send('GET', '/', {
      connection: 'Upgrade',
      upgrade: 'websocket',
      'sec-websocket-version': '13',
      'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
      origin: SITE,
      ...headers
    })
  /** Sends a request line Node's own client would refuse; answers what came back. */
  const raw = (line: string, headers: Record<string, string>) =>
    new Promise<string>((resolve) => {
      const named = Object.entries({
        host: 'orca.example',
        'cf-connecting-ip': '203.0.113.9',
        ...headers
      }).map(([name, value]) => `${name}: ${value}`)
      const socket = connect(port, '127.0.0.1', () =>
        socket.write([line, ...named, 'connection: close', '', ''].join('\r\n'))
      )
      let reply = ''
      socket.on('data', (chunk) => (reply += String(chunk)))
      socket.on('error', () => {})
      socket.on('close', () => resolve(reply))
    })
  /** Writes these bytes as they are; answers everything that came back until the server closed. */
  const bytes = (text: string) =>
    new Promise<string>((resolve) => {
      const socket = connect(port, '127.0.0.1', () => socket.write(text))
      let reply = ''
      socket.on('data', (chunk) => (reply += String(chunk)))
      socket.on('error', () => {})
      socket.on('close', () => resolve(reply))
    })
  /** One connection kept open: each `ask` waits for that request's own answer. */
  const keepAlive = () => {
    const socket = connect(port, '127.0.0.1')
    socket.on('error', () => {})
    const ask = (text: string) =>
      new Promise<string>((resolve) => {
        let reply = ''
        const finish = () => {
          socket.off('data', onData).off('close', finish)
          resolve(reply)
        }
        const onData = (chunk: Buffer) => {
          reply += String(chunk)
          const head = reply.indexOf('\r\n\r\n')
          const length = /^content-length: (\d+)/im.exec(reply)?.[1]
          if (head !== -1 && length && reply.length >= head + 4 + Number(length)) {
            finish()
          }
        }
        socket.on('data', onData).on('close', finish)
        socket.write(text)
      })
    return { ask, socket }
  }
  /** A POST that names its length and never sends the rest. */
  const stall = (address: string) => {
    const socket = connect(port, '127.0.0.1', () =>
      socket.write(
        `POST /web-login/sign-in HTTP/1.1\r\nHost: orca.example\r\nOrigin: ${SITE}\r\nCF-Connecting-IP: ${address}\r\nX-Forwarded-Proto: https\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{`
      )
    )
    socket.on('error', () => {})
    socket.resume()
    return socket
  }
  /** The page's encrypted socket; `packet` sends its messages in one write. */
  const openPhone = async (cookie: string) => {
    const socket = connect(port, '127.0.0.1')
    const ws = new WebSocket(`ws://127.0.0.1:${port}/`, {
      createConnection: () => socket,
      headers: {
        host: 'orca.example',
        origin: SITE,
        cookie,
        'cf-connecting-ip': '203.0.113.9',
        'x-forwarded-proto': 'https'
      }
    })
    const keys = generateKeyPair()
    const shared = deriveSharedKey(
      keys.secretKey,
      publicKeyFromBase64(Buffer.from(site.publicKey).toString('base64'))
    )
    const closed = new Promise<void>((resolve) => ws.once('close', () => resolve()))
    ws.on('error', () => {})
    const waiting: ((frame: Record<string, unknown>) => void)[] = []
    const next = (): Promise<Record<string, unknown>> =>
      Promise.race([
        new Promise<Record<string, unknown>>((resolve) => waiting.push(resolve)),
        closed.then(() => ({ closed: true }))
      ])
    await new Promise<void>((resolve, reject) => {
      ws.once('error', reject)
      ws.once('open', resolve)
    })
    const ready = new Promise<void>((resolve) =>
      ws.on('message', (data: Buffer) => {
        if (data.toString().includes('e2ee_ready')) {
          resolve()
        } else {
          waiting.shift()?.(
            z.record(z.string(), z.unknown()).parse(JSON.parse(decrypt(data.toString(), shared)!))
          )
        }
      })
    )
    ws.send(JSON.stringify({ type: 'e2ee_hello', publicKeyB64: publicKeyToBase64(keys.publicKey) }))
    await ready
    return {
      ws,
      closed,
      next,
      packet: (...messages: unknown[]) => {
        socket.cork()
        for (const message of messages) {
          ws.send(encrypt(JSON.stringify(message), shared))
        }
        socket.uncork()
      },
      binary: (...messages: Uint8Array[]) => {
        socket.cork()
        for (const message of messages) {
          ws.send(encryptBytes(message, shared))
        }
        socket.uncork()
      }
    }
  }
  return { port, code, seal, send, post, signIn, upgrade, raw, bytes, keepAlive, stall, openPhone }
}

export const cookieOf = (answer: Answer): string =>
  (Array.isArray(answer.headers['set-cookie']) ? answer.headers['set-cookie'] : [])
    .map((cookie: string) => cookie.split(';')[0])
    .join('; ')
