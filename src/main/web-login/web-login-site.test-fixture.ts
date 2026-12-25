import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, vi } from 'vitest'
import { z } from 'zod'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { removeTreeSync } from '../../shared/file-write/windows-transient-lock-removal'
import type { PairingOffer } from '../../shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { pairedRuntimeConnectionFromOffer } from '../../shared/remote-runtime/pairing/paired-runtime-connection'
import { sendRemoteRuntimeRequestOnOwnSocket } from '../../shared/remote-runtime/requests/remote-runtime-request-own-socket'
import type { MobileDesktopRelayHosts } from '../runtime/mobile-desktop-relay/mobile-desktop-relay-hosts'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { STATUS_METHODS } from '../runtime/rpc/methods/host-management/status'
import { PAIRING_METHODS } from '../runtime/rpc/methods/pairing/pairing'
import { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import type { WebLoginComputers } from './web-login-computers'
import { WebLoginService } from './web-login-service'
import { cookieOf, createVisitor, PASSWORD, SITE } from './web-login-visitor.test-fixture'

export const SECOND_PC = 'env-1'

export const cleanups: (() => Promise<void> | void)[] = []
/** Every test file that starts a site hands this to its own afterEach. */
export async function cleanUpSites(): Promise<void> {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    await cleanup()
  }
}

export function newFolder(): string {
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

export async function startServer(folder: string) {
  const runtime = new OrcaRuntimeService()
  const server = new OrcaRuntimeRpcServer({
    runtime,
    userDataPath: mkdtempSync(join(folder, 'pc-')),
    methods: [...STATUS_METHODS, ...PAIRING_METHODS],
    enableWebSocket: true,
    wsPort: 0
  })
  const handled: string[] = []
  const requests = server['parts'].webSocketRequests
  const dispatch = requests.handle.bind(requests)
  requests.handle = (...args) => {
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

export async function startSite(computers: Partial<WebLoginComputers> = {}, folder = newFolder()) {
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
  // Below the ports Linux gives to outgoing connections, or one of those may hold it.
  const port = 20_000 + Math.floor(Math.random() * 12_000)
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
  return {
    ...pc,
    ...visitor,
    service,
    settings,
    nextCode,
    replaceAuthenticator,
    enter,
    connect
  }
}

export const stateOf = (answer: { body: string }) =>
  z.object({ session: z.unknown() }).parse(JSON.parse(answer.body)).session

export function relayTo(pairing: PairingOffer): MobileDesktopRelayHosts {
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
