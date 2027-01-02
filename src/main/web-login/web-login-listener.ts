// The sign-in's own listener: loopback only, and every visitor is a stranger until their cookie says otherwise.
import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type Server,
  type ServerResponse
} from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  WEB_LOGIN_COMPUTER_SOCKET_PREFIX,
  type WebLoginFront
} from '#shared/web-login/web-login-contract'
import type { MobileSocketTransport } from '../runtime/rpc/mobile/mobile-socket-wiring'
import {
  attachNodeWebSocketLifecycle,
  clearNodeWebSocketPreAuthTimer,
  stopNodeWebSocketTransport,
  type WebSocketConnectionCloseHandler,
  type WebSocketMessageHandler
} from '../runtime/rpc/transports/websocket/node-websocket-lifecycle'
import { RemoteRuntimeServerHeartbeat } from '../runtime/rpc/transports/websocket/remote-runtime-server-heartbeat'
import { WEBSOCKET_TRANSPORT_MAX_MESSAGE_BYTES } from '../runtime/rpc/transports/websocket/ws-transport'
import { joinSockets, type WebLoginComputers } from './web-login-computers'
import { requireProxyHeader, visitorScheme, visitorSource } from './web-login-front'
import type { WebLoginSession } from './web-login-store'
import { MAX_STRANGER_REQUESTS, WebLoginVisitorRoom } from './web-login-visitor-room'

const HOST = '127.0.0.1'
// Far above what strangers may hold, so signed-in browsers always have room.
const MAX_TCP_CONNECTIONS = MAX_STRANGER_REQUESTS * 4
const RECEIVE_TIMEOUT_MS = 5_000
const MAX_SOCKETS = 96
const MAX_SOCKETS_PER_SESSION = 24
const PRE_AUTH_TIMEOUT_MS = 10_000
const HEARTBEAT_MS = 15_000

export type WebLoginListenerOptions = {
  port: number
  front: WebLoginFront
  publicUrl: string
  answer: (request: IncomingMessage, response: ServerResponse, source: string) => Promise<void>
  sessionOf: (request: IncomingMessage) => WebLoginSession | null
  /** Names a browser that signed in here before, by its cookies; null for a stranger. */
  browserOf: (request: IncomingMessage) => string | null
  /** Whether a device key that just signed in belongs to the session its cookie named. */
  ownsDevice: (session: WebLoginSession, deviceId: string) => boolean
  computers: Pick<WebLoginComputers, 'openSocket'>
}

export class WebLoginListener implements MobileSocketTransport {
  private readonly server: Server
  private readonly sockets = new WebSocketServer({
    noServer: true,
    maxPayload: WEBSOCKET_TRANSPORT_MAX_MESSAGE_BYTES
  })
  private readonly heartbeat = new RemoteRuntimeServerHeartbeat(HEARTBEAT_MS)
  private readonly heartbeatConnections = new Set<WebSocket>()
  private readonly clientIds = new Map<WebSocket, string>()
  private readonly extendedHandshakes = new Set<WebSocket>()
  private readonly preAuthTimers = new WeakMap<WebSocket, ReturnType<typeof setTimeout>>()
  private readonly sessions = new Map<WebSocket, WebLoginSession>()
  private readonly room = new WebLoginVisitorRoom()
  private messageHandler: WebSocketMessageHandler | null = null
  private closeHandler: WebSocketConnectionCloseHandler | null = null

