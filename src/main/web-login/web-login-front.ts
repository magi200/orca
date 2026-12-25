// Behind a tunnel or forward every visitor's TCP peer is 127.0.0.1; only the configured front may name the real one.
import type { IncomingMessage, Server } from 'node:http'
import { isIP, type Socket } from 'node:net'
import { Duplex } from 'node:stream'
import type { WebLoginFront } from '../../shared/web-login/web-login-contract'
import { networkSourceKey } from '../runtime/rpc/transports/websocket/source-admission/network-source-class'

const PROXY_HEADER_TIMEOUT_MS = 5_000
// Above the 96 sockets signed-in browsers may hold, so one household never reaches it.
const MAX_CONNECTIONS_PER_ADDRESS = 160
const V1_MAX_BYTES = 107
const V2_SIGNATURE = Buffer.from('\r\n\r\n\0\r\nQUIT\n', 'latin1')
const V2_MAX_BYTES = 16 + 1024

type ProxyHeader = { address: string; length: number }

/** The visitor named by a complete PROXY v1 or v2 header; 'more' until it has arrived. */
export function readProxyHeader(bytes: Buffer): ProxyHeader | 'more' | 'invalid' {
  const seen = Math.min(bytes.length, V2_SIGNATURE.length)
  if (bytes.subarray(0, seen).equals(V2_SIGNATURE.subarray(0, seen))) {
    return seen < V2_SIGNATURE.length ? 'more' : readV2(bytes)
  }
  return readV1(bytes)
}

function readV1(bytes: Buffer): ProxyHeader | 'more' | 'invalid' {
  const start = bytes.subarray(0, 6).toString('latin1')
  if (!'PROXY '.startsWith(start)) {
    return 'invalid'
  }
  const end = bytes.subarray(0, V1_MAX_BYTES).indexOf('\r\n')
  if (end === -1) {
    return bytes.length >= V1_MAX_BYTES ? 'invalid' : 'more'
  }
  const [, family, address] = bytes.subarray(0, end).toString('latin1').split(' ')
  const version = family === 'TCP4' ? 4 : family === 'TCP6' ? 6 : 0
  return address && version !== 0 && isIP(address) === version
    ? { address, length: end + 2 }
    : 'invalid'
}

function readV2(bytes: Buffer): ProxyHeader | 'more' | 'invalid' {
  if (bytes.length < 16) {
    return 'more'
  }
  const length = 16 + bytes.readUInt16BE(14)
  const family = bytes[13]! >> 4
  const addressBytes = family === 1 ? 4 : family === 2 ? 16 : 0
  // 0x21: version 2, PROXY. A LOCAL header names nobody.
  if (bytes[12] !== 0x21 || addressBytes === 0 || length > V2_MAX_BYTES) {
    return 'invalid'
  }
  if (length < 16 + addressBytes * 2 + 4) {
    return 'invalid'
  }
  if (bytes.length < length) {
    return 'more'
  }
  const raw = bytes.subarray(16, 16 + addressBytes)
  const address =
    family === 1 ? [...raw].join('.') : (raw.toString('hex').match(/.{4}/g) ?? []).join(':')
  return { address, length }
}

const proxiedPeers = new WeakMap<Duplex, string>()

/** What follows the PROXY header. HTTP reads a raw socket past its stream, so bytes put back would be lost. */
class VisitorStream extends Duplex {
  constructor(
    private readonly peer: Socket,
    first: Buffer
  ) {
    super()
    if (first.length > 0) {
      this.push(first)
    }
    peer.on('data', (chunk) => {
      if (!this.push(chunk)) {
        peer.pause()
      }
    })
    peer.once('end', () => this.push(null))
    peer.once('close', () => this.destroy())
    peer.on('timeout', () => this.emit('timeout'))
    peer.on('error', () => this.destroy())
  }

  setTimeout(ms: number): this {
    this.peer.setTimeout(ms)
    return this
  }

  setNoDelay(on?: boolean): this {
    this.peer.setNoDelay(on)
    return this
  }

  override _read(): void {
    this.peer.resume()
  }

  override _write(chunk: Buffer, _encoding: string, done: (error?: Error | null) => void): void {
    this.peer.write(chunk, done)
  }

  override _final(done: () => void): void {
    this.peer.end(done)
  }

  override _destroy(error: Error | null, done: (error: Error | null) => void): void {
    this.peer.destroy()
    done(error)
  }
}

/** Takes the PROXY header off every connection before HTTP sees it; one without it is dropped. */
export function requireProxyHeader(server: Server): void {
  const listeners = server.listeners('connection')
  server.removeAllListeners('connection')
  const open = new Map<string, number>()
  server.on('connection', (socket: Socket) => {
    let buffered = Buffer.alloc(0)
    const drop = () => socket.destroy()
    const timer = setTimeout(drop, PROXY_HEADER_TIMEOUT_MS)
    socket.on('error', drop)
    socket.once('close', () => clearTimeout(timer))
    const onData = (chunk: Buffer) => {
      buffered = Buffer.concat([buffered, chunk])
      const header = readProxyHeader(buffered)
      if (header === 'more') {
        return
      }
      clearTimeout(timer)
      socket.off('data', onData)
      if (header === 'invalid') {
        drop()
        return
      }
      const source = networkSourceKey(header.address)
      const held = source === null ? 0 : (open.get(source) ?? 0)
      if (source === null || held >= MAX_CONNECTIONS_PER_ADDRESS) {
        drop()
        return
      }
      open.set(source, held + 1)
      socket.once('close', () => {
        const left = (open.get(source) ?? 1) - 1
        if (left > 0) {
          open.set(source, left)
        } else {
          open.delete(source)
        }
      })
      socket.pause()
      const visitor = new VisitorStream(socket, buffered.subarray(header.length))
      proxiedPeers.set(visitor, header.address)
      for (const listener of listeners) {
        listener.call(server, visitor)
      }
    }
    socket.on('data', onData)
  })
}

export type VisitorScheme = 'https' | 'http' | 'missing' | 'odd'

function schemeOf(value: unknown): VisitorScheme {
  const scheme = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (scheme === 'https' || scheme === 'wss') {
    return 'https'
  }
  return scheme === 'http' || scheme === 'ws' ? 'http' : 'odd'
}

function cfVisitorScheme(header: string): VisitorScheme {
  try {
    const visitor: unknown = JSON.parse(header)
    return typeof visitor === 'object' && visitor !== null && 'scheme' in visitor
      ? schemeOf(visitor.scheme)
      : 'odd'
  } catch {
    return 'odd'
  }
}

/** How the visitor reached the front, as Cloudflare names it; the other fronts give no trusted sign. */
export function visitorScheme(front: WebLoginFront, request: IncomingMessage): VisitorScheme {
  if (front !== 'cloudflare') {
    return 'https'
  }
  const forwarded = request.headers['x-forwarded-proto']
  const cfVisitor = request.headers['cf-visitor']
  const named = [
    ...(forwarded === undefined ? [] : [schemeOf(forwarded)]),
    ...(cfVisitor === undefined ? [] : [cfVisitorScheme(String(cfVisitor))])
  ]
  const [first = 'missing', second = first] = named
  return first === second ? first : 'odd'
}

/** One visitor's budget key, or null when the configured front did not name them. */
export function visitorSource(front: WebLoginFront, request: IncomingMessage): string | null {
  if (front === 'none') {
    return 'unnamed'
  }
  const named =
    front === 'cloudflare' ? request.headers['cf-connecting-ip'] : proxiedPeers.get(request.socket)
  return typeof named === 'string' ? networkSourceKey(named) : null
}