  constructor(private readonly options: WebLoginListenerOptions) {
    this.server = createServer(
      {
        headersTimeout: RECEIVE_TIMEOUT_MS,
        requestTimeout: RECEIVE_TIMEOUT_MS,
        // Node looks for late requests only this often, every 30 seconds by default.
        connectionsCheckingInterval: 1_000,
        // Behind a PROXY front each visitor holds connections of their own, so idle ones go sooner.
        keepAliveTimeout: options.front === 'proxy-protocol' ? 5_000 : 60_000
      },
      this.onRequest
    )
    this.server.maxConnections = MAX_TCP_CONNECTIONS
    this.server.on('upgrade', (request, socket, head) => this.onUpgrade(request, socket, head))
    if (options.front === 'proxy-protocol') {
      requireProxyHeader(this.server)
    }
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(this.options.port, HOST, () => {
        this.server.off('error', reject)
        this.server.on('error', (error) => console.error('[web-login] listener error:', error))
        resolve()
      })
    })
  }

  stop(): Promise<void> {
    return stopNodeWebSocketTransport({
      wss: this.sockets,
      httpServer: this.server,
      heartbeat: this.heartbeat,
      heartbeatConnections: this.heartbeatConnections
    })
  }

  onMessage(handler: WebSocketMessageHandler): void {
    // A refused key closes the socket, but messages that came in the same packet are still delivered.
    this.messageHandler = (message, reply, ws) => {
      if (ws.readyState === ws.OPEN) {
        handler(message, reply, ws)
      }
    }
  }

  onConnectionClose(handler: WebSocketConnectionCloseHandler): void {
    this.closeHandler = handler
  }

  setClientId(ws: WebSocket, deviceId: string): void {
    const session = this.sessions.get(ws)
    if (!session || !this.options.ownsDevice(session, deviceId)) {
      // A device key taken from another browser is no use with this cookie, nor the other way round.
      ws.terminate()
      return
    }
    this.clientIds.set(ws, deviceId)
    clearNodeWebSocketPreAuthTimer(ws, this.preAuthTimers)
  }

  terminateClientConnections(deviceId: string): number {
    return this.terminate((session) => this.options.ownsDevice(session, deviceId))
  }

  /** Ends a session's sockets to this PC and, through it, to the others. */
  endSession(id: string): void {
    this.terminate((session) => session.id === id)
  }

  isConnected(sessionId: string): boolean {
    return [...this.sessions.values()].some((session) => session.id === sessionId)
  }

  private terminate(matches: (session: WebLoginSession) => boolean): number {
    const ended = [...this.sessions].filter(([, session]) => matches(session))
    for (const [ws] of ended) {
      ws.terminate()
    }
    return ended.length
  }

  private readonly onRequest: RequestListener = (request, response) => {
    const source = visitorSource(this.options.front, request)
    if (source === null || !this.isForThisSite(request)) {
      response.writeHead(421, { Connection: 'close' }).end()
      return
    }
    const scheme = visitorScheme(this.options.front, request)
    if (scheme === 'http') {
      this.sendToHttps(request, response)
      return
    }
    if (scheme !== 'https') {
      response.writeHead(421, { Connection: 'close' }).end()
      return
    }
    const visitor = {
      source,
      browser: this.options.browserOf(request),
      signIn: request.method === 'POST'
    }
    this.room.admit(visitor, response, () => this.answer(request, response, source))
  }

  private answer(request: IncomingMessage, response: ServerResponse, source: string): void {
    void this.options.answer(request, response, source).catch((error: unknown) => {
      console.error(
        '[web-login] request failed:',
        error instanceof Error ? error.message : 'unknown error'
      )
      if (response.headersSent) {
        response.destroy()
      } else {
        response.writeHead(500).end()
      }
    })
  }

  private sendToHttps(request: IncomingMessage, response: ServerResponse): void {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(403, { Connection: 'close' }).end()
      return
    }
    // Anything but a plain path could name another site once joined to the address.
    const path = /^\/[\x21-\x7e]*$/.test(request.url ?? '') ? request.url : '/'
    response
      .writeHead(308, {
        Location: `${this.options.publicUrl}${path}`,
        'Cache-Control': 'no-store',
        Connection: 'close'
      })
      .end()
  }

  private isForThisSite(request: IncomingMessage): boolean {
    return request.headers.host?.toLowerCase() === new URL(this.options.publicUrl).host
  }

  private onUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on('error', () => socket.destroy())
    const refuse = (status: string) => {
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
      setTimeout(() => socket.destroy(), 1_000).unref()
    }
    // An unnamed scheme may pass: the https Origin and Secure cookie below cannot come from an http page.
    const scheme = visitorScheme(this.options.front, request)
    if (scheme === 'http' || scheme === 'odd') {
      refuse('403 Forbidden')
      return
    }
    const session =
      visitorSource(this.options.front, request) !== null &&
      this.isForThisSite(request) &&
      request.headers.origin === this.options.publicUrl
        ? this.options.sessionOf(request)
        : null
    if (!session) {
      refuse('401 Unauthorized')
      return
    }
    const mine = [...this.sessions.values()].filter((entry) => entry.id === session.id).length
    if (this.sessions.size >= MAX_SOCKETS || mine >= MAX_SOCKETS_PER_SESSION) {
      refuse('503 Service Unavailable')
      return
    }
    const path = request.url ?? ''
    const computer = path.startsWith(WEB_LOGIN_COMPUTER_SOCKET_PREFIX)
      ? path.slice(WEB_LOGIN_COMPUTER_SOCKET_PREFIX.length)
      : null
    if (computer === null ? path !== '/' : !Object.hasOwn(session.computers, computer)) {
      refuse('404 Not Found')
      return
    }
    this.sockets.handleUpgrade(request, socket, head, (ws) => {
      this.sessions.set(ws, session)
      ws.once('close', () => this.sessions.delete(ws))
      if (computer === null) {
        this.serve(ws)
      } else {
        this.carry(ws, computer)
      }
    })
  }

  private serve(ws: WebSocket): void {
    attachNodeWebSocketLifecycle({
      ws,
      heartbeat: this.heartbeat,
      preAuthTimeoutMs: PRE_AUTH_TIMEOUT_MS,
      preAuthTimers: this.preAuthTimers,
      // The web listener keeps its fixed pre-auth deadline even after a hello.
      acceptedHello: () => false,
      extendedHandshakes: this.extendedHandshakes,
      clientIds: this.clientIds,
      heartbeatConnections: this.heartbeatConnections,
      getMessageHandler: () => this.messageHandler,
      getConnectionCloseHandler: () => this.closeHandler
    })
  }

  private carry(ws: WebSocket, computer: string): void {
    ws.on('error', () => ws.terminate())
    ws.pause()
    void this.options.computers.openSocket(computer).then(
      (upstream) => {
        joinSockets(ws, upstream)
        if (ws.readyState !== ws.OPEN) {
          upstream.terminate()
        }
      },
      () => ws.terminate()
    )
  }
}
